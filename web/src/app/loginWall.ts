export const ACCESS_CONTINUE_URL = '/api/v1/auth/continue'

export async function passLoginWall(): Promise<boolean> {
  const answer = await fetch('/api/v1/auth/status', { redirect: 'manual', cache: 'no-store' }).catch(() => null)
  if (answer?.type !== 'opaqueredirect') return false
  location.assign(ACCESS_CONTINUE_URL)
  return true
}
