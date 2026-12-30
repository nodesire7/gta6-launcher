import { invoke } from '@tauri-apps/api/core'
import { t } from './i18n'
import { esc } from './ui'

export function confirmAction(heading: string, body: string, action: string, cancel = t('Cancel'),
  option?: { label: string; checked: boolean }): Promise<boolean> {
  const dialog = document.createElement('dialog')
  dialog.className = 'save-confirm'
  dialog.setAttribute('aria-labelledby', 'confirm-heading')
  dialog.setAttribute('aria-describedby', 'confirm-body')
  dialog.innerHTML = `
    <h2 id="confirm-heading">${esc(heading)}</h2>
    <div id="confirm-body">
      ${body}
      ${option ? `<label><input type="checkbox" data-confirm-option> ${esc(option.label)}</label>` : ''}
    </div>
    <form method="dialog" class="version-actions">
      <button class="btn sm" value="cancel" autofocus>${esc(cancel)}</button>
      <button class="btn sm primary" value="confirm">${esc(action)}</button>
    </form>`
  const link = dialog.querySelector<HTMLButtonElement>('button[data-link]')
  if (link) link.onclick = async () => {
    try {
      await invoke('open_link', { name: link.dataset.link })
    } catch (error) {
      const message = dialog.querySelector<HTMLElement>('[role="alert"]')
      if (message) message.textContent = String(error)
    }
  }
  dialog.onkeydown = event => {
    if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault()
  }
  document.body.append(dialog)
  return new Promise(resolve => {
    dialog.addEventListener('close', () => {
      if (option) option.checked = dialog.returnValue === 'confirm' &&
        !!dialog.querySelector<HTMLInputElement>('[data-confirm-option]')?.checked
      dialog.remove()
      resolve(dialog.returnValue === 'confirm')
    }, { once: true })
    dialog.showModal()
  })
}
