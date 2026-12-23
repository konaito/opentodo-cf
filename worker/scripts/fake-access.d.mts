export interface Gate {
  signedIn: boolean;
  status?: number;
  headers?: Record<string, string>;
}
export function createFakeAccess(teamDomain: string, session?: string): (request: { url: string; headers: Record<string, string | undefined> }) => Gate;
export function createRequestLog(file: string | undefined): (entry: Record<string, unknown>) => void;
