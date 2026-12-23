// VODKA v0.9.0 profile editor. Only the main runtime owns this catalog.
import { open, save } from '@tauri-apps/plugin-dialog'
import { decide as confirmAction } from './track-tools'
import { icons as common } from './controls'
import { syncDropdowns } from './dropdown'
import { t } from './i18n'
import type { Config } from './types'
import { esc } from './ui'

const icons = { ...common,
  edit: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 10.5-.5 3 3-.5 7.5-7.5-2.5-2.5L3 10.5Zm6-6 2.5 2.5"/></svg>`,
  trash: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.5h11M6 4.5V2.8h4v1.7m2 0-.6 8.5H4.6L4 4.5m2.5 2.5v3.5m3-3.5v3.5"/></svg>`,
}
const tx = (key: string, ...args: (string | number)[]) => esc(t(key, ...args))
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null

interface ProfileHost {
  readonly config: Config
  blocked(): boolean
  edit(action: ProfileOperation): Promise<void>
  notice(message: string, error?: boolean): void
}
let host: ProfileHost
export function connectProfiles(api: ProfileHost): void { host = api }

function profileLabel(name: string): string {
  if (name === 'Default') return t('Default')
  const automatic = /^Profile ([1-9]\d*)$/.exec(name)
  return automatic ? t('Profile {0}', automatic[1]) : name
}

function renderProfileSelect(id: string): string {
  const names = new Set([host.config.activeProfile, ...Object.keys(host.config.profiles)])
  names.delete('Default')
  const ordered = ['Default', ...[...names].sort((a, b) => a.localeCompare(b))]
  return `<div class="select-wrap">
    <select id="${id}" class="select-native" data-profile-select aria-label="${tx('Settings profile')}">
      ${ordered.map(name => `<option value="${esc(name)}"${name === host.config.activeProfile ? ' selected' : ''}>${esc(profileLabel(name))}</option>`).join('')}
      <option value="">${tx('New profile')}</option>
    </select>
    <span class="select-chevron" aria-hidden="true">${icons.chevron}</span>
  </div>`
}

function showProfileEditor(kind: 'create' | 'rename'): void {
  const form = el<HTMLFormElement>('new-profile')
  const input = el<HTMLInputElement>('profile-name')
  if (!form || !input || host.blocked()) return
  form.dataset.kind = kind
  input.setAttribute('aria-label', kind === 'rename' ? t('Rename profile') : t('New profile'))
  form.hidden = false
  input.value = kind === 'rename' ? profileLabel(host.config.activeProfile) : ''
  input.focus()
  input.select()
}

type ProfileAction = { kind: 'create' | 'import' | 'rename' | 'select'; name: string } | { kind: 'delete' }

export function profileError(error: unknown): string {
  if (typeof error === 'string' && error.startsWith('profile-field:')) {
    try {
      const detail = JSON.parse(error.slice('profile-field:'.length))
      if (Array.isArray(detail) && detail.length === 4 && detail.every(part => typeof part === 'string')) {
        const [kind, field, value, expected] = detail
        switch (kind) {
          case 'invalid': return t('Invalid value {0} for {1}. Expected {2}.', value, field, expected)
          case 'string': return t('Invalid value {0} for {1}. Use a JSON string.', value, field)
          case 'object': return t('Invalid value {0} for {1}. Use a JSON object.', value, field)
          case 'unknown': return t('Remove the unknown field {0} with value {1}.', field, value)
          case 'duplicate': return t('Duplicate field {0} with value {1}. Keep only one entry.', field, value)
          case 'missing': return t('Add the missing field {0}.', field)
        }
      }
    } catch {
      // A malformed native error must not interrupt selector recovery.
    }
    return t('Choose a valid profile JSON file up to 256 KiB.')
  }
  switch (error) {
    case 'profile-name': return t('Use a profile name of 1 to 40 characters.')
    case 'profile-duplicate': return t('A profile with that name already exists.')
    case 'profile-root': return t('The profile must be a JSON object.')
    case 'invalid-profile': return t('Choose a valid profile JSON file up to 256 KiB.')
    case 'profile-data': return t('Set the data folder in Settings → Launcher → Folders to save settings.ini.')
    case 'profile-busy': return t('Wait for the current task to finish before changing profiles.')
    case 'profile-rollback': return t('Could not restore settings.ini. Check your settings before playing.')
    default: return t('Could not save the profile.')
  }
}

export type ProfileOperation = ProfileAction | { kind: 'export'; path: string }

function renderProfileControls(): string {
  const isDefault = host.config.activeProfile === 'Default' ? ' disabled' : ''
  return `<fieldset class="profile-controls" id="profile-controls" aria-label="${tx('Settings profile')}">
        <p class="profile-note">
          <label for="settings-profile">${tx('Settings profile')}</label><br>
          ${tx('Changes save automatically to the selected profile.')}
        </p>
        <form class="profile-editor" id="new-profile" hidden>
          <input class="input" id="profile-name" maxlength="40" required autocomplete="off" dir="auto"
            aria-label="${tx('Profile name')}" placeholder="${tx('Profile name')}">
          <button type="submit" class="btn sm icon-only primary" aria-label="${tx('Save profile')}" title="${tx('Save profile')}">${icons.check}</button>
        </form>
        ${renderProfileSelect('settings-profile')}
        <button type="button" class="btn sm icon-only" data-action="profile-import"
          aria-label="${tx('Import profile')}" title="${tx('Import profile')}">${icons.download}</button>
        <button type="button" class="btn sm icon-only" data-action="profile-export"
          aria-label="${tx('Export profile')}" title="${tx('Export profile')}">${icons.upload}</button>
        <button type="button" class="btn sm icon-only" data-action="profile-rename"
          aria-label="${tx('Rename profile')}" title="${tx('Rename profile')}"${isDefault}>${icons.edit}</button>
        <button type="button" class="btn sm icon-only" data-action="profile-delete"
          aria-label="${tx('Delete profile')}" title="${tx('Delete profile')}"${isDefault}>${icons.trash}</button>
      </fieldset>`
}

export async function runProfileAction(name: string): Promise<void> {
  if (host.blocked()) return
  const selected = host.config.activeProfile
  const filters = [{ name: t('Settings profile'), extensions: ['json'] }]
  try {
    switch (name) {
      case 'profile-import': {
        const path = await open({ title: t('Import profile'), filters })
        if (typeof path === 'string') await host.edit({ kind: 'import', name: path })
        break
      }
      case 'profile-export': {
        const filename = profileLabel(selected).replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').replace(/[. ]+$/, '') || 'vodka'
        const reserved = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)|^launcher-config$/i.test(filename)
        const path = await save({
          title: t('Export profile'),
          defaultPath: `${reserved ? 'vodka-' : ''}${filename}.json`,
          filters,
        })
        if (path && selected === host.config.activeProfile) await host.edit({ kind: 'export', path })
        break
      }
      case 'profile-rename':
        showProfileEditor('rename')
        break
      case 'profile-delete':
        if (await confirmAction(t('Delete profile'), tx('Delete “{0}” and return to the default settings?', profileLabel(selected)),
          t('Delete profile'), t('Cancel')) && selected === host.config.activeProfile) {
          await host.edit({ kind: 'delete' })
        }
        break
    }
  } catch {
    host.notice(name === 'profile-export' ? t('Could not export the profile.') : t('Could not open the profile.'), true)
  }
}


export function profileMenu(): string {
  return `<button class="pf" popovertarget="settings-profile-bar" aria-label="${tx('Manage profiles')}" title="${tx('Settings profile')}">
      <bdi id="profile-caption">${esc(profileLabel(host.config.activeProfile))}</bdi>${icons.chevron}
    </button>
    <div popover id="settings-profile-bar">${renderProfileControls()}</div>`
}

export function forkDefaultProfile(): boolean {
  if (host.config.activeProfile !== 'Default') return false
  const names = new Set(Object.keys(host.config.profiles).map(name => name.toLowerCase()))
  let index = 1
  while (names.has(`profile ${index}`)) index++
  host.config.activeProfile = `Profile ${index}`
  const bar = el('settings-profile-bar')
  if (bar) {
    bar.innerHTML = renderProfileControls()
    syncDropdowns(bar)
    el('profile-caption')!.textContent = profileLabel(host.config.activeProfile)
  }
  return true
}

export function bindProfiles(app: HTMLElement): void {
  app.addEventListener('submit', event => {
    const form = event.target as HTMLFormElement
    if (form.id !== 'new-profile') return
    event.preventDefault()
    const input = el<HTMLInputElement>('profile-name')
    if (input) void host.edit({ kind: form.dataset.kind === 'rename' ? 'rename' : 'create', name: input.value })
  })
  app.addEventListener('change', event => {
    const target = event.target as HTMLSelectElement
    if (target.dataset.profileSelect === undefined) return
    if (target.value) void host.edit({ kind: 'select', name: target.value })
    else {
      target.value = host.config.activeProfile
      syncDropdowns(target)
      showProfileEditor('create')
    }
  })
  app.addEventListener('keydown', event => {
    const form = el('new-profile')
    if (event.key === 'Escape' && form && !form.hidden) {
      event.preventDefault()
      form.hidden = true
      el('settings-profile-trigger')?.focus()
    }
  })
}
