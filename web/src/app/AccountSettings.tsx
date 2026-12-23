// Settings → Account: session and a pointer to Security (OpenSpec settings-redesign D1, D3).
// The signed-in apps come in as children from the settings page, so this module,
// which the sidebar loads, does not carry them (app-sign-in).
import { type ReactNode, useState } from 'react'
import { Button, Dialog, DialogFooter, Field, Input, Notice } from '../ui'
import { ConfirmDialog, SettingRow, SettingsSection } from '../ui'
import { api, ApiError } from '../lib/api'
import { errorMessage, t } from '../lib/i18n'
import { cardCopy, rowCopy, signInVariant } from '../lib/settingsCopy'
import { SignOutDialog } from './SignOutDialog'

/**
 * Ends every session of the account on the server (route-authorization-policy),
 * after a last upload of this device's unsynced changes.
 */
async function signOutEverywhere(): Promise<void> {
  await import('../lib/sync').then((m) => m.syncNow()).catch(() => undefined)
  await api.signOutEverywhere()
}

/**
 * Sign out of this device, or of every device, after confirming what it clears
 * (web-app "Settings"). Signing out everywhere also revokes API tokens and app
 * passwords; this device then signs out like a regular sign-out. Only the
 * second is styled as dangerous: signing out here clears this device's copy but
 * loses nothing, while signing out everywhere also ends every token.
 */
export function SessionPanel({ onLogout, onSignOutEverywhere = signOutEverywhere, children }: { onLogout: () => void; onSignOutEverywhere?: () => Promise<void>; children?: ReactNode }) {
  const [confirming, setConfirming] = useState<'device' | 'everywhere' | null>(null)
  return (
    <SettingsSection {...cardCopy('session')}>
      <SettingRow {...rowCopy('session', 'device', { variant: signInVariant() })}
        control={<Button variant="secondary" icon="log-out" onClick={() => setConfirming('device')}>{t('Sign out')}</Button>} />
      {children}
      <SettingRow {...rowCopy('session', 'everywhere', { variant: signInVariant() })}
        control={<Button variant="danger" icon="log-out" onClick={() => setConfirming('everywhere')}>{t('Sign out everywhere')}</Button>} />
      {confirming === 'device' && <SignOutDialog onConfirm={onLogout} onCancel={() => setConfirming(null)} />}
      {confirming === 'everywhere' && (
        <ConfirmDialog title={t('Sign out everywhere?')} confirmLabel={t('Sign out everywhere')}
          consequence={signInVariant() === 'access'
            ? t('Every device and browser signed in to your account is signed out, and so are other apps behind the same sign-in. Copies of your tasks on your other devices stay there. Your data stays on your server.')
            : t('Every device and browser signed in to your account is signed out, remembered browsers must enter a code again, and your API tokens and app passwords stop working at once. Scripts, calendar apps and assistants need new ones. Other devices remove their copy of your data when they next connect, and changes they have not synced yet are lost. Your data stays on your server.')}
          onConfirm={async () => { await onSignOutEverywhere(); onLogout() }} onCancel={() => setConfirming(null)} />
      )}
    </SettingsSection>
  )
}

/**
 * Permanently deletes the signed-in account and wipes all server-side D1,
 * Durable Object SQLite, and R2 attachment data (`DELETE /api/v1/me`).
 */
export function DeleteAccountPanel({ email, onLogout, onDelete = (confirmEmail: string) => api.deleteMe(confirmEmail) }: {
  email: string
  onLogout: () => void
  onDelete?: (confirmEmail: string) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [confirmEmail, setConfirmEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const matches = confirmEmail.trim().toLowerCase() === email.trim().toLowerCase()

  const submit = async () => {
    if (!matches || busy) return
    setBusy(true)
    setError(null)
    try {
      await onDelete(confirmEmail.trim())
      onLogout()
    } catch (err) {
      setError(err instanceof ApiError ? errorMessage(err.code, err.message) : err instanceof Error ? err.message : String(err))
      setBusy(false)
    }
  }

  return (
    <SettingsSection {...cardCopy('delete-account')} testId="delete-account-panel">
      <SettingRow
        {...rowCopy('delete-account', 'erase')}
        control={
          <Button variant="danger" icon="trash-2" onClick={() => { setConfirmEmail(''); setError(null); setOpen(true) }}>
            {t('Delete account')}
          </Button>
        }
      />
      {open && (
        <Dialog title={t('Delete your account?')} onClose={() => { if (!busy) setOpen(false) }} size="sm" testId="delete-account-dialog">
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
            <Notice tone="danger">
              {t('This permanently erases your account, tasks, notes, shared project ownership, and attachments from the server. This cannot be undone.')}
            </Notice>
            <Field label={t('Type {email} to confirm', { email })}>
              <Input type="email" value={confirmEmail} autoFocus autoComplete="off" placeholder={email}
                onChange={(e) => setConfirmEmail(e.target.value)} />
            </Field>
            {error && <Notice tone="danger">{error}</Notice>}
            <DialogFooter>
              <Button variant="ghost" disabled={busy} onClick={() => setOpen(false)}>{t('Cancel')}</Button>
              <Button variant="danger" type="submit" disabled={!matches || busy} data-confirm-delete-account>
                {busy ? t('Deleting…') : t('Delete permanently')}
              </Button>
            </DialogFooter>
          </form>
        </Dialog>
      )}
    </SettingsSection>
  )
}
