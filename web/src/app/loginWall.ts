export const ACCESS_CONTINUE_URL = '/api/v1/auth/continue'

export async function behindLoginWall(): Promise<boolean> {
  const answer = await fetch('/api/v1/auth/status', { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(5000) }).catch(() => null)
  return answer?.type === 'opaqueredirect'
}
