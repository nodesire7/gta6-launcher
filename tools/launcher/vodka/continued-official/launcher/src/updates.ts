import { backendDownloadText, backendText } from './backend-text'
import { icons } from './controls'
import { closeDropdown, dropdownTarget, syncDropdowns } from './dropdown'
import { setNotice } from './feedback'
import { continuedNotes, t } from './i18n'
import { flushPendingWrites } from './pages/settings'
import { el, formatBytes, isBusyProcess, tx } from './render'
import { state } from './state'
import { type UpdateInfo } from './types'
import { esc } from './ui'
import { views } from './views'
import { invoke } from '@tauri-apps/api/core'

type UpdateChannel = 'stable' | 'beta'
type ChannelRelease = UpdateInfo & { channel: UpdateChannel, prerelease: boolean }

const laterKey = 'vodka.updateLater'
let updateChannel: UpdateChannel | undefined
let channelRead: Promise<void> | undefined
let channelSaving = false
let channelRevision = 0

function readUpdateChannel(): Promise<void> {
  // The settings shortcut can open Other versions before the startup check.
  return channelRead ??= invoke<UpdateChannel>('get_update_channel').then(saved => {
    if (saved !== 'stable' && saved !== 'beta') throw new Error()
    updateChannel = saved
  }).finally(() => {
    channelRead = undefined
    drawUpdateUi()
  })
}

function activeChannelLabel(): string {
  return `${tx('Updates')} · <bdi>${esc(releaseLabel(updateChannel ?? 'stable'))}</bdi>`
}

function matchesChannel(info: ChannelRelease): boolean {
  return info.channel === updateChannel && (updateChannel === 'beta' || !info.prerelease)
}

function releaseLabel(info: UpdateInfo | UpdateChannel): string {
  const beta = typeof info === 'string' ? info === 'beta' : 'prerelease' in info && info.prerelease
  return t(beta ? 'Beta' : 'Stable')
}

function releaseBadge(info: UpdateInfo): string {
  return `<bdi class="badge">${esc(releaseLabel(info))}</bdi>`
}

function dismissUpdate(): void {
  const version = state.updateInfo?.latestVersion
  if (!version) return
  state.dismissedVersion = version
  try { localStorage.setItem(laterKey, version) } catch { /* session only */ }
  drawUpdateUi()
  menuOpener('update-menu', 'rail-update-btn')?.focus({ preventScroll: true })
}

function updateBusy(): boolean {
  return channelSaving || state.editingProfile || isBusyProcess() ||
    state.runtimeBusy || state.modsBusy || !!state.setupBusy || state.updateInstalling
}

function releaseSummary(info: UpdateInfo): string {
  const lines = info.notes.split(/\r?\n/).map(line => line.trim())
  const first = lines.find(line => line && !line.startsWith('#') && !line.startsWith('<!--'))
  return continuedNotes(first ?? info.releaseName).replace(/^[-*+]\s+/, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*\x60]/g, '')
}

function updateMenu(): string {
  return `<button type="button" class="rail-update-btn" id="rail-update-btn" popovertarget="update-menu"
      aria-label="${tx('VODKA version')}"></button>
    <div class="action-menu" popover id="update-menu" role="group" aria-label="${tx('VODKA update')}">
      <p>${tx('Installed v{0}', state.boot.appVersion)}</p>
      ${state.boot.platform?.updateMode === 'manual' ? `
      ${state.boot.platform.archive.endsWith('.tar.gz') ? `<p>${tx('Download {0} and extract it into a new folder.', state.boot.platform.archive)}</p>` : ''}
      <button type="button" data-action="open-link" data-link="releases">${icons.download}${tx('Open releases')}</button>` : `
      <div class="segmented" role="radiogroup" aria-label="${tx('Updates')}" style="display:flex">
        <button type="button" class="seg-btn" role="radio" id="channel-stable" aria-checked="false" disabled
          style="flex:1;justify-content:center"><span aria-hidden="true" hidden>✓</span>${esc(releaseLabel('stable'))}</button>
        <button type="button" class="seg-btn" role="radio" id="channel-beta" aria-checked="false" disabled
          style="flex:1;justify-content:center"><span aria-hidden="true" hidden>✓</span>${tx('Beta')}</button>
      </div>
      <button type="button" data-action="review-update" id="menu-update" hidden></button>
      <button type="button" data-action="check-update" id="menu-check">${icons.refresh}${tx('Check for updates')}</button>
      <button type="button" data-action="previous-versions" id="menu-versions">${icons.revert}${tx('Other versions')}</button>
      <p role="status" id="update-result" hidden></p>`}
    </div>`
}

let opener: HTMLElement | null = null

/** Menus open at the button that was used: the bar and Play both have one. */
export function noteMenuOpener(target: Element): void {
  opener = target.closest<HTMLElement>('[popovertarget]') ?? opener
}

export function menuOpener(menu: string, usual: string): HTMLElement | null {
  return opener?.isConnected && opener.getAttribute('popovertarget') === menu ? opener : el(usual)
}

/** Next to its button, above or below, wherever there is room. */
export function placeMenu(menu: HTMLElement | null, trigger: HTMLElement | null, end = false): void {
  if (!menu?.matches(':popover-open') || !trigger) return
  const anchor = trigger.getBoundingClientRect()
  const { width, height } = menu.getBoundingClientRect()
  const margin = 12
  const gap = 6
  const left = (document.documentElement.dir === 'rtl') !== end ? anchor.right - width : anchor.left
  const above = anchor.top - height - gap
  const below = anchor.bottom + gap
  const top = anchor.top > window.innerHeight - anchor.bottom ? above : below
  menu.style.left = Math.max(margin, Math.min(left, window.innerWidth - width - margin)) + 'px'
  menu.style.top = Math.max(margin, Math.min(top, window.innerHeight - height - margin)) + 'px'
}

export function positionUpdateMenu(): void {
  placeMenu(el('update-menu'), menuOpener('update-menu', 'rail-update-btn'))
}

function drawUpdateUi(): void {
  const close = document.querySelector<HTMLButtonElement>('[data-action="win-close"]')
  if (close) close.disabled = updateLocksClose()
  const info = state.updateInfo
  const available = state.boot.platform?.updateMode !== 'manual' && info?.updateAvailable ? info : null
  const version = state.boot.appVersion
  for (const id of ['rail-update-btn', 'home-version']) {
    const rail = el<HTMLButtonElement>(id)
    if (!rail) continue
    rail.disabled = state.updateInstalling
    rail.classList.toggle('has-update', !!available && !state.updateInstalling)
    const label = state.updateInstalling ? t('Updating…') : state.updateChecking ? t('Checking…')
      : available ? t('Update v{0}', available.latestVersion) : state.boot.platform?.updateMode === 'manual' ? t('Updates') : t('Check for updates')
    rail.innerHTML = `<bdi dir="ltr" class="rail-update-ver">v${esc(version)}</bdi><span class="rail-update-label">${esc(label)}</span>`
    rail.title = `Vodka Continued v${version} · ${label}`
    rail.setAttribute('aria-label', rail.title)
  }
  for (const channel of ['stable', 'beta'] as const) {
    const button = el<HTMLButtonElement>('channel-' + channel)
    if (!button) continue
    const selected = channel === updateChannel
    button.setAttribute('aria-checked', String(selected))
    button.querySelector('span')!.hidden = !selected
    // The action menu's hover and keyboard focus rules replace the segment fill.
    button.style.backgroundColor = selected ? 'var(--accent)' : ''
    button.style.color = selected ? 'var(--accent-fg)' : ''
    button.tabIndex = selected ? 0 : -1
    button.disabled = !updateChannel || (!channelSaving && updateBusy())
    button.setAttribute('aria-disabled', String(channelSaving || button.disabled))
    button.onclick = event => {
      // Keep the popover and keyboard focus while the channel check runs.
      event.stopPropagation()
      void changeUpdateChannel(channel)
    }
  }
  const review = el<HTMLButtonElement>('menu-update')
  if (review) {
    review.hidden = !available
    review.disabled = updateBusy() || state.updateChecking
    if (available) review.innerHTML = icons.download + tx('Update v{0}', available.latestVersion) + releaseBadge(available)
  }
  const check = el<HTMLButtonElement>('menu-check')
  if (check) check.setAttribute('aria-disabled', String(channelSaving || state.updateChecking || state.updateInstalling))
  const versions = el<HTMLButtonElement>('menu-versions')
  if (versions) versions.disabled = updateBusy()
  const progress = el('update-progress')
  if (progress) {
    progress.hidden = !state.updateInstalling
    if (state.updateInstalling) drawInstallProgress(progress)
  }
  const banner = el('update-banner')
  if (!banner) return
  banner.hidden = !available || !state.ready || !!state.process?.active || state.updateInstalling ||
    available.latestVersion === state.dismissedVersion
  if (!available || banner.hidden) return
  const key = channelRevision + ':' + available.latestVersion
  if (banner.dataset.version !== key) {
    banner.dataset.version = key
    banner.innerHTML = `
      <div class="update-banner-head">
        ${icons.download}
        <div class="update-banner-copy">
          <strong>${tx('Vodka Continued {0} is available', available.latestVersion)} ${releaseBadge(available)}</strong>
          <small>${esc(releaseSummary(available))}</small>
        </div>
        <div class="update-banner-actions">
          <button type="button" class="btn sm ghost" data-action="dismiss-update">${tx('Later')}</button>
          <button type="button" class="btn sm primary" data-action="review-update">${tx('Update')}</button>
        </div>
      </div>`
  }
  banner.querySelector<HTMLButtonElement>('[data-action="review-update"]')!.disabled = updateBusy() || state.updateChecking
}

function drawInstallProgress(banner: HTMLElement): void {
  const p = state.updateProgress
  const msg = p?.message ? backendText(p.message) : t('Preparing update…')
  const hasTotal = p?.total != null && p.total > 0
  const pct = hasTotal ? Math.min(100, Math.round((p!.bytes / p!.total!) * 100)) : null
  const detail =
    p?.stage === 'downloading' && hasTotal
      ? `${t('{0} / {1}', formatBytes(p.bytes), formatBytes(p.total!))} (${pct}%)`
      : p?.stage === 'downloading' && p.bytes > 0
        ? formatBytes(p.bytes)
        : ''
  banner.innerHTML = `
    <div class="update-banner-head">
      <div class="update-banner-copy">
        <strong>${esc(msg)}</strong>
        ${detail ? `<small>${esc(detail)}</small>` : ''}
      </div>
    </div>
    <div class="update-banner-track${pct == null ? ' indeterminate' : ''}">
      <div class="update-banner-fill" style="width:${pct ?? 35}%"></div>
    </div>`
}

function showCheckResult(text: string, error = false, pending = false): void {
  const result = el('update-result')
  if (!result) return
  result.hidden = false
  result.classList.toggle('error', error)
  result.textContent = text
  if (!pending && !el('update-menu')?.matches(':popover-open')) setNotice(text, error)
}

async function changeUpdateChannel(channel: UpdateChannel): Promise<void> {
  if (state.boot.platform?.updateMode === 'manual' || !updateChannel || updateBusy() || channel === updateChannel) return
  if (document.querySelector('dialog.version-picker')) return
  // Retire the old request before saving. Even its finally block may finish
  // after the next channel's check has started.
  channelRevision++
  channelSaving = true
  state.updateChecking = false
  state.updateInfo = undefined
  showCheckResult(t('Saving…'), false, true)
  drawUpdateUi()
  try {
    const saved = await invoke<UpdateChannel>('set_update_channel', { channel })
    if (saved !== channel) throw new Error()
    updateChannel = saved
    state.dismissedVersion = ''
    try { localStorage.removeItem(laterKey) } catch { /* session only */ }
  } catch {
    // The write might have reached disk. Require a fresh read before any install.
    updateChannel = undefined
    showCheckResult(t('Save failed'), true)
    return
  } finally {
    channelSaving = false
    drawUpdateUi()
  }
  await checkForUpdates(true)
}

async function checkForUpdates(manual: boolean): Promise<void> {
  if (state.boot?.platform?.updateMode === 'manual') return
  if (channelSaving || state.updateChecking || state.updateInstalling || (!manual && state.updateInfo)) return
  const revision = channelRevision
  state.updateChecking = true
  if (manual) showCheckResult(t('Checking…'), false, true)
  drawUpdateUi()
  try {
    if (!updateChannel) {
      await readUpdateChannel()
      if (revision !== channelRevision) return
    }
    const info = await invoke<ChannelRelease>('check_update')
    if (revision !== channelRevision) return
    if (!matchesChannel(info)) {
      state.updateInfo = undefined
      updateChannel = undefined
      if (manual) showCheckResult(t('Unavailable'), true)
      return
    }
    state.updateInfo = info
    if (!channelRevision && !state.dismissedVersion) {
      try { state.dismissedVersion = localStorage.getItem(laterKey) ?? '' } catch { /* session only */ }
    }
    if (manual) {
      if (info.updateAvailable) showCheckResult(t('Vodka Continued {0} is available', info.latestVersion))
      else if (info.channel === 'stable' && info.currentVersion?.includes('-') && info.currentVersion !== info.latestVersion) {
        showCheckResult(t('Other versions') + ' > ' + releaseLabel('stable') + ' v' + info.latestVersion)
      } else showCheckResult(t("You're up to date"))
    }
  } catch (error) {
    if (manual && revision === channelRevision) showCheckResult(updateChannel ? backendText(String(error)) : t('Unavailable'), true)
  } finally {
    if (revision === channelRevision) {
      state.updateChecking = false
      drawUpdateUi()
    }
  }
}

function guardRepeat(event: KeyboardEvent): void {
  if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault()
}

function showUpdate(): void {
  if (state.boot?.platform?.updateMode === 'manual') return
  const info = state.updateInfo
  if (!updateChannel || !info?.updateAvailable || state.updateChecking || updateBusy() || document.querySelector('dialog.version-picker')) return
  const dialog = document.createElement('dialog')
  dialog.className = 'version-picker'
  dialog.setAttribute('aria-labelledby', 'version-title')
  const size = info.assetSize ? ` · ${formatBytes(info.assetSize)}` : ''
  dialog.innerHTML = `
    <h2 id="version-title">${tx('Vodka Continued {0} is available', info.latestVersion)}${esc(size)} ${releaseBadge(info)}</h2>
    <p>${tx('Installed v{0}', info.currentVersion)} · ${activeChannelLabel()}</p>
    <p>${tx('VODKA will verify the download against the SHA-256 checksum from {0}.', info.source ?? 'git.gtahub.st')}</p>
    <div class="release-notes" tabindex="0" dir="auto">${esc(continuedNotes(info.notes.trim() || info.releaseName))}</div>
    <p>${tx('Your settings, saves and shader cache are kept.')}</p>
    <div class="version-actions">
      <button class="btn" type="button" autofocus>${tx('Cancel')}</button>
      <button class="btn primary" type="button">${tx('Update & Restart')}</button>
    </div>`
  const [cancel, next] = dialog.querySelectorAll('button')
  dialog.onkeydown = guardRepeat
  dialog.onclose = () => dialog.remove()
  cancel.onclick = () => dialog.close()
  next.onclick = event => {
    if (!dialog.open || event.detail > 1 || info !== state.updateInfo || state.updateChecking) return
    dialog.close()
    void installUpdate()
  }
  document.querySelector('#app')!.append(dialog)
  dialog.showModal()
}

// Lock the editable regions, keeping the progress banner and window buttons
// available. A picker opened before the lock may return even after a failed
// update. Its result belongs to the previous revision and must be discarded.
function setUpdateEditingLocked(locked: boolean): void {
  state.updateInstalling = locked
  if (locked) {
    state.updateRevision++
    state.cacheEdit = undefined
    const cache = el<HTMLInputElement>('path-cacheDir')
    if (cache) cache.value = cache.title = state.config.paths.cacheDir
    state.capturingBind = null
  }
  for (const region of document.querySelectorAll<HTMLElement>('.rail, .page-head, .page > .pane, .home, .actionbar, #palette-drawer')) {
    region.inert = locked
  }
}

function updateLocksClose(): boolean {
  return state.updateInstalling && (state.updateProgress?.stage === 'installing' || state.updateProgress?.stage === 'restarting')
}

// Fetch only on request. Keep the selected tag local to this dialog, separate
// from the latest-version banner and any in-flight startup update check.
async function showPreviousVersions(): Promise<void> {
  if (state.boot?.platform?.updateMode === 'manual') return
  if (updateBusy() || document.querySelector('dialog.version-picker')) return
  if (!updateChannel) {
    try {
      await readUpdateChannel()
    } catch {
      setNotice(t('Unavailable'), true)
      return
    }
    if (updateBusy() || document.querySelector('dialog.version-picker')) return
  }
  const revision = channelRevision
  const beta = updateChannel === 'beta'
  const dialog = document.createElement('dialog')
  dialog.className = 'version-picker'
  dialog.setAttribute('aria-labelledby', 'version-title')
  dialog.innerHTML = `
    <h2 id="version-title">${beta ? tx('Other versions') : tx('Previous versions')}</h2>
    <p>${activeChannelLabel()}</p>
    <p role="status">${tx('Loading versions…')}</p>
    <div class="select-wrap" hidden>
      <select class="select-native" aria-label="${tx('Choose a version')}"></select>
      <span class="select-chevron">${icons.chevron}</span>
    </div>
    <div class="version-actions">
      <button class="btn" type="button" autofocus>${tx('Cancel')}</button>
      <button class="btn primary" type="button" hidden disabled>${beta ? tx('Next') : tx('Roll back')}</button>
    </div>`
  const title = dialog.querySelector('h2')!
  const status = dialog.querySelector('[role="status"]')!
  const picker = dialog.querySelector('select')!
  const [cancel, next] = dialog.querySelectorAll('button')
  dialog.onkeydown = guardRepeat
  cancel.onclick = () => dialog.close()
  dialog.onclose = () => {
    closeDropdown(dialog)
    dialog.remove()
  }
  document.querySelector('#app')!.append(dialog)
  dialog.showModal()
  try {
    const versions = await invoke<ChannelRelease[]>('previous_releases')
    if (!dialog.open || revision !== channelRevision) return
    if (!versions.every(matchesChannel)) {
      updateChannel = undefined
      state.updateInfo = undefined
      drawUpdateUi()
      status.textContent = t('Unavailable')
      return
    }
    if (!versions.length) {
      status.textContent = beta ? t('Not available') : t('No older versions available.')
      return
    }
    status.textContent = t('Choose a version')
    picker.add(new Option(t('Choose a version'), '', true, true))
    for (const release of versions) {
      const { latestVersion, assetSize } = release
      const size = assetSize ? ' · ' + formatBytes(assetSize) : ''
      const option = new Option('v' + latestVersion + ' · ' + releaseLabel(release) + size, latestVersion)
      option.dir = 'ltr'
      picker.add(option)
    }
    picker.parentElement!.hidden = next.hidden = false
    picker.onchange = () => { next.disabled = !picker.value }
    syncDropdowns(picker)
    dropdownTarget(picker)?.focus()
    next.onclick = () => {
      const version = picker.value
      const release = versions.find(v => v.latestVersion === version)
      if (!dialog.open || revision !== channelRevision || !release) return
      title.innerHTML = tx('Install Vodka Continued v{0}?', version) + ' ' + releaseBadge(release)
      status.textContent = release.updateAvailable ? t('Your settings, saves and shader cache are kept.')
        : t('This replaces VODKA and its launcher. Your game and saves stay in place. Older versions may ignore newer settings.')
      closeDropdown(dialog)
      picker.parentElement!.hidden = true
      next.textContent = t('Install and restart')
      cancel.focus()
      next.onclick = event => {
        // A double-click on the first step must not approve the replacement.
        if (!dialog.open || revision !== channelRevision || event.detail > 1) return
        dialog.close()
        void installUpdate('v' + version)
      }
    }
  } catch (error) {
    if (!dialog.open || revision !== channelRevision) return
    status.textContent = backendDownloadText(String(error))
      ?? (beta ? t('Unavailable') + ' · ' + t('Try again') : t('Could not load previous versions. Check your connection and try again.'))
  }
}

async function installUpdate(version?: string): Promise<void> {
  if (state.boot?.platform?.updateMode === 'manual') return
  if (!updateChannel || channelSaving || state.updateInstalling) return
  // Capture the choice before draining writes. The server must still offer
  // this exact build when it repeats the check or looks up the selected tag.
  const approvedVersion = version?.replace(/^v/, '') ?? state.updateInfo?.latestVersion
  if (!approvedVersion) return
  const approval = { channel: updateChannel, version: approvedVersion }
  if (state.editingProfile || state.modsBusy || state.setupBusy) {
    setNotice(t('Wait for the current task to finish before updating.'), true)
    return
  }
  if (isBusyProcess()) {
    setNotice(t('Stop VODKA before installing an update.'), true)
    return
  }
  if (state.runtimeBusy) {
    setNotice(t('Wait for runtime installation to finish before updating.'), true)
    return
  }
  setUpdateEditingLocked(true)
  state.updateProgress = { stage: 'checking', message: 'Starting update…', bytes: 0, total: null }
  views.updateChrome()
  try {
    if (state.runtimeAuto?.active) await state.runtimeAuto.stop()
    await flushPendingWrites()
    await invoke<UpdateInfo>('install_update', { larpExe: state.config.paths.larpExe, version: version ?? null, approval })
  } catch (error) {
    setUpdateEditingLocked(false)
    state.updateProgress = undefined
    setNotice(error, true)
    views.updateChrome()
    state.runtimeAuto?.settled()
  }
}

export { checkForUpdates, dismissUpdate, drawUpdateUi, guardRepeat, showPreviousVersions, showUpdate, updateLocksClose, updateMenu }
