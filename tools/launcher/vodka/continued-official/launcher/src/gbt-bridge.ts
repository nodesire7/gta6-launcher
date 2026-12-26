import { invoke } from '@tauri-apps/api/core'
import { state } from './state'
import { esc } from './ui'

export function bridge<T>(action: string, arg = ''): Promise<T> {
  return invoke<T>('gbt_action', { action, arg, game: state.config.paths.gameDir || '' })
}

export function workspace<T>(track: string, op: string, value = '', key = ''): Promise<T> {
  return bridge('workspace', JSON.stringify({ op, track, value, key }))
}

export function button(action: string, label: string, track = '', primary = false): string {
  return `<button type="button" class="btn sm${primary ? ' primary' : ''}" data-gbt="${esc(action)}"
    data-track="${esc(track)}">${esc(label)}</button>`
}

// Keep the same modal semantics, keyboard handling and typography as the official version picker.
export async function choose(title: string, text: string, actions: [string, string][]): Promise<string> {
  const dialog = document.createElement('dialog')
  dialog.className = 'save-confirm gbt-dialog'
  dialog.setAttribute('aria-labelledby', 'gbt-choice')
  dialog.innerHTML = `<h2 id="gbt-choice">${esc(title)}</h2><p class="gbt-detail">${esc(text)}</p>
    <form method="dialog" class="version-actions">
      <button type="submit" class="btn sm" value="" autofocus>关闭</button>
      ${actions.map(([id, label], i) => `<button type="submit" class="btn sm${i ? '' : ' primary'}"
        value="${esc(id)}">${esc(label)}</button>`).join('')}
    </form>`
  document.body.append(dialog)
  return new Promise(resolve => {
    dialog.onclose = () => {
      dialog.remove()
      resolve(dialog.returnValue)
    }
    dialog.showModal()
  })
}
