const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(read, ms = 15000) {
  const start = performance.now()
  for (;;) {
    const value = read()
    if (value || performance.now() - start > ms) return value
    await pause(100)
  }
}
const at = Date.now()
const dialogButton = () => [...document.querySelectorAll('[role=dialog] button, [role=alertdialog] button')].at(-1)
if (P.how === 'delete') {
  const open = await until(() => document.querySelector('[data-testid="delete-account-panel"] button'))
  open.click()
  const field = await until(() => document.querySelector('[data-testid="delete-account-dialog"] input[type=email]'))
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, field.placeholder)
  field.dispatchEvent(new Event('input', { bubbles: true }))
  const confirm = await until(() => document.querySelector('[data-confirm-delete-account]:not(:disabled)'))
  confirm.click()
} else {
  const buttons = [...document.querySelectorAll('#sessions button')]
  buttons.at(P.how === 'everywhere' ? -1 : -2).click()
  await until(dialogButton)
  dialogButton().click()
}
const left = await until(() => performance.getEntriesByType('resource').some((e) => e.name.endsWith('/api/v1/auth/logout')))
return { how: P.how, at, left: !!left }
