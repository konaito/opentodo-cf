export interface ClientRequest {
  method: string;
  path: string;
  from: string[];
}
export interface Compared {
  requests: ClientRequest[];
  missing: (ClientRequest & { feature: string | null; reason: string | null })[];
  unresolved: ClientRequest[];
  unexplained: ClientRequest[];
  stale: string[];
  stillShown: string[];
  unknown: string[];
}
export function compare(options?: { unavailable?: Record<string, readonly string[]>; arrived?: { method: string; path: string }[] }): Promise<Compared>;
export function table(compared: Compared): string;
export const TABLE_FILE: string;
