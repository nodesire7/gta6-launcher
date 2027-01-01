import { invoke } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { confirmAction } from './confirm'
import { icons } from './controls'
import { bridge, button, choose, workspace } from './gbt-bridge'
import { activeTrack, displayVersion, trackOrder, type LauncherTrack, type TrackState } from './gbt-model'
import { groups, nativePage } from './gbt-native'
import { continuedNotes } from './i18n'
import { state } from './state'
import { esc } from './ui'

type Offer = { tag: string; title?: string; notes?: string; zhSupported?: boolean }

function row(track: LauncherTrack, data: TrackState): string {
  const { id, installed } = track
  const selected = id === data.track
  const vendor = data.gpuVendor === 'Nvidia' ? 'N 卡' : data.gpuVendor === 'Amd' ? 'A 卡' : ''
  const recommendation = track.recommended ? (vendor ? vendor + '首选' : '推荐')
    : track.secondaryRecommended ? vendor + '次选' : ''
  const delusion = id === 'lowvram' ? data.delusion : undefined
  const managed = !delusion || installed
  const name = managed ? track.name : 'Delusion 2'
  const version = !managed && delusion?.installed ? delusion.version : displayVersion(track)
  const actions = [
    !selected && installed ? button('select', '切换', id, true) : '',
    delusion ? button(delusion.installed ? 'delusion-open' : 'delusion-install',
      !delusion.installed ? '独立安装' : delusion.built ? '打开 Delusion 2' : '打开安装目录', id)
      : installed ? button('check', '检查更新', id) : button('install', '安装', id),
    button('relocate', '定位', id),
  ]
  const note = delusion ? (delusion.built ? 'Delusion 2 使用独立启动器和存档。'
    : delusion.installed ? '请打开安装目录，手动运行 Setup.cmd 编译引擎。'
    : 'Delusion 2 独立安装，保留原有 DelusionFix。') : ''
  return `<article class="gbt-row" data-track-id="${esc(id)}"${selected ? ' aria-current="true"' : ''}>
    <div>
      <h3>${esc(name)} <span>${esc(version)}</span>
        ${selected ? '<strong class="gbt-current">当前线路</strong>' : ''}
        ${recommendation ? '<strong class="gbt-recommendation">' + recommendation + '</strong>' : ''}</h3>
      <p class="gbt-location" title="${esc(note || track.root)}">${note || esc(track.root || '')}</p>
      <button type="button" class="gbt-source" data-gbt="source" data-track="${esc(id)}"
        title="${esc(track.repo)}">${esc(id === 'amd' ? 'GTA HUB · AMD 只读归档' : track.repo || '上游发行页')} ${icons.external}</button>
    </div><div class="gbt-inline">${actions.join('')}</div>
  </article>`
}

export function renderTracks(): string {
  const data = state.boot.tracks!
  const standalone = data.nativeRoutes?.length ? nativePage(data) : ''
  if (standalone) return standalone
  const track = activeTrack(data)!
  const zh = track.installed && ['vodka', 'vodka-continued'].includes(track.id)
  const save = state.config.paths.dataDir || data.save
  const game = state.config.paths.gameDir || data.game
  return `<div class="gbt-section">
    <div class="page-head">
      <div><h1>${esc(track.name)}</h1>
        <p>已安装 ${data.tracks.filter(item => item.installed).length} / ${data.tracks.length} 条线路。切换时会保留各自的设置。</p></div>
      <div class="gbt-inline">${button('refresh', '重新扫描')}${button('network', '线路统一代理', '', true)}</div>
    </div>
    ${data.nativeRoutes?.length ? groups(data) : ''}
    <div class="page-cols">
      <div class="page-main">${trackOrder(data).map(item => row(item, data)).join('')}</div>
      <aside class="side-card gbt-sidebar">
        <h2>目录</h2>
        <p>游戏目录</p><div dir="auto">${esc(game || '未选择')}</div>
        ${button('set-game', '选择游戏目录')}
        <p>共用存档</p><div dir="auto">${esc(save || '未选择')}</div>
        ${button('set-save', '选择存档目录')}
        ${zh ? `<h2>游戏内中文</h2>
          <p id="gbt-zh" role="status">正在检查本地中文包，未翻译的新内容保留英文。</p>
          ${button('zh-repair', '修复中文', track.id)}` : ''}
        ${track.id === 'vodka' && track.installed ? button('history', '选择较早版本', track.id) : ''}
        <h2>中文启动器</h2>
        <button class="btn sm" data-gbt-self-update>v2.37.1 · 检查更新</button>
        ${button('about', '关于与网盘二维码')}
      </aside>
    </div>
  </div>`
}

// This task never marks the launcher busy. Play can always use the last
// verified local translation or the official engine while the download runs.
let repair: { track: string; message: string } | undefined
let failure: { track: string; message: string } | undefined
const retryMinutes = [1, 5, 15, 30]
let retryTimer: number | undefined
let retryOnFailure = false

function cancelTranslationRetry(): void {
  if (retryTimer !== undefined) window.clearTimeout(retryTimer)
  retryTimer = undefined
  failure = undefined
}

function stillSelected(track: LauncherTrack): boolean {
  const current = activeTrack(state.boot.tracks)
  return current?.id === track.id && current.installed && current.root === track.root && current.version === track.version
}

// A new proxy can restore access immediately. Keep an in-flight download on
// its original connection and only repeat it if that attempt fails.
export function retryTranslation(): void {
  if (repair) {
    retryOnFailure = true
    return
  }
  const track = activeTrack(state.boot.tracks)
  if (track && failure?.track === track.id) void prepareTranslation(track)
}

function showTranslation(id: string, text: string, error = false): void {
  if (activeTrack(state.boot.tracks)?.id !== id) return
  const host = document.getElementById('gbt-zh')
  if (!host) return
  host.textContent = text
  host.classList.toggle('gbt-error', error)
}

export function translationProgress(message: string): void {
  if (!repair) return
  repair.message = '后台修复中文包 · ' + message + '。现在也可用原版启动。'
  showTranslation(repair.track, repair.message)
}

export async function checkTranslation(): Promise<void> {
  const track = activeTrack(state.boot.tracks)
  if (!track || !document.getElementById('gbt-zh')) return
  if (repair?.track === track.id) return showTranslation(track.id, repair.message)
  try {
    const result = await bridge<{ ready: boolean; message: string }>(track.id + '-zh-status')
    if (repair || !stillSelected(track)) return
    if (result.ready) cancelTranslationRetry()
    const hint = !result.ready && failure?.track === track.id ? failure.message : result.message
    showTranslation(track.id, hint, !result.ready)
  } catch (error) {
    showTranslation(track.id, String(error), true)
  }
}

export async function prepareTranslation(track: LauncherTrack, manual = false, attempt = 0): Promise<void> {
  if (repair || !stillSelected(track) || !['vodka', 'vodka-continued'].includes(track.id)) return
  cancelTranslationRetry()
  const task = { track: track.id, message: '正在后台检查中文包，可随时启动游戏。' }
  repair = task
  retryOnFailure = false
  showTranslation(track.id, task.message)
  try {
    if (!manual) {
      const status = await bridge<{ready: boolean; message: string}>(track.id + '-zh-status')
      if (!stillSelected(track)) return
      if (status.ready) return showTranslation(track.id, status.message)
    }
    const message = await invoke<string>('gbt_prepare_zh', { track: track.id })
    if (stillSelected(track)) showTranslation(track.id, message)
  } catch (error) {
    if (!stillSelected(track)) return
    const reason = String(error).replace(/^\[VODKA(?:_CONTINUED)?_ZH_PENDING\]\s*/, '')
    const index = Math.min(attempt, retryMinutes.length - 1)
    const minutes = retryOnFailure ? 0 : retryMinutes[index]
    const hint = minutes ? minutes + ' 分钟后自动重试，可先启动原版。' : '正在使用新代理重试。'
    failure = { track: track.id, message: reason + ' ' + hint }
    showTranslation(track.id, failure.message, true)
    // Only one timer per launcher. The selected version may change while
    // its CI build is pending, so never retry against an old installation.
    retryTimer = window.setTimeout(() => {
      retryTimer = undefined
      if (stillSelected(track)) void prepareTranslation(track, false, minutes ? index + 1 : 0)
    }, minutes * 60_000)
  } finally {
    repair = undefined
    retryOnFailure = false
    const current = activeTrack(state.boot.tracks)
    if (current?.id === track.id && !stillSelected(track)) void prepareTranslation(current)
  }
}

export async function chooseDirectory(action: string, track: LauncherTrack): Promise<boolean> {
  const game = action === 'set-game', save = action === 'set-save'
  const title = game ? '选择游戏目录' : save ? '选择共用存档目录' : `选择 ${track.name} 的运行时目录`
  const current = game ? state.config.paths.gameDir : save ? state.config.paths.dataDir : track.root
  const path = await open({ title, directory: true, multiple: false, defaultPath: current || undefined })
  if (typeof path !== 'string') return false
  if (save) {
    const checked = await bridge<{path: string}>('check-save', path)
    if (!await confirmAction(title, `<p>切换共用存档路径不会移动已有存档。</p><p>${esc(checked.path)}</p>`, '使用此目录')) return false
  }
  if (game || save) await bridge(action, path)
  else await workspace(track.id, 'relocate', path)
  return true
}

export async function installTrack(track: LauncherTrack): Promise<string | undefined> {
  const offer = await workspace<Offer | ''>(track.id, 'offer', 'manual')
  if (!offer) {
    if (!track.installed) throw new Error('没有找到适用的版本，请检查网络和更新来源。')
    await choose(track.name, `${displayVersion(track)} 已是最新可用版本。`, [])
    return
  }
  if (offer.zhSupported === false) {
    await choose(track.name, `${offer.tag} 暂无配套中文包。已保留当前安装，待中文适配后再更新。`, [])
    return
  }
  const verb = track.installed ? '更新' : '安装'
  const migration = track.id === 'victory' && /^v?3\.4\./i.test(offer.tag)
    ? '适用于 AMD RX 6000 及更新显卡。首次运行可能需要约 12 GB 可用空间和 25 分钟准备时间。新版使用独立存档与缓存，请检查迁移结果和键位。'
    : ''
  const notes = track.id === 'vodka-continued' && offer.notes ? continuedNotes(offer.notes) : offer.notes
  const details = [migration, offer.title, notes].filter(Boolean).join('\n\n').slice(0, 5500)
  if (!await confirmAction(`${verb} ${track.name}`,
    `<p>${esc(displayVersion(track))} → ${esc(offer.tag)}</p><p class="gbt-detail">${esc(details)}</p>`, verb)) return
  // Always take the language-preserving route. Do not silently switch to the upstream English binary.
  return track.id === 'vodka' ? workspace(track.id, 'install-vodka', offer.tag) : bridge('install', track.id)
}

export async function rollback(track: LauncherTrack): Promise<string | undefined> {
  const previous = await workspace<Offer[]>(track.id, 'vodka-history')
  const selected = await choose('选择 VODKA 版本', previous.length ? '将同时恢复匹配的中文包。' : '没有可用的旧版。',
    previous.map(item => [item.tag, item.tag]))
  if (selected && await confirmAction('恢复较早版本', `<p>${esc(track.version)} → ${esc(selected)}</p>`, '恢复')) {
    return workspace(track.id, 'vodka-rollback', selected)
  }
}
