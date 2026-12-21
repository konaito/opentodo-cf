import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

export const SESSION_COOKIE = 'opentodo_session';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const RECENT_WINDOW_MS = 15 * 60 * 1000;

const enc = new TextEncoder();
const dec = new TextDecoder();

export function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(s: string): Uint8Array {
  const padded = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomId(prefix = '', byteLen = 16): string {
  const buf = new Uint8Array(byteLen);
  crypto.getRandomValues(buf);
  const token = toBase64Url(buf);
  return prefix ? `${prefix}_${token}` : token;
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const data = typeof input === 'string' ? enc.encode(input) : input;
  const digest = await crypto.subtle.digest('SHA-256', data as BufferSource);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function nameId(namespace: string, key: string): Promise<string> {
  const hex = await sha256Hex(`${namespace}\0${key}`);
  return `${namespace}_${hex.slice(0, 24)}`;
}

const PBKDF2_ITERATIONS = 100_000;

export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS },
    key,
    256,
  );
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${toBase64Url(salt)}$${toBase64Url(new Uint8Array(bits))}`;
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const parts = encoded.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 500_000) return false;
  let salt: Uint8Array;
  let expected: Uint8Array;
  try {
    salt = fromBase64Url(parts[2]);
    expected = fromBase64Url(parts[3]);
  } catch {
    return false;
  }
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, key, expected.length * 8),
  );
  return constantTimeEqual(bits, expected);
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  const s = normalizeEmail(email);
  if (!s || s.length > 320 || /\s/.test(s)) return false;
  const at = s.indexOf('@');
  if (at <= 0 || at === s.length - 1 || s.indexOf('@', at + 1) !== -1) return false;
  return s.slice(at + 1).includes('.');
}

export function checkPasswordPolicy(password: string): string | null {
  if (typeof password !== 'string' || password.length < 10) {
    return 'password must be at least 10 characters';
  }
  if (enc.encode(password).length > 1024) {
    return 'password is too long';
  }
  return null;
}

export function clientIp(req: Request): string {
  const cfIp = req.headers.get('CF-Connecting-IP');
  if (cfIp) return cfIp.trim();
  const xff = req.headers.get('X-Forwarded-For');
  if (xff) return xff.split(',')[0].trim();
  return '127.0.0.1';
}

export function parseCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

export function buildSessionCookie(token: string, req: Request, clear = false): string {
  const url = new URL(req.url);
  const secure = url.protocol === 'https:';
  const parts = [
    `${SESSION_COOKIE}=${clear ? '' : encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    clear ? 'Max-Age=0' : `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function isCookieWriteAllowed(req: Request): boolean {
  const url = new URL(req.url);
  const origin = req.headers.get('Origin');
  if (origin) {
    return origin === url.origin;
  }
  // Browsers omit Origin on some same-origin fetches, whereas cross-site HTML forms cannot send application/json.
  const secFetchSite = req.headers.get('Sec-Fetch-Site');
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return false;
  }
  const ct = (req.headers.get('Content-Type') ?? '').toLowerCase();
  if (ct.startsWith('application/json') || ct.startsWith('application/octet-stream')) {
    return true;
  }
  return req.method === 'DELETE' || req.method === 'PUT';
}

export function apiError(c: Context, status: ContentfulStatusCode, code: string, message: string): Response {
  return c.json({ error: { code, message } }, status);
}

export async function readJsonBody<T = Record<string, unknown>>(req: Request, maxBytes = 1024 * 1024): Promise<T | null> {
  const lenHeader = req.headers.get('Content-Length');
  if (lenHeader && Number(lenHeader) > maxBytes) return null;
  let text: string;
  try {
    const buf = await req.arrayBuffer();
    if (buf.byteLength > maxBytes) return null;
    text = dec.decode(buf);
  } catch {
    return null;
  }
  if (!text.trim()) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export function parseIntEnv(val: string | undefined, fallback: number): number {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}
