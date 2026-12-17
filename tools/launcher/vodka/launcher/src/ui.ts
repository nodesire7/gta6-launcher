import { t } from './i18n'

export function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[ch]!)
}

type SwitchKind = 'option' | 'kb-bool' | 'title-switch' | 'autoscroll' | 'mod'

export function renderSwitch(kind: SwitchKind, key: string, label: string, checked: boolean, disabled = false): string {
  const id = kind === 'title-switch' ? 'setting' : kind
  return `<span class="switch">
    <input type="checkbox" role="switch" id="${id}-${esc(key)}" data-${kind}="${esc(key)}"
      aria-label="${esc(t(label))}"${checked ? ' checked' : ''}${disabled ? ' disabled' : ''}>
    <span class="switch-track" aria-hidden="true"></span>
  </span>`
}

