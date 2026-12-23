export interface HeldOp {
  id: string;
  entity: string;
  entityId: string;
  field: string;
  value: unknown;
  ts: number;
  device: string;
}

export interface WebClient {
  mutate(entity: string, entityId: string, patch: Record<string, unknown>): Promise<void>;
  syncNow(): Promise<void>;
  syncSnapshot(): { state: string; pending: number; error: string | null; rejected: unknown };
  held(): Promise<HeldOp[]>;
  queued(): Promise<number>;
  task(id: string): Promise<Record<string, unknown> | undefined>;
}

export function loadWebClient(send: (path: string, init?: { method?: string; body?: unknown }) => Promise<Response>): Promise<WebClient>;
