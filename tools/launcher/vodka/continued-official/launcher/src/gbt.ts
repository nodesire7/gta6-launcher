import { listen } from '@tauri-apps/api/event'
import { invoke } from '@tauri-apps/api/core'
import qr from '../../../../../../zh-cn/assets/gbtgame-qr.png'
import { confirmAction } from './confirm'
import { icons } from './controls'
import { setNotice } from './feedback'
import { flushPendingWrites } from './flush'
import { bridge, workspace } from './gbt-bridge'
import { extensionsPage, manageExtension, refreshExtensions } from './gbt-extensions'
import { activeTrack, displayVersion, type TrackState } from './gbt-model'
import { nativeOperation, switchGroup } from './gbt-native'
import { openNetwork } from './gbt-network'
import { resetUpdateCheck, setupSelfUpdate } from './gbt-self-update'
import { trackSettingsPage } from './gbt-settings'
import { checkTranslation, chooseDirectory, installTrack, prepareTranslation, renderTracks, retryTranslation, rollback, translationProgress } from './gbt-tracks'
import { isBusyProcess } from './render'
import { LAUNCHER_LANGUAGES, t } from './i18n'
import { renderUiScaleControl } from './scale'
import { renderLauncherRows } from './pages/settings-launcher-rows'
import { state } from './state'
import type { Tab } from './types'
import { esc } from './ui'
import { views, type Page } from './views'

type Entry = { label: string; icon: string; page: Page }
const tracksPage: Page = {
  render: renderTracks,
  mounted() { void checkTranslation() },
}

// Preserve the Continued tabs. Other tracks use their own launch and settings paths.
export function registerTracks(pages: Record<string, Entry>, primary: Tab[]): void {
  if (!state.boot.tracks || primary.includes('Tracks')) return
  pages.Tracks = { label: 'Tracks', icon: icons.runtimes, page: tracksPage }
  pages.Extensions = { label: 'Extensions', icon: icons.mods, page: extensionsPage }
  primary.splice(primary.indexOf('Settings'), 0, 'Tracks')
  primary.splice(primary.indexOf('System'), 0, 'Extensions')
  if (state.foreignTrack) {
    const multiplayer = primary.indexOf('Multiplayer')
    if (multiplayer >= 0) primary.splice(multiplayer, 1)
    pages.Settings = { ...pages.Settings, page: trackSettingsPage(launcherOptions) }
  }
}

function launcherOptions(): string {
  const languages = LAUNCHER_LANGUAGES.map(([id, label]) =>
    `<option value="${id}"${state.config.language === id ? ' selected' : ''}>${esc(id === 'auto' ? t(label) : label)}</option>`)
  return `<details class="gbt-launcher-options">
    <summary>启动器偏好设置</summary>
    <label class="gbt-row"><strong>启动器语言</strong>
      <select class="gbt-control" data-launcher-language="1">${languages.join('')}</select>
    </label>
    <div class="gbt-row"><strong>界面大小</strong>${renderUiScaleControl()}</div>
    <div class="gbt-row"><strong>配色</strong><button type="button" class="btn sm" data-action="open-palette">调整配色</button></div>
    <div class="flat-rows">${renderLauncherRows()}</div>
  </details>
  <label class="gbt-row"><strong>主机型号</strong>
    <select data-option="console" class="gbt-control">
      <option value="series-s"${state.config.launch.console === 'series-s' ? ' selected' : ''}>Series S</option>
      <option value="series-x"${state.config.launch.console === 'series-x' ? ' selected' : ''}>Series X</option>
    </select>
  </label>`
}

export function trackLink(): string {
  const track = activeTrack(state.boot.tracks)
  return track ? `<button class="gbt-active" data-tab="Tracks" title="切换启动线路">
    ${esc(track.name)} · ${esc(displayVersion(track))} ${icons.chevron}</button>` : ''
}

export function trackPanel(id: 'Tracks' | 'Extensions', title: string): string {
  return state.boot.tracks ? `<section class="page" id="page-${id}" data-page="${id}" role="tabpanel" aria-labelledby="tab-${id}">
    <div class="page-title" aria-hidden="true">${title}</div>
    <div class="pane" id="pane-${id}"></div>
  </section>` : ''
}

export function aboutButton(): string {
  return state.boot.tracks ? `<button type="button" class="hub-link" data-gbt="about"
    aria-label="GBTGame 关于与网盘二维码" title="汉化与整合 · A-FEI- · 网盘二维码"><span>GBTGame</span>${icons.info}</button>` : ''
}

function showAbout(): void {
  if (document.getElementById('gbt-about')) return
  const dialog = document.createElement('dialog')
  dialog.className = 'save-confirm gbt-dialog'
  dialog.id = 'gbt-about'
  dialog.setAttribute('aria-label', '关于中文启动器')
  dialog.innerHTML = `<h2>GTA6 中文启动器 v2.37.1</h2>
    <p>汉化与整合 · A-FEI-</p>
    <img src="${qr}" alt="GBTGame 资源网盘二维码">
    <button class="btn sm" data-link="gbtgame">pan.gbtgame.me ${icons.external}</button>
    <p>Vodka Continued · skuza 与社区贡献者<br>WorldSmith · worldsmithh<br>GPL-3.0</p>
    <p role="alert"></p>
    <div class="version-actions">
      <button class="btn sm" data-gbt-self-update>检查更新</button>
      <button class="btn sm primary" autofocus data-close>关闭</button>
    </div>`
  dialog.querySelector<HTMLButtonElement>('[data-link]')!.onclick = () => {
    void invoke('open_link', { name: 'gbtgame' }).catch(error => {
      dialog.querySelector('[role=alert]')!.textContent = String(error)
    })
  }
  for (const close of dialog.querySelectorAll<HTMLButtonElement>('[data-close],[data-gbt-self-update]')) {
    close.onclick = () => dialog.close()
  }
  dialog.onclose = () => dialog.remove()
  document.body.append(dialog)
  dialog.showModal()
}

function blocked(): boolean {
  return isBusyProcess() || state.editingProfile || state.stopping || state.runtimeBusy || !!state.setupBusy ||
    state.modsBusy || state.updateInstalling || state.gbtBusy
}

let loadingExtensions = false
export function enteringPage(): void {
  if (state.tab !== 'Extensions' || loadingExtensions || blocked()) return
  const track = activeTrack(state.boot.tracks)
  if (!track?.installed || !document.getElementById('gbt-unchecked')) return
  loadingExtensions = true
  document.getElementById('gbt-unchecked')!.removeAttribute('id')
  void refreshExtensions(track).catch(error => setNotice(error, true))
    .finally(() => {
      loadingExtensions = false
      syncTrackChrome()
    })
}

export function syncTrackChrome(): void {
  const track = activeTrack(state.boot.tracks)
  if (!track) return
  const busy = blocked() || loadingExtensions
  for (const section of document.querySelectorAll<HTMLElement>('#pane-Tracks, #pane-Extensions')) {
    for (const button of section.querySelectorAll<HTMLButtonElement>('[data-gbt]:not([data-tool-id])')) {
      if (button.dataset.gbt !== 'about' && button.dataset.gbt !== 'network') button.disabled = busy
    }
  }
  if (state.gbtBusy && !state.process?.active) {
    for (const button of document.querySelectorAll<HTMLButtonElement>('#topbar-launch, #home-launch')) button.disabled = true
  }
  if (!state.foreignTrack) return
  // Leave upstream's own update component mounted. Replace its openers with current-track actions.
  for (const version of document.querySelectorAll<HTMLButtonElement>('#home-version, #rail-update-btn')) {
    version.removeAttribute('popovertarget')
    version.dataset.gbt = 'check'
    version.dataset.track = track.id
    version.textContent = `${track.name} · ${displayVersion(track)}`
    version.title = '检查线路更新'
    version.setAttribute('aria-label', version.title)
    version.disabled = busy || track.id === 'lowvram'
  }
  const game = document.querySelector<HTMLButtonElement>('#fact-game button')
  if (game) {
    game.removeAttribute('data-jump-settings')
    game.dataset.gbt = 'set-game'
  }
  const model = state.config.launch.console === 'series-x' ? 'Series X' : 'Series S'
  const detail = document.getElementById('rail-status-detail')
  if (detail && state.ready && !isBusyProcess()) detail.textContent = track.name + ' · ' + model
  const facts = document.getElementById('home-facts')
  if (facts) {
    const entries = [['当前线路', track.name], ['运行版本', displayVersion(track)], ['主机型号', model]]
    facts.innerHTML = entries.map(([label, value]) => `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join('')
  }
  const hint = document.getElementById('home-hint')
  if (hint) hint.textContent = state.ready ? '切换线路时自动保留当前配置' : '请前往「线路」检查游戏、存档和运行时目录'
}

const restoreKey = 'gbt.after-track-change'
function reload(): void {
  try { sessionStorage.setItem(restoreKey, 'Tracks') } catch { /* Reload even with browser storage disabled. */ }
  window.location.reload()
}

let networkPending = false
async function run(button: HTMLButtonElement): Promise<void> {
  const action = button.dataset.gbt
  const data = state.boot.tracks!
  const current = activeTrack(data)!
  const track = button.dataset.track ? data.tracks.find(item => item.id === button.dataset.track) : current
  if (!action || !track || state.updateInstalling || state.gbtBusy) return
  if (action === 'about') return showAbout()
  if (action === 'network') {
    if (networkPending) return
    networkPending = true
    try {
      if (await openNetwork()) {
        resetUpdateCheck()
        retryTranslation()
        setNotice('已保存线路统一代理。新请求会使用新设置，正在进行的下载不受影响。')
      }
    } finally {
      networkPending = false
    }
    return
  }
  if (action.startsWith('routes-')) {
    switchGroup(action, button.dataset.key ?? '', data)
    return
  }
  if (action === 'zh-repair') {
    void prepareTranslation(track, true)
    return
  }
  if (blocked() || loadingExtensions) {
    setNotice('请等待当前操作完成并关闭游戏后重试。', true)
    return
  }
  state.gbtBusy = true
  const frame = document.getElementById('app-frame')!
  frame.inert = true
  views.updateChrome()
  try {
    if (state.pendingPaths?.size && !(await Promise.all(state.pendingPaths)).every(Boolean)) return
    await flushPendingWrites()
    if (isBusyProcess() || state.updateInstalling) return
    if (action.startsWith('native-')) {
      await nativeOperation(action, data)
      return
    }
    switch (action) {
      case 'refresh': reload(); break
      case 'source': await workspace(track.id, 'track-source'); break
      case 'select':
        // Manual installs own runtimeBusy. Automatic batches are cancellable even while downloading.
        if (state.runtimeAuto?.active) {
          setNotice('正在停止后台组件下载并切换线路…')
          await state.runtimeAuto.stop(true)
        }
        await bridge('select', track.id)
        reload()
        break
      case 'set-game':
      case 'set-save':
      case 'relocate':
        if (await chooseDirectory(action, track)) reload()
        break
      case 'install':
      case 'check':
      case 'history': {
        setNotice(`正在检查 ${track.name} 的版本…`)
        const result = await (action === 'history' ? rollback(track) : installTrack(track))
        if (result !== undefined) reload()
        break
      }
      case 'delusion-install':
        if (await confirmAction('独立安装 Delusion 2', '<p>将安装到独立目录，保留旧版。安装后需手动运行 Setup.cmd 编译。</p>', '下载')) {
          await workspace(track.id, action)
          reload()
        }
        break
      case 'delusion-open':
        await workspace(track.id, action)
        break
      case 'trainer-status': await refreshExtensions(track); break
      case 'tool': {
        const result = await manageExtension(track, button.dataset.toolId!)
        await refreshExtensions(track)
        if (result) {
          setNotice(result)
          await views.refreshMods()
          return
        }
        break
      }
    }
    setNotice()
  } finally {
    state.gbtBusy = false
    frame.inert = state.paletteOpen
    views.updateChrome()
  }
}

export async function setupMultitrack(): Promise<void> {
  const track = activeTrack(state.boot.tracks)
  if (!track) return
  state.foreignTrack = track.id !== 'vodka-continued'
  if (state.foreignTrack) {
    state.runtimeAuto = undefined
    state.firstRunPending = false
    document.documentElement.classList.add('gbt-foreign')
  }
  try {
    if (sessionStorage.getItem(restoreKey) === 'Tracks') state.tab = 'Tracks'
    sessionStorage.removeItem(restoreKey)
  } catch { /* Storage is optional. */ }
  await Promise.all([
    listen<TrackState>('tracks://changed', ({ payload }) => {
      const old = activeTrack(state.boot.tracks)
      const next = activeTrack(payload)
      if (!next) return
      state.boot.tracks = payload
      if (!state.gbtBusy && old?.id !== next.id) reload()
      else if (!state.gbtBusy) {
        views.renderPane('Tracks', 'Extensions')
        if (old?.version !== next.version || old?.root !== next.root || old?.installed !== next.installed) {
          void prepareTranslation(next)
        }
      }
    }),
    listen<string>('tracks://zh-unavailable', ({ payload }) => setNotice(payload, true)),
    listen<string>('tracks://zh-progress', ({ payload }) => translationProgress(payload)),
    listen<string>('track-progress', ({ payload }) => {
      if (state.gbtBusy) setNotice(payload)
    }),
  ])
  document.getElementById('app')!.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-gbt]')
    if (button && !button.disabled) void run(button).catch(error => setNotice(error, true))
  })
  setupSelfUpdate()
  window.setTimeout(() => void prepareTranslation(track), 1200)
}
