import { bindProfiles, connectProfiles, forkDefaultProfile, profileError, profileMenu, runProfileAction, type ProfileOperation } from './profiles'
import { ShaderStats } from './shaderStats'
import netdiskQr from '../../../../../zh-cn/assets/gbtgame-qr.svg?url'
import { esc } from './ui'
import { renderMeritline, renderMods, type MeritStatus, type ModChange, type ModList } from './mods'
import './mods.css'
import './system-pages.css'
import { runtimePlan, vendor, frameGenProvider, launchHook, warnNeuralRendering } from './runtimePlan'
import { updateFrameMetrics } from './frameMetrics'
import { evaluateConfigFit, fitSignature, trimEdits, int8Advice, suggestInt8 } from './budget'
import { installDropdowns, syncDropdowns, dropdownTarget } from './dropdown'
import { bindingKeyId } from './pages/settings/key'
import { createSelector } from './pages/settings/selector'
import { groups, categories, type Group } from './pages/settings/sections'
import { drawArt } from './pages/settings/art'
import { renderFitBar } from './pages/settings/fit'
import { filterRow, searchTerms } from './pages/settings/search'
import './pages/settings/settings.css'
import { localizeWindow } from './localize-view'
import { LobbyView } from './coop-lobby'
import { sharedSave, decide, choosePreviousVodka, openTool, workRequest, trackProgress } from './track-tools'
import launcherNotes from '../release-notes.md?raw'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { open } from '@tauri-apps/plugin-dialog'
import {
  allowsNative,
  aspectRatios,
  displayAspect,
  resolutionAspect,
  resolutionChoices,
  resolutionGroups,
  resolutionForAspect,
  vodka090Fields,
  vodka090LaunchFields,
  hdrSliderFields,
  percentageKeys,
  percentageSlider,
  outputSize,
  renderDimensions,
  advancedEngineFields,
  advancedGroup,
  advancedGroups,
  advancedOverrideFields,
  autoCenterOptions,
  friendlyDescriptions,
  frameRateOptions,
  titleSwitchOff,
  fovSetting,
  fovSlider,
  gameTabLaunchFields,
  dualsenseFields,
  gameTabPathKeys,
  graphicsTabFields,
  icons,
  isBinarySwitchDef,
  keybindGroups,
  unifiedBindGroups,
  launchFields,
  pathFields,
  postfxFields,
  worldFields,
  promptStyleOptions,
  runtimeHighlights,
  segmentedTitleControls,
  settingsTabs,
  sprintModeOptions,
  upscalingTabFields,
  type LaunchFieldMeta,
  type SegmentedOption,
} from './controls'
import { LAUNCHER_LANGUAGES, setLanguage, t } from './i18n'
import {
  applyThemeToDocument,
  buildThemeForPreset,
  contrastInkForHex,
  CORE_TOKEN_KEYS,
  detectActivePreset,
  formatCssTokensSnippet,
  getPreset,
  hasCustomTokenOverrides,
  isValidHex,
  normalizeHex,
  PALETTE_PRESETS,
  resolveEffectiveTokens,
  THEME_TOKENS,
} from './palette'
import type {
  AutoCenterMode,
  Bindings,
  BindingsPayload,
  Bootstrap,
  Config,
  Definition,
  Hardware,
  Language,
  LaunchOptions,
  LiveTelemetry,
  LogFilter,
  LogLine,
  Package,
  PathCheckState,
  Paths,
  PresetId,
  ProcessKind,
  ProcessStatus,
  PromptStyle,
  RuntimeProgress,
  SaveSource,
  SetupCheck,
  SettingsTab,
  SprintMode,
  StoredLogLine,
  Tab,
  UpdateInfo,
  UpdateProgress,
  Values,
} from './types'
import './theme.css'
import './style.css'
import './shell.css'
import './redesign.css'
import './brand-dawn.css'
import './pages/first-run.css'
import './launcher.css'
import './continued.css'
import { scene } from './scene'
import { benchmarkPage, connectBenchmark } from './pages/benchmark'
import { closeDropdown } from './dropdown'

const TABS: { id: Tab; label: string }[] = [
  { id: 'Home', label: 'Play' },
  { id: 'Settings', label: 'Settings' },
  { id: 'Saves', label: 'Saves' },
  { id: 'Mods', label: 'Mods' },
  { id: 'Setup', label: 'System' },
  { id: 'Play', label: 'Tracks' },
  { id: 'Trainers', label: 'Trainers' },
  { id: 'Multiplayer', label: 'Multiplayer' },
]

let editingProfile = false
let benchmarkActive = false
let playAfterShaders = false
function primaryTab(): Tab {
  return tab === 'Console' || tab === 'Runtimes' || tab === 'Benchmark' ? 'Setup' : tab
}

function sectionTabs(): void {
  const sub = el('section-tabs')!
  const system: [Tab, string][] = [['Setup', 'Health'], ['Runtimes', 'Runtimes']]
  if (vodkaAtLeast('v0.9.0')) system.push(['Benchmark', 'Benchmark'])
  system.push(['Console', 'Logs'])
  sub.hidden = primaryTab() !== 'Setup'
  if (sub.hidden) return
  const labels = system.map(([id,label]) => id + t(label)).join('|')
  if (sub.dataset.labels !== labels) {
    sub.dataset.labels = labels
    sub.innerHTML = `<div class="tab-track" role="tablist" aria-label="${tx('System')}"><span class="ul"></span>${system.map(([id, label]) =>
      `<button type="button" role="tab" class="tab" id="system-${id}" data-tab="${id}" data-sub="${label}" aria-controls="pane">${tx(label)}</button>`).join('')}</div>`
  }
  for (const button of sub.querySelectorAll<HTMLButtonElement>('[data-tab]')) {
    button.setAttribute('aria-selected', String(button.dataset.tab === tab))
    button.tabIndex = button.dataset.tab === tab ? 0 : -1
  }
}

const TITLE_CASE: Values = {
  default: 'Auto',
  auto: 'Auto',
  pageup: 'Page Up',
  pagedown: 'Page Down',
  scrolllock: 'Scroll Lock',
  printscreen: 'Print Screen',
  '1x': '1×',
  borderless: 'Borderless',
  windowed: 'Windowed',
  dlss: 'DLSS',
  fsr: 'FSR',
  xess: 'XeSS',
  rcas: 'RCAS',
  cas: 'CAS',
  off: 'Off',
  on: 'On',
  boost: 'Boost',
  hardware: 'Hardware',
  native: 'Native / DLAA (Experimental)',
  quality: 'Quality',
  balanced: 'Balanced',
  performance: 'Perf',
  'ultra quality': 'Ultra Quality (Experimental)',
  'ultra performance': 'Ultra Perf',
  '2x': '2×',
  '3x': '3×',
  '4x': '4×',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  ultra: 'Ultra',
  full: 'Full',
}

const MAX_LOG_LINES = 8000
const app = document.querySelector<HTMLDivElement>('#app')!

/* Application State */
let boot: Bootstrap
let config: Config
let tab: Tab = 'Home'
let hardware: Hardware | undefined
let values: Values = {}
let definitions = new Map<string, Definition>()
let process: ProcessStatus | undefined
let starting = false
let stopping = false
let runtimeBusy = false
let runtimeLoading = false
let runtimeProgress: RuntimeProgress | undefined
let updateInfo: UpdateInfo | undefined
let updateChecking = false
let updateInstalling = false
let updateProgress: UpdateProgress | undefined
let updateDismissed = false
let packages: Package[] = []
let runtimesChecked = false
let runtimeRequest = 0
let settingsRequest = 0
let configQueue: Promise<void> = Promise.resolve()
let settingsQueue: Promise<void> = Promise.resolve()
let pendingSettingWrites: Values = {}
let settingFlushTimer: number | undefined
let savingCount = 0
let saveFlashText = ''
let saveFlashTimer: number | undefined
interface LauncherTrack {
  repo?: string
  id: string
  name: string
  root: string | null
  version: string
  installed: boolean
  recommended: boolean
  officialKeys?: boolean
}
interface TrackState {
  delusion?: { root: string; installed: boolean; built: boolean; version: string }
  tracks: LauncherTrack[]
  installDir: string
  game: string | null
  track: string
  save: string | null
  saveAvailable: boolean
  console: string
}
let trackState: TrackState

const FOREIGN_SETTINGS_TRACKS = ['morebetter', 'nvidia']
const FOREIGN_UPSCALING_KEYS = [
  'upscaler',
  'upscaler_mode',
  'rr_mode',
  'rr_preset',
  'upscaler_sharpening',
  'ray_reconstruction',
  'antilag2',
  'frame_generation',
  'frame_generator',
  'reflex',
  'texture_detail',
  'vram_limit',
  'texture_bias',
  'nvapi_cvv',
]

function usingForeignSettings(): boolean {
  return FOREIGN_SETTINGS_TRACKS.includes(trackState.track)
}

function trackFrameRateOptions(): ReturnType<typeof frameRateOptions> {
  const def = definitions.get('frame_rate')
  if (trackState.track === 'vodka-rdna' && def?.choices.length) {
    return def.choices.map(choice => ({ value: choice, label: choice === 'default' ? 'Auto' : choice }))
  }
  return frameRateOptions(trackState.track === 'vodka' && vodkaAtLeast('v0.8.0'))
}

async function loadSettingsSchema(track: string): Promise<void> {
  try {
    const list = await invoke<Definition[]>('settings_definitions', { track })
    if (track !== trackState.track) return
    definitions = new Map(list.map(def => [def.key, def]))
  } catch (error) {
    if (track !== trackState.track) return
    // A failed query must not expose another track's settings.
    definitions = track === 'vodka' ? new Map(boot.definitions.map(def => [def.key, def])) : new Map()
    setNotice(error, true)
  }
}

function foreignKeys(tab: 'graphics' | 'upscaling' | 'advanced'): string[] {
  const all = [...definitions.values()]
  if (tab === 'upscaling') {
    return all.filter(def => FOREIGN_UPSCALING_KEYS.includes(def.key)).map(def => def.key)
  }
  if (tab === 'advanced') {
    return all.filter(def => def.advanced).map(def => def.key)
  }
  return all
    .filter(def => !def.advanced && !FOREIGN_UPSCALING_KEYS.includes(def.key))
    .map(def => def.key)
}
const lobby = new LobbyView((action, args) => invoke('lobby_action', {
  action, args, track: trackState.track, game: config.paths.gameDir || '',
}))
let trackBusy = false
let ready = false
function trackCall<T>(action: string, arg = ''): Promise<T> {
  return invoke<T>('gbt_action', { action, arg, game: config.paths.gameDir || '' })
}
async function readTracks(): Promise<void> {
  const next = await trackCall<TrackState>('state')
  if (trackState && (next.track !== trackState.track || (next.saveAvailable ? next.save : '') !== config.paths.dataDir)) {
    // Flush slider changes before changing either destination, including external switches.
    await flushSettingWrites()
    ++settingsRequest
    values = {}
    presetUndo = undefined
    beforePro = undefined
    vramTrimUndo = undefined
    globalSearch = ''
    changedOnly = false
  }
  trackState = next
  if (!trackState.tracks.some(track => track.id === trackState.track)) trackState.track = trackState.tracks[0].id
  const previous = config.selectedLaunchTrack
  if (previous && previous !== trackState.track) {
    const byTrack = config.trackLaunches ??= {}
    byTrack[previous] = structuredClone(config.launch)
    config.launch = byTrack[trackState.track] ?? { ...boot.defaultLaunch, console: config.launch.console }
    delete byTrack[trackState.track]
    shaderResult = undefined
    settingsTab = 'graphics'
    globalSearch = ''
    changedOnly = false
  }
  config.selectedLaunchTrack = trackState.track
  const previousBinding = config.paths.bindings
  const previousGame = config.paths.gameDir
  config.paths.gameDir = trackState.game || ''
  // VODKA and Vodka Continued share the same core settings/runtimes contract.
  // Use the selected VODKA-family track; other tracks keep the VODKA core path.
  const vodkaBase = trackState.tracks.find(track => track.id === 'vodka')
  const vodkaSelected = trackState.tracks.find(track => track.id === trackState.track && (track.id === 'vodka' || track.id === 'vodka-continued'))
  const vodka = vodkaSelected ?? vodkaBase
  const oldCore = config.paths.larpExe
  const oldRoot = oldCore.replace(/[\\/][^\\/]+$/, '')
  const implicit = (current: string, name: string) => !current || (oldRoot && current.toLowerCase() === (oldRoot + '\\' + name).toLowerCase())
  if (!vodka?.root) {
    config.paths.larpExe = ''
    config.paths.cacheDir = ''
  } else {
    const valid = async (key: string, path: string) => !path || await invoke<void>('check_path',{key,path}).then(()=>true,()=>false)
    if (config.bindingsManual == null) {
      // Older releases persisted resolved defaults. Keep a distinct, user-selected INI.
      const norm = (path: string) => path.replace(/\//g,'\\').toLowerCase()
      const defaults = [previousGame, config.paths.gameDir, oldRoot, vodka.root]
        .filter(Boolean).map(dir => norm(dir + '\\bindings.ini'))
      config.bindingsManual = !!config.paths.bindings && !defaults.includes(norm(config.paths.bindings))
    }
    if (!config.bindingsManual || !await valid('bindings',config.paths.bindings)) {
      config.paths.bindings = ''
      config.bindingsManual = false
    }
    if (implicit(config.paths.cacheDir,'cache') || !await valid('cacheDir',config.paths.cacheDir)) {
      config.paths.cacheDir = vodka.root + '\\cache'
    }
    if (implicit(config.paths.shaderReplace,'shader-replace') || !await valid('shaderReplace',config.paths.shaderReplace)) config.paths.shaderReplace = ''
    if (!await valid('mfgUnlocker',config.launch.mfgUnlocker)) config.launch.mfgUnlocker = ''
    config.paths.larpExe = vodka.installed ? vodka.root + (vodka.id === 'vodka-continued' ? '\\vodka-continued.exe' : '\\vodka.exe') : ''
  }
  config.paths.dataDir = trackState.saveAvailable ? trackState.save! : ''
  if ((bindingsState || bindingsError) && (previousBinding !== config.paths.bindings || previousGame !== config.paths.gameDir)) {
    bindingsState = undefined
    await refreshBindings()
  }
}
let trackSyncBusy = false
let trackSyncAt = 0
let trackSyncTimer: number | undefined

// Focus and visibility events often arrive together after a manual install.
// Coalesce the burst, but always scan once after the last event.
async function syncTrackState(): Promise<void> {
  window.clearTimeout(trackSyncTimer)
  if (editingProfile || benchmarkActive || modsBusy || runtimeBusy || updateInstalling || starting || stopping) return
  const now = Date.now()
  const wait = 1500 - (now - trackSyncAt)
  if (trackSyncBusy || trackBusy || wait > 0) {
    trackSyncTimer = window.setTimeout(() => void syncTrackState(), Math.max(500, wait))
    return
  }
  trackSyncAt = now
  trackSyncBusy = true
  try {
    const previous = JSON.stringify(trackState)
    const previousTrack = trackState.track
    const previousDataDir = config.paths.dataDir
    await readTracks()
    if (JSON.stringify(trackState) === previous && trackState.track === previousTrack) return
    if (trackState.track !== previousTrack || config.paths.dataDir !== previousDataDir) {
      if (config.paths.dataDir) {
        await invoke<void>('activate_track_settings', { dataDir: config.paths.dataDir, track: trackState.track }).catch(() => undefined)
      }
      await loadSettingsSchema(trackState.track)
      await refreshSettings()
    }
    await saveConfig()
    updateChrome()
    void refreshReady()
    if (tab === 'Play' || tab === 'Setup' || tab === 'Settings') renderPane()
  } catch {
    // A runtime being extracted can vanish for a moment; try again next time.
  } finally {
    trackSyncBusy = false
  }
}

async function chooseSharedSave(): Promise<void> {
  await flushSettingWrites()
  const path = await sharedSave(trackCall,trackState.save)
  if (!path) throw new Error('已取消选择存档目录')
  if (path !== config.paths.dataDir) {
    presetUndo = undefined
    beforePro = undefined
    vramTrimUndo = undefined
  }
  trackState.save = config.paths.dataDir = path
  await invoke<void>('activate_track_settings', { dataDir: path, track: trackState.track }).catch(() => undefined)
  ++saveSourceRequest
  savesExtra = null
  saveSources = null
  if (tab === 'Saves') void refreshSaveSources().then(() => { if (tab === 'Saves') renderPane() })
  trackState.saveAvailable = true
  ++settingsRequest
  values = {}
  await saveConfig()
  await refreshSettings()
  await refreshReady()
  renderPane()
}
type VodkaRelease = { tag: string; title: string; notes?: string }
type TrackOffer = { tag: string; stamp: string; title?: string; notes?: string; installed?: boolean; currentVersion?: string; zhSupported?: boolean }

function releaseDetails(notes?: string, title?: string): string {
  const text = (notes || '').trim() || (title || '').trim() || '发布方暂未提供更新说明。'
  return text.replace(/\r\n/g, '\n').replace(/^#{1,6}\s+/gm, '').replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\[([^\]\n]+)\]\(https?:\/\/[^)\s]+\)/g, '$1')
}
let vodkaRelease: VodkaRelease | undefined
let vodkaQuery: Promise<VodkaRelease> | undefined
let vodkaCheckedAt = 0
let vodkaCheckFailed = false
const VODKA_SKIP_KEY = 'gbt-vodka-declined-update'
let declinedVodka = (() => { try { return localStorage.getItem(VODKA_SKIP_KEY) || '' } catch { return '' } })()
function rememberDeclinedVodka(key: string): void {
  declinedVodka = key
  try { localStorage.setItem(VODKA_SKIP_KEY, key) } catch { /* optional persistence */ }
}
function clearDeclinedVodka(): void {
  declinedVodka = ''
  try { localStorage.removeItem(VODKA_SKIP_KEY) } catch { /* optional persistence */ }
}

function checkVodka(force = false): Promise<VodkaRelease> {
  if (vodkaQuery) return vodkaQuery
  if (!force && vodkaRelease && Date.now() - vodkaCheckedAt < 300000) return Promise.resolve(vodkaRelease)
  vodkaQuery = trackCall<VodkaRelease>('vodka-latest').then(release => {
    vodkaRelease = release
    vodkaCheckedAt = Date.now()
    vodkaCheckFailed = false
    return release
  }).catch(error => {
    vodkaCheckFailed = true
    throw error
  }).finally(() => {
    vodkaQuery = undefined
    showVodkaVersion()
  })
  return vodkaQuery
}

// GitHub's latest endpoint returns stable releases. A pre-release is older than the same final version.
function vodkaUpdateAvailable(current: string, latest: string): boolean {
  const parts = (tag: string) => /^v(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/.exec(tag)
  const local = parts(current), remote = parts(latest)
  if (!remote || current === latest) return false
  if (!local) return true
  for (let i = 1; i <= 3; i++) {
    const delta = Number(remote[i]) - Number(local[i])
    if (delta) return delta > 0
  }
  if (!local[4] || !remote[4]) return !!local[4]
  return remote[4].localeCompare(local[4],'en',{numeric:true}) > 0
}
function selectedVodka(): LauncherTrack | undefined {
  return trackState.tracks.find(t => t.id === 'vodka' && t.id === trackState.track)
}
function versionText(track: LauncherTrack): string {
  const current = track.installed ? track.version || '版本未知' : '未安装'
  const latest = vodkaCheckFailed ? '检查失败，可重试' : vodkaRelease?.tag || '正在查询…'
  return '本地版本：' + current + '　上游版本：' + latest
}
function showVodkaVersion(): void {
  const track = selectedVodka()
  const row = document.getElementById('gbt-vodka-version')
  if (track && row) row.textContent = versionText(track)
}
  let vodkaZhCheck = 0
  async function refreshVodkaZhStatus(): Promise<void> {
    const row = document.getElementById('gbt-vodka-zh')
    const continued = trackState.track === 'vodka-continued' && trackState.tracks.some(t => t.id === 'vodka-continued' && t.installed)
    if (!row || (!selectedVodka()?.installed && !continued)) return
    const check = ++vodkaZhCheck
    try {
      const status = await trackCall<{ready: boolean; message: string}>(continued ? 'vodka-continued-zh-status' : 'vodka-zh-status')
    if (!row.isConnected || check !== vodkaZhCheck) return
    row.dataset.ready = String(status.ready)
    row.textContent = status.message
  } catch {
    if (row.isConnected && check === vodkaZhCheck) row.textContent = '暂时无法检查，请刷新线路。'
  }
}

// Only the backend's explicit missing-pack signal permits a second, original-only request.
// Network, integrity and filesystem errors must never trigger that fallback.
function pendingVodkaZh(error: unknown): string {
    const message = String(error)
    for (const marker of ['[VODKA_CONTINUED_ZH_PENDING]', '[VODKA_ZH_PENDING]']) {
      const start = message.indexOf(marker)
      if (start >= 0) return message.slice(start + marker.length).trim()
    }
    throw error
}

type VodkaInstall = 'zh' | 'original' | undefined
async function installVodka(tag: string, rollback = false): Promise<VodkaInstall> {
  const request = workRequest(trackCall, 'vodka')
  const op = rollback ? 'vodka-rollback' : 'install-vodka'
  const installed = selectedVodka()?.installed
  setNotice('正在安装 VODKA ' + tag + ' 并恢复游戏内中文…')
  try {
    await request(op, { value: tag })
    return 'zh'
  } catch (error) {
    const reason = pendingVodkaZh(error)
    setNotice()
    const keep = await decide('VODKA ' + tag + ' 暂时无法启用游戏内中文',
      reason + '\n\n' + (installed ? '当前安装未更改。' : '') +
      '如果安装英文原版，游戏内菜单将显示英文，已有中文词库会保留。之后可在线路页恢复游戏内中文。',
      installed ? '保留当前版本' : '暂不安装', '仍安装英文原版')
    if (keep !== false) return
    setNotice('正在安装 VODKA ' + tag + ' 英文原版…')
    await request(op + '-original', { value: tag })
    return 'original'
  }
}

  async function repairVodkaZh(play: boolean): Promise<boolean> {
    const continued = trackState.track === 'vodka-continued'
    setNotice(continued ? '正在检查并恢复 Vodka Continued 游戏内中文…' : '正在检查并恢复 VODKA 游戏内中文…')
    try {
      const request = workRequest(trackCall, continued ? trackState.track : 'vodka')
      const result = await request<string>(continued ? 'vodka-continued-zh-repair' : 'vodka-zh-repair')
    setNotice(play ? undefined : result)
    return true
  } catch (error) {
    const reason = pendingVodkaZh(error)
    if (!play) {
      setNotice(reason || '此版本暂时无法恢复游戏内中文。', true)
      return false
    }
    setNotice()
      const cancel = await decide(continued ? '暂时无法启用 Vodka Continued 游戏内中文' : '暂时无法启用 VODKA 游戏内中文',
      reason + '\n\n可以稍后在线路页恢复游戏内中文。仅本次使用英文不会清除已有词库。',
      '取消启动', '本次用英文启动')
    return cancel === false
  } finally {
    if (play) void refreshVodkaZhStatus()
  }
}

async function offerVodka(track: LauncherTrack, release: VodkaRelease, mode: 'manual' | 'play' | 'automatic'): Promise<VodkaInstall> {
  if (track.installed && !vodkaUpdateAvailable(track.version, release.tag)) {
    if (mode === 'manual') setNotice('VODKA 当前已是最新版本' + (track.version ? '（' + track.version + '）' : '') + '，可以开始游戏。')
    return
  }
  const key = [track.root,track.version,release.tag].join('|')
  if (mode !== 'manual' && declinedVodka === key) return
  const info = '本地版本：' + (track.installed ? track.version || '版本未知' : '未安装') + '　上游版本：' + release.tag + '\n安装目录：' + track.root
  const accept = await decide(track.installed ? 'VODKA 有新版本，是否更新？' : '要安装 VODKA 吗？',
    info + '\n\n更新内容\n' + (release.tag === 'v0.7.0'
      ? '新增实验性 Radeon RDNA 2 及更新显卡支持、后台顺序写入存档、第一人称视野和模组管理。着色器可选择快速、均衡或完整准备，升级时请保留缓存。另有键盘扳机、飞行操作、光追阴影与反射修复。'
      : releaseDetails(release.notes, release.title)),
    !track.installed ? '安装' : mode === 'play' ? '是，更新并启动' : mode === 'manual' ? '更新' : '是，立即更新',
    mode === 'play' ? '否，直接启动' : mode === 'manual' ? '跳过' : '否，保留当前版本')
  if (!accept) {
    rememberDeclinedVodka(key)
    return
  }
  const result = await installVodka(release.tag)
  if (!result) {
    rememberDeclinedVodka(key)
    return
  }
  clearDeclinedVodka()
  await readTracks()
  void refreshSetup()
  if (mode === 'play' && tab === 'Play') renderPane()
  setNotice((track.installed ? '已更新至' : '已安装') + ' VODKA ' + release.tag + (result === 'original' ? ' 英文原版' : '，游戏内中文已恢复。'))
  return result
}
async function checkSelectedVodka(): Promise<void> {
  const track = selectedVodka()
  if (!track) return
  let release: VodkaRelease
  try { release = await checkVodka() } catch { return }
  if (!track.installed || selectedVodka()?.root !== track.root || selectedVodka()?.version !== track.version ||
      modsBusy || trackBusy || isBusyProcess() || runtimeBusy || updateInstalling || document.querySelector('dialog[open]')) return
  trackBusy = true
  updateChrome()
  try { await offerVodka(track, release, 'automatic') }
  catch (error) { setNotice(error,true) }
  finally { trackBusy = false; renderPane() }
}
function renderTrackPanel(): string {
  const vodka = selectedVodka()
  const selected = trackState.tracks.find(track => track.id === trackState.track)!
  const delusion = selected.id === 'lowvram' ? trackState.delusion : undefined
  const target = delusion && !selected.installed ? delusion.root : selected.root
  const action = delusion ? (delusion.built ? '打开 Delusion 2' : delusion.installed ? '打开安装目录' : '独立安装 Delusion 2')
    : vodka?.installed ? '检查 VODKA 更新' : selected.installed ? '检查更新' : '安装线路'
  const source = selected.id === 'amd' ? 'GTA HUB · AMD 4.7.4 只读归档' : selected.repo || '上游发行页'
  const note = delusion ? '<p class="setting-desc">' + (selected.installed ? '保留旧版 DelusionFix 和存档。' : '') +
    (delusion.built ? 'Delusion 2 已构建，请通过独立启动器管理其设置和存档。' :
     delusion.installed ? '请打开安装目录，在本机运行 Setup.cmd 编译引擎。完成后刷新线路。' :
     'Delusion 2 需要独立目录和本地编译，使用单独的存档与缓存。') + '</p>' : ''
  const opts = trackState.tracks.map(track =>
    '<option value="' + esc(track.id) + '"' + (track.id === trackState.track ? ' selected' : '') + '>' +
    esc((track.id === 'lowvram' && !track.installed ? 'Delusion' : track.name) + ' · ' + (track.installed ? track.version || '已安装' : track.id === 'lowvram' && trackState.delusion?.installed ? trackState.delusion.version : '未安装') + (track.recommended ? ' · 推荐' : '')) + '</option>').join('')
  return '<section class="quick-card gbt-panel"><div class="section-head"><h2 class="section-title">启动线路</h2><button class="btn sm" data-action="gbt-refresh-tracks" title="重新扫描已安装的线路">刷新线路</button></div>' +
    '<div class="setting-row"><div class="select-wrap"><select class="select-native" id="gbt-track" aria-label="启动线路">' + opts +
    '</select><span class="select-chevron">' + icons.chevron + '</span></div>' +
    '<button class="btn sm" data-action="gbt-install">' + action + '</button></div>' +
    note + '<p class="setting-desc">更新来源　<button class="link-btn" data-action="gbt-source">' + esc(source) + '</button></p>' +
    (vodka ? '<p class="setting-desc" id="gbt-vodka-version">' + esc(versionText(vodka)) + '</p>' : '') +
    '<p class="setting-desc" id="gbt-track-root">线路目录：' + esc(target || '未识别，请重新定位') + '</p>' +
    ((vodka?.installed || (selected.id === 'vodka-continued' && selected.installed)) ? '<div class="setting-row"><div class="setting-info"><div class="setting-label">游戏内中文</div>' +
      '<p class="setting-desc" role="status" id="gbt-vodka-zh">正在检查…</p></div>' +
      '<button type="button" class="btn sm" data-action="gbt-vodka-zh-repair">恢复游戏内中文</button></div>' : '') +
    (delusion && !selected.installed ? '' : '<div class="setting-row"><div class="setting-info"><div class="setting-label">共用存档目录</div><p class="setting-desc">' +
    esc(trackState.save ? trackState.save + (trackState.saveAvailable ? '' : '（不可用）') : '首次启动时选择，所有线路共用。') +
    '</p></div><button class="btn sm" data-action="gbt-save">选择或输入路径</button></div>') +
    '<button class="link-btn" data-action="gbt-tool-proxy">更新代理</button></section>'
}
function toolCard(title: string, items: [string,string][]): string {
  return '<section class="quick-card gbt-section"><div class="section-head"><h2 class="section-title">'+esc(title)+'</h2></div><div class="gbt-tools">'+items.map(([id,label])=>'<button class="btn sm" data-action="gbt-tool-'+id+'">'+esc(label)+'</button>').join('')+'</div></section>'

}
async function trackAction(name: string, id = ''): Promise<void> {
  if (modsBusy || trackBusy || isBusyProcess() || runtimeBusy || updateInstalling) return
  capturingUnified = null
  trackBusy = true
  updateChrome()
  try {
    if (name === 'gbt-save') await chooseSharedSave()
    else if (name === 'gbt-source') {
      await workRequest(trackCall, trackState.track)('track-source')
      return
    }
    else if (name === 'gbt-install' && trackState.track === 'lowvram') {
      const entry = trackState.delusion
      if (!entry?.installed && !await decide('独立安装 Delusion 2.0 RC1',
          '将在启动器旁新建 Delusion 目录，保留原来的 DelusionFix。安装包校验完成后，请在目录内运行 Setup.cmd 编译引擎。需要联网、Git、Rust 和 Visual Studio C++ 生成工具。', '下载并解压', '取消')) return
      const request = workRequest(trackCall, trackState.track)
      setNotice(await request<string>(entry?.installed ? 'delusion-open' : 'delusion-install'))
    }
    else if (name === 'gbt-select') {
      await Promise.all([flushSettingWrites(), configQueue])
      const previous = trackState.track
      if (id !== previous && config.paths.dataDir) {
        await invoke<void>('capture_track_settings', { dataDir: config.paths.dataDir, track: previous })
      }
      await trackCall('select', id)
    }
    else if (name === 'gbt-vodka-zh-repair') {
      if (selectedVodka()?.installed || trackState.track === 'vodka-continued') await repairVodkaZh(false)
      return
    }
    else if (name === 'gbt-previous-versions') {
      const vodka = selectedVodka()
      if (!vodka?.installed) return
      const request = workRequest(trackCall, 'vodka')
      setNotice('正在查询 VODKA 旧版本…')
      const versions = await request<VodkaRelease[]>('vodka-history')
      setNotice()
      const selected = await choosePreviousVodka(versions, vodka.version)
      if (!selected) return
      const result = await installVodka(selected, true)
      if (!result) return
      if (vodkaRelease) rememberDeclinedVodka([vodka.root, selected, vodkaRelease.tag].join('|'))
      void refreshSetup()
      setNotice('已切换至 VODKA ' + selected + (result === 'original' ? ' 英文原版' : '，游戏内中文已恢复。'))
    }
    else if (name === 'gbt-refresh-tracks') {
      setNotice('正在刷新线路…')
    }
    else if (name === 'gbt-install') {
      const vodka = selectedVodka()
      const selected = trackState.tracks.find(track => track.id === trackState.track)
      if (vodka) {
        setNotice('正在检查 VODKA 更新…')
        const release = await checkVodka(true)
        setNotice()
        await offerVodka(vodka, release, 'manual')
      } else {
        const request = workRequest(trackCall, trackState.track)
        setNotice('正在检查更新…')
        let offer: TrackOffer | ''
        try {
          offer = await request<TrackOffer | ''>('offer', { value: 'manual' })
        } catch (error) {
          setNotice(error, true)
          return
        }
        setNotice()
        if (!offer) {
          if (selected?.installed) {
            setNotice((selected.name || '当前线路') + ' 当前已是最新版本' + (selected.version ? '（' + selected.version + '）' : '') + '，可以开始游戏。')
          } else {
            setNotice('没有找到可安装的版本，请检查更新代理后重试。', true)
          }
          return
        }
        const current = offer.currentVersion || selected?.version || (selected?.installed ? '未知' : '未安装')
        const action = selected?.installed ? '更新' : '安装'
        if (offer.zhSupported === false) {
          await decide(
            'More Better 新版本尚未适配中文运行时',
            '当前版本：' + current + '\n上游版本：' + offer.tag +
            '\n\n当前版本和中文运行时已保留，不会更新成英文版。待独立汉化适配新版本后才会继续提供更新。' +
            '\n\n上游更新内容\n' + releaseDetails(offer.notes, offer.title),
            '知道了', '关闭')
          await request('skip', { value: offer.stamp })
          setNotice('More Better ' + offer.tag + ' 的汉化尚未适配，已保留当前中文版本。')
          return
        }
        const accept = await decide(
          (selected?.name || '线路') + (selected?.installed ? ' 有新版本' : ' 可安装新版本'),
          '当前版本：' + current + '\n上游版本：' + offer.tag + '\n\n更新内容\n' + releaseDetails(offer.notes, offer.title),
          action, '跳过')
        if (accept === undefined) return
        if (!accept) {
          await request('skip', { value: offer.stamp })
          setNotice('已跳过 ' + (selected?.name || '线路') + ' ' + offer.tag + ' ' + (selected?.installed ? '更新' : '安装') + '。')
          return
        }
        setNotice('正在' + action + ' ' + (selected?.name || '线路') + ' 至 ' + offer.tag + '…')
        await trackCall<string>('install', trackState.track)
        setNotice((selected?.name || '线路') + ' 已' + (selected?.installed ? '更新' : '安装') + '至 ' + offer.tag + '，可以开始游戏。')
      }
    } else {
      const selected = trackState.tracks.find(t => t.id === trackState.track)!
      await openTool(name.slice('gbt-tool-'.length), trackCall, selected.id, selected.name, selected.root, domKeyToToken, selected.id === 'vodka' ? config.paths.bindings : '', boot.appVersion)
      if (name === 'gbt-tool-input') await refreshBindings()
      if (tab === 'Trainers' || tab === 'Mods') void refreshTrainers()
      if (name === 'gbt-tool-auto-path') {
        config.paths.cacheDir = ''
        config.paths.gameDir = ''
        config.paths.larpExe = ''
      }
    }
    await readTracks()
    if (name === 'gbt-refresh-tracks') {
      setNotice('已刷新线路：' + trackState.tracks.filter(track => track.installed).length + ' 条已安装')
    }
    if (name === 'gbt-select') {
      if (config.paths.dataDir) {
        await invoke<void>('activate_track_settings', { dataDir: config.paths.dataDir, track: trackState.track }).catch(() => undefined)
      }
      await loadSettingsSchema(trackState.track)
      await refreshSettings()
    }
    await saveConfig()
    await refreshReady()
  } catch (error) {
    setNotice(error, true)
  } finally {
    trackBusy = false
    renderPane()
    if (name === 'gbt-select' && config.autoCheckUpstream !== false) void checkSelectedVodka()
    if (tab === 'Mods') { void refreshMods(); void refreshTrainers() }
    if (tab === 'Trainers') void refreshTrainers()
  }
}
let pathStates: Record<keyof Paths, PathCheckState> = {
  gameDir: { state: 'missing', detail: 'Checking…' },
  larpExe: { state: 'missing', detail: 'Checking…' },
  dataDir: { state: 'missing', detail: 'Checking…' },
  cacheDir: { state: 'missing', detail: 'Checking…' },
  modsDir: { state: 'optional', detail: 'Optional' },
  bindings: { state: 'optional', detail: 'Optional' },
  shaderReplace: { state: 'optional', detail: 'Auto' },
}
type NoticeAction = { label: string; action: string; primary?: boolean }
let notice: { text: string; error: boolean; actions?: NoticeAction[] } | undefined
let logLines: StoredLogLine[] = []
type ConsoleFilter = LogFilter | 'launcher' | 'problems'
let logFilter: ConsoleFilter = 'all'
let logSearch = ''
let autoScroll = true
let globalSearch = ''
let changedOnly = false
let vramOpen = false
let settingsTab: SettingsTab = 'graphics'
let paletteOpen = false
let tokensOpen = false
let colorSaveTimer: number | undefined
let copyFeedbackTimer: number | undefined
let bindingsState: Bindings | undefined
let bindingsPath = ''
let bindingsExists = false
let bindingsLoading = false
let bindingsError: string | undefined
let bindingsQueue: Promise<void> = Promise.resolve()
let bindingsRevision = 0
let bindingsFailure: { error: unknown } | undefined
let cacheEdit: { value: string; done: Promise<boolean> } | undefined
let bindingsSaveTimer: number | undefined
let capturingBind: { action: string; index: number | null } | null = null
let capturingUnified: { id: string; index: number | null } | null = null
let lookKeysOpen = false
type UnifiedTrack = { id:string; name:string; installed:boolean; status:string; file:string; message:string; unsupported:string[]; notes:string[] }
type UnifiedRow = { id:string; label:string; value:string; kind?:string }
type UnifiedStatus = { enabled:boolean; profile:string; directory:string; version:string; error:string; tracks:UnifiedTrack[]; rows:UnifiedRow[] }
let unifiedInput: UnifiedStatus | undefined
let unifiedInputLoading = false
let unifiedInputError = ''
let unifiedPendingChanges: Record<string, string> = {}
let unifiedSaveTimer: number | undefined
let unifiedSaveQueue: Promise<void> = Promise.resolve()

let telemetry: LiveTelemetry = { startedAt: null, fps: null, frameMs: null }
let shaderStats = new ShaderStats()
let shaderResult: { interrupted: boolean } | undefined

/* ============================================================================
 * Utilities
 * ============================================================================ */

function el<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null
}

function displayToken(value: string): string {
  return TITLE_CASE[value] ?? value
}

function baseName(path: string): string {
  const clean = path.replace(/[\\/]+$/, '')
  return clean.split(/[\\/]/).pop() || clean
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return (bytes / 1024 ** 3).toFixed(1).replace(/\.0$/, '') + ' GiB'
  if (bytes >= 1024 ** 2) return (bytes / 1024 ** 2).toFixed(1).replace(/\.0$/, '') + ' MiB'
  if (bytes >= 1024) return Math.round(bytes / 1024) + ' KiB'
  return bytes + ' B'
}

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(totalSec / 3600)
  const mins = Math.floor((totalSec % 3600) / 60)
  const secs = totalSec % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return hours > 0 ? `${pad(hours)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`
}

function formatTimestamp(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

function compactGpuName(gpu: string | null | undefined): string {
  if (!gpu) return hardware ? 'No GPU reported' : 'Detecting…'
  return gpu
    .replace(/\bNVIDIA\s+GeForce\s+/i, '')
    .replace(/\bAMD\s+Radeon\s+/i, 'Radeon ')
    .replace(/\bIntel\(R\)\s+/i, 'Intel ')
    .replace(/\(TM\)|\(R\)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function isNvidiaGpu(): boolean {
  return !hardware?.gpu || vendor(hardware) === 'nvidia'
}

// Keep workstation models and suffixes in sync with dlss/nr/runtime.rs.
function neuralRenderingGpu(gpu: string): boolean {
  const name = gpu.replace(/\0+$/, '').replace(/[ \t\n\r\f]+/g, ' ').replace(/^ | $/g, '')
  if (!/^(?:NVIDIA )?RTX /i.test(name)) {
    const match = /(?:^| )GeForce (.*)$/i.exec(name)
    return match !== null && /^RTX [2-5]0[1-9]\d(?:Ti|D)?(?: |$)/i.test(match[1])
  }
  const workstation = name.replace(/^(?:NVIDIA )?RTX /i, '')
  if (/^PRO (?:6000 Blackwell (?:Max-Q )?Workstation|4000 Blackwell SFF) Edition$/i.test(workstation)) return true
  const model = workstation.replace(/ (?:Laptop|Mobile)(?: GPU)?$/i, '')
  return /^(?:A400|A500|A1000(?: 6GB)?|A2000(?: (?:8|12)GB)?|A3000(?: 12GB)?|A4000|A4500|A5000|A5500|A6000)$/i.test(model)
    || /^(?:2000|3000|3500|4000(?: SFF)?|5000|6000) Ada(?: Generation)?$/i.test(model)
    || /^PRO (?:500|1000|2000|3000|4000|4500|5000(?: (?:48|72)GB)?|6000) Blackwell(?: Generation)?$/i.test(model)
}

function isIntelGpu(): boolean {
  return vendor(hardware) === 'intel'
}

function selectedRuntimes() {
  return runtimePlan(packages, hardware, {
    upscaler: settingValue('upscaler'), generator: settingValue('frame_generator'),
    generation: settingValue('frame_generation'), rr: settingValue('ray_reconstruction'),
    int8: config.launch.dlssInt8 !== 'off', unlocker: config.launch.useMfgUnlocker,
    frameWarp: settingValue('frame_warp'), customUnlocker: !!config.launch.mfgUnlocker,
    neuralRendering: settingValue('neural_rendering') === 'on', legacy: !vodkaAtLeast('v0.9.0'),
  })
}

function selectedFrameGenProvider(multiplier = settingValue('frame_generation'), generator = settingValue('frame_generator')) {
  return frameGenProvider(hardware?.arch, config.launch.dlssInt8 !== 'off', multiplier, generator)
}

function smartFrameGeneration() {
  const ready = (id: string) => packages.some(pkg => pkg.id === id && pkg.status === 'Verified')
  const provider = selectedFrameGenProvider('2x', 'dlss')
  const unlock = provider === 'unlocker' && ready('streamline') && (ready('mfg') || !!config.launch.mfgUnlocker)
    && settingValue('neural_rendering') !== 'on'
  const dlss = ready('streamline') && (provider === 'native' || provider === 'int8' || unlock)
  // FSR frame generation and Reflex Frame Warp are mutually exclusive.
  if (!dlss && settingValue('frame_warp') === 'on') return undefined
  return {
    launch: { useMfgUnlocker: unlock },
    settings: { frame_generator: dlss ? 'dlss' : 'fsr', frame_generation: '2x' },
  }
}

function modernRuntimeNotes(): string {
  const warn = warnNeuralRendering(settingValue('neural_rendering') === 'on', selectedFrameGenProvider(),
    settingValue('frame_generation'), config.launch.useMfgUnlocker)
  const issues = selectedRuntimes().pending.filter(pkg => ['streamline', 'mfg', 'dlss-int8'].includes(pkg.id))
  const hint = 'With MFG Unlocker, openNR (DLSS 5) pauses automatically to prevent a known GPU hang. On RTX 40, use native 2×. On RTX 20/30, use DLSS INT8 or FSR Frame Generation.'
  return (warn ? `<p class="experimental-warning">${esc(t(hint))}</p>` : '') +
    (issues.length ? `<div class="quick-runtime"><span>${esc(issues.map(pkg => pkg.title).join(' · '))}</span>
      <button class="btn sm" data-action="install-dlss-fg">${esc(t('Install'))}</button></div>` : '')
}

function frameGenerationOptions(): SegmentedOption[] {
  const gen = settingValue('frame_generator')
  const xessNonIntel = gen === 'xess' && !isIntelGpu()
  const fsrOnly2x = gen === 'fsr' || (gen === 'default' && !isNvidiaGpu() && vodkaAtLeast('v0.9.0'))
  if (!xessNonIntel && !fsrOnly2x) return segmentedTitleControls.frame_generation
  const reason = fsrOnly2x
    ? 'FSR Frame Generation supports 2× only.'
    : 'Intel XeSS Frame Generation runs at 2× on NVIDIA/AMD GPUs (3×/4× require Intel Arc).'
  return segmentedTitleControls.frame_generation.map(opt =>
    opt.value === '3x' || opt.value === '4x' ? { ...opt, disabled: true, title: reason } : opt,
  )
}

function larpRootDir(): string {
  return config.paths.larpExe.replace(/[\\/][^\\/]+$/, '')
}

let mods: ModList | undefined
let modsBusy = false
let modsRequest = 0
let meritStatus: MeritStatus | undefined
let meritError = ''
let meritPending = ''

function modOperationBusy(): boolean {
  return trackBusy || modsBusy || isBusyProcess() || stopping || runtimeBusy || updateInstalling
}

function modsLocked(): boolean {
  return !vodkaAtLeast('v0.7.0') || modOperationBusy()
}

function meritCard(): string {
  const track = trackState.tracks.find(item => item.id === trackState.track)!
  const blocked = selectedVodka() && (mods?.noMods || config.launch.disableNativeMods)
    ? mods?.noMods ? '系统已设置 LARP_NO_MODS=1，游戏不会加载成就模组。' : '请打开下方的「原生模组」开关，游戏才能加载成就模组。'
    : ''
  const issue = !track.installed ? '请在「开始游戏」页安装所选线路。' : meritError
  return renderMeritline(track.name, meritStatus, issue, blocked, modOperationBusy(), meritPending, !vodkaAtLeast('v0.7.0'))
}

async function meritAction(action: string): Promise<MeritStatus> {
  const track = trackState.tracks.find(item => item.id === trackState.track)!
  return invoke<MeritStatus>('meritline_action', { config, track: track.id, root: track.root, action })
}

async function refreshMods(): Promise<void> {
  const id = ++modsRequest
  const root = config.paths.larpExe
  const extra = config.paths.modsDir
  try {
    const track = trackState.tracks.find(item => item.id === trackState.track)!
    const [next, merit] = await Promise.all([
      vodkaAtLeast('v0.7.0') ? invoke<ModList>('list_mods', { config }) : undefined,
      track.installed && track.root ? meritAction('status').catch(error => String(error)) : undefined,
    ])
    if (id !== modsRequest || track.id !== trackState.track || root !== config.paths.larpExe || extra !== config.paths.modsDir) return
    mods = next
    meritStatus = typeof merit === 'string' ? undefined : merit
    meritError = typeof merit === 'string' ? merit : ''
    if (tab === 'Mods') renderPane()
  } catch (error) {
    if (id === modsRequest && tab === 'Mods') setNotice(error, true)
  }
}

async function changeMods(action: () => Promise<unknown>, merit = ''): Promise<void> {
  if (merit ? modOperationBusy() : modsLocked()) { renderPane(); return }
  meritPending = merit
  modsBusy = true
  ++modsRequest
  const focusId = document.activeElement?.id
  if (tab === 'Mods') renderPane()
  try {
    await action()
  } catch (error) {
    setNotice(error, true)
  } finally {
    meritPending = ''
    modsBusy = false
    await refreshMods()
    if (tab === 'Mods' && focusId && document.activeElement === document.body) el(focusId)?.focus({ preventScroll: true })
  }
}

async function setMod(change: ModChange, enabled: boolean): Promise<void> {
  switch (change.kind) {
    case 'native': {
      const previous = config.launch.disableNativeMods
      config.launch.disableNativeMods = !enabled
      try { await saveConfig(t('Native mods')) }
      catch (error) { config.launch.disableNativeMods = previous; throw error }
      break
    }
    case 'file':
      await invoke('toggle_mod', { config, path: change.path, enabled })
      break
    case 'vise':
      await invoke('toggle_vise', { config, enabled })
      break
    case 'plugin':
    case 'script':
      await invoke('toggle_vise_item', { config, kind: change.kind, name: change.name, enabled })
  }
}

async function chooseModFolder(clear: boolean): Promise<void> {
  const old = config.paths.modsDir
  const selected = clear ? '' : await open({ directory: true, multiple: false, defaultPath: old || undefined })
  if (typeof selected !== 'string') return
  config.paths.modsDir = selected ? await invoke<string>('check_mods_dir', { config, path: selected }) : ''
  try { await saveConfig(t('Extra mods folder')) }
  catch (error) { config.paths.modsDir = old; throw error }
}

function isBusyProcess(): boolean {
  return editingProfile || benchmarkActive || starting || !!process?.active
}

function settingValue(key: string): string {
  return pendingSettingWrites[key] ?? values[key] ?? 'default'
}

function isTitleModified(key: string): boolean {
  const saved = settingValue(key)
  if (!vodkaAtLeast('v0.9.0')) return saved !== 'default'
  const same = segmentedTitleControls[key]?.find(option => option.value === 'default')?.matches
  return saved !== 'default' && !same?.includes(saved) && !(key === 'first_person' && saved === 'off')
}

function isLaunchModified(key: keyof LaunchOptions): boolean {
  return config.launch[key] !== boot.defaultLaunch[key]
}

function isFieldModified(key: string): boolean {
  if (key === 'resolution') return config.launch.resolution !== boot.defaultLaunch.resolution
  const def = definitions.get(key)
  if (def && !def.launchOnly) return isTitleModified(key)
  return isLaunchModified(key as keyof LaunchOptions)
}

function dlssFgStackState(): {
  checked: boolean
  dlssReady: boolean
  streamlineReady: boolean
  mfgReady: boolean
  missingIds: string[]
} {
  if (!runtimesChecked || packages.length === 0) {
    return { checked: false, dlssReady: false, streamlineReady: false, mfgReady: false, missingIds: [] }
  }
  const ok = (id: string) => {
    const p = packages.find(pkg => pkg.id === id)
    return !!p && p.status !== 'Missing'
  }
  const dlssReady = ok('dlss')
  const streamlineReady = ok('streamline')
  const mfgReady = ok('mfg')
  const missingIds: string[] = []
  if (!dlssReady) missingIds.push('dlss')
  if (!streamlineReady) missingIds.push('streamline')
  if (!mfgReady) missingIds.push('mfg')
  return { checked: true, dlssReady, streamlineReady, mfgReady, missingIds }
}

/** Contextual dimming rules inspired by Downhill Revived (`when` + `offHint`). */
function getFieldDimState(key: string): { disabled: boolean; offHint?: string } {
  if (key === 'ultrawide' && vodkaAtLeast('v0.9.0') && config.launch.resolution !== 'default') {
    return { disabled: true, offHint: 'An explicit resolution sets aspect and UI itself.' }
  }
  if (selectedVodka() && hdrSliderFields.includes(key) && settingValue('hdr') !== 'on') {
    return { disabled: true, offHint: 'Turn on HDR10 above to adjust this.' }
  }
  if (['first_person_fov', 'panel_scale', 'dsInput'].includes(key) && !vodkaAtLeast('v0.7.0')) {
    return { disabled: true, offHint: '此选项需要 VODKA v0.7.0 或更高版本。' }
  }
  if (['gpuCrashDiagnostics', 'prepareMode'].includes(key) && !selectedVodka()) {
    return { disabled: true, offHint: '此选项适用于 VODKA 线路。' }
  }
  if (config.launch.dsInput === 'sdl' && ['dsTriggers', 'dsTriggerStrength', 'dsLightbar'].includes(key)) {
    return { disabled: true, offHint: 'SDL 模式仅提供标准手柄输入与振动。' }
  }
  if (vendor(hardware) === 'amd' && ['dlssPreset', 'dlssInt8', 'ray_reconstruction', 'reflex', 'mfgUnlocker', 'useMfgUnlocker'].includes(key)) {
    return { disabled: true, offHint: '此选项需要 NVIDIA RTX 显卡。' }
  }
  const up = settingValue('upscaler')
  const fg = settingValue('frame_generation')
  const fgOff = fg === 'default' || fg === 'off'
  const gen = settingValue('frame_generator')

  if (key === 'frame_warp' || key === 'frame_warp_reach') {
    // A saved conflict can be switched off, but its reach cannot be adjusted.
    const enabled = settingValue('frame_warp') === 'on'
    if (key === 'frame_warp' && enabled) return { disabled: false }
    if (!isNvidiaGpu()) return { disabled: true, offHint: 'Frame Warp 需要 NVIDIA RTX 显卡。' }
    if (up === 'off') return { disabled: true, offHint: 'Choose DLSS, FSR or XeSS to adjust this.' }
    const dlssGen = gen === 'dlss' || gen === 'default'
    if (!fgOff && !dlssGen) {
      return { disabled: true, offHint: 'Frame Warp with Frame Generation requires DLSS Frame Generation.' }
    }
    if (key === 'frame_warp_reach' && !enabled) return { disabled: true }
  }
  const isNrChild = key.startsWith('neural_rendering_')
  if (key === 'neural_rendering' || isNrChild) {
    // A stale preference must always be switchable off; the runtime validates
    // the selected adapter, model signature and driver itself.
    const nrEnabled = settingValue('neural_rendering') === 'on'
    if (key === 'neural_rendering' && nrEnabled) return { disabled: false }
    const rtx = hardware?.vendorId === 0x10de && neuralRenderingGpu(hardware?.gpu ?? '')
    if (!rtx) return { disabled: true, offHint: '此选项需要 GeForce RTX 20／30／40／50 系列显卡。' }
    if (!['default', 'dlss', 'fsr', 'xess'].includes(up)) {
      return { disabled: true, offHint: 'Choose DLSS, FSR or XeSS to adjust this.' }
    }
    if (isNrChild && !nrEnabled) return { disabled: true, offHint: t('Turn on {0} first.', t('Neural Rendering')) }
  }
  if (key === 'upscaler_mode' || key === 'upscaler_sharpening') {
    if (up === 'off') return { disabled: true, offHint: 'Only when Upscaler is enabled.' }
  }
  if (key === 'dlssInt8' && vodkaAtLeast('v0.9.0') && frameGenProvider(hardware?.arch, true, fg, gen) === 'int8') return { disabled: false }
  if (key === 'dlssPreset' || key === 'ray_reconstruction' || key === 'dlssInt8') {
    if (up === 'off' || up === 'fsr' || up === 'xess') {
      return { disabled: true, offHint: 'Only when Upscaler is set to DLSS or Auto.' }
    }
  }
  if (key === 'upscaler_sharpener') {
    if (up === 'off' || up === 'xess' || (up === 'fsr' && !vodkaAtLeast('v0.9.0'))) {
      return { disabled: true, offHint: vodkaAtLeast('v0.9.0') ? 'Only when Upscaler is set to DLSS, FSR or Auto.' : 'Only when Upscaler is set to DLSS or Auto (FSR/XeSS handle sharpening).' }
    }
    const sharp = settingValue('upscaler_sharpening')
    if (sharp === 'off') {
      return { disabled: true, offHint: 'Only when Upscaler Sharpening is on.' }
    }
  }
  if (key === 'frame_generator') {
    if (fgOff) return { disabled: true, offHint: 'Turn on Frame Generation above to choose DLSS, FSR, or XeSS.' }
  }
  if (key === 'useMfgUnlocker') {
    if (vodkaAtLeast('v0.9.0')) {
      const hook = launchHook(hardware?.arch, config.launch.dlssInt8 !== 'off', fg, gen, settingValue('neural_rendering') === 'on')
      return { disabled: hook !== 'unlocker' }
    }
    if (fgOff) return { disabled: true, offHint: 'Turn on Frame Generation above to use MFG-Unlocker.' }
    if (gen === 'fsr' || gen === 'xess') return { disabled: true, offHint: 'Only used with DLSS Frame Generation.' }
  }
  return { disabled: false }
}

/* ============================================================================
 * Notices & Instant Auto-Save Persistence
 * ============================================================================ */

function setNotice(text?: unknown, error = false, actions?: NoticeAction[]): void {
  notice = text === undefined || text === '' ? undefined : { text: String(text), error, actions }
  renderNotice()
}

function refineFailureNotice({ message: raw, startupError }: ProcessStatus): { text: string; actions: NoticeAction[] } {
  const logs = { label: '打开日志文件夹', action: 'open-logs' }
  if (startupError === 'agility') return {
    text: 'Direct3D 12 未能启动（0x887E0003）。请在运行库页面检查并修复 Agility SDK。',
    actions: [{ label: '检查运行库', action: 'notice-open-runtimes', primary: true }, logs],
  }
  if (startupError === 'gameBuild') return {
    text: '当前 VODKA 无法识别这个游戏版本。请确认游戏目录和所用的游戏版本。',
    actions: [{ label: '选择游戏目录', action: 'notice-pick-game', primary: true }, logs],
  }
  const isPagefileOom = /os error 1455|virtual memory \/ pagefile|paging file is too small/i.test(raw)
  const isGpuReset = /0x887a000[567]|gpu driver reset|device removed/i.test(raw)
  const isVramOrOom = !isPagefileOom && /0xc0000409|out of vram/i.test(raw)
  const missingFixes = setupChecks.filter(c => c.fix && c.id !== 'gpu' && c.id !== 'driver')
  const warnings = setupChecks.filter(c => (c.status === 'bad' || c.status === 'warn') && !c.fix)

  const actions: NoticeAction[] = []
  if (missingFixes.length > 0) {
    actions.push({ label: `Apply missing fixes (${missingFixes.length})`, action: 'setup-apply-all', primary: true })
    actions.push({ label: 'Open PC Setup', action: 'notice-open-setup' })
  }

  if (isPagefileOom) {
    const pf = setupChecks.find(c => c.id === 'pagefile')
    if (pf?.fix) {
      return {
        text: `Windows ran out of virtual memory / pagefile (os error 1455): ${pf.detail} Click below to set your pagefile to System Managed, then restart Windows.`,
        actions: [
          { label: 'Set Pagefile to System Managed', action: 'setup-apply-all', primary: true },
          { label: 'Open PC Setup', action: 'notice-open-setup' },
          { label: 'Open Logs Folder', action: 'open-logs' },
        ],
      }
    }
    const detail = pf?.status === 'warn' ? ` ${pf.detail}` : ' Free up 20+ GB on your Windows drive (or add a pagefile on another SSD) and close browsers/heavy apps.'
    return {
      text: `Windows ran out of virtual memory / pagefile (os error 1455): Commit limit was exhausted.${detail}`,
      actions: [
        { label: 'Open PC Setup', action: 'notice-open-setup' },
        { label: 'Open Logs Folder', action: 'open-logs' },
      ],
    }
  }

  if (isGpuReset || isVramOrOom) {
    const code = /0x887a0006/i.test(raw)
      ? '0x887A0006'
      : /0x887a0007/i.test(raw)
        ? '0x887A0007'
        : isVramOrOom
          ? '0xC0000409'
          : '0x887A0005'
    const prefix = isVramOrOom
      ? `Out of VRAM / memory (${code})`
      : `GPU Driver Reset / Device Removed (${code})`

    if (missingFixes.length > 0) {
      const names = missingFixes.map(c => c.title).join(', ')
      return {
        text: `${prefix}: ${missingFixes.length} PC Setup ${missingFixes.length === 1 ? 'fix is' : 'fixes are'} not applied yet (${names}). Apply them below and try again.`,
        actions: [...actions, { label: 'Open Logs Folder', action: 'open-logs' }],
      }
    }

    // All PC Setup fixes are already applied — only suggest settings not yet lowered.
    const tips: string[] = []
    const tex = String(settingValue('texture_detail') ?? 'default').toLowerCase()
    if (tex === 'default' || tex === 'full' || tex === '0') tips.push('lower Texture Detail (-1 or -2)')
    const fg = String(settingValue('frame_generation') ?? 'off').toLowerCase()
    if (fg !== 'off' && fg !== 'default' && fg !== '0') tips.push('try Frame Generation Off')
    const mode = String(settingValue('upscaler_mode') ?? '').toLowerCase()
    if (mode === 'native' || mode === 'ultra quality' || mode === 'quality') {
      tips.push('lower Upscaler Mode to Balanced or Performance')
    }
    if (config.launch.console === 'series-x') {
      tips.push('try Series S profile to cut VRAM usage')
    }
    if (warnings.length > 0) {
      tips.push(`check ${warnings.map(w => w.title).join(', ')} in PC Setup`)
    }
    tips.push('close browsers and overlays (Discord, GeForce Experience, RivaTuner)')

    const nextStep = tips.length > 0 ? `To reduce GPU memory pressure: ${tips.join('; ')}.` : ''
    return {
      text: `${prefix}: your PC Setup checks already pass. ${nextStep} If it keeps happening, share your logs from Open Logs Folder.`,
      actions: [
        { label: 'Open Graphics Settings', action: 'notice-open-graphics', primary: true },
        { label: 'Open Logs Folder', action: 'open-logs' },
      ],
    }
  }

  actions.push({ label: 'Open Logs Folder', action: 'open-logs' })
  return { text: raw, actions }
}

function renderNotice(): void {
  const host = el('notice')
  if (!host) return
  if (!notice) {
    host.hidden = true
    return
  }
  host.hidden = false
  host.classList.toggle('error', notice.error)
  const actionsHtml = notice.actions?.length
    ? `<div class="notice-actions">${notice.actions
        .map(a => `<button type="button" class="btn sm${a.primary ? ' primary' : ''}" data-action="${esc(a.action)}"><span>${esc(a.label)}</span></button>`)
        .join('')}</div>`
    : ''
  host.innerHTML = `<div class="notice-body"><span>${esc(notice.text)}</span>${actionsHtml}</div>
    <button type="button" class="notice-close" data-action="dismiss-notice" aria-label="Dismiss notice">${icons.close}</button>`
}

function flashSaved(label: string): void {
  saveFlashText = label
  window.clearTimeout(saveFlashTimer)
  updateSyncPill()
  saveFlashTimer = window.setTimeout(() => {
    saveFlashText = ''
    updateSyncPill()
  }, 2400)
}

function updateSyncPill(): void {
  const pill = el('settings-sync-pill')
  if (!pill) return
  if (savingCount > 0) {
    pill.classList.add('is-busy')
    pill.innerHTML = `<span class="dot live"></span><span>Saving…</span>`
  } else if (saveFlashText) {
    pill.classList.remove('is-busy')
    pill.innerHTML = `<span class="dot ok"></span><span>${esc(saveFlashText)}</span>`
  } else {
    pill.classList.remove('is-busy')
    pill.innerHTML = `<span class="dot ok"></span><span>Auto-saved</span>`
  }
  pill.classList.toggle('is-flash', savingCount === 0 && !!saveFlashText)
  pill.title = 'Changes save automatically'
}

function saveConfig(flashLabel?: string, cacheDir?: string): Promise<void> {
  if (vodkaAtLeast('v0.9.0') && config.activeProfile === 'Default' &&
      (Object.keys(boot.defaultLaunch) as (keyof LaunchOptions)[]).some(key =>
        !['mfgUnlocker','ultimateEdition','viceCityPack','gameLanguage','disableNativeMods','autoMinimize','autoRuntimes','gpuCrashDiagnostics'].includes(key) && isLaunchModified(key))) {
    forkDefaultProfile()
  }
  const snapshot = structuredClone(config)
  savingCount++
  updateSyncPill()
  const write = configQueue.then(async () => {
    snapshot.paths.cacheDir = cacheDir ?? config.paths.cacheDir
    await invoke<void>('save_config', { config: snapshot })
    if (cacheDir !== undefined) config.paths.cacheDir = cacheDir
  })
  configQueue = write
    .then(() => {
      if (flashLabel) flashSaved(`Saved · ${flashLabel}`)
    })
    .catch(error => setNotice(error, true))
    .finally(() => {
      savingCount = Math.max(0, savingCount - 1)
      updateSyncPill()
    })
  return write
}

function flushSettingWrites(flashLabel?: string): Promise<void> {
  window.clearTimeout(settingFlushTimer)
  settingFlushTimer = undefined
  const batch = { ...pendingSettingWrites }
  const keys = Object.keys(batch)
  if (!keys.length) return settingsQueue
  pendingSettingWrites = {}

  if (!config.paths.dataDir) {
    setNotice('Configure Data Directory in Settings → Game & Paths to save settings.ini.', true)
    return Promise.resolve()
  }

  savingCount++
  settingsRequest++
  updateSyncPill()
  const dataDir = config.paths.dataDir
  const track = trackState.track
  const request = settingsRequest
  if (vodkaAtLeast('v0.9.0') && keys.some(key => key !== 'language' && batch[key] !== 'default') && forkDefaultProfile()) {
    void saveConfig().catch(error => setNotice(error, true))
  }
  const write = settingsQueue.then(() => invoke<Values>('save_settings', { dataDir, changes: batch, track }))
  settingsQueue = write
    .then(result => {
      if (request !== settingsRequest || track !== trackState.track || dataDir !== config.paths.dataDir) return
      values = result
      if (flashLabel) flashSaved(`Saved · ${flashLabel}`)
    })
    .catch(error => {
      setNotice(error, true)
      void refreshSettings()
    })
    .finally(() => {
      savingCount = Math.max(0, savingCount - 1)
      updateSyncPill()
    })
  return settingsQueue
}

function saveTitleSetting(key: string, nextValue: string, label?: string, debounceMs = 0): void {
  if (nextValue === 'default') delete values[key]
  else values[key] = nextValue
  pendingSettingWrites[key] = nextValue

  // Clamp 3x/4x down to 2x when switching to a generator that caps this GPU at 2x.
  if (key === 'frame_generator' && (nextValue === 'fsr' || (nextValue === 'default' && !isNvidiaGpu() && vodkaAtLeast('v0.9.0')) || (nextValue === 'xess' && !isIntelGpu()))) {
    const fg = settingValue('frame_generation')
    if (fg === '3x' || fg === '4x') {
      values.frame_generation = '2x'
      pendingSettingWrites.frame_generation = '2x'
    }
  }

  if (vodkaAtLeast('v0.9.0') && (key === 'frame_generator' || key === 'frame_generation')) {
    const provider = selectedFrameGenProvider()
    if (provider !== 'none' && config.launch.useMfgUnlocker !== (provider === 'unlocker')) {
      config.launch.useMfgUnlocker = provider === 'unlocker'
      void saveConfig().catch(() => undefined)
    }
  }

  const readable = label ?? t(definitions.get(key)?.label ?? key)
  const valLabel = nextValue === 'default' ? t('Auto') : t(formatChoiceLabel(nextValue))
  const flashMsg = `${readable}: ${valLabel}`

  if (debounceMs > 0) {
    window.clearTimeout(settingFlushTimer)
    settingFlushTimer = window.setTimeout(() => {
      void flushSettingWrites(flashMsg)
    }, debounceMs)
  } else {
    void flushSettingWrites(flashMsg)
  }
}

function scheduleColorSave(): void {
  window.clearTimeout(colorSaveTimer)
  colorSaveTimer = window.setTimeout(() => {
    void saveConfig().catch(() => undefined)
  }, 220)
}

/* ============================================================================
 * Live Process Log Parsing (FPS & Shader Prep Counters)
 * ============================================================================ */

function resetLiveMetrics(kind: ProcessKind): void {
  telemetry = { startedAt: Date.now(), fps: null, frameMs: null }
  if (kind === 'shaders') {
    shaderStats = new ShaderStats()
    shaderResult = undefined
  }
}

function ingestLogMetrics(line: LogLine): void {
  const text = line.text
  if (process?.active && process.kind === 'play') {
    if (updateFrameMetrics(telemetry, text)) {
      updateHeroLiveReadout()
      updateTopbarLiveChip()
    }
  }

  if (process?.kind === 'shaders' && shaderStats.ingest(text)) updateShaderDrawer()
}

/* ============================================================================
 * Chrome, Navigation & Live Indicator Updates
 * ============================================================================ */

function getPageTitleHtml(): string {
  if (tab === 'Home') return esc(t(ready ? 'Ready to play' : 'Setup required'))
  if (tab === 'Setup') return esc(t('PC Setup'))
  if (tab !== 'Play') return esc(t(tab))
  if (process?.active && process.kind === 'play') return 'Playing <b>GTA VI</b>'
  if (process?.active && process.kind === 'shaders') return esc(t('Prepare Shaders'))
  if (!ready) return 'Set up <b>VODKA</b>'
  return esc(t('Ready to play'))
}

function getTopbarSubtitle(): string {
  switch (tab) {
    case 'Home':
      return compactGpuName(hardware?.gpu) || t('Ready to play')
    case 'Play':
      return trackState?.tracks.find(track => track.id === trackState.track)?.name ?? 'VODKA'
    case 'Saves': return t('Saves')
    case 'Benchmark': return 'VIrage'
    case 'Setup':
      return 'Checks your PC for the usual causes of crashes and low FPS, and fixes them in one click.'
    case 'Settings':
      return 'Synced with settings.ini and the launcher config. Changes save automatically and apply the next time the game starts.'
    case 'Runtimes': {
      const { verified, recommended } = selectedRuntimes()
      return runtimesChecked
        ? `${verified} / ${recommended.length} 项推荐运行库已校验 · SHA-256`
        : 'Signed runtimes & MFG-Unlocker'
    }
    case 'Mods':
      return t('Changes apply the next time you play.')
    case 'Trainers':
    case 'Multiplayer':
      return '当前线路 · ' + (trackState.tracks.find(t => t.id === trackState.track)?.name || trackState.track)
    case 'Console':
      return `${logLines.length.toLocaleString()} lines captured`
  }
}

function updateTopbarLiveChip(): void {
  const chip = el('topbar-live-chip')
  if (!chip) return
  if (process?.active) {
    chip.hidden = false
    const label = el('topbar-live-label')
    if (label) {
      if (process.kind === 'play') {
        const elapsed = telemetry.startedAt ? formatDuration(Date.now() - telemetry.startedAt) : '00:00'
        const fpsPart = telemetry.fps != null ? ` · ${telemetry.fps.toFixed(0)} FPS` : ''
        label.textContent = `Running ${elapsed}${fpsPart}`
      } else if (process.kind === 'shaders') {
        const pct =
          process.done != null && process.total != null && process.total > 0
            ? ` ${Math.round((Math.min(process.done, process.total) / process.total) * 100)}%`
            : ''
        label.textContent = `Shaders${pct}`
      } else {
        label.textContent = 'NV Profile…'
      }
    }
  } else if (runtimeBusy) {
    chip.hidden = false
    const label = el('topbar-live-label')
    if (label) label.textContent = runtimeProgress?.message ? `Installing · ${runtimeProgress.message}` : 'Installing runtimes…'
  } else {
    chip.hidden = true
  }
}

function updatePaletteTrigger(): void {
  const active = detectActivePreset(config.theme)
  const custom = hasCustomTokenOverrides(config.theme)
  const preset = getPreset(active)
  const resolved = resolveEffectiveTokens(config.theme)
  const nameEl = el('palette-trigger-name')
  const swatchesEl = el('palette-trigger-swatches')
  if (nameEl) nameEl.textContent = custom ? `${preset.name} (Custom)` : preset.name
  if (swatchesEl) {
    swatchesEl.innerHTML = [resolved.bg, resolved.surface, resolved.accent]
      .map(c => `<span class="swatch-dot" style="background:${c}"></span>`)
      .join('')
  }
  for (const btn of document.querySelectorAll<HTMLButtonElement>('.theme-chip[data-preset]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.preset === active && !custom))
  }
}

function updateChrome(): void {
  const frame = el('app-frame')
  if (frame) frame.dataset.activeTab = primaryTab()
  const profiles = el<HTMLFieldSetElement>('profile-controls')
  if (profiles) profiles.disabled = profileEditBlocked()
  const pane = el('pane')
  if (pane) pane.inert = editingProfile
  const merit = tab === 'Mods' ? el('meritline') : null
  if (merit && merit.dataset.busy !== String(modOperationBusy())) merit.outerHTML = meritCard()
  const modsPage = tab === 'Mods' ? el('pane')?.querySelector<HTMLElement>('.mods-page') : null
  if (modsPage && modsPage.dataset.busy !== String(modsLocked())) {
    modsPage.outerHTML = renderMods(mods, config.paths.modsDir, config.launch.disableNativeMods, modsLocked())
  }
  for (const btn of document.querySelectorAll<HTMLButtonElement>('.nv[data-tab]')) {
    const selected = btn.dataset.tab === primaryTab()
    btn.setAttribute('aria-selected', String(selected))
    btn.tabIndex = selected ? 0 : -1
  }

  const runtimesBadge = el('nav-badge-runtimes')
  if (runtimesBadge) {
    const missing = selectedRuntimes().pending.length
    if (!runtimesChecked || packages.length === 0 || missing === 0) {
      runtimesBadge.hidden = true
    } else {
      runtimesBadge.hidden = false
      runtimesBadge.textContent = String(missing)
    }
  }

  const consoleDot = el('nav-dot-console')
  if (consoleDot) consoleDot.hidden = !process?.active

  const statusDot = el('rail-status-dot')
  const statusText = el('rail-status-text')
  if (statusDot && statusText) {
    statusDot.className = 'dot'
    if (stopping) {
      statusDot.classList.add('warn')
      statusText.textContent = 'Stopping…'
    } else if (process?.active) {
      statusDot.classList.add('live')
      if (process.kind === 'play') {
        const elapsed = telemetry.startedAt ? formatDuration(Date.now() - telemetry.startedAt) : '00:00'
        statusText.textContent = `Running · ${elapsed}`
      } else if (process.kind === 'shaders') {
        const pct =
          process.done != null && process.total != null && process.total > 0
            ? ` · ${Math.round((Math.min(process.done, process.total) / process.total) * 100)}%`
            : ''
        statusText.textContent = `Shaders${pct}`
      } else {
        statusText.textContent = 'NV Profile…'
      }
    } else if (starting) {
      statusDot.classList.add('live')
      statusText.textContent = 'Starting…'
    } else if (updateInstalling) {
      statusDot.classList.add('live')
      statusText.textContent = 'Updating…'
    } else if (runtimeBusy) {
      statusDot.classList.add('live')
      statusText.textContent = 'Installing…'
    } else if (process?.failed) {
      statusDot.classList.add('danger')
      statusText.textContent = 'Last run failed'
    } else if (ready && trackState.tracks.some(item => item.id === trackState.track && item.installed)) {
      statusDot.classList.add('ok')
      statusText.textContent = t('Ready to play')
    } else {
      statusDot.classList.add('warn')
      statusText.textContent = 'Setup required'
    }
  }

  const titleEl = el('topbar-title')
  const metaEl = el('topbar-meta')
  if (titleEl) titleEl.innerHTML = getPageTitleHtml()
  if (metaEl) metaEl.textContent = getTopbarSubtitle()
  updateTopbarLiveChip()
  updatePaletteTrigger()

  const needsTrack = !trackState.tracks.find(item => item.id === trackState.track)?.installed
  const quickLaunch = el<HTMLButtonElement>('topbar-launch')
  if (quickLaunch) {
    const isRunning = !!process?.active
    const label = isRunning
      ? stopping
        ? process?.kind === 'play' ? t('Stopping…') : t('Canceling…')
        : process?.kind === 'play' ? t('Stop') : t('Cancel')
      : starting
        ? t('Starting…')
        : needsTrack ? (trackState.track === 'lowvram' && trackState.delusion?.installed ? '打开 Delusion' : '安装线路') : t('Play')
    quickLaunch.innerHTML = `${isRunning ? icons.stop : icons.play}<span>${esc(label)}</span>`
    quickLaunch.classList.toggle('is-running', isRunning)
    quickLaunch.disabled = editingProfile || benchmarkActive || modsBusy || trackBusy || stopping || starting || runtimeBusy || updateInstalling || (!isRunning && !ready)
    quickLaunch.title = !isRunning && !ready ? '请先在线路页完成设置' : ''
    const more = el<HTMLButtonElement>('launch-more')!
    more.hidden = isRunning
    more.disabled = editingProfile || benchmarkActive || starting || runtimeBusy || trackBusy || updateInstalling
    const prepare = el<HTMLButtonElement>('prepare-play')!
    prepare.disabled = more.disabled || !ready || trackState.track === 'victory' || !trackState.tracks.find(item => item.id === trackState.track)?.installed
    const preparing = isRunning && process?.kind === 'shaders'
    el('shader-progress')!.hidden = !preparing
    el('play-after-label')!.hidden = !preparing
    el<HTMLInputElement>('play-after')!.checked = playAfterShaders
    const selected = trackState.tracks.find(item => item.id === trackState.track)
    el('rail-status-detail')!.textContent = [selected?.name, selected?.version, config.launch.console === 'series-s' ? 'Series S' : 'Series X', formatChoiceLabel(outputSize(config.launch.console, trackResolution(), hardware, config.launch.ultrawide))].filter(Boolean).join(' · ')
    if (benchmarkActive && statusText) statusText.textContent = t('Benchmark')
    if (isRunning) {
      el('launch-menu')?.hidePopover()
      el('home-launch-menu')?.hidePopover()
    }
  }
  updateHomeChrome()

  for (const control of app.querySelectorAll<HTMLButtonElement | HTMLSelectElement>('[data-action^="gbt-"], #gbt-track')) {
    control.disabled = trackBusy || isBusyProcess() || runtimeBusy || updateInstalling
  }
  for (const button of app.querySelectorAll<HTMLButtonElement>('.saves-page button[data-action]')) {
    button.disabled = saveChangesBlocked()
  }
  updateHeroButtons()
  updateShaderDrawer()
  updateSyncPill()
  drawUpdateUi()

  for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-process]')) {
    if (btn.dataset.process === 'shaders') {
      const selected = trackState.tracks.find(track => track.id === trackState.track)
      btn.disabled = trackBusy || isBusyProcess() || runtimeBusy || updateInstalling || !selected?.installed || !config.paths.gameDir || trackState.track === 'victory'
      btn.title = trackState.track === 'victory' ? 'VIctory Bogdy 在游戏内按需准备着色器，本启动器不单独准备' : !selected?.installed ? '请先安装所选线路' : !config.paths.gameDir ? '请先设置游戏目录' : '使用 ' + selected.name + ' 准备着色器'
    } else {
      btn.disabled = isBusyProcess() || runtimeBusy || updateInstalling || !config.paths.larpExe
    }
  }
  for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-runtime]')) {
    btn.disabled = isBusyProcess() || runtimeBusy || updateInstalling || btn.dataset.unavailable === 'true'
  }
  for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-action="install-dlss-fg"]')) {
    btn.disabled = isBusyProcess() || runtimeBusy || updateInstalling || !config.paths.larpExe
  }
}

/* ============================================================================
 * Shared Control Renderers (Clean Flat Hairline Rows)
 * ============================================================================ */

function formatChoiceLabel(value: string): string {
  if (TITLE_CASE[value]) return TITLE_CASE[value]
  if (/^\d+x\d+$/.test(value)) return value.replace('x', '×')
  return value.charAt(0).toUpperCase() + value.slice(1)
}

function renderSegmentedHtml(
  kind: 'setting' | 'option',
  key: string,
  current: string,
  options: SegmentedOption[],
  disabled = false,
): string {
  if (vodkaAtLeast('v0.9.0') && key === 'upscaler_sharpener' && (settingValue('upscaler') === 'fsr' || !isNvidiaGpu())) {
    options = options.filter(opt => opt.value !== 'cas')
    if (current === 'cas') current = 'default'
  }
  if (key === 'neural_rendering_passes' && hardware?.vramBytes && hardware.vramBytes <= 8 * 2 ** 30) {
    options = options.map(opt => opt.value === 'default' ? opt : { ...opt, disabled: true, title: friendlyDescriptions[key] })
    current = 'default'
  }
  return `<div class="segmented" role="radiogroup" aria-label="${esc(key)}">${options
    .map(opt => {
      const pressed = opt.matches ? opt.matches.includes(current) : current === opt.value
      const needsRtx = vendor(hardware) === 'amd' && (key === 'upscaler' || key === 'frame_generator') && opt.value === 'dlss'
      const isDisabled = disabled || needsRtx || Boolean(opt.disabled)
      const titleAttr = opt.title ? ` title="${esc(t(opt.title))}"` : ''
      return `<button type="button" class="seg-btn" data-seg-kind="${kind}" data-seg-key="${esc(key)}" data-seg-value="${esc(opt.value)}" aria-pressed="${pressed}"${titleAttr}${isDisabled ? ' disabled' : ''}>${esc(t(opt.label))}</button>`
    })
    .join('')}</div>`
}

function formatSliderReadout(
  key: string,
  val: string,
): { text: string; isDefault: boolean; index: number; min: number; max: number; pct: number } {
  if (percentageKeys.has(key)) {
    const def = definitions.get(key)
    return percentageSlider(def?.choices ?? [], val, def?.defaultDetail ?? '100%')
  }
  if (key === 'first_person_fov') {
    return fovSlider(definitions.get(key)?.choices ?? [], val, t('Default'))
  }
  if (hdrSliderFields.includes(key)) {
    const def = definitions.get(key)
    const nits = key === 'hdr_peak_brightness' || key === 'hdr_paper_white'
    const format = (choice: string) => nits ? t('{0} nits', choice) : choice
    const defaultLabel = def?.defaultDetail ? t('Auto ({0})', format(def.defaultDetail)) : t('Default')
    return fovSlider(def?.choices ?? [], val, defaultLabel, format)
  }
  if (key === 'upscaler_sharpening') {
    const steps = ['off', '0.1', '0.2', '0.3', '0.4', '0.5', '0.6', '0.7', '0.8', '0.9', '1']
    if (val === 'default') return { text: t('Auto (0.2)'), isDefault: true, index: 2, min: 0, max: 10, pct: 20 }
    if (val === 'off') return { text: t('Off'), isDefault: false, index: 0, min: 0, max: 10, pct: 0 }
    const idx = Math.max(0, steps.indexOf(val))
    const numeric = Number.parseFloat(val)
    return {
      text: Number.isFinite(numeric) ? numeric.toFixed(1) : val,
      isDefault: false,
      index: idx,
      min: 0,
      max: 10,
      pct: (idx / 10) * 100,
    }
  }
  if (val === 'default') {
    return { text: t('Auto (2.40)'), isDefault: true, index: 15, min: 0, max: 30, pct: 50 }
  }
  const num = Number.parseInt(val, 10)
  const clamped = Number.isFinite(num) ? Math.min(30, Math.max(0, num)) : 15
  const gammaVal = (clamped * 0.0533 + 1.6).toFixed(2)
  return {
    text: `${clamped} · ${gammaVal}γ`,
    isDefault: false,
    index: clamped,
    min: 0,
    max: 30,
    pct: (clamped / 30) * 100,
  }
}

function defaultResolutionLabel(): string {
  const profile = config.launch.console
  const size = outputSize(profile, 'default', hardware, config.launch.ultrawide)
  return t('Auto ({0})', formatChoiceLabel(size))
}

function trackResolutionChoices(): string[] {
  const choices = definitions.get('resolution')?.choices ?? resolutionChoices
  return selectedVodka() && !vodkaAtLeast('v0.9.0') ? choices.filter(size => resolutionChoices.includes(size)) : choices
}

// A rollback may leave a newer size in this track’s profile. Preview and
// launch with Auto until the installed runtime supports that size again.
function trackResolution(): string {
  const saved = config.launch.resolution
  return trackResolutionChoices().includes(saved) ? saved : 'default'
}

function renderAspectRatioRow(): string {
  const { console: profile, resolution, ultrawide } = config.launch
  const { displayWidth: width, displayHeight: height } = hardware ?? {}
  const iniAuto = ultrawide && !!width && !!height && (width < 640 || width > 7680 || height < 360 || height > 4320)
  const aspect = !iniAuto && width && height
    ? resolutionAspect(outputSize(profile, 'default', hardware, ultrawide)) : undefined
  const current = resolutionAspect(resolution) ?? 'default'
  const auto = aspect ? t('Auto ({0})', aspect) : t('Auto')
  const disabled = getFieldDimState('resolution').disabled
  return `<div class="setting-row ${disabled ? 'is-dimmed' : ''}" data-row-key="aspectRatio">
    <div class="setting-info">
      <div class="setting-label-row">
        <label class="setting-label" for="option-aspectRatio">${esc(t('Aspect ratio'))}</label>
      </div>
    </div>
    <div class="setting-control-cell wide">
      <div class="select-wrap">
        <select id="option-aspectRatio" class="select-native" data-option="aspectRatio"${disabled ? ' disabled' : ''}>
          <option value="default"${current === 'default' ? ' selected' : ''}>${esc(auto)}</option>
          ${aspectRatios.map(a => `<option value="${a}"${current === a ? ' selected' : ''}>${a}</option>`).join('')}
        </select>
        <span class="select-chevron">${icons.chevron}</span>
      </div>
    </div>
  </div>`
}

function resolutionHints(size: string): string {
  const { displayWidth: width, displayHeight: height } = hardware ?? {}
  if (!width || !height) return ''
  const { console: profile, ultrawide } = config.launch
  if (size === 'default' && ultrawide && (width < 640 || width > 7680 || height < 360 || height > 4320)) return ''
  const output = outputSize(profile, size, hardware, ultrawide)
  const [w, h] = output.split('x').map(Number)
  const picture = resolutionAspect(output)
  const screen = displayAspect(hardware)
  const hints = []
  if (picture && screen && picture !== screen) hints.push(esc(t('Black bars: {0} picture on a {1} display', picture, screen)))
  if (w > width || h > height) hints.push(esc(t('Larger than display (downsampled)')))
  return hints.map(text => `<p class="setting-desc">${text}</p>`).join('')
}

function resolutionOptions(current: string, filter?: string): string {
  const groups = resolutionGroups(trackResolutionChoices(), hardware)
  const options = (sizes: string[]) => sizes.map(size =>
    `<option value="${esc(size)}"${current === size ? ' selected' : ''}>${esc(formatChoiceLabel(size))}</option>`,
  ).join('')
  if (filter) return options(groups.find(group => group.aspect === filter)?.sizes ?? [])
  return groups.map(group => `<optgroup label="${group.aspect}">${options(group.sizes)}</optgroup>`).join('')
}

function renderResolutionSelectHtml(id: string, disabled = false): string {
  const current = trackResolution()
  const filter = id !== 'quick-resolution' ? resolutionAspect(current) : undefined
  const options = vodkaAtLeast('v0.9.0')
    ? resolutionOptions(current, filter)
    : trackResolutionChoices().map(size =>
        `<option value="${esc(size)}"${current === size ? ' selected' : ''}>${esc(formatChoiceLabel(size))}</option>`).join('')
  return `
    <div class="select-wrap">
      <select id="${id}" class="select-native" aria-label="${esc(t('Resolution'))}" data-option="resolution"${disabled ? ' disabled' : ''}>
        <option value="default"${current === 'default' ? ' selected' : ''}>${esc(defaultResolutionLabel())}</option>
        ${options}
      </select>
      <span class="select-chevron">${icons.chevron}</span>
    </div>`
}

function isSeriesS(): boolean {
  return config.launch.console === 'series-s'
}

// PS5 Pro is stored as Series X plus the upstream v0.8.1 detail overrides;
// there is no separate runtime console id. Applying this profile is what
// makes the PS5 Pro VRAM/detail behaviour visible to VODKA's settings.
const PS5_PRO_DETAIL: Values = {
  bvh_quality: 'ultra',
  rt_directional_shadows: 'low',
  rt_lod_light_shadows: 'on',
  rt_dynamic_shadows: 'on',
  global_illumination_quality: 'high',
  reflection_quality: 'high',
  mirror_quality: 'high',
  directional_shadow_quality: 'high',
  local_shadow_quality: 'high',
  shadow_soft_shadows: 'high',
  directional_screen_space_shadow_quality: '2',
  lighting_quality: 'high',
  particle_quality: 'high',
  subsurface_scatter_quality: 'high',
  tessellation: 'high',
  texture_quality: 'high',
  volumetrics_quality: 'medium',
  water_quality: 'high',
  async_compute_enabled: 'on',
  damage_models_enabled: 'on',
  decal_quality: 'high',
  decoration_resolution_shift: '0',
  deepsurface_quality: 'high',
  fur_display_quality: 'high',
  hair_gpu_memory_budget: 'high',
  hair_simulation_quality: 'high',
  texture_streaming_quality: 'medium',
  ped_max_texture_quality: 'high',
  ped_prop_max_texture_quality: 'high',
  pom_quality: 'high',
  shadow_alpha_shadow_quality: 'high',
  shadow_alpha_tinted_shadows: 'on',
  shadow_grass_shadows: 'high',
  shadow_long_shadows: 'on',
  shadow_particle_shadows: 'on',
  tree_tessellation_enabled: 'off',
  vehicle_max_texture_quality: 'ultra',
  vehicle_hd_count: '2',
  volumetrics_lighting_quality: 'medium',
  volumetrics_raymarch_resolution_unclamped: 'on',
  water_lighting_quality: 'high',
  water_simulation_quality: 'high',
  water_surface_wave_sim_quality: 'high',
  weapon_max_texture_quality: 'medium',
  map_msaa: 'on',
  vrs_enabled: 'on',
  timecycle_quality: 'medium',
}

function activeConsoleProfile(): 'series-s' | 'series-x' | 'ps5-pro' {
  if (config.launch.console !== 'series-x') return 'series-s'
  const entries = Object.entries(PS5_PRO_DETAIL)
  const matches = entries.filter(([key, value]) => settingValue(key) === value)
  // Pro shares the Series X launch id; recognise it by the majority of its
  // owned detail fields so a single manual GPU tweak doesn't lose the profile.
  return matches.length > entries.length / 2 ? 'ps5-pro' : 'series-x'
}

function consoleProfileEdit(id: string): { launch: Partial<LaunchOptions>; settings: Values } {
  const pro = id === 'ps5-pro'
  if (!pro && activeConsoleProfile() !== 'ps5-pro') return { launch: { console: id }, settings: {} }
  const nvidia = isNvidiaGpu()
  const dlss = nvidia && ['default', 'dlss'].includes(settingValue('upscaler'))
  const settings: Values = {
    ...PS5_PRO_DETAIL,
    ray_reconstruction: nvidia ? 'on' : 'default',
    reflex: nvidia ? 'boost' : 'default',
  }
  if (!pro) {
    // Leaving Pro removes only overrides that are still exactly ours.
    for (const [key, value] of Object.entries(settings)) {
      if (settingValue(key) !== value) delete settings[key]
      else settings[key] = key === 'reflex' && dlss ? 'on' : 'default'
    }
  }
  return { launch: { console: pro ? 'series-x' : id }, settings }
}

let beforePro: Values | undefined

function applyConsoleProfile(id: string): void {
  if (!['series-s', 'series-x', 'ps5-pro'].includes(id)) return
  if (id === 'ps5-pro' && (usingForeignSettings() || trackState.track === 'victory')) return
  const edit = consoleProfileEdit(id)
  if (id !== 'ps5-pro' && beforePro) {
    // The edit owns only keys that still match Pro. Preserve later manual changes.
    for (const key of Object.keys(edit.settings)) {
      const previous = beforePro[key]
      if (previous && previous !== 'default') edit.settings[key] = previous
    }
  }
  capturePresetUndo(edit)
  if (id === 'ps5-pro' && activeConsoleProfile() !== 'ps5-pro') beforePro = presetUndo?.settings
  Object.assign(config.launch, edit.launch)
  const settings = edit.settings
  const keys = Object.keys(settings)
  for (const key of keys) {
    pendingSettingWrites[key] = settings[key]
    if (settings[key] === 'default') delete values[key]
    else values[key] = settings[key]
  }
  const label = id === 'ps5-pro' ? t('PS5 Pro preset') : id === 'series-x' ? t('Console: Series X') : t('Console: Series S')
  void saveConfig(keys.length ? undefined : label).catch(() => undefined)
  if (keys.length) void flushSettingWrites(label)
  refreshSettingsViewPreservingFocus()
}

const QUALITY_PRESETS = [
  { id: 'max-fps', label: 'Max FPS', mode: 'performance', draw: '50%', density: '40%',
    hint: 'Highest FPS for 8 GB GPUs. Softer image.' },
  { id: 'performance', label: 'Performance', mode: 'balanced', draw: '70%', density: '50%',
    hint: 'Smooth FPS with clean visuals.' },
  { id: 'balanced', label: 'Balanced', mode: 'quality', draw: '80%', density: '75%',
    hint: 'Best mix of sharpness and FPS.' },
  { id: 'quality', label: 'Quality', mode: 'quality', draw: '100%', density: '100%',
    hint: 'Full draw distance, crowds, and sharp upscaling.' },
] as const

let presetUndo: { launch: Partial<LaunchOptions>; settings: Values } | undefined
let presetUndoTrack = ''

function capturePresetUndo(edit: { launch: Partial<LaunchOptions>; settings: Values }): void {
  const launch: Partial<LaunchOptions> = {}
  for (const key of Object.keys(edit.launch) as (keyof LaunchOptions)[]) {
    ;(launch as Record<string, unknown>)[key] = config.launch[key]
  }
  const settings: Values = {}
  for (const key of Object.keys(edit.settings)) settings[key] = settingValue(key)
  presetUndo = { launch, settings }
  presetUndoTrack = trackState.track
}

function applyPresetUndo(): void {
  const undo = presetUndo
  if (!undo || presetUndoTrack !== trackState.track) return
  const hasLaunch = Object.keys(undo.launch).length > 0
  const hasSettings = Object.keys(undo.settings).length > 0
  if (hasLaunch) Object.assign(config.launch, undo.launch)
  for (const [key, value] of Object.entries(undo.settings)) {
    pendingSettingWrites[key] = value
    if (value === 'default') delete values[key]
    else values[key] = value
  }
  presetUndo = undefined
  if (hasLaunch) void saveConfig(t('Undo')).catch(() => undefined)
  if (hasSettings) void flushSettingWrites(t('Undo'))
  refreshSettingsViewPreservingFocus()
}

function qualityPresetEdit(id: string): Values {
  const preset = QUALITY_PRESETS.find(item => item.id === id)
  if (!preset) return {}
  return {
    upscaler: isNvidiaGpu() ? 'dlss' : 'fsr',
    upscaler_mode: preset.mode,
    texture_detail: preset.id === 'max-fps' ? '1 level down' : 'full',
    draw_scale: preset.draw,
    lod_scale: 'default',
    crowd_density: preset.density,
    traffic_density: preset.density,
  }
}

function qualityPresetMatches(id: string): boolean {
  const settings = qualityPresetEdit(id)
  const entries = Object.entries(settings)
  return entries.length > 0 && entries.every(([key, value]) =>
    value === 'default' ? settingValue(key) === 'default' : settingValue(key) === value)
}

function applyQualityPreset(id: string): void {
  const preset = QUALITY_PRESETS.find(item => item.id === id)
  const settings = qualityPresetEdit(id)
  if (!preset || !Object.keys(settings).length) return
  if (usingForeignSettings() || trackState.track === 'victory') return
  const fg = vodkaAtLeast('v0.9.0') ? smartFrameGeneration() : undefined
  if (fg) Object.assign(settings, fg.settings)
  capturePresetUndo({ launch: fg?.launch ?? {}, settings })
  if (fg) {
    Object.assign(config.launch, fg.launch)
    void saveConfig().catch(() => undefined)
  }
  for (const [key, value] of Object.entries(settings)) {
    pendingSettingWrites[key] = value
    if (value === 'default') delete values[key]
    else values[key] = value
  }
  void flushSettingWrites(t('Quality preset') + ': ' + t(preset.label))
  refreshSettingsViewPreservingFocus()
}

function renderQualityPresetButtonsHtml(): string {
  return `<div class="segmented" role="group" aria-label="${esc(t('Quality preset'))}">${QUALITY_PRESETS.map(preset =>
    `<button type="button" class="seg-btn" data-quality-preset="${preset.id}" aria-pressed="${qualityPresetMatches(preset.id)}" title="${esc(t(preset.hint))}">${esc(t(preset.label))}</button>`).join('')}</div>`
}

function renderPresetUndoButtonHtml(): string {
  return `<button type="button" class="link-btn" data-preset-undo${presetUndo && presetUndoTrack === trackState.track ? '' : ' disabled'}>${esc(t('Undo'))}</button>`
}

function vodkaAtLeast(minimum: string): boolean {
  const track = selectedVodka()
  return !!track?.installed && /^v\d+\.\d+\.\d+(?:-.+)?$/.test(track.version) && !vodkaUpdateAvailable(track.version, minimum)
}

function clampLegacyNative(): void {
  if (isSeriesS() && !vodkaAtLeast('v0.6.2') && settingValue('upscaler_mode') === 'native') {
    saveTitleSetting('upscaler_mode', 'quality', '当前线路使用质量模式')
  }
}

function hasNvidiaAdapter(): boolean {
  return !!hardware?.gpu && isNvidiaGpu()
}

function nativeAvailable(): boolean {
  if (isSeriesS() && !vodkaAtLeast('v0.6.2')) return false
  return allowsNative(
    config.launch.console,
    trackResolution(),
    settingValue('upscaler'),
    hasNvidiaAdapter(),
    hardware,
    config.launch.ultrawide,
  )
}

// Keep a saved Native preference when changing profile or resolution. Display
// the effective fallback without silently overwriting the player's INI.
function displayChoice(key: string): string {
  const value = settingValue(key)
  return key === 'upscaler_mode' && value === 'native' && !nativeAvailable() ? 'quality' : value
}

function choicesFor(key: string, choices: string[]): string[] {
  let filtered = key === 'upscaler_mode' && !nativeAvailable() ? choices.filter(c => c !== 'native') : choices
  if (key === 'frame_rate' && !usingForeignSettings()
    && (trackState.track !== 'vodka' || !vodkaAtLeast('v0.8.0'))) {
    filtered = filtered.filter(c => c !== '120')
  }
  return filtered
}

function renderUpscalerModeSelectHtml(id: string, disabled = false): string {
  const def = definitions.get('upscaler_mode')
  const choices = choicesFor('upscaler_mode', def?.choices ?? ['native', 'ultra quality', 'quality', 'balanced', 'performance', 'ultra performance'])
  const current = displayChoice('upscaler_mode')
  const profile = config.launch.console
  const resolution = trackResolution()
  const backend = settingValue('upscaler')
  const opts = ['default', ...choices].map(mode => {
    const label = mode === 'default' ? t('Auto') : t(formatChoiceLabel(mode))
    const size = vodkaAtLeast('v0.6.2')
      ? renderDimensions(profile, resolution, mode, backend, hasNvidiaAdapter(), vodkaAtLeast('v0.6.3'), hardware, config.launch.ultrawide)
      : ''
    return [mode, size ? `${label} · \u2066${size}\u2069` : label]
  })
  return `
    <div class="select-wrap">
      <select id="${id}" class="select-native" data-setting="upscaler_mode"${disabled ? ' disabled' : ''}>
        ${opts.map(([v, l]) => `<option value="${esc(v)}"${current === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}
      </select>
      <span class="select-chevron">${icons.chevron}</span>
  </div>`
}

let vramTrimUndo: { signature: string; undo: ReturnType<typeof trimEdits>['undo'] } | undefined

function vramFitInputs(): Values {
  return { ...values, ...pendingSettingWrites }
}

function currentVramFit(): ReturnType<typeof evaluateConfigFit> {
  return evaluateConfigFit(hardware, config, vramFitInputs())
}

function vramFitAvailable(): boolean {
  return !usingForeignSettings() && trackState.track === 'vodka' && !!config.paths.dataDir && vodkaAtLeast('v0.8.0')
}

function vramControlLabel(key: string): string {
  const def = definitions.get(key)
  if (def) return t(def.label)
  const field = launchFields.find(f => f.key === key)
  return field ? t(field.label) : key
}

function vramChoiceLabel(value: string): string {
  if (value === 'series-s') return 'Series S'
  if (value === 'series-x') return 'Series X'
  return value === 'default' ? t('Auto') : t(formatChoiceLabel(value))
}

async function applyVramTrim(): Promise<void> {
  if (!vramFitAvailable()) return
  await flushSettingWrites()
  await configQueue
  const fit = currentVramFit()
  if (fit.verdict !== 'over' || fit.trim_actions.length === 0) return
  const inputs = vramFitInputs()
  const beforeSignature = fitSignature(hardware, config, inputs)
  const previousUndo = vramTrimUndo?.signature === beforeSignature ? vramTrimUndo.undo : undefined
  const edit = trimEdits(config, inputs, fit.trim_actions)
  const launchChanged = Object.keys(edit.apply.launch).length > 0
  const settingsChanged = Object.keys(edit.apply.settings).length > 0
  Object.assign(config.launch, edit.apply.launch)
  for (const [key, value] of Object.entries(edit.apply.settings)) {
    values[key] = value
    pendingSettingWrites[key] = value
  }
  if (launchChanged) await saveConfig('VRAM trim')
  if (settingsChanged) await flushSettingWrites('VRAM trim')
  vramTrimUndo = {
    signature: fitSignature(hardware, config, vramFitInputs()),
    undo: {
      launch: { ...edit.undo.launch, ...previousUndo?.launch },
      settings: { ...edit.undo.settings, ...previousUndo?.settings },
    },
  }
  refreshSettingsViewPreservingFocus()
}

async function undoVramTrim(): Promise<void> {
  const state = vramTrimUndo
  if (!state) return
  vramTrimUndo = undefined
  const launchChanged = Object.keys(state.undo.launch).length > 0
  const settingsChanged = Object.keys(state.undo.settings).length > 0
  Object.assign(config.launch, state.undo.launch)
  for (const [key, value] of Object.entries(state.undo.settings)) {
    if (value === 'default') delete values[key]
    else values[key] = value
    pendingSettingWrites[key] = value
  }
  if (launchChanged) await saveConfig('VRAM trim undone')
  if (settingsChanged) await flushSettingWrites('VRAM trim undone')
  refreshSettingsViewPreservingFocus()
}

/* ============================================================================
 * PLAY VIEW (First-Run 2-Step Setup OR Ready Quick-Launch + Quick Graphics)
 * ============================================================================ */

// The Play/Stop button lives in the footer (updateChrome); the Play page only shows live stats.
function updateHeroButtons(): void {
  updateHeroLiveReadout()
}

function updateHeroLiveReadout(): void {
  const box = el('hero-telemetry')
  if (!box) return
  const show = !!process?.active && process.kind === 'play'
  box.hidden = !show
  if (!show) return

  const elapsedEl = el('telemetry-elapsed')
  const fpsEl = el('telemetry-fps')
  const msEl = el('telemetry-ms')
  if (elapsedEl) {
    elapsedEl.textContent = telemetry.startedAt ? formatDuration(Date.now() - telemetry.startedAt) : '00:00'
  }
  if (fpsEl) {
    fpsEl.innerHTML = telemetry.fps != null ? `${telemetry.fps.toFixed(1)}<small>fps</small>` : '—'
  }
  if (msEl) {
    msEl.innerHTML = telemetry.frameMs != null ? `${telemetry.frameMs.toFixed(1)}<small>ms</small>` : '—'
  }
}

function updateShaderDrawer(): void {
  const result = el('shader-result')
  const summary = el('shader-result-text')
  if (result && summary) {
    result.hidden = !shaderResult || !!process?.active
    if (shaderResult) summary.textContent = shaderStats.summary(shaderResult.interrupted, t, document.documentElement.lang)
  }
  const drawer = el('shader-drawer')
  if (!drawer) return
  const show = !!process?.active && process.kind === 'shaders'
  drawer.hidden = !show
  if (!show || !process) return

  const msgEl = el('shader-msg')
  const pctEl = el('shader-pct')
  const track = el('shader-track')
  const fill = el('shader-fill')
  const cTrans = el('shader-c-translated')
  const cCached = el('shader-c-cached')
  const cPipes = el('shader-c-pipelines')
  const cElapsed = el('shader-c-elapsed')
  const cancelBtn = el<HTMLButtonElement>('shader-cancel')

  const label = el('shader-counter-label')
  if (label) label.textContent = t(shaderStats.label)
  const done = process.done ?? shaderStats.done
  const total = process.total ?? shaderStats.total
  const hasDeterminate = done != null && total != null && total > 0
  const pct = hasDeterminate ? Math.min(100, Math.round((Math.min(done, total) / total) * 100)) : null

  if (msgEl) {
    if (hasDeterminate) {
      msgEl.textContent = `Translating shaders · ${done.toLocaleString()} / ${total.toLocaleString()}`
    } else if (!process.message || /^preparing shaders$/i.test(process.message.trim()) || /^starting/i.test(process.message.trim())) {
      msgEl.textContent = 'Scanning game shader archives (~1–2 min on first pass)…'
    } else {
      msgEl.textContent = process.message
    }
  }
  if (cancelBtn) cancelBtn.disabled = stopping

  if (pctEl) pctEl.textContent = pct != null ? `${pct}%` : '…'
  if (track && fill) {
    track.classList.toggle('indeterminate', !hasDeterminate)
    fill.style.width = pct != null ? `${pct}%` : '34%'
  }

  if (cTrans) {
    cTrans.textContent =
      done != null && total != null ? `${done.toLocaleString()} / ${total.toLocaleString()}` : done != null ? done.toLocaleString() : '—'
  }
  if (cCached) cCached.textContent = shaderStats.cached != null ? shaderStats.cached.toLocaleString() : '—'
  if (cPipes) cPipes.textContent = shaderStats.pipelines != null ? shaderStats.pipelines.toLocaleString() : '—'
  if (cElapsed) {
    cElapsed.textContent = telemetry.startedAt ? formatDuration(Date.now() - telemetry.startedAt) : '00:00'
  }
}

function renderFirstRunSetup(): string {
  const step1Done = pathStates.gameDir.state === 'ok'
  const step2Done = pathStates.larpExe.state === 'ok'
  const extraIssue =
    pathStates.dataDir.state !== 'ok'
      ? `Data directory: ${pathStates.dataDir.detail}`
      : pathStates.cacheDir.state !== 'ok'
        ? `Cache directory: ${pathStates.cacheDir.detail}`
        : ''

  return `
    <section class="onboarding-card guided-setup" aria-labelledby="setup-title">
      <div class="page-head"><h1 id="setup-title">Set up VODKA</h1></div>
      <ol class="setup-steps">
        <li class="setup-step ${step1Done ? 'done' : 'now'}">
          <span class="step-num">${step1Done ? icons.check : '1'}</span>
          <div class="step-copy">
            <strong>Choose your game folder</strong>
            <small class="${pathStates.gameDir.state === 'error' ? 'bad' : ''}">${esc(
              step1Done ? config.paths.gameDir : pathStates.gameDir.state === 'error' ? pathStates.gameDir.detail : 'Folder containing game_scarlett_master.exe',
            )}</small>
          </div>
          <button type="button" class="btn ${step1Done ? 'sm' : 'primary sm'}" data-pick="gameDir">
            ${icons.folder}<span>${step1Done ? 'Change' : 'Choose Folder'}</span>
          </button>
        </li>
        <li class="setup-step ${step2Done ? 'done' : step1Done ? 'now' : ''}">
          <span class="step-num">${step2Done ? icons.check : '2'}</span>
          <div class="step-copy">
            <strong>Locate vodka.exe</strong>
            <small class="${pathStates.larpExe.state === 'error' ? 'bad' : ''}">${esc(
              step2Done ? config.paths.larpExe : pathStates.larpExe.state === 'error' ? pathStates.larpExe.detail : 'Found automatically when placed beside the launcher',
            )}</small>
          </div>
          <button type="button" class="btn ${step2Done ? 'sm' : step1Done ? 'primary sm' : 'sm'}" data-pick="larpExe">
            ${icons.folder}<span>${step2Done ? 'Change' : 'Browse'}</span>
          </button>
        </li>
      </ol>
      ${
        extraIssue
          ? `<div class="setup-extra-issue">
              <span class="dot warn"></span>
              <span>${esc(extraIssue)}</span>
              <button type="button" class="link-btn" data-jump-settings="game">Fix in Game &amp; Paths</button>
            </div>`
          : ''
      }
    </section>`
}

function renderMfgBannerOnPlay(): string {
  if (vodkaAtLeast('v0.9.0')) return modernRuntimeNotes()
  if (!isNvidiaGpu()) return ''
  const stack = dlssFgStackState()
  const fgVal = settingValue('frame_generation')
  const fgActive = fgVal !== 'default' && fgVal !== 'off'
  const genVal = settingValue('frame_generator')
  const usingDlssFg = fgActive && genVal !== 'fsr' && genVal !== 'xess'

  if (!stack.checked) return ''

  if (stack.streamlineReady && stack.mfgReady) {
    const enabled = config.launch.useMfgUnlocker
    return `
      <div class="mfg-inline-bar">
        <div class="mfg-inline-info">
          <span class="dot ${enabled ? 'ok' : 'hollow'}"></span>
          <span>
            <strong>MFG-Unlocker v1.7.3</strong>
            <span class="mfg-inline-sub">${
              enabled
                ? usingDlssFg
                  ? 'Active · DLSS Frame Gen unlocked for RTX 20/30/40'
                  : 'Ready · unlocks DLSS Frame Gen (2×–4×) on RTX 20/30/40'
                : 'Installed but turned off'
            }</span>
          </span>
        </div>
        <div class="mfg-inline-actions">
          ${
            !usingDlssFg
              ? `<button type="button" class="btn sm" data-action="apply-best-preset">Enable DLSS FG 2×</button>`
              : ''
          }
          <label class="switch" title="Toggle built-in MFG-Unlocker">
            <input type="checkbox" data-option="useMfgUnlocker"${enabled ? ' checked' : ''}>
            <span class="switch-track"></span>
          </label>
        </div>
      </div>`
  }

  return `
    <div class="mfg-inline-bar is-missing">
      <div class="mfg-inline-info">
        <span class="dot warn"></span>
        <span>
          <strong>Unlock Native DLSS Frame Generation</strong>
          <span class="mfg-inline-sub">Install Streamline + built-in MFG-Unlocker (RTX 20/30/40) — much cleaner than FSR FG.</span>
        </span>
      </div>
      <div class="mfg-inline-actions">
        <button type="button" class="btn sm primary" data-action="install-dlss-fg">
          ${icons.download}<span>Install &amp; Unlock</span>
        </button>
      </div>
    </div>`
}

function renderXessBannerOnPlay(): string {
  if (!runtimesChecked) return ''
  const up = settingValue('upscaler')
  const fg = settingValue('frame_generation')
  const fgActive = fg !== 'default' && fg !== 'off'
  const gen = settingValue('frame_generator')
  const wantsXess = up === 'xess' || (fgActive && gen === 'xess')
  if (!wantsXess) return ''
  const missing = packages.some(pkg => pkg.id === 'xess' && pkg.status === 'Missing')
  if (!missing) return ''
  const unavailable = !config.paths.larpExe
  const disabled = unavailable || runtimeBusy || isBusyProcess() || updateInstalling
  return `
    <div class="mfg-inline-bar is-missing">
      <div class="mfg-inline-info">
        <span class="dot warn"></span>
        <span>
          <strong>Intel XeSS 3.0.2 Runtime Required</strong>
          <span class="mfg-inline-sub">Download verified Intel XeSS SR + Frame Gen + XeLL DLLs in one click.</span>
        </span>
      </div>
      <div class="mfg-inline-actions">
        <button type="button" class="btn sm primary" data-runtime="xess" data-unavailable="${unavailable}"${disabled ? ' disabled' : ''}>
          ${icons.download}<span>Install XeSS</span>
        </button>
      </div>
    </div>`
}

function renderQuickGraphicsInner(): string {
  if (!config.paths.dataDir) return '<button class="btn sm" data-action="gbt-save">选择存档目录以载入游戏设置</button>' 
  const up = settingValue('upscaler')
  const fg = settingValue('frame_generation')
  const fgOff = fg === 'default' || fg === 'off'
  const gen = settingValue('frame_generator')

  const row = (label: string, hint: string, control: string): string => `
      <div class="quick-item">
        <div class="quick-copy">
          <span class="quick-label">${label}</span>
          <small class="quick-hint">${hint}</small>
        </div>
        <div class="quick-pair">${control}</div>
      </div>`

  return `
    <div class="quick-grid">
      ${row(
        t('Console profile'),
        t('Series S saves VRAM. Series X adds detail. PS5 Pro maxes visuals (12 GB+ VRAM).'),
        renderSegmentedHtml('option', 'console', activeConsoleProfile(), [
          { value: 'series-s', label: 'Series S' },
          { value: 'series-x', label: 'Series X' },
          ...(!usingForeignSettings() && trackState.track !== 'victory' ? [{ value: 'ps5-pro', label: 'PS5 Pro' }] : []),
        ]),
      )}
      ${!usingForeignSettings() && trackState.track !== 'victory'
        ? row(
            t('Quality preset'),
            t(vodkaAtLeast('v0.9.0') ? 'Smart Frame Generation' : 'Starting point for upscaling mode, draw distance, crowds and traffic.'),
            renderQualityPresetButtonsHtml() + renderPresetUndoButtonHtml(),
          )
        : ''}
      ${row(t('Resolution'), t('Size of the game window.'), renderResolutionSelectHtml('quick-resolution'))}
      ${row(
        t('Upscaler'),
        t('Draws at a lower resolution and upscales the picture.'),
        renderSegmentedHtml('setting', 'upscaler', up, segmentedTitleControls.upscaler) +
          renderUpscalerModeSelectHtml('quick-upscaler-mode', up === 'off'),
      )}
      ${row(
        t('Frame generation'),
        !fgOff && gen === 'xess' && !isIntelGpu()
          ? 'Intel XeSS runs at 2× on NVIDIA/AMD (3×/4× require Intel Arc).'
          : !fgOff && gen === 'fsr'
            ? 'AMD FSR inserts 1 generated frame (2×) on any GPU.'
            : 'Inserts generated frames between rendered ones.',
        renderSegmentedHtml('setting', 'frame_generation', fg, frameGenerationOptions()) +
          renderSegmentedHtml('setting', 'frame_generator', gen, segmentedTitleControls.frame_generator, fgOff),
      )}
      ${row(
        'FPS cap',
        'Highest frame rate the game runs at.',
        renderSegmentedHtml('setting', 'frame_rate', settingValue('frame_rate'), trackFrameRateOptions()),
      )}
    </div>
    ${renderXessBannerOnPlay()}
    ${renderMfgBannerOnPlay()}`
}

function updateQuickGraphics(): void {
  const host = el('quick-graphics-body')
  if (host) host.innerHTML = renderQuickGraphicsInner()
  updateChrome()
}

function renderFactsBarInner(): string {
  const gpuShort = compactGpuName(hardware?.gpu)
  const vram = hardware?.vramBytes != null ? formatBytes(hardware.vramBytes) : ''
  const gpuLine = vram ? `${gpuShort} · ${vram}` : gpuShort
  const gameName = config.paths.gameDir ? baseName(config.paths.gameDir) : 'Not set'
  const { verified: verifiedCount, recommended, pending } = selectedRuntimes()
  const totalCount = recommended.length
  const rtOk = runtimesChecked && totalCount > 0 && !pending.length
  const rtLabel = rtOk ? `推荐运行库已校验 ${verifiedCount}/${totalCount}` : !runtimesChecked || !totalCount ? '正在校验运行库…' : `待安装或修复 ${pending.length} 项推荐运行库`
  return `
    <span class="fact-item" title="${esc(hardware?.gpu ?? '')}">
      <span class="dot ok"></span>
      <span>${esc(gpuLine)}</span>
    </span>
    <button type="button" class="fact-item clickable" data-jump-settings="game" title="${esc(config.paths.gameDir)}">
      ${icons.folder}
      <span>${esc(gameName)}</span>
    </button>
    <button type="button" class="fact-item clickable" data-tab="Runtimes">
      <span class="dot ${!runtimesChecked ? 'hollow' : rtOk ? 'ok' : 'warn'}"></span>
      <span>${esc(rtLabel)}</span>
    </button>`
}

function updateFactsBar(): void {
  const bar = el('play-facts')
  if (bar) bar.innerHTML = renderFactsBarInner()
}

/**
 * The latest Vodka Continued home view, extended to every track.
 * The state and launch button are driven by our existing multi-track chrome;
 * this view only mirrors it, so other tracks keep all their own behaviour.
 */
function homeFactsInner(): string {
  const consoleName = config.launch.console === 'series-s' ? 'Series S' : 'Series X'
  const upscaler = String(settingValue('upscaler') ?? '').toLowerCase()
  const mode = displayChoice('upscaler_mode')
  const upscalerText = upscaler && upscaler !== 'native'
    ? [formatChoiceLabel(upscaler), mode && mode !== 'default' ? formatChoiceLabel(mode) : ''].filter(Boolean).join(' ')
    : ''
  const graphics = [consoleName, upscalerText].filter(Boolean).join(', ')
  let display = '—'
  try { display = formatChoiceLabel(outputSize(config.launch.console, trackResolution(), hardware, config.launch.ultrawide)) }
  catch { display = config.launch.resolution === 'default' ? t('Auto') : formatChoiceLabel(config.launch.resolution) }
  let shaders = t('Not checked')
  if (process?.active && process.kind === 'shaders') {
    shaders = process.total && process.total > 0 ? `${Math.round(Math.min(process.done ?? 0, process.total) * 100 / process.total)}%` : t('Preparing shaders')
  } else if (shaderResult && !shaderResult.interrupted) shaders = '已就绪'
  const vram = hardware?.vramBytes ? formatBytes(hardware.vramBytes) : '—'
  return `<div><dt>${esc(t('Graphics'))}</dt><dd>${esc(graphics)}</dd></div>
    <div><dt>${esc(t('Display'))}</dt><dd>${esc(display)}</dd></div>
    <div><dt>${esc(t('Shaders'))}</dt><dd>${esc(shaders)}</dd></div>
    <div><dt>${esc(t('VRAM'))}</dt><dd>${esc(vram)}</dd></div>`
}

function renderHome(): string {
  const gpu = compactGpuName(hardware?.gpu)
  const vram = hardware?.vramBytes ? formatBytes(hardware.vramBytes) : ''
  const detail = [gpu, vram].filter(Boolean).join(' · ')
  return `<div class="home" id="home">
    <div class="home-view" id="home-view">
      ${scene()}
      <button type="button" class="home-status" id="home-status" data-action="rail-status" title="${tx('Show details')}">
        <strong id="home-title">${esc(t(ready ? 'Ready to play' : 'Setup required'))}</strong>
        <span id="home-detail">${esc(detail)}</span>
      </button>
      <div class="launch-group">
        <button type="button" class="btn primary btn-launch" id="home-launch" data-action="topbar-launch" disabled>${icons.play}<span>${tx('Play')}</span></button>
        <button type="button" class="btn primary" id="home-more" popovertarget="home-launch-menu" aria-label="${tx('More launch options')}" title="${tx('More launch options')}">${icons.chevron}</button>
        <div class="action-menu" popover id="home-launch-menu" role="group" aria-label="${tx('More launch options')}">
          <button type="button" data-process="play">${icons.play}<span>${tx('Play now (may stutter)')}</span></button>
          <button type="button" data-action="prepare-play">${icons.shaders}${tx('Prepare & play')}</button>
          <button type="button" data-process="shaders">${icons.shaders}${tx('Prepare shaders only')}</button>
          <button type="button" data-jump-settings="game">${icons.settings}${tx('Launch options')}</button>
          <button type="button" data-tab="Play">${icons.mods}${tx('Tracks')}</button>
        </div>
      </div>
    </div>
    <dl class="home-facts" id="home-facts">${homeFactsInner()}</dl>
    <div class="home-foot">
      <span class="rail-update-ver">v${esc(boot.appVersion)}</span>
      <span class="home-hint">F10 在游戏中打开设置</span>
    </div>
  </div>`
}

/** Keep the large home controls in step with the compact bottom bar. */
function updateHomeChrome(): void {
  const facts = el('home-facts')
  if (facts) facts.innerHTML = homeFactsInner()
  const launch = el<HTMLButtonElement>('home-launch')
  const main = el<HTMLButtonElement>('topbar-launch')
  const more = el<HTMLButtonElement>('home-more')
  const mainMore = el<HTMLButtonElement>('launch-more')
  if (!launch || !main || !more || !mainMore) return
  launch.innerHTML = main.innerHTML
  launch.className = main.className
  launch.disabled = main.disabled
  launch.title = main.title
  more.disabled = mainMore.disabled
  more.hidden = mainMore.hidden
  const prepare = el<HTMLButtonElement>('home-launch-menu')?.querySelector<HTMLButtonElement>('[data-action="prepare-play"]')
  if (prepare) prepare.disabled = el<HTMLButtonElement>('prepare-play')?.disabled ?? true
  const title = el('home-title')
  const status = el('rail-status-text')
  if (title) title.textContent = status?.textContent || t(ready ? 'Ready to play' : 'Setup required')
  const detail = el('home-detail')
  const railDetail = el('rail-status-detail')
  const gpu = compactGpuName(hardware?.gpu)
  const vram = hardware?.vramBytes ? formatBytes(hardware.vramBytes) : ''
  if (detail) detail.textContent = !process?.active && !starting && ready
    ? [gpu, vram].filter(Boolean).join(' · ')
    : (railDetail?.textContent || '')
  fitHomeScene()
}

function renderPlay(): string {
  if (trackState.track === 'lowvram' && !trackState.tracks.some(item => item.id === 'lowvram' && item.installed)) {
    return '<div class="play-stack">' + renderTrackPanel() + '</div>'
  }
  if (!ready) {
    return `
      <div class="play-stack">
        ${renderTrackPanel()}
        ${renderFirstRunSetup()}
        <footer class="facts-bar" id="play-facts">${renderFactsBarInner()}</footer>
      </div>`
  }

  return `
    <div class="play-stack">
      ${renderTrackPanel()}
      <section class="live-panel" id="hero-telemetry" aria-label="Live game stats" hidden>
        <div class="live-stat">
          <span class="live-stat-label">Frame rate</span>
          <span class="live-stat-val" id="telemetry-fps">—</span>
        </div>
        <div class="live-stat">
          <span class="live-stat-label">Frame time</span>
          <span class="live-stat-val" id="telemetry-ms">—</span>
        </div>
        <div class="live-stat">
          <span class="live-stat-label">Session</span>
          <span class="live-stat-val" id="telemetry-elapsed">00:00</span>
        </div>
      </section>
      <section class="quick-card" aria-label="Quick graphics settings">
        <div class="section-head">
          <h2 class="section-title">${esc(t('Quick settings'))}</h2>
          <button type="button" class="link-btn" data-jump-settings="graphics">
            <span>${esc(t('All settings'))}</span>${icons.arrowRight}
          </button>
        </div>
        <div id="quick-graphics-body">${renderQuickGraphicsInner()}</div>
      </section>

      <footer class="facts-bar" id="play-facts">${renderFactsBarInner()}</footer>
    </div>`
}

/* ============================================================================
 * SETTINGS VIEW (Downhill Revived Style: Clean Tabs, Flat Rows, Auto-Save)
 * ============================================================================ */

function renderTitleSettingRow(def: Definition): string {
  const isRes = def.launchOnly && def.key === 'resolution'
  const current = isRes ? trackResolution() : displayChoice(def.key)
  const modified = isRes ? current !== 'default' : isTitleModified(def.key)
  const dim = getFieldDimState(def.key)
  const id = 'setting-' + def.key
  const foreign = usingForeignSettings()
  let label = def.key === 'color_filter' && !foreign ? 'Yellow-cast reduction' : def.label
  if (def.key === 'panel_position' && vodkaAtLeast('v0.9.0')) {
    const panel = settingValue('panel_key')
    if (panel !== 'default') label = t(label).replace('F9 ', panel === 'off' ? '' : formatChoiceLabel(panel) + ' ')
  }
  const modern = vodkaAtLeast('v0.9.0')
  const desc = dim.disabled && dim.offHint ? dim.offHint
    : isRes && modern ? 'Choose an aspect ratio to narrow the list. Auto uses the display and console profile.'
    : foreign ? def.description : friendlyDescriptions[def.key] ?? def.description
  const restart = modern && ['texture_sharpness', 'anisotropic_filtering', 'full_reflections', 'rt_local_shadows'].includes(def.key)

  let controlHtml = ''
  let cellClass = 'setting-control-cell'

  if (isRes) {
    cellClass += ' wide'
    controlHtml = renderResolutionSelectHtml(id, dim.disabled)
  } else if (!foreign && (def.key === 'upscaler_sharpening' || def.key === 'gamma' || def.key === 'first_person_fov' ||
      (selectedVodka() && (percentageKeys.has(def.key) || hdrSliderFields.includes(def.key))))) {
    const sl = formatSliderReadout(def.key, current)
    controlHtml = `
      <div class="slider-control">
        <input type="range" id="${id}" class="slider-input ${sl.isDefault ? 'is-default' : ''}"
          data-slider="${esc(def.key)}" min="${sl.min}" max="${sl.max}" step="1" value="${sl.index}"
          style="--fill:${sl.pct}%" aria-valuetext="${esc(sl.text)}" aria-label="${esc(def.label)}"${dim.disabled ? ' disabled' : ''}>
        <span class="slider-readout ${sl.isDefault ? 'is-default' : ''}" id="slider-readout-${esc(def.key)}">${esc(sl.text)}</span>
      </div>`
  } else if (!foreign && def.key === 'upscaler_mode') {
    cellClass += ' wide'
    controlHtml = renderUpscalerModeSelectHtml(id, dim.disabled)
  } else if (selectedVodka() && titleSwitchOff[def.key]) {
    controlHtml = `<label class="switch">
      <input type="checkbox" role="switch" id="${id}" data-title-switch="${esc(def.key)}"
        aria-label="${tx(label)}"${current === 'on' ? ' checked' : ''}${dim.disabled ? ' disabled' : ''}>
      <span class="switch-track" aria-hidden="true"></span>
    </label>`
  } else if (!foreign && !isRes && segmentedTitleControls[def.key]) {
    const segOptions = def.key === 'frame_generation'
      ? frameGenerationOptions()
      : def.key === 'frame_rate'
        ? trackFrameRateOptions()
        : segmentedTitleControls[def.key]
    controlHtml = renderSegmentedHtml('setting', def.key, current, segOptions, dim.disabled)
  } else if (!foreign && titleSwitchOff[def.key]) {
    controlHtml = renderSegmentedHtml('setting', def.key, current, [
      { value: titleSwitchOff[def.key]!, label: 'Off', matches: ['default', 'off'] },
      { value: 'on', label: 'On' },
    ], dim.disabled)
  } else if (!isRes && isBinarySwitchDef(def)) {
    controlHtml = renderSegmentedHtml(
      'setting',
      def.key,
      current,
      [
        { value: 'default', label: 'Auto' },
        { value: 'off', label: 'Off' },
        { value: 'on', label: 'On' },
      ],
      dim.disabled,
    )
  } else {
    cellClass += ' wide'
    const detail = def.defaultDetail && t(formatChoiceLabel(def.defaultDetail))
    const defaultLabel = detail && detail !== t('Auto') && detail.length <= 14
      ? t('Auto ({0})', detail)
      : t('Auto')
    const opts: [string, string][] = [
      ['default', defaultLabel],
      ...choicesFor(def.key, def.choices).map(choice => [choice, t(formatChoiceLabel(choice))] as [string, string]),
    ]
    const attr = `data-setting="${esc(def.key)}"`
    controlHtml = `
      <div class="select-wrap">
        <select id="${id}" class="select-native" ${attr}${dim.disabled ? ' disabled' : ''}>
          ${opts.map(([v, l]) => `<option value="${esc(v)}"${current === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}
        </select>
        <span class="select-chevron">${icons.chevron}</span>
      </div>`
  }

  return `
    <div class="setting-row ${modified ? 'is-modified' : ''} ${dim.disabled ? 'is-dimmed' : ''}" data-row-key="${esc(def.key)}">
      <div class="setting-info">
        <div class="setting-label-row">
          <label class="setting-label" for="${id}">${esc(t(label))}</label>
          ${restart ? `<span class="kb-pad-tag">${esc(t('Restart required'))}</span>` : ''}
          <span class="mod-dot" title="${esc(t('Modified from default'))}"></span>
        </div>
        <p class="setting-desc">${esc(t(desc))}</p>
        ${isRes && modern ? resolutionHints(current) : ''}
      </div>
      <div class="${cellClass}">
        <button type="button" class="btn sm icon-only ghost revert-btn"
          data-revert-kind="${isRes ? 'option' : 'setting'}" data-revert-key="${esc(def.key)}"
          title="Reset ${esc(t(def.label))}" aria-label="Reset ${esc(t(def.label))}"${dim.disabled ? ' disabled' : ''}>${icons.revert}</button>
        ${controlHtml}
      </div>
    </div>`
}

function renderLaunchFieldRow(field: LaunchFieldMeta): string {
  if (vodkaAtLeast('v0.9.0')) field = vodka090LaunchFields[field.key] ?? field
  const id = field.control === 'dll' ? 'path-mfgUnlocker' : 'option-' + field.key
  const val = field.key === 'console' ? activeConsoleProfile() : config.launch[field.key]
  const modified = isLaunchModified(field.key)
  const dim = getFieldDimState(field.key)

  let desc = dim.disabled && dim.offHint ? dim.offHint : field.description
  let extraAction = ''

  if (field.key === 'useMfgUnlocker' && !dim.disabled && !vodkaAtLeast('v0.9.0')) {
    const stack = dlssFgStackState()
    if (stack.checked) {
      if (stack.streamlineReady && stack.mfgReady) {
        desc = 'MFG-Unlocker v1.7.3 verified — unlocks native DLSS Frame Gen (2×–4×) on RTX 20/30/40.'
      } else {
        desc = 'Requires NVIDIA Streamline + MFG-Unlocker runtimes to unlock DLSS Frame Gen on RTX 20/30/40.'
        extraAction = `<button type="button" class="btn sm primary" data-action="install-dlss-fg">${icons.download}<span>Install</span></button>`
      }
    }
  }

  if (field.control === 'dll') {
    const strVal = String(val ?? '')
    return `
      <div class="setting-row is-path-row ${modified ? 'is-modified' : ''}" data-row-key="${esc(field.key)}">
        <div class="setting-path-head">
          <div class="setting-info">
            <div class="setting-label-row">
              <label class="setting-label" for="${id}">${esc(field.label)}</label>
              <span class="mod-dot" title="Modified from default"></span>
            </div>
            <p class="setting-desc">${esc(desc)}</p>
          </div>
          <button type="button" class="btn sm icon-only ghost revert-btn"
            data-revert-kind="option" data-revert-key="${esc(field.key)}"
            title="Clear ${esc(field.label)}" aria-label="Clear ${esc(field.label)}">${icons.revert}</button>
        </div>
        <div class="path-input-group">
          <input class="input" id="${id}" data-path="mfgUnlocker" spellcheck="false"
            value="${esc(strVal)}" placeholder="Auto · uses built-in mfg/MFGUnlocker.dll" title="${esc(strVal)}">
          ${strVal ? `<button type="button" class="btn sm icon-only ghost" data-clear-path="mfgUnlocker" title="Clear override" aria-label="Clear override">${icons.close}</button>` : ''}
          <button type="button" class="btn sm" data-pick="mfgUnlocker">${icons.folder}<span>Browse</span></button>
        </div>
      </div>`
  }

  let controlHtml = ''
  let cellClass = 'setting-control-cell'

  if (field.control === 'segmented' && field.choices) {
    controlHtml = renderSegmentedHtml(
      'option',
      field.key,
      String(val),
      field.choices.map(([v, l]) => ({ value: v, label: l })),
      dim.disabled,
    )
  } else if (field.control === 'select' && field.choices) {
    cellClass += ' wide'
    controlHtml = `
      <div class="select-wrap">
        <select id="${id}" class="select-native" data-option="${esc(field.key)}"${dim.disabled ? ' disabled' : ''}>
          ${field.choices.map(([v, l]) => `<option value="${esc(v)}"${String(val) === v ? ' selected' : ''}>${esc(t(l))}</option>`).join('')}
        </select>
        <span class="select-chevron">${icons.chevron}</span>
      </div>`
  } else if (field.control === 'toggle') {
    controlHtml = `
      ${extraAction}
      <label class="switch">
        <input id="${id}" type="checkbox" role="switch" data-option="${esc(field.key)}"${val ? ' checked' : ''}${dim.disabled ? ' disabled' : ''}>
        <span class="switch-track"></span>
      </label>`
  } else {
    cellClass += ' num-cell'
    controlHtml = `
      <div class="num-wrap ${field.unit ? 'has-unit' : ''}">
        <input id="${id}" class="input" type="number" data-option="${esc(field.key)}"
          value="${val == null ? '' : esc(val)}"
          ${field.min != null ? `min="${field.min}"` : ''}
          ${field.max != null ? `max="${field.max}"` : ''}
          step="${field.control === 'integer' ? '1' : 'any'}"
          placeholder="${esc(t(field.placeholder ?? ''))}"${dim.disabled ? ' disabled' : ''}>
        ${field.unit ? `<span class="num-unit">${esc(field.unit)}</span>` : ''}
      </div>`
  }

  return `
    <div class="setting-row ${modified ? 'is-modified' : ''} ${dim.disabled ? 'is-dimmed' : ''}" data-row-key="${esc(field.key)}">
      <div class="setting-info">
        <div class="setting-label-row">
          <label class="setting-label" for="${id}">${esc(t(field.label))}</label>
          <span class="mod-dot" title="${esc(t('Modified from default'))}"></span>
        </div>
        <p class="setting-desc">${esc(t(desc))}</p>
      </div>
      <div class="${cellClass}">
        <button type="button" class="btn sm icon-only ghost revert-btn"
          data-revert-kind="option" data-revert-key="${esc(field.key)}"
          title="Reset ${esc(t(field.label))}" aria-label="Reset ${esc(t(field.label))}"${dim.disabled ? ' disabled' : ''}>${icons.revert}</button>
        ${controlHtml}
      </div>
    </div>`
}

function renderPathSettingRow(key: keyof Paths): string {
  const field = pathFields.find(f => f.key === key)!
  if (key === 'cacheDir' && !selectedVodka()) {
    const track = trackState.tracks.find(item => item.id === trackState.track)
    const path = track?.root ? track.root + '\\cache' : ''
    return `<div class="setting-row is-path-row" data-path-row="cacheDir">
      <div class="setting-info"><label class="setting-label" for="path-cacheDir">当前线路的着色器缓存</label></div>
      <div class="path-input-group">
        <input class="input" id="path-cacheDir" readonly value="${esc(path)}" placeholder="请先安装所选线路">
        <button class="btn sm" data-action="open-cache"${path ? '' : ' disabled'}>打开缓存</button>
      </div></div>`
  }
  const val = key === 'cacheDir' && cacheEdit ? cacheEdit.value : config.paths[key]
  const autoBinding = key === 'bindings' && !val && config.paths.gameDir ? config.paths.gameDir + '\\bindings.ini' : ''
  const st = pathStates[key]
  const dotCls = st.state === 'ok' ? 'ok' : st.state === 'optional' ? 'hollow' : 'warn'
  const stateCls = st.state === 'ok' ? 'ok' : st.state === 'optional' ? '' : 'warn'
  const clearBtn =
    field.optional && val
      ? `<button type="button" class="btn sm icon-only ghost" data-clear-path="${field.key}" title="Clear ${esc(field.label)}" aria-label="Clear ${esc(field.label)}">${icons.close}</button>`
      : ''

  return `
    <div class="setting-row is-path-row" data-path-row="${field.key}">
      <div class="setting-path-head">
        <div class="setting-info">
          <div class="setting-label-row">
            <span class="dot ${dotCls}" id="path-dot-${field.key}"></span>
            <label class="setting-label" for="path-${field.key}">${esc(field.label)}</label>
            <span class="path-state-inline ${stateCls}" id="path-state-${field.key}">${esc(st.detail)}</span>
          </div>
          <p class="setting-desc">${esc(field.help)}</p>
        </div>
      </div>
      <div class="path-input-group">
        <input class="input" id="path-${field.key}" data-path="${field.key}" spellcheck="false"
          value="${esc(val)}" placeholder="${esc(autoBinding || field.help)}" title="${esc(val || autoBinding)}">
        ${clearBtn}
        ${key === 'cacheDir' ? '<button type="button" class="btn sm" data-action="open-cache">打开缓存</button>' : ''}
        <button type="button" class="btn sm" data-pick="${field.key}">${icons.folder}<span>Browse</span></button>
      </div>
    </div>`
}

function supportsField(key: string): boolean {
  return !vodka090Fields.has(key) || vodkaAtLeast('v0.9.0')
}

function renderFieldByKey(key: string): string {
  if (!supportsField(key)) return ''
  if (key === 'aspectRatio') return renderAspectRatioRow()
  const def = definitions.get(key)
  if (def) return renderTitleSettingRow(def)
  const lf = launchFields.find(f => f.key === key)
  if (lf) return renderLaunchFieldRow(lf)
  return ''
}

function renderDlssRuntimeCallouts(): string {
  if (!runtimesChecked) return ''
  const dlssAvailable = !getFieldDimState('dlssInt8').disabled
  const fg = settingValue('frame_generation')
  const fgActive = fg !== 'default' && fg !== 'off'
  const wantsXess = settingValue('upscaler') === 'xess' || (fgActive && settingValue('frame_generator') === 'xess')
  const nrId = hardware?.arch === 'blackwell' || /GeForce\s+RTX\s+50\d\d/i.test(hardware?.gpu ?? '') ? 'dlss-nr' : 'dlss-nr-compat'
  const features = [
    { enabled: wantsXess, id: 'xess', label: 'Intel XeSS 3.0.2' },
    { enabled: dlssAvailable && settingValue('ray_reconstruction') === 'on', id: 'dlss-rr', label: 'DLSS Ray Reconstruction' },
    { enabled: isNvidiaGpu() && settingValue('frame_warp') === 'on', id: 'dlss-latewarp', label: 'NVIDIA Reflex 2 Frame Warp' },
    { enabled: settingValue('neural_rendering') === 'on' && (hardware?.vendorId === 0x10de || vendor(hardware) === 'nvidia'), id: nrId, label: 'DLSS 5 Neural Rendering' },
    { enabled: !vodkaAtLeast('v0.9.0') && dlssAvailable && config.launch.dlssInt8 !== 'off', id: 'dlss-int8', label: 'DLSS INT8 Accelerator' },
  ]
  const unavailable = !config.paths.larpExe
  const disabled = unavailable || runtimeBusy || isBusyProcess() || updateInstalling
  return features
    .filter(({ enabled, id }) => enabled && packages.some(pkg => pkg.id === id && pkg.status === 'Missing'))
    .map(({ id, label }) => `
      <div class="callout" role="note">
        <div class="callout-body">
          <span class="callout-icon">${icons.info}</span>
          <p class="callout-text">Install the <strong>${esc(label)}</strong> runtime to use this setting.</p>
        </div>
        <div class="callout-actions">
          <button type="button" class="btn sm primary" data-runtime="${esc(id)}" data-unavailable="${unavailable}"${disabled ? ' disabled' : ''}>
            ${icons.download}<span>Install ${esc(label)}</span>
          </button>
        </div>
      </div>`)
    .join('')
}

function formatKeyLabel(token: string): string {
  const map: Record<string, string> = {
    Mouse1: 'LMB',
    Mouse2: 'RMB',
    Mouse3: 'MMB',
    Mouse4: 'MB4',
    Mouse5: 'MB5',
    WheelUp: 'Wheel ↑',
    WheelDown: 'Wheel ↓',
    CapsLock: 'Caps',
    Backspace: 'Bksp',
    Left: '←',
    Up: '↑',
    Right: '→',
    Down: '↓',
  }
  if (map[token]) return map[token]
  if (/^0x[0-9a-f]{2}$/i.test(token)) {
    const code = Number.parseInt(token.slice(2), 16)
    if (code >= 0x70 && code <= 0x7b) return `F${code - 0x6f}`
    if (code >= 0x60 && code <= 0x69) return `Num${code - 0x60}`
    const vkNames: Record<number, string> = {
      0x14: 'Caps',
      0x21: 'PgUp',
      0x22: 'PgDn',
      0x23: 'End',
      0x24: 'Home',
      0x2d: 'Ins',
      0x2e: 'Del',
      0xa0: 'LShift',
      0xa1: 'RShift',
      0xa2: 'LCtrl',
      0xa3: 'RCtrl',
      0xa4: 'LAlt',
      0xa5: 'RAlt',
      0xba: ';',
      0xbb: '=',
      0xbc: ',',
      0xbd: '-',
      0xbe: '.',
      0xbf: '/',
      0xc0: '`',
      0xdb: '[',
      0xdc: '\\',
      0xdd: ']',
      0xde: "'",
    }
    if (vkNames[code]) return vkNames[code]
  }
  return token
}

function domKeyToToken(event: KeyboardEvent): string | null {
  const { code, key } = event
  // Numpad and top-row digits have distinct Windows virtual keys. For
  // letters prefer the keyboard layout, with a fallback for non-Latin input.
  if (/^Numpad[0-9]$/.test(code)) return 'Num' + code.slice(6)
  if (/^Digit[0-9]$/.test(code)) return code.slice(5)
  if (/^[a-z0-9]$/i.test(key)) return key.toUpperCase()
  if (/^Key[A-Z]$/.test(code)) return code.slice(3)
  const named: Record<string, string> = {
    Backspace: 'Backspace',
    Tab: 'Tab',
    Enter: 'Enter',
    NumpadEnter: 'Enter',
    ShiftLeft: 'Shift',
    ShiftRight: 'Shift',
    ControlLeft: 'Ctrl',
    ControlRight: 'Ctrl',
    AltLeft: 'Alt',
    AltRight: 'Alt',
    CapsLock: 'CapsLock',
    Space: 'Space',
    ArrowLeft: 'Left',
    ArrowUp: 'Up',
    ArrowRight: 'Right',
    ArrowDown: 'Down',
  }
  if (named[code]) return named[code]
  if (/^F([1-9]|1[0-2])$/.test(code)) {
    return code
  }
  const extraVk: Record<string, number> = {
    CapsLock: 0x14,
    PageUp: 0x21,
    PageDown: 0x22,
    End: 0x23,
    Home: 0x24,
    Insert: 0x2d,
    Delete: 0x2e,
    Semicolon: 0xba,
    Equal: 0xbb,
    Comma: 0xbc,
    Minus: 0xbd,
    Period: 0xbe,
    Slash: 0xbf,
    Backquote: 0xc0,
    BracketLeft: 0xdb,
    Backslash: 0xdc,
    BracketRight: 0xdd,
    Quote: 0xde,
  }
  if (extraVk[code] != null) {
    return '0x' + extraVk[code].toString(16).toUpperCase().padStart(2, '0')
  }
  return null
}

function mouseButtonToToken(button: number): string | null {
  switch (button) {
    case 0:
      return 'Mouse1'
    case 2:
      return 'Mouse2'
    case 1:
      return 'Mouse3'
    case 3:
      return 'Mouse4'
    case 4:
      return 'Mouse5'
    default:
      return null
  }
}

function applyBindings(payload: BindingsPayload): void {
  bindingsState = payload.bindings
  bindingsPath = payload.path
  bindingsExists = payload.exists
  bindingsError = undefined
}

async function refreshBindings(notify = false): Promise<void> {
  if (bindingsSaveTimer !== undefined) void persistBindings()
  const revision = ++bindingsRevision
  bindingsLoading = true
  bindingsError = undefined
  try {
    await bindingsQueue
    if (revision !== bindingsRevision) return
    const payload = await invoke<BindingsPayload>('load_bindings', {
      bindingsPath: config.paths.bindings,
      gameDir: config.paths.gameDir,
    })
    if (revision !== bindingsRevision) return
    applyBindings(payload)
    if (notify) setNotice(t('Reloaded bindings.ini from disk.'))
  } catch (error) {
    if (revision !== bindingsRevision) return
    bindingsError = error instanceof Error ? error.message : String(error)
    if (notify) setNotice(error, true)
  } finally {
    if (revision === bindingsRevision) {
      bindingsLoading = false
      if (tab === 'Settings' && (settingsTab === 'keybinds' || settingsTab === 'controls')) drawSettingsTabContent()
    }
  }
}

// Both saves and resets replace the whole file. Serialize immutable snapshots
// and ignore stale responses so older edits cannot win on disk or on screen.
function persistBindings(label = t('Saved'), reset = false): Promise<void> {
  window.clearTimeout(bindingsSaveTimer)
  bindingsSaveTimer = undefined
  if (!bindingsState && !reset) return bindingsQueue
  const revision = ++bindingsRevision
  const paths = { bindingsPath: config.paths.bindings, gameDir: config.paths.gameDir }
  const snapshot = reset ? undefined : structuredClone(bindingsState)
  bindingsLoading = reset
  if (reset) {
    // A second edit must start with the restored defaults, never the old map.
    bindingsState = undefined
    drawSettingsTabContent()
  }
  savingCount++
  updateSyncPill()
  bindingsQueue = bindingsQueue.then(async () => {
    const payload = reset
      ? await invoke<BindingsPayload>('reset_bindings', paths)
      : await invoke<BindingsPayload>('save_bindings', { ...paths, bindings: snapshot })
    if (revision !== bindingsRevision) return
    applyBindings(payload)
    bindingsFailure = undefined
    if (revision === bindingsRevision) flashSaved(label)
  }).catch(error => {
    if (revision !== bindingsRevision) return
    bindingsError = error instanceof Error ? error.message : String(error)
    bindingsFailure = { error }
    setNotice(error, true)
  }).finally(() => {
    savingCount = Math.max(0, savingCount - 1)
    updateSyncPill()
    if (reset && revision === bindingsRevision) {
      bindingsLoading = false
      if (tab === 'Settings' && (settingsTab === 'keybinds' || settingsTab === 'controls')) drawSettingsTabContent()
    }
  })
  return bindingsQueue
}

function scheduleBindingsSave(label = t('Saved'), delay = 180): void {
  bindingsRevision++
  bindingsLoading = false
  window.clearTimeout(bindingsSaveTimer)
  bindingsSaveTimer = window.setTimeout(() => {
    void persistBindings(label)
  }, delay)
}

function commitCapturedKey(token: string): void {
  if (capturingUnified && unifiedInput) {
    const { id, index } = capturingUnified
    capturingUnified = null
    const row = unifiedInput.rows?.find(r => r.id === id)
    if (!row) return
    const current = parseUnifiedKeys(row.value)
    const existingIdx = current.findIndex(k => bindingKeyId(k) === bindingKeyId(token))
    if (index === null) {
      if (existingIdx === -1) current.push(token)
    } else if (existingIdx !== -1 && existingIdx !== index) {
      current.splice(index, 1)
    } else {
      current[index] = token
    }
    row.value = current.length ? current.join(', ') : 'none'
    drawSettingsTabContent()
    scheduleUnifiedSave(id, row.value)
    return
  }
  if (!capturingBind || !bindingsState) return
  const { action, index } = capturingBind
  capturingBind = null
  const current = [...(bindingsState.keys[action] ?? [])]
  if (index === null && current.length && boot.singleKeyActions.includes(action)) {
    drawSettingsTabContent()
    return
  }
  const existingIdx = current.findIndex(k => bindingKeyId(k) === bindingKeyId(token))
  // Replacing a slot with a key that already belongs to the same action
  // removes only the old slot. Never overwrite an unrelated third key.
  if (index === null) {
    if (existingIdx === -1) current.push(token)
  } else if (existingIdx !== -1 && existingIdx !== index) {
    current.splice(index, 1)
  } else {
    current[index] = token
  }
  bindingsState.keys[action] = current
  drawSettingsTabContent()
  void persistBindings('Keybind saved')
}

function renderAppearanceSection(): string {
  const active = detectActivePreset(config.theme)
  const custom = hasCustomTokenOverrides(config.theme)
  const preset = getPreset(active)
  const resolved = resolveEffectiveTokens(config.theme)
  const chips = PALETTE_PRESETS.map(p => {
    const pressed = p.id === active && !custom
    return `<button type="button" class="theme-chip" data-preset="${p.id}" aria-pressed="${pressed}" title="${tx(p.name)} · ${tx(p.tagline)}">
      <span class="theme-chip-dots" aria-hidden="true">
        <span style="background:${p.tokens.bg}"></span>
        <span style="background:${p.tokens.surface}"></span>
        <span style="background:${p.tokens.accent}"></span>
      </span>
      <span class="theme-chip-name">${tx(p.name)}</span>
    </button>`
  }).join('')

  const currentLang = config.language ?? 'en'
  const langSelectHtml = `
    <div class="select-wrap">
      <select id="launcher-language" class="select-native" data-launcher-language="1">
        ${LAUNCHER_LANGUAGES.map(([code, label]) => `<option value="${esc(code)}"${currentLang === code ? ' selected' : ''}>${esc(label)}</option>`).join('')}
      </select>
      <span class="select-chevron">${icons.chevron}</span>
    </div>`

  return `
    <div class="adv-section">
      <h3 class="adv-section-title">${esc(t('Appearance & Language'))}</h3>
      <div class="flat-rows">
        <div class="setting-row" data-row-key="launcher-language">
          <div class="setting-info">
            <div class="setting-label-row">
              <label class="setting-label" for="launcher-language">${esc(t('Launcher Language'))}</label>
            </div>
            <p class="setting-desc">${esc(t('Changes the language of the VODKA launcher interface.'))}</p>
          </div>
          <div class="setting-control-cell wide">${langSelectHtml}</div>
        </div>
        <div class="setting-row" data-row-key="autoCheckUpdates">
          <div class="setting-info">
            <div class="setting-label-row">
              <label class="setting-label" for="auto-check-updates">${esc(t('Check for launcher updates automatically'))}</label>
            </div>
            <p class="setting-desc">${esc(t('Check for a newer version of this launcher when it starts. You can always check manually from the update button.'))}</p>
          </div>
          <div class="setting-control-cell wide">
            <div class="select-wrap">
              <select id="auto-check-updates" class="select-native" data-auto-check="1">
                <option value="on"${config.autoCheckUpdates !== false ? ' selected' : ''}>${esc(t('On'))}</option>
                <option value="off"${config.autoCheckUpdates === false ? ' selected' : ''}>${esc(t('Off'))}</option>
              </select>
              <span class="select-chevron">${icons.chevron}</span>
            </div>
          </div>
        </div>
        <div class="setting-row" data-row-key="autoCheckUpstream">
          <div class="setting-info">
            <div class="setting-label-row">
              <label class="setting-label" for="auto-check-upstream">${esc(t('Check for upstream updates automatically'))}</label>
            </div>
            <p class="setting-desc">${esc(t('Check VODKA and the selected route for newer versions at startup and before launching. Turn off to update only when you press the update button.'))}</p>
          </div>
          <div class="setting-control-cell wide">
            <div class="select-wrap">
              <select id="auto-check-upstream" class="select-native" data-auto-check-upstream="1">
                <option value="on"${config.autoCheckUpstream !== false ? ' selected' : ''}>${esc(t('On'))}</option>
                <option value="off"${config.autoCheckUpstream === false ? ' selected' : ''}>${esc(t('Off'))}</option>
              </select>
              <span class="select-chevron">${icons.chevron}</span>
            </div>
          </div>
        </div>
        <div class="setting-row" data-row-key="uiScale">
          <div class="setting-info">
            <div class="setting-label-row">
              <span class="setting-label">${esc(t('Interface size'))}</span>
            </div>
            <p class="setting-desc">${esc(t('Auto grows the launcher with its window, so a maximized window on a big screen gets bigger text and controls.'))}</p>
          </div>
          <div class="setting-control-cell">${renderUiScaleControl()}</div>
        </div>
        <div class="setting-row" data-row-key="theme">
          <div class="setting-info">
            <div class="setting-label-row">
              <span class="setting-label">${esc(t('Color Theme'))}</span>
            </div>
            <p class="setting-desc">${esc(t('Applies to the VODKA launcher and all in-game overlays (F9 performance HUD, F10 menu, pipeline progress). Default: Ember.'))}</p>
          </div>
          <div class="setting-control-cell">
            <div class="theme-presets-inline" role="group" aria-label="${tx('Color Theme')}">${chips}</div>
          </div>
        </div>
        <div class="setting-row" data-row-key="palette">
          <div class="setting-info">
            <div class="setting-label-row">
              <span class="setting-label">${esc(t('Palette Studio'))}</span>
            </div>
            <p class="setting-desc">${esc(t('Fine-tune individual background, surface, text, and accent colors for both launcher and overlays.'))}</p>
          </div>
          <div class="setting-control-cell">
            <button type="button" class="palette-trigger" id="palette-trigger"
              data-action="open-palette" aria-haspopup="dialog" aria-expanded="${paletteOpen}" aria-controls="palette-drawer">
              <span class="swatch-trio" id="palette-trigger-swatches" aria-hidden="true">
                ${[resolved.bg, resolved.surface, resolved.accent].map(c => `<span class="swatch-dot" style="background:${c}"></span>`).join('')}
              </span>
              <span id="palette-trigger-name">${esc(custom ? `${preset.name} (Custom)` : preset.name)}</span>
            </button>
          </div>
        </div>
      </div>
    </div>`
}

const VICTORY_HOTKEY_FIELDS: [string, string, string][] = [
  ['menu_key', '打开 / 关闭 Bogdy Menu', 'auto → F7'],
  ['clean_key', '干净录制模式（隐藏全部绘制）', 'auto → F8'],
  ['ghost_key', 'Ghost Observer（冻结 + 隐身 + 自由视角）', 'auto → F9'],
  ['noclip_key', 'Noclip 穿墙', 'auto → F11'],
  ['first_person_key', '第一人称视角', 'auto → F5'],
  ['spooner_key', 'Spooner 模式', 'auto → F6'],
  ['waypoint_key', 'Auto Drive 到航点', '默认无'],
  ['undo_teleport_key', '撤销传送', '默认无'],
  ['auto_drive_key', 'Auto Drive', '默认无'],
  ['vehicle_jump_key', '载具跳跃', '默认无'],
  ['restore_character_key', '恢复原角色', '默认无'],
  ['reload_plugins_key', '重新加载插件', '默认无'],
]

function renderVictoryHotkeys(): string {
  const rows = VICTORY_HOTKEY_FIELDS.map(([key, label, hint]) => `<div class="setting-row">
    <div class="setting-info">
      <div class="setting-label-row"><span class="setting-label">${esc(label)}</span></div>
      <p class="setting-desc"><code>${esc(key)}</code> · ${esc(hint)}</p>
    </div>
    <div class="setting-control-cell">
      <input class="select-native" style="min-width:150px" data-victory-hotkey="${esc(key)}" placeholder="${esc(hint)}" spellcheck="false" autocomplete="off" />
    </div>
  </div>`).join('')
  return `<section class="quick-card gbt-section" id="victory-hotkeys">
    <div class="section-head"><h2 class="section-title">${esc(t('Bogdy Menu native hotkeys'))}</h2></div>
    <p class="setting-desc">${esc(t('These are VIctory Bogdy\'s own Bogdy Menu hotkeys, saved in mods\\BogdyMenu\\settings.ini. Leave empty or auto for the automatic key, none for no key; changes apply after restarting the game.'))}</p>
    <div class="flat-rows">${rows}</div>
  </section>`
}

async function fillVictoryHotkeys(): Promise<void> {
  const root = trackState.tracks.find(track => track.id === 'victory')?.root ?? ''
  if (!root) return
  try {
    const values = await invoke<Record<string, string>>('victory_hotkeys', { root })
    for (const input of document.querySelectorAll<HTMLInputElement>('[data-victory-hotkey]')) {
      const key = input.dataset.victoryHotkey!
      input.value = values[key] ?? ''
      input.onchange = async () => {
        const value = input.value.trim()
        try {
          await invoke('set_victory_hotkey', { root, key, value })
          input.value = value
          setNotice('已保存 Bogdy Menu 热键（重启游戏后生效）')
        } catch (error) {
          setNotice(error, true)
        }
      }
    }
  } catch (error) {
    setNotice(error, true)
  }
}

function renderNativeHotkeys(): string {
  const track = trackState.track
  const rows: [string, string][] = []
  if (track === 'victory') {
    rows.push(
      ['F10', '打开游戏内设置菜单（settings.ini）'],
      ['F1', '打开 AMD / 画面设置菜单'],
      ['F3', '切换统计面板'],
    )
  } else {
    const f10 = track === 'morebetter'
      ? '打开 F10 快速侧栏（Quick Side Panel）'
      : track === 'nvidia'
        ? '打开游戏内设置菜单（语言、画面与实时控制编辑器，F10 → 控制 可切换 Classic / Modern / Custom 键位方案）'
        : '打开游戏内设置菜单与实时控制编辑器（图形、质量、控制等全部标签页）'
    const panelKey = vodkaAtLeast('v0.9.0') ? settingValue('panel_key') : 'default'
    rows.push(
      ['F10', f10],
      [panelKey === 'default' ? 'F9' : t(formatChoiceLabel(panelKey)), '性能面板：帧率、帧时间、低帧、显存、管线数等；重复按切换显示档位/隐藏'],
    )
    if (track === 'nvidia') {
      rows.push(
        ['F7', '第一人称视角'],
        ['F11', '切换模拟扳机键（controls.ini 文档）'],
        ['Backspace', '打开 MFG Unlocker 倍率菜单（启用 LARP_MFG_UNLOCKER=1 时）'],
      )
    } else if (track === 'morebetter') {
      rows.push(
        ['Shift+F10', '打开经典设置菜单（Classic Menu）'],
        ['Alt+Enter', '无边框全屏切换'],
        ['Ctrl+F12', '生成隐私清理后的 Bug 报告包（截图、位置、存档、配置、日志）'],
        ['Start+Select', '手柄打开菜单的组合键（默认关闭，可在 F10 → Controls 打开）'],
      )
    } else if (track === 'vodka') {
      rows.push(
        ['F5', '强制步行模式（Force On-Foot）开关'],
        ['F6', '鼠标光标锁定 / 解锁'],
        ['F7', '第一人称视角'],
        ['F8', '切换车辆镜头自动回中（auto / off / on）'],
        ['[ / ]', '降低 / 提高鼠标瞄准灵敏度（AimSensitivity）'],
        ['Alt+Enter', '无边框全屏切换'],
      )
    }
  }
  const note = track === 'victory'
    ? 'F10 / F1 / F3 由 VIctory Bogdy 引擎固定；游戏操作键（bindings.ini）与 Bogdy Menu 热键可在下方修改。'
    : vodkaAtLeast('v0.9.0') ? '可在「显示」中更改性能面板快捷键。其他游戏按键在下方设置。'
    : t('These shortcuts are built into the selected engine and fixed by the upstream project; they cannot be rebound in the launcher. Editable game keys are in the binding section below.')
  return `<section class="quick-card gbt-section">
    <div class="section-head"><h2 class="section-title">${esc(t('In-game native hotkeys'))}</h2></div>
    <p class="setting-desc">${esc(note)}</p>
    ${rows.map(([key, desc]) => `<div class="setting-row"><div class="setting-info"><div class="setting-label-row"><kbd class="kb-key">${esc(key)}</kbd><span class="setting-label">${esc(desc)}</span></div></div></div>`).join('')}
  </section>`
}

function renderKeybindsTab(): string {
  if (bindingsLoading && !bindingsState) {
    return `<div class="empty-state">Loading bindings.ini…</div>`
  }
  if (!bindingsState) {
    return `<div class="empty-state">${esc(bindingsError || 'Could not load bindings.ini.')}
      <div style="margin-top:10px"><button type="button" class="btn sm" data-action="reload-bindings">${icons.refresh}<span>Retry</span></button></div>
    </div>`
  }
  const b = bindingsState
  const aimSliderPct = Math.max(0, Math.min(100, ((b.aimSensitivity - 0.0001) / (0.01 - 0.0001)) * 100))
  const stickSliderPct = Math.max(0, Math.min(100, ((b.sensitivity - 0.01) / (0.5 - 0.01)) * 100))

  const aircraftSwitch = (key: 'aircraftBumperYaw' | 'aircraftTenkeyless', label: string, desc: string) =>
    `<div class="setting-row" data-row-key="${key}"><div class="setting-info">
       <label class="setting-label" for="kb-${key}">${esc(t(label))}</label>
       <p class="setting-desc">${esc(t(desc))}</p></div>
       <label class="switch"><input id="kb-${key}" type="checkbox" data-kb-bool="${key}"${b[key] ? ' checked' : ''}><span class="switch-track"></span></label></div>`
  const groupsHtml = keybindGroups
    .map(group => {
      const rowsHtml = group.actions
        .filter(action => vodkaAtLeast('v0.9.0') || !['AircraftRollLeft', 'AircraftRollRight', 'AircraftFire'].includes(action.key))
        .map(action => {
          const bound = b.keys[action.key] ?? []
          const single = boot.singleKeyActions.includes(action.key)
          const isCapturingHere = capturingBind?.action === action.key
          const pillsHtml = bound
            .map((token, idx) => {
              if (isCapturingHere && capturingBind?.index === idx) {
                return `<span class="kb-capture-box">
                  <span class="kb-capture-prompt">Press key / mouse…</span>
                  <button type="button" class="btn sm ghost" data-kb-bind-esc="1" title="Bind Escape key">Esc</button>
                  <button type="button" class="btn sm ghost" data-kb-cancel="1">Cancel</button>
                </span>`
              }
              return `<span class="kb-pill">
                <button type="button" class="kb-pill-key" data-kb-capture="${esc(action.key)}" data-kb-index="${idx}" title="Click to rebind (${esc(token)})">${esc(formatKeyLabel(token))}</button>
                <button type="button" class="kb-pill-remove" data-kb-remove="${esc(action.key)}" data-kb-index="${idx}" aria-label="Remove ${esc(token)} from ${esc(action.label)}">${icons.close}</button>
              </span>`
            })
            .join('')

          const addCaptureHtml =
            isCapturingHere && capturingBind?.index === null
              ? `<span class="kb-capture-box">
                  <span class="kb-capture-prompt">Press key / mouse…</span>
                  <button type="button" class="btn sm ghost" data-kb-bind-esc="1" title="Bind Escape key">Esc</button>
                  <button type="button" class="btn sm ghost" data-kb-cancel="1">Cancel</button>
                </span>`
              : `<button type="button" class="kb-add-btn" data-kb-capture="${esc(action.key)}">${bound.length ? '+ Add' : '+ Bind'}</button>`

          return `
            <div class="setting-row">
              <div class="setting-info">
                <div class="setting-label-row">
                  <span class="setting-label">${esc(action.label)}</span>
                  <span class="kb-pad-tag">${esc(action.pad)}</span>
                </div>
                <p class="setting-desc">${esc(action.description)}</p>
              </div>
              <div class="setting-control-cell">
                <div class="kb-pills">${pillsHtml}${single && bound.length ? '' : addCaptureHtml}</div>
              </div>
            </div>`
        })
        .join('')

      if (group.collapsible) {
        return `
          <details class="card adv-disclosure" id="kb-look-disclosure"${lookKeysOpen ? ' open' : ''}>
            <summary>
              <span class="card-head-left">
                <span class="card-title">${esc(group.title)}</span>
                <span class="card-subtitle">Hold Alt + mouse or use I/J/K/L for 360° minigames (hotwiring, lockpicking, fishing)</span>
              </span>
              <span class="chevron">${icons.chevron}</span>
            </summary>
            <div class="flat-rows inset">${rowsHtml}</div>
          </details>`
      }

      return `
        <div class="adv-section">
          <h3 class="adv-section-title">${esc(group.title)}</h3>
          <div class="flat-rows">
            ${vodkaAtLeast('v0.9.0') && group.actions.some(a => a.key === 'AircraftYawLeft')
              ? aircraftSwitch('aircraftBumperYaw', 'Aircraft Bumper Yaw', 'Classic PC flight layout for keyboard, Xbox and DualSense. Controller remapping requires Extra PC keys.') +
                aircraftSwitch('aircraftTenkeyless', 'Aircraft Tenkeyless', 'While piloting, use keyboard look keys for pitch and roll (I/K and J/L by default).') : ''}
            ${rowsHtml}
          </div>
        </div>`
    })
    .join('')

  return `
    <div class="kb-toolbar">
      <div class="kb-toolbar-meta">
        <span class="kb-toolbar-path" title="${esc(bindingsPath)}">${esc(bindingsPath || 'bindings.ini')}${bindingsExists ? '' : ' (will be created on edit)'}</span>
        <span class="kb-toolbar-hint">Click any binding to rebind with keyboard, mouse buttons (LMB–MB5), or scroll wheel. Esc cancels capture.</span>
      </div>
      <button type="button" class="btn sm ghost" data-action="reload-bindings" title="Reload bindings.ini from disk">
        ${icons.refresh}<span>Reload</span>
      </button>
    </div>

    <div class="callout">
      <div class="callout-body">
        <span class="callout-icon">${icons.info}</span>
        <span class="callout-text"><strong>In-game preset: Classic.</strong> Make sure GTA VI's in-game controller scheme (<strong>Pause → Settings → Controls</strong>) is set to <strong>Classic</strong> so <strong>Shift</strong> sprints, <strong>Ctrl</strong> crouches, <strong>Space</strong> jumps, and PC key prompts match your bindings.</span>
      </div>
    </div>

    ${selectedVodka() ? '' : `<div class="adv-section">
      <h3 class="adv-section-title">DualSense Controller</h3>
      <div class="flat-rows">${dualsenseFields.map(renderFieldByKey).join('')}</div>
    </div>`}

    <div class="adv-section">
      <h3 class="adv-section-title">Mouse, Aim &amp; Sprint</h3>
      <div class="flat-rows">
        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label-row"><span class="setting-label">Native 1:1 Mouse Aim</span></div>
            <p class="setting-desc">Hooks the game camera for raw 1:1 mouse input without stick acceleration.</p>
          </div>
          <div class="setting-control-cell">
            <label class="switch">
              <input type="checkbox" data-kb-bool="nativeAim"${b.nativeAim ? ' checked' : ''}>
              <span class="switch-track"></span>
            </label>
          </div>
        </div>

        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label-row"><span class="setting-label">1:1 Aim Sensitivity</span></div>
            <p class="setting-desc">Radians per mouse count when Native 1:1 Aim is enabled (default 0.0015).</p>
          </div>
          <div class="setting-control-cell">
            <div class="kb-sens-control">
              <input type="range" class="range" data-kb-range="aimSensitivity" min="0.0001" max="0.01" step="0.0001"
                value="${Math.min(0.01, Math.max(0.0001, b.aimSensitivity))}" style="--fill:${aimSliderPct}%">
              <input type="number" class="input num" data-kb-num="aimSensitivity" min="0.00005" max="0.05" step="0.0001"
                value="${b.aimSensitivity}">
            </div>
          </div>
        </div>

        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label-row"><span class="setting-label">Stick Look Sensitivity</span></div>
            <p class="setting-desc">Fallback right-stick deflection per pixel when Native Aim is off or in weapon wheel (default 0.135).</p>
          </div>
          <div class="setting-control-cell">
            <div class="kb-sens-control">
              <input type="range" class="range" data-kb-range="sensitivity" min="0.01" max="0.5" step="0.005"
                value="${Math.min(0.5, Math.max(0.01, b.sensitivity))}" style="--fill:${stickSliderPct}%">
              <input type="number" class="input num" data-kb-num="sensitivity" min="0.005" max="5" step="0.005"
                value="${b.sensitivity}">
            </div>
          </div>
        </div>

        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label-row"><span class="setting-label">Invert Y-Axis</span></div>
            <p class="setting-desc">Swaps vertical up and down look direction for 1:1 mouse aim.</p>
          </div>
          <div class="setting-control-cell">
            <label class="switch">
              <input type="checkbox" data-kb-bool="invertY"${b.invertY ? ' checked' : ''}>
              <span class="switch-track"></span>
            </label>
          </div>
        </div>

        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label-row"><span class="setting-label">Menu &amp; Map Mouse Cursor</span></div>
            <p class="setting-desc">Enables hover selection, left/right click, wheel scroll, and map dragging with the mouse.</p>
          </div>
          <div class="setting-control-cell">
            <label class="switch">
              <input type="checkbox" data-kb-bool="menuMouse"${b.menuMouse ? ' checked' : ''}>
              <span class="switch-track"></span>
            </label>
          </div>
        </div>

        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label-row"><span class="setting-label">On-Screen Button Prompts</span></div>
            <p class="setting-desc">Shows PC keyboard key caps matching your bindings.ini, PlayStation symbols, or Xbox icons (applies on next launch).</p>
          </div>
          <div class="setting-control-cell">
            <div class="segmented" role="radiogroup" aria-label="Button Prompts">${promptStyleOptions
              .map(
                opt =>
                  `<button type="button" class="seg-btn" data-kb-prompts="${esc(opt.value)}" aria-pressed="${b.prompts === opt.value}">${esc(opt.label)}</button>`,
              )
              .join('')}</div>
          </div>
        </div>

        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label-row"><span class="setting-label">Native PC Actions</span></div>
            <p class="setting-desc">Hooks GTA VI's native control system for H headlights, G quick-throw, X shoulder swap, Ctrl dive, RMB drive-by aim, and 0 ms minigame detection.</p>
          </div>
          <div class="setting-control-cell">
            <label class="switch">
              <input type="checkbox" data-kb-bool="nativeActions"${b.nativeActions ? ' checked' : ''}>
              <span class="switch-track"></span>
            </label>
          </div>
        </div>

        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label-row"><span class="setting-label">Scroll-Wheel Weapon Switch</span></div>
            <p class="setting-desc">Scroll wheel cycles weapons on foot and items inside the Weapon Wheel (Map zoom and Menus unaffected).</p>
          </div>
          <div class="setting-control-cell">
            <label class="switch">
              <input type="checkbox" data-kb-bool="wheelWeaponSwitch"${b.wheelWeaponSwitch ? ' checked' : ''}>
              <span class="switch-track"></span>
            </label>
          </div>
        </div>

        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label-row"><span class="setting-label">Per-Seat Keyboard Driving &amp; Aircraft</span></div>
            <p class="setting-desc">W/S gas &amp; brake, Space handbrake (cars) / boat jump (boats) / Auto Drive (Cinematic), Q/E aircraft yaw. F5 toggles off live.</p>
          </div>
          <div class="setting-control-cell">
            <label class="switch">
              <input type="checkbox" data-kb-bool="keyboardDriving"${b.keyboardDriving ? ' checked' : ''}>
              <span class="switch-track"></span>
            </label>
          </div>
        </div>

        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label-row"><span class="setting-label">Vehicle Camera Auto-Center</span></div>
            <p class="setting-desc">Auto holds the camera free for 1.5s after mouse motion (GTA V PC feel). F8 cycles live in-game.</p>
          </div>
          <div class="setting-control-cell">
            <div class="segmented" role="radiogroup" aria-label="Vehicle Camera Auto-Center">${autoCenterOptions
              .map(
                opt =>
                  `<button type="button" class="seg-btn" data-kb-autocenter="${esc(opt.value)}" aria-pressed="${b.vehicleAutoCenter === opt.value}">${esc(opt.label)}</button>`,
              )
              .join('')}</div>
          </div>
        </div>

        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label-row"><span class="setting-label">Sprint Mode</span></div>
            <p class="setting-desc">Only used if you bind an extra Auto-Sprint key (Shift already sprints on Classic via A).</p>
          </div>
          <div class="setting-control-cell">
            <div class="segmented" role="radiogroup" aria-label="Sprint Mode">${sprintModeOptions
              .map(
                opt =>
                  `<button type="button" class="seg-btn" data-kb-sprint="${esc(opt.value)}" aria-pressed="${b.sprintMode === opt.value}">${esc(opt.label)}</button>`,
              )
              .join('')}</div>
          </div>
        </div>
      </div>
    </div>

    ${groupsHtml}`
}

async function refreshUnifiedInput(showError = false): Promise<void> {
  if (unifiedInputLoading) return
  if (!config.paths.gameDir) {
    unifiedInput = undefined
    unifiedInputError = '请先设置游戏目录'
    if (tab === 'Settings' && (settingsTab === 'keybinds' || settingsTab === 'controls')) drawSettingsTabContent()
    return
  }
  unifiedInputLoading = true
  try {
    // Non-locking inspect command: merely opening the keybinds tab must not occupy the
    // exclusive workspace lock and race a track switch/install.
    unifiedInput = await invoke<UnifiedStatus>('unified_input_status', {
      arg: JSON.stringify({op: 'unified-input-inspect', track: trackState.track}),
      game: config.paths.gameDir,
    })
    unifiedInputError = ''
  } catch (error) {
    unifiedInputError = error instanceof Error ? error.message : String(error)
    if (showError) setNotice(error, true)
  } finally {
    unifiedInputLoading = false
  }
  if (tab === 'Settings' && (settingsTab === 'keybinds' || settingsTab === 'controls')) drawSettingsTabContent()
}

function unifiedLabelParts(label: string): [string, string] {
  const m = label.match(/^([^（]+)（(.+)）$/)
  return m ? [m[1].trim(), m[2].trim()] : [label, '']
}

function parseUnifiedKeys(value: string): string[] {
  const v = (value || '').trim()
  if (!v || v.toLowerCase() === 'none' || v.toLowerCase() === 'unbound') return []
  return v.split(',').map(part => part.trim()).filter(Boolean)
}

function updateUnifiedRow(id: string, value: string): void {
  const row = unifiedInput?.rows?.find(r => r.id === id)
  if (row) row.value = value
  drawSettingsTabContent()
  scheduleUnifiedSave(id, value)
}

function scheduleUnifiedSave(id: string, value: string): void {
  unifiedPendingChanges[id] = value
  window.clearTimeout(unifiedSaveTimer)
  unifiedSaveTimer = window.setTimeout(() => { void persistUnifiedChanges() }, 180)
}

function persistUnifiedChanges(): Promise<void> {
  window.clearTimeout(unifiedSaveTimer)
  unifiedSaveTimer = undefined
  const changes = unifiedPendingChanges
  unifiedPendingChanges = {}
  if (!Object.keys(changes).length) return unifiedSaveQueue
  unifiedSaveQueue = unifiedSaveQueue.then(async () => {
    try {
      const request = workRequest(trackCall, trackState.track)
      const status = await request<UnifiedStatus>('unified-input-save', { changes })
      unifiedInput = status
      if (unifiedInput.rows) {
        for (const row of unifiedInput.rows) {
          const pending = unifiedPendingChanges[row.id]
          if (pending !== undefined) row.value = pending
        }
      }
      unifiedInputError = ''
    } catch (error) {
      unifiedInputError = error instanceof Error ? error.message : String(error)
      setNotice(error, true)
    }
    if (tab === 'Settings' && (settingsTab === 'keybinds' || settingsTab === 'controls')) drawSettingsTabContent()
  })
  return unifiedSaveQueue
}

async function flushUnifiedSaves(): Promise<void> {
  if (unifiedSaveTimer !== undefined) {
    window.clearTimeout(unifiedSaveTimer)
    unifiedSaveTimer = undefined
  }
  if (Object.keys(unifiedPendingChanges).length) await persistUnifiedChanges()
  await unifiedSaveQueue
}

async function unifiedAction(op: 'unified-input-toggle' | 'unified-input-reset' | 'unified-input-apply', value?: string): Promise<void> {
  capturingBind = null
  capturingUnified = null
  await flushUnifiedSaves()
  unifiedInputLoading = true
  try {
    const request = workRequest(trackCall, trackState.track)
    unifiedInput = await request<UnifiedStatus>(op, value === undefined ? {} : { value })
    unifiedInputError = ''
  } catch (error) {
    unifiedInputError = error instanceof Error ? error.message : String(error)
    setNotice(error, true)
  } finally {
    unifiedInputLoading = false
  }
  if (unifiedInput && !unifiedInput.enabled) {
    const official = trackState.tracks.find(t => t.id === trackState.track)?.officialKeys === true
    if (!official) void refreshBindings(true)
  }
  if (tab === 'Settings' && (settingsTab === 'keybinds' || settingsTab === 'controls')) drawSettingsTabContent()
}

function renderUnifiedBindRow(action: { id: string; pad: string }, row: UnifiedRow | undefined): string {
  const [label, hint] = unifiedLabelParts(row?.label ?? action.id)
  const bound = parseUnifiedKeys(row?.value ?? 'none')
  const isCapturingHere = capturingUnified?.id === action.id
  const pillsHtml = bound.map((token, idx) => {
    if (isCapturingHere && capturingUnified?.index === idx) {
      return `<span class="kb-capture-box">
        <span class="kb-capture-prompt">请按键盘或鼠标键…</span>
        <button type="button" class="btn sm ghost" data-kb-bind-esc="1" title="绑定 Esc 键">Esc</button>
        <button type="button" class="btn sm ghost" data-kb-cancel="1">取消</button>
      </span>`
    }
    return `<span class="kb-pill">
      <button type="button" class="kb-pill-key" data-kb-capture="${esc(action.id)}" data-kb-index="${idx}" data-kb-unified="1" title="点击重新绑定（${esc(token)}）">${esc(formatKeyLabel(token))}</button>
      <button type="button" class="kb-pill-remove" data-kb-remove="${esc(action.id)}" data-kb-index="${idx}" data-kb-unified="1" aria-label="移除 ${esc(token)}">${icons.close}</button>
    </span>`
  }).join('')
  const addHtml = isCapturingHere && capturingUnified?.index === null
    ? `<span class="kb-capture-box">
        <span class="kb-capture-prompt">请按键盘或鼠标键…</span>
        <button type="button" class="btn sm ghost" data-kb-bind-esc="1" title="绑定 Esc 键">Esc</button>
        <button type="button" class="btn sm ghost" data-kb-cancel="1">取消</button>
      </span>`
    : `<button type="button" class="kb-add-btn" data-kb-capture="${esc(action.id)}" data-kb-unified="1">${bound.length ? '+ 添加' : '+ 绑定'}</button>`
  return `<div class="setting-row">
    <div class="setting-info">
      <div class="setting-label-row">
        <span class="setting-label">${esc(label)}</span>
        <span class="kb-pad-tag">${esc(action.pad)}</span>
      </div>
      <p class="setting-desc">${esc(hint || '统一语义键；各线路按自身引擎接口映射。')}</p>
    </div>
    <div class="setting-control-cell"><div class="kb-pills">${pillsHtml}${addHtml}</div></div>
  </div>`
}

function renderUnifiedSection(): string {
  const st = unifiedInput
  if (!st) {
    if (unifiedInputLoading) return '<div class="empty-state">正在读取统一键位…</div>'
    const message = unifiedInputError || '无法读取统一键位状态。'
    return `<div class="empty-state">${esc(message)}
      <div style="margin-top:10px"><button type="button" class="btn sm" data-action="unified-reload">${icons.refresh}<span>重试</span></button></div>
    </div>`
  }
  const enabled = st.enabled
  const busy = unifiedInputLoading
  const current = st.tracks.find(t => t.id === trackState.track)
  const installed = st.tracks.filter(t => t.installed)
  const others = installed.filter(t => t.id !== trackState.track)
  const flag = st.rows?.find(r => r.id === 'Vehicle.keyboard_driving')
  const [drivingLabel, drivingHint] = unifiedLabelParts(flag?.label ?? '键盘驾驶（载具）')
  let html = '<div id="unified-input-section">'
  html += `<div class="kb-toolbar">
    <div class="kb-toolbar-meta">
      <span class="kb-toolbar-path" title="${esc(st.profile)}">${esc(st.profile)}</span>
      <span class="kb-toolbar-hint">点击任意键位即可用键盘、鼠标键（LMB–MB5）或滚轮重新绑定；Esc 取消录入。</span>
    </div>
    <div class="gbt-tools">
      <button type="button" class="btn sm ghost" data-action="unified-reload"${busy ? ' disabled' : ''}>${icons.refresh}<span>重新加载</span></button>
      <button type="button" class="btn sm ghost" data-action="unified-reset"${busy ? ' disabled' : ''}>恢复默认</button>
      <button type="button" class="btn sm ghost" data-action="unified-apply"${busy || !enabled ? ' disabled' : ''}>重新生成</button>
    </div>
  </div>`
  html += `<div class="callout"><div class="callout-body"><span class="callout-icon">${icons.info}</span><span class="callout-text"><strong>统一键位</strong>以游戏动作命名，各线路按自身真实接口生成原生文件。保存后自动写入；关闭时恢复原文件。备份位于 <code>seting\\backups</code>。</span></div></div>`
  if (unifiedInputError) html += `<p class="setting-desc" role="alert">${esc(unifiedInputError)}</p>`
  if (st.error) html += `<p class="setting-desc" role="alert">${esc(st.error)}</p>`
  html += '<div class="adv-section"><h3 class="adv-section-title">统一键位</h3><div class="flat-rows">'
  html += `<div class="setting-row">
    <div class="setting-info">
      <div class="setting-label-row"><span class="setting-label">启用统一键位</span></div>
      <p class="setting-desc">默认开启。关闭后恢复各线路原有键位文件，并在下方显示原生键位编辑器。</p>
    </div>
    <div class="setting-control-cell">
      <label class="switch"><input id="unified-input-enabled" type="checkbox" data-unified-enabled="1"${enabled ? ' checked' : ''}${busy ? ' disabled' : ''}><span class="switch-track"></span></label>
    </div>
  </div>`
  if (enabled) {
    if (flag) {
      html += `<div class="setting-row">
        <div class="setting-info">
          <div class="setting-label-row"><span class="setting-label">${esc(drivingLabel)}</span></div>
          <p class="setting-desc">启用后 W/S 为载具油门刹车、A/D 为转向；各线路支持情况见适配状态。</p>
        </div>
        <div class="setting-control-cell">
          <label class="switch"><input id="unified-keyboard-driving" type="checkbox" data-unified-bool="Vehicle.keyboard_driving"${flag.value === '1' ? ' checked' : ''}${busy ? ' disabled' : ''}><span class="switch-track"></span></label>
        </div>
      </div>`
    }
    if (current) {
      html += `<div class="setting-row">
        <div class="setting-info">
          <div class="setting-label-row"><span class="setting-label">当前线路适配 · ${esc(current.name)}</span></div>
          <p class="setting-desc">${current.status === 'ok' ? '已生成' : esc(current.message || current.status)}${current.file ? ' · ' + esc(current.file) : ''}</p>
          ${current.unsupported.length ? `<p class="setting-desc">不支持 / 未适配：${esc(current.unsupported.join('；'))}</p>` : ''}
        </div>
      </div>`
    } else {
      html += '<p class="setting-desc">当前线路未安装；生成时会写入所有已安装线路。</p>'
    }
  }
  html += '</div></div>'
  if (enabled) {
    if (!installed.length) {
      html += '<p class="setting-desc">未安装任何线路；安装后首次生成时会迁移现有键位。</p>'
    } else {
      const rowsById = new Map((st.rows ?? []).map(r => [r.id, r]))
      html += unifiedBindGroups.map(group => {
        const groupRows = group.actions.map(action => renderUnifiedBindRow(action, rowsById.get(action.id))).join('')
        if (group.collapsible) {
          return `<details class="card adv-disclosure" id="unified-look-disclosure"${lookKeysOpen ? ' open' : ''}>
            <summary><span class="card-head-left"><span class="card-title">${esc(group.title)}</span><span class="card-subtitle">右摇杆、鼠标拖动与视角键</span></span><span class="chevron">${icons.chevron}</span></summary>
            <div class="flat-rows inset">${groupRows}</div>
          </details>`
        }
        return `<div class="adv-section"><h3 class="adv-section-title">${esc(group.title)}</h3><div class="flat-rows">${groupRows}</div></div>`
      }).join('')
    }
    if (current && current.notes?.length) {
      html += `<details class="card adv-disclosure" id="unified-current-notes"><summary><span class="card-head-left"><span class="card-title">当前线路说明</span><span class="card-subtitle">映射限制与实现备注</span></span><span class="chevron">${icons.chevron}</span></summary><div class="flat-rows inset"><div class="setting-row"><div class="setting-info"><p class="setting-desc">${esc(current.notes.join('；'))}</p></div></div></div></details>`
    }
    if (others.length) {
      html += `<details class="card adv-disclosure" id="unified-other-status"><summary><span class="card-head-left"><span class="card-title">其他已安装线路</span><span class="card-subtitle">${others.length} 条 · 适配状态与限制</span></span><span class="chevron">${icons.chevron}</span></summary><div class="flat-rows inset">`
      for (const t of others) {
        html += `<div class="setting-row"><div class="setting-info"><div class="setting-label-row"><span class="setting-label">${esc(t.name)}</span><span class="kb-pad-tag">${esc(t.status)}</span></div><p class="setting-desc">${esc(t.file || '')}${t.unsupported.length ? ' · 限制：' + esc(t.unsupported.join('；')) : ''}</p></div></div>`
      }
      html += '</div></details>'
    }
  } else {
    html += '<p class="setting-desc">统一键位已关闭。当前线路的原生键位编辑器在下方可用；重新开启后会重新生成并备份原文件。</p>'
  }
  html += '</div>'
  return html
}

const tx = (key: string, ...args: (string | number)[]) => esc(t(key, ...args))
const selector = createSelector({
  get definitions() { return definitions },
  get bindingsState() { return bindingsState },
  get config() { return config },
  get boot() { return boot },
  get legacy() { return !selectedVodka() },
  formatSliderReadout, selectedFrameGenProvider, settingValue, getFieldDimState,
  currentFit: currentVramFit, isIntelGpu, isNvidiaGpu,
})

function activeCategories() {
  return selectedVodka() ? categories : settingsTabs
}

function sectionGroups(id: SettingsTab): Group[] {
  if (usingForeignSettings()) {
    return id === 'graphics' || id === 'upscaling' || id === 'advanced' ? [['', foreignKeys(id)]] : []
  }
  if (trackState.track === 'victory') return []
  const sections: Group[] = selectedVodka() ? [...(groups[id] ?? [])]
    : id === 'graphics' ? [['', graphicsTabFields], ['Effects', postfxFields], ['World & Performance', worldFields]]
    : id === 'upscaling' ? [['', upscalingTabFields]]
    : id === 'advanced' ? [['Performance', advancedEngineFields], ['Overrides', advancedOverrideFields]]
    : id === 'game' ? [['General', gameTabLaunchFields]] : []
  if (id === 'advanced') {
    const raw = [...definitions.values()].filter(def => def.advanced)
    for (const group of advancedGroups) {
      sections.push([group, raw.filter(def => advancedGroup(def) === group).map(def => def.key)])
    }
  }
  return sections
}

function groupedFields(id: SettingsTab, filtering = false): string {
  return sectionGroups(id).map(([label, keys]) => {
    const rows = keys.filter(key => {
      if (!selectedVodka()) return true
      if (key === 'rain_fix' && settingValue(key) === 'default') return false
      if (filtering) return true
      if (hdrSliderFields.includes(key) && settingValue('hdr') !== 'on') return false
      if (key === 'panel_scale' && !config.launch.perfOverlay) return false
      return key !== 'useMfgUnlocker' || !getFieldDimState(key).disabled
    }).map(renderFieldByKey).join('')
    if (!rows) return ''
    const heading = label && label !== 'Preset' ? `<h3 class="adv-section-title">${tx(label)}</h3>` : ''
    return `<div class="adv-section">${heading}<div class="flat-rows">${rows}</div></div>`
  }).join('')
}

function fillSettingsSection(host: HTMLElement): void {
  if (trackState.track === 'victory' && settingsTab !== 'game') {
    const notice = `<div class="callout" role="note"><div class="callout-body"><span class="callout-icon">${icons.info}</span><p class="callout-text">VIctory Bogdy 由本启动器直接下载并启动引擎。图形与引擎设置由游戏内菜单管理（<kbd>F10</kbd> 设置菜单、<kbd>F1</kbd> 画面选项、<kbd>F3</kbd> 统计面板）；Bogdy Menu 的原生热键可在「按键绑定」页修改。</p></div></div>`
    if (settingsTab !== 'keybinds') {
      host.innerHTML = notice
      return
    }
    if (!unifiedInput && !unifiedInputLoading) void refreshUnifiedInput()
    const unifiedOn = unifiedInput?.enabled !== false
    if (!unifiedOn && !bindingsState && !bindingsLoading && !bindingsError) void refreshBindings()
    host.innerHTML = notice + '<div class="custom-bindings">' + renderNativeHotkeys() + renderUnifiedSection() + (unifiedOn ? '' : toolCard('当前线路输入设置', [['input', '键盘、鼠标与手柄映射']]) + renderKeybindsTab()) + renderVictoryHotkeys() + '</div>'
    void fillVictoryHotkeys()
    return
  }

  if (settingsTab === 'keybinds' || settingsTab === 'controls') {
    if (!unifiedInput && !unifiedInputLoading) void refreshUnifiedInput()
    const unifiedOn = unifiedInput?.enabled !== false
    if (!unifiedOn && !bindingsState && !bindingsLoading && !bindingsError) {
      void refreshBindings()
    }
    const official = trackState.tracks.find(track => track.id === trackState.track)?.officialKeys === true
    host.innerHTML = groupedFields('controls') + '<div class="custom-bindings">' + renderNativeHotkeys() + renderUnifiedSection() + (unifiedOn ? '' : toolCard('当前线路输入设置', [['input', '键盘、鼠标与手柄映射']]) + (official ? '' : renderKeybindsTab())) + '</div>'
    return
  }

  if (settingsTab === 'launcher' || (!selectedVodka() && settingsTab === 'game')) {
    host.innerHTML = `
      <div class="flat-rows">
        ${selectedVodka() ? groupedFields('launcher') : (usingForeignSettings() || trackState.track === 'victory' ? [] : gameTabLaunchFields).map(renderFieldByKey).join('')}
      </div>
      ${renderAppearanceSection()}
      <div class="adv-section">
        <h3 class="adv-section-title">${esc(t('Paths & Driver Profile'))}</h3>
        <div class="flat-rows">
          ${gameTabPathKeys.map(renderPathSettingRow).join('')}
          ${selectedVodka()?.installed ? `<div class="setting-row">
            <div class="setting-info"><span class="setting-label">VODKA 旧版本</span>
            <p class="setting-desc">选择更早的正式版并查看版本说明。</p></div>
            <button type="button" class="btn sm" data-action="gbt-previous-versions">选择旧版本</button>
          </div>` : ''}
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-label-row">
                <span class="setting-label">快速开始</span>
              </div>
              <p class="setting-desc">在桌面创建「GTA6 快速开始」快捷方式。双击会跳过启动器界面，直接启动当前线路的游戏。</p>
            </div>
            <div class="setting-control-cell">
              <button type="button" class="btn sm" data-action="gbt-quick-play">创建快捷方式</button>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-label-row">
                <span class="setting-label">存档备份</span>
              </div>
              <p class="setting-desc">备份剧情存档到启动器的 save-backups 文件夹。恢复前会自动备份当前存档，不改设置和其他文件。</p>
            </div>
            <div class="setting-control-cell">
              <button type="button" class="btn sm" data-action="gbt-save-backup">备份存档</button>
              <button type="button" class="btn sm" data-action="gbt-save-restore">恢复最近备份</button>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-label-row">
                <span class="setting-label">NVIDIA 驱动着色器配置</span>
              </div>
              <p class="setting-desc">通过 <code>vodka nvprofile</code> 调整 NVIDIA 驱动设置，可能需要管理员权限。</p>
            </div>
            <div class="setting-control-cell">
              <button type="button" class="btn sm" data-process="profile">${icons.spark}<span>应用 NVIDIA 配置</span></button>
            </div>
          </div>
        </div>
      </div>`
    return
  }

  host.innerHTML = groupedFields(settingsTab)
  if (settingsTab === 'advanced' && !usingForeignSettings()) {
    host.insertAdjacentHTML('beforeend', renderPathSettingRow('shaderReplace'))
    const firstRaw = host.querySelector('.adv-section:has([data-row-key="bvh_quality"])')
    firstRaw?.insertAdjacentHTML('beforebegin', `<div class="experimental-warning" role="note">
      <strong>${tx('Untested engine settings')}</strong>${tx('Untested on PC. May cause rendering errors.')}</div>`)
  }
}

function showPresetInfo(id?: string) {
  const info = el('row-info')
  if (!info) return
  const preset = QUALITY_PRESETS.find(item => item.id === id)
  document.querySelector('.setting-row.focused')?.classList.remove('focused')
  const facts = ['upscaler_mode', 'texture_detail', 'draw_scale', 'crowd_density', 'traffic_density']
  const settings = preset ? qualityPresetEdit(preset.id) : {}
  info.innerHTML = `<h2>${tx(preset?.label ?? 'Custom')}</h2><p>${tx(preset?.hint ?? 'Your own mix of the settings below.')}</p>
    <dl class="costs">${facts.map(key => `<div><dt>${esc(vramControlLabel(key))}</dt><dd>${esc(vramChoiceLabel(settings[key] ?? settingValue(key)))}</dd></div>`).join('')}</dl>`
}

function drawPresets(show: boolean) {
  const host = el('graphics-top')!
  host.hidden = !show
  if (!show) { host.replaceChildren(); return }
  const preset = QUALITY_PRESETS.find(item => qualityPresetMatches(item.id))
  const fit = currentVramFit()
  const gpu = compactGpuName(hardware?.gpu)
  const verdict = fit.verdict === 'over' ? '{0} needs more VRAM than your {1} has'
    : fit.verdict === 'tight' ? '{0} only just fits your {1}' : '{0} fits your {1}'
  const title = fit.budget_gb && vramFitAvailable() ? t(verdict, t(preset?.label ?? 'Custom'), gpu) : t('Quality preset')
  host.innerHTML = `<div class="verdict"><h1>${esc(title)}</h1>${presetUndo && presetUndoTrack === trackState.track ? renderPresetUndoButtonHtml() : ''}</div>
    <div class="looks" role="radiogroup" aria-label="${tx('Quality preset')}">
      ${QUALITY_PRESETS.map(item => `<button type="button" class="look" role="radio" id="graphics-${item.id}"
        data-quality-preset="${item.id}" data-profile="${item.id}" aria-checked="${item === preset}" title="${tx(item.hint)}"
        tabindex="${item.id === (preset?.id ?? 'balanced') ? 0 : -1}"><canvas width="264" height="264" data-art="${item.id}" aria-hidden="true"></canvas><span>${tx(item.label)}</span></button>`).join('')}
      <span class="look custom" role="radio" data-profile="custom" aria-disabled="true" aria-checked="${!preset}"><span>${tx('Custom')}</span></span>
    </div>`
  drawArt()
  showPresetInfo(preset?.id)
}

function drawSettingsTabContent(): void {
  const host = el('settings-content')
  if (!host) return
  const terms = searchTerms(globalSearch)
  const filtering = changedOnly || !!terms.length
  const scroller = el('settings-scroll')!
  const viewKey = `${trackState.track}|${settingsTab}|${changedOnly}|${globalSearch}`
  const sameView = host.dataset.viewKey === viewKey
  const previous = sameView && host.querySelector<HTMLElement>('.focused')?.dataset.rowKey
  const scroll = sameView ? scroller.scrollTop : 0
  host.dataset.viewKey = viewKey
  const input = el<HTMLInputElement>('settings-global-search')!
  if (input.value !== globalSearch) input.value = globalSearch
  el('search-clear')!.hidden = !globalSearch
  const changed = new Set<string>()
  for (const {id} of activeCategories()) {
    for (const [, keys] of sectionGroups(id)) {
      for (const key of keys) {
        if (supportsField(key) && (definitions.has(key) || key in boot.defaultLaunch) && isFieldModified(key)) changed.add(key)
      }
    }
    const btn = el('category-' + id)
    if (!btn) continue
    const active = id === settingsTab && !filtering
    btn.setAttribute('aria-selected', String(active))
    if (active) {
      const marker = btn.parentElement!.querySelector<HTMLElement>('.ul')!
      marker.style.setProperty('--w', btn.offsetWidth + 'px')
      marker.style.setProperty('--x', btn.offsetLeft + 'px')
    }
  }
  el('changed-count')!.textContent = `(${changed.size})`
  el('changed-filter')!.setAttribute('aria-pressed', String(changedOnly))
  el('changed-filter')!.hidden = trackState.track === 'victory'
  el('reset-tab-btn')!.hidden = filtering || trackState.track === 'victory' || (!selectedVodka() && settingsTab === 'game')
  el('reload-ini')!.hidden = settingsTab !== 'advanced'
  el('settings-scroll')!.parentElement?.classList.toggle('is-filtering', filtering)
  drawPresets(!filtering && settingsTab === 'graphics' && !usingForeignSettings() && trackState.track !== 'victory')
  host.replaceChildren()
  if (filtering) {
    for (const {id, label} of activeCategories()) {
      const block = document.createElement('section')
      block.className = 'settings-group'
      block.innerHTML = groupedFields(id, true)
      for (const row of block.querySelectorAll<HTMLElement>('.setting-row')) {
        const key = row.dataset.rowKey!
        if ((changedOnly && !changed.has(key)) || (terms.length && !filterRow(row, key, definitions.get(key), terms, label))) row.remove()
      }
      for (const group of block.querySelectorAll('.adv-section')) if (!group.querySelector('.setting-row')) group.remove()
      if (!block.querySelector('.setting-row')) continue
      block.insertAdjacentHTML('afterbegin', `<h2>${tx(label)}</h2>`)
      host.append(block)
    }
    if (!host.childElementCount) host.innerHTML = `<div class="empty-state">${terms.length ? tx('No settings match “{0}”.', globalSearch) : tx('All settings are at default.')}</div>`
  } else {
    const block = document.createElement('section')
    block.className = 'settings-group'
    host.append(block)
    fillSettingsSection(block)
  }
  const rows = [...host.querySelectorAll<HTMLElement>('.setting-row')]
  for (const [i,row] of rows.entries()) {
    const key = row.dataset.rowKey ?? row.dataset.pathRow ?? `custom-${i}`
    row.dataset.rowKey = key
    if (key.startsWith('custom-')) {
      row.id = 'row-' + key
      row.tabIndex = -1
    } else selector.prepareRow(row, key)
    if (key === 'console' && hardware?.vramBytes && hardware.vramBytes < 11.5 * 2 ** 30) {
      row.querySelector('.setting-info')?.insertAdjacentHTML('beforeend',
        `<p class="setting-desc">PS5 Pro · ${tx('Needs 12 GB VRAM')}</p>`)
    }
    if ((key === 'ray_reconstruction' || key === 'dlssInt8') && vodkaAtLeast('v0.9.0') &&
        !row.classList.contains('is-dimmed') && suggestInt8(config.launch, hardware, settingValue('ray_reconstruction'), !!config.linux)) {
      row.querySelector('.setting-info')?.insertAdjacentHTML('beforeend', `<p class="setting-desc">${tx(int8Advice, t('Auto · Precision (INT8)'))}</p>`)
    }
    const reset = row.querySelector<HTMLButtonElement>('.revert-btn')
    if (reset) reset.disabled = false
  }
  syncDropdowns(host)
  const active = previous && el('row-' + previous)
  if (active || el('graphics-top')!.hidden) selector.showRow(active || rows[0])
  drawVramCard()
  el('inspector-notes')!.innerHTML = selectedVodka() && (filtering || ['graphics','advanced'].includes(settingsTab))
    ? (vodkaAtLeast('v0.9.0') ? modernRuntimeNotes() : '') + renderDlssRuntimeCallouts() : ''
  updateSyncPill()
  scroller.scrollTop = scroll
}

function drawVramCard(): void {
  const fit = el('vram-card')
  if (!fit) return
  const show = vramFitAvailable() && (changedOnly || globalSearch.trim() || ['graphics', 'display', 'advanced'].includes(settingsTab))
  const estimate = show ? currentVramFit() : undefined
  fit.hidden = !estimate?.budget_gb
  fit.closest('.inspector')?.classList.toggle('vram-open', !fit.hidden && vramOpen)
  if (vramTrimUndo && vramTrimUndo.signature !== fitSignature(hardware, config, vramFitInputs())) vramTrimUndo = undefined
  fit.innerHTML = !estimate?.budget_gb ? '' : renderFitBar(estimate, settingValue('texture_detail'), vramOpen) +
    (vramTrimUndo ? `<button class="link-btn" data-action="vram-undo">${tx('Undo')}</button>` :
      estimate.verdict === 'over' && estimate.trim_actions.length ? `<button class="link-btn" data-action="vram-trim">${tx('Trim to fit')}</button>` : '')
}

function profileEditBlocked(): boolean {
  return !vodkaAtLeast('v0.9.0') || isBusyProcess() || trackBusy || updateInstalling || !!setupBusy || runtimeBusy || !!cacheEdit
}

async function editProfile(action: ProfileOperation): Promise<void> {
  if (profileEditBlocked()) return
  editingProfile = true
  updateChrome()
  try {
    await flushSettingWrites()
    if (bindingsSaveTimer !== undefined) await persistBindings()
    await Promise.all([bindingsQueue, settingsQueue, configQueue])
    if (action.kind === 'export') {
      await invoke('export_profile', { path: action.path, config })
      setNotice(t('Profile exported.'))
      return
    }
    const [next, settings] = await invoke<[Config, Values]>('edit_profile', {config, action})
    ++settingsRequest
    config = next
    values = settings
    beforePro = undefined
    presetUndo = undefined
    vramTrimUndo = undefined
    setNotice()
    renderPane()
  } catch (error) {
    setNotice(action.kind === 'export' ? t('Could not export the profile.') : profileError(error), true)
  } finally {
    editingProfile = false
    updateChrome()
    const select = el<HTMLSelectElement>('settings-profile')
    if (select) {
      select.value = config.activeProfile
      syncDropdowns(select)
    }
  }
}

function renderSettings(): string {
  if (!activeCategories().some(item => item.id === settingsTab)) {
    settingsTab = settingsTab === 'keybinds' ? 'controls' : 'graphics'
  }
  return `<div class="settings-shell">
    <div class="tabs">
      <div class="tab-track" role="tablist" aria-label="${tx('Settings categories')}">
        <span class="ul"></span>
        ${activeCategories().map(({ id, label }) => `<button type="button" role="tab" class="tab" id="category-${id}"
          aria-controls="settings-content" data-settings-tab="${id}">${tx(label)}</button>`).join('')}
      </div>
      <div class="grow"></div>
      <div class="search-wrap">
        <span class="search-icon">${icons.search}</span>
        <input type="text" class="input" id="settings-global-search" value="${esc(globalSearch)}"
          placeholder="${tx('Find a setting')}" autocomplete="off" spellcheck="false"
          aria-label="${tx('Search settings')}" aria-keyshortcuts="/ Control+k Control+f">
        <button type="button" class="search-clear" id="search-clear" data-action="clear-search" aria-label="${tx('Clear search')}">${icons.close}</button>
      </div>
      ${vodkaAtLeast('v0.9.0') ? profileMenu() : ''}
    </div>
    <div class="settings-scroll" id="settings-scroll">
    <div id="breadcrumb"></div>
    <div id="graphics-top" hidden></div>
    <div class="settings-layout">
      <div class="settings-content" id="settings-content"></div>
      <aside class="inspector">
        <div id="vram-card" hidden></div>
        <div id="row-info"></div>
        <div id="inspector-notes"></div>
        <span id="row-announcement" class="spoken-value" aria-live="polite" aria-atomic="true"></span>
        <p id="next-launch" hidden>${tx('Applies on next launch')}</p>
        <div class="settings-tools">
          <button type="button" class="btn sm" id="changed-filter" data-action="changed-filter" aria-pressed="${changedOnly}">
            ${tx('Show changed')} <b id="changed-count"></b>
          </button>
          <button type="button" class="btn sm ghost" id="reset-tab-btn" data-action="reset-tab">${tx('Reset section')}</button>
          <button type="button" class="btn sm ghost" id="reload-ini" data-action="reload-settings" hidden>${tx('Reload INI')}</button>
          <span class="sync-pill" id="settings-sync-pill" role="status"></span>
        </div>
      </aside>
    </div>
    </div>
  </div>`
}

function syncSliderInPlace(key: string): void {
  const current = settingValue(key)
  const slider = document.querySelector<HTMLInputElement>(`input[data-slider="${CSS.escape(key)}"]`)
  if (!slider) return
  const sl = formatSliderReadout(key, current)
  slider.value = String(sl.index)
  slider.style.setProperty('--fill', `${sl.pct}%`)
  slider.classList.toggle('is-default', sl.isDefault)
  const readout = el('slider-readout-' + key)
  if (readout) {
    readout.textContent = sl.text
    slider.setAttribute('aria-valuetext', sl.text)
    readout.classList.toggle('is-default', sl.isDefault)
  }
  const row = slider.closest<HTMLElement>('.setting-row')
  if (row) {
    row.classList.toggle('is-modified', isTitleModified(key))
    selector.showRow(row)
  }
}

function refreshSettingsViewPreservingFocus(): void {
  if (tab === 'Home') {
    updateHomeChrome()
    return
  }
  if (tab === 'Play') {
    updateQuickGraphics()
    return
  }
  if (tab !== 'Settings') return
  const activeEl = document.activeElement
  const activeKey =
    activeEl instanceof HTMLElement
      ? activeEl.id || activeEl.dataset.segKey || activeEl.dataset.option || activeEl.dataset.setting
      : undefined
  const activeSegVal = activeEl instanceof HTMLElement ? activeEl.dataset.segValue : undefined
  drawSettingsTabContent()
  if (activeKey) {
    const nextFocus = activeSegVal
      ? document.querySelector<HTMLElement>(
          `button[data-seg-key="${CSS.escape(activeKey)}"][data-seg-value="${CSS.escape(activeSegVal)}"]`,
        )
      : el(activeKey)
    dropdownTarget(nextFocus)?.focus({ preventScroll: true })
  }
}

/* ============================================================================
 * RUNTIMES VIEW
 * ============================================================================ */

function runtimeFolderFor(pkg: Package): string {
  const root = larpRootDir()
  if (!root) return ''
  return pkg.folder ? `${root}\\${pkg.folder}` : root
}

type TrainerToolCard = { id: string; title: string; detail: string; action: string; tracks?: string[] }
const larpTrainerTracks = ['nvidia', 'amd', 'morebetter', 'vodka', 'vodka-rdna', 'victory']
const trainerTools: TrainerToolCard[] = [
  { id: 'menyoo', title: 'Menyoo DX12', detail: '管理 Menyoo 的更新、启用状态和车库插件。', action: '管理 Menyoo' },
  { id: 'trainer', title: 'WorldSmith', detail: '安装或更新已安装线路的 WorldSmith 修改器。', action: '管理 WorldSmith' },
  { id: 'trainer-hotfix', title: '车辆及模型列表修复', detail: '为 WorldSmith 安装或撤销列表数据修复。', action: '管理修复' },
  { id: 'kerosene', title: 'Kerosene', detail: '开源剧情修改器，基于 ViceHook。菜单键 F4（VIctory 上为 F7）。', action: '管理 Kerosene', tracks: larpTrainerTracks },
  { id: 'vise', title: 'VISE', detail: 'VI Script Extender 脚本扩展和自带菜单，也可加载 Luau/ASI 插件。', action: '管理 VISE', tracks: larpTrainerTracks },
  { id: 'modmee', title: 'Modmee Character Editor', detail: '角色外观编辑器，是 VISE 插件（安装时会先确保 VISE 已安装）。菜单键 F5。', action: '管理 Modmee', tracks: larpTrainerTracks },
  { id: 'gta6master', title: 'GTA6Master-Vodka', detail: '独立注入式剧情修改器，仅支持 VODKA 系列；启动游戏时自动启动加载器。', action: '管理 GTA6Master', tracks: ['vodka', 'vodka-rdna'] },
  { id: 'vicehook', title: 'ViceHook', detail: 'ASI 脚本钩子、Lua 模组加载器与自带 ViceMenu 修改器。菜单键 F4。', action: '管理 ViceHook', tracks: larpTrainerTracks },
]
const modTools: TrainerToolCard[] = [
  { id: 'leonida', title: 'Leonida Map Tracker', detail: '在游戏大地图和迷你地图显示收藏品与进度并自动勾选。使用 VISE 插件（缺 VISE 时自动安装）。', action: '管理 Leonida 地图', tracks: larpTrainerTracks },
  { id: 'nativequit', title: 'NativeQuit', detail: '在暂停菜单加入原版风格的退出游戏与保存确认窗口。使用 VISE 插件（缺 VISE 时自动安装）。', action: '管理 NativeQuit', tracks: larpTrainerTracks },
  { id: 'x3gps', title: 'x3GPS', detail: '改进 GPS 导航：更好的路线、小地图缩放和道路箭头。独立 DLL，Home 打开菜单。', action: '管理 x3GPS', tracks: larpTrainerTracks },
]
let trainerStatus: Record<string,string> = {}
let trainerStatusError = ''
let trainerRequest = 0
let trainerLoading = false

async function refreshTrainers(): Promise<void> {
  const request = ++trainerRequest
  trainerLoading = true
  trainerStatus = {}
  trainerStatusError = ''
  if (tab === 'Trainers' || tab === 'Mods') renderPane()
  try {
    const result = await trackCall<Record<string,string>>('trainer-status',trackState.track)
    if (request === trainerRequest) trainerStatus = result
  } catch (error) {
    if (request === trainerRequest) trainerStatusError = String(error)
  } finally {
    if (request === trainerRequest) {
      trainerLoading = false
      if (tab === 'Trainers' || tab === 'Mods') renderPane()
    }
  }
}

function renderTrainers(): string {
  const rows = trainerTools.filter(tool => !tool.tracks || tool.tracks.includes(trackState.track)).map(tool => `<article class="runtime-row">
    <div class="runtime-info"><h2 class="runtime-title">${esc(tool.title)}</h2><p class="runtime-detail">${esc(tool.detail)}</p></div>
    <div class="runtime-actions"><span class="verify-badge">${esc(trainerStatus[tool.id] || (trainerLoading ? '检查中…' : '状态未知'))}</span>
      <button type="button" class="btn sm" data-action="gbt-tool-${tool.id}">${tool.action}</button></div>
  </article>`).join('')
  return `<div class="runtimes-stack">
    <section class="runtimes-header-bar"><h2 class="card-title">修改器与车库</h2>
      <button type="button" class="btn sm" data-action="refresh-trainers" ${trainerLoading ? 'disabled' : ''}>${icons.refresh}重新检查</button></section>
    ${trainerStatusError ? '<p class="runtime-files-note" role="status">' + esc(trainerStatusError) + '</p>' : ''}
    <section class="card" aria-label="修改器列表">${rows}</section></div>`
}

function renderExtraMods(): string {
  const rows = modTools.filter(tool => !tool.tracks || tool.tracks.includes(trackState.track)).map(tool => `<article class="runtime-row">
    <div class="runtime-info"><h2 class="runtime-title">${esc(tool.title)}</h2><p class="runtime-detail">${esc(tool.detail)}</p></div>
    <div class="runtime-actions"><span class="verify-badge">${esc(trainerStatus[tool.id] || (trainerLoading ? '检查中…' : '状态未知'))}</span>
      <button type="button" class="btn sm" data-action="gbt-tool-${tool.id}">${tool.action}</button></div>
  </article>`).join('')
  if (!rows) return ''
  return `<section class="card" aria-label="功能模组"><h2 class="card-title">功能模组</h2>${rows}</section>`
}

function renderRuntimeBadgeHtml(status: string): string {
  if (runtimeLoading) return tx('Checking…')
  if (status === 'Verified') return tx('Verified')
  if (status === 'Downloading') return tx('Downloading')
  if (status === 'Installed') return tx('Needs repair')
  return tx('Not installed')
}

function runtimeDot(status: string): string {
  return status === 'Verified' ? 'ok' : status === 'Installed' ? 'warn' : status === 'Downloading' ? 'live' : 'hollow'
}

function renderRuntimeRow(pkg: Package): string {
  const id = esc(pkg.id)
  const status = runtimeProgress?.id === pkg.id ? 'Downloading' : pkg.status
  const unavailable = !config.paths.larpExe || runtimeLoading
  return `
    <article class="runtime-row">
      <div class="runtime-info">
        <div class="runtime-title-line">
          <span class="dot ${runtimeDot(status)}" id="rt-dot-${id}"></span>
          <h3 class="runtime-title" id="package-${id}">${tx(pkg.title)}</h3>
          ${runtimeHighlights[pkg.id] ? `<span class="runtime-tag">${tx(runtimeHighlights[pkg.id])}</span>` : ''}
        </div>
        ${pkg.detail && pkg.detail !== pkg.title ? `<p class="runtime-detail">${tx(pkg.detail)}</p>` : ''}
        ${pkg.missing.length ? `<p class="runtime-files-note">${tx('Missing: {0}', pkg.missing.join(', '))}</p>` : ''}
        ${pkg.mismatched.length ? `<p class="runtime-files-note">${tx('SHA-256 differs: {0}', pkg.mismatched.join(', '))}</p>` : ''}
      </div>
      <div class="runtime-actions" role="group" aria-labelledby="package-${id}">
        <span class="component-status" id="badge-${id}" data-status="${esc(status)}">${renderRuntimeBadgeHtml(status)}</span>
        ${pkg.status !== 'Verified' ? `<button type="button" class="btn sm ${pkg.status === 'Installed' ? 'primary' : ''}" data-runtime="${id}" data-unavailable="${unavailable}">
          ${pkg.status === 'Installed' ? tx('Repair') : icons.download + tx('Install')}
        </button>` : ''}
        <button type="button" class="btn sm ghost icon-only component-more" id="more-${id}" popovertarget="actions-${id}" aria-label="${tx('More actions for {0}', t(pkg.title))}">⋯</button>
        <div popover="auto" id="actions-${id}" class="component-menu" role="group" aria-labelledby="package-${id}">
          <button type="button" class="btn sm ghost" data-runtime="import" data-package="${id}" data-unavailable="${unavailable}">${icons.upload}${tx('Import file…')}</button>
          <button type="button" class="btn sm ghost" data-open-runtime-folder="${id}" title="${esc(runtimeFolderFor(pkg))}"${!larpRootDir() ? ' disabled' : ''}>${icons.folder}${tx('Open folder')}</button>
        </div>
      </div>
      <div class="runtime-progress-slot" id="progress-${id}" hidden role="status">
        <div class="runtime-progress-meta">
          <span id="progress-label-${id}"></span>
          <span id="progress-pct-${id}"></span>
        </div>
        <div class="progress-track indeterminate" id="progress-track-${id}">
          <div class="progress-fill" id="progress-fill-${id}"></div>
        </div>
      </div>
    </article>`
}

function renderRuntimes(): string {
  const root = larpRootDir()
  const { recommended, optional, pending, verified } = selectedRuntimes()
  const ready = !!root && runtimesChecked && !runtimeLoading
  return `<div class="system-page" id="runtime-list"><div id="runtime-section" class="runtimes-stack">
    <div class="card-head">
      <h2 class="card-title">${tx('Runtimes')}</h2>
      <button type="button" class="btn sm" id="verify-runtimes" data-action="refresh-runtimes"${!root || runtimeBusy || runtimeLoading ? ' disabled' : ''}>${icons.shieldCheck}${tx('Verify all runtimes')}</button>
    </div>
    ${recommended.length ? `<section aria-labelledby="recommended-heading">
      <div class="card-head">
        <h2 class="card-title" id="recommended-heading">${tx('Recommended for your GPU')}</h2>
        <span class="component-status" data-status="${!pending.length && ready ? 'Verified' : ''}">${runtimeLoading ? tx('Checking…') : tx('{0}/{1} Verified', verified, recommended.length)}</span>
        ${pending.length && ready ? `<button type="button" class="btn sm" data-runtime="all">${icons.download}${tx('Install recommended')}</button>` : ''}
      </div>
      ${recommended.map(renderRuntimeRow).join('')}
    </section>` : ''}
    ${optional.length ? `<section aria-labelledby="optional-heading">
      <div class="card-head"><h2 class="card-title" id="optional-heading">${tx('Optional')}</h2></div>
      ${optional.map(renderRuntimeRow).join('')}
    </section>` : ''}
    ${!packages.length ? `<div class="empty-state">${runtimeLoading ? tx('Verifying local runtime SHA-256 digests…')
      : root ? tx('No components found. Recheck all to try again.') : '请先检查所选线路的安装目录。'}</div>` : ''}
    ${root ? `<div class="runtimes-dir">
      <bdi dir="ltr" class="runtimes-dir-text" title="${esc(root)}">${esc(root)}</bdi>
      <button type="button" class="btn sm icon-only ghost" data-action="copy-runtime-dir" title="${tx('Copy runtime folder path')}" aria-label="${tx('Copy runtime folder path')}">${icons.copy}</button>
      <button type="button" class="btn sm" data-open-runtime-folder="">${icons.folder}${tx('Open folder')}</button>
    </div>` : ''}
  </div></div>`
}

// Use a native popover for Escape, focus order and outside clicks. Position it
// against the trigger without depending on CSS anchor support in the webview.
function wireComponentMenus(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('.component-more')) {
    const menu = button.popoverTargetElement as HTMLElement
    menu.addEventListener('toggle', () => {
      if (!menu.matches(':popover-open')) return
      const canvas = el('canvas')
      const close = () => { if (menu.isConnected) menu.hidePopover() }
      canvas?.addEventListener('scroll', close, { once: true })
      menu.addEventListener('beforetoggle', () => canvas?.removeEventListener('scroll', close), { once: true })
      const rect = button.getBoundingClientRect()
      const x = document.dir === 'rtl' ? rect.left : rect.right - menu.offsetWidth
      menu.style.left = Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 4)) + 'px'
      menu.style.top = (rect.bottom + menu.offsetHeight + 4 <= innerHeight
        ? rect.bottom + 4 : Math.max(4, rect.top - menu.offsetHeight - 4)) + 'px'
    })
    menu.addEventListener('click', event => {
      if ((event.target as Element).closest('button')) {
        menu.hidePopover()
        button.focus({ preventScroll: true })
      }
    })
  }
}

function drawRuntimeProgress(): void {
  for (const pkg of packages) {
    const slot = el('progress-' + pkg.id)
    const badge = el('badge-' + pkg.id)
    const dot = el('rt-dot-' + pkg.id)
    if (!slot || !badge) continue

    const update = runtimeProgress
    if (runtimeBusy && update?.id === pkg.id) {
      slot.hidden = false
      badge.dataset.status = 'Downloading'
      badge.innerHTML = renderRuntimeBadgeHtml('Downloading')
      if (dot) dot.className = 'dot live'

      const labelEl = el('progress-label-' + pkg.id)
      const pctEl = el('progress-pct-' + pkg.id)
      const track = el('progress-track-' + pkg.id)
      const fill = el('progress-fill-' + pkg.id)

      const sizeText = update.total
        ? `${formatBytes(update.bytes)} / ${formatBytes(update.total)}`
        : update.bytes > 0
          ? formatBytes(update.bytes)
          : ''
      if (labelEl) labelEl.textContent = sizeText ? `${update.message} · ${sizeText}` : update.message

      const hasTotal = update.total != null && update.total > 0
      const pct = hasTotal ? Math.min(100, Math.round((Math.min(update.bytes, update.total!) / update.total!) * 100)) : null
      if (pctEl) pctEl.textContent = pct != null ? `${pct}%` : '…'
      if (track && fill) {
        track.classList.toggle('indeterminate', !hasTotal)
        fill.style.width = pct != null ? `${pct}%` : '34%'
      }
    } else {
      slot.hidden = true
      badge.dataset.status = pkg.status
      badge.innerHTML = renderRuntimeBadgeHtml(pkg.status)
      if (dot) {
        dot.className = 'dot ' + (pkg.status === 'Verified' ? 'ok' : pkg.status === 'Installed' ? 'warn' : 'hollow')
      }
    }
  }
}

/* ============================================================================
 * CONSOLE VIEW
 * ============================================================================ */

const consoleFilters = [
  ['all', 'All'], ['game', 'Game'], ['shaders', 'Shaders'], ['launcher', 'Launcher'], ['problems', 'Problems'],
] as const

function logLevel(line: StoredLogLine): 'error' | 'warn' | '' {
  if (/\b(?:error|panic(?:ked)?|fatal|failed)\b|错误|失败/i.test(line.text)) return 'error'
  if (/\bwarn(?:ing)?\b|警告/i.test(line.text)) return 'warn'
  return ''
}

function filteredLogs(lines = logLines): StoredLogLine[] {
  const query = logSearch.trim().toLowerCase()
  if (!query && logFilter === 'all') return lines
  return lines.filter(line => {
    const category = line.source === 'launcher' ? 'launcher' : line.category
    return (logFilter === 'all' || (logFilter === 'problems' ? !!logLevel(line) : category === logFilter))
      && (!query || formatPlainLog(line).toLowerCase().includes(query))
  })
}

const logCounts: Record<ConsoleFilter, number> = { all: 0, game: 0, shaders: 0, launcher: 0, problems: 0 }

function countLogLines(lines: StoredLogLine[], change: 1 | -1): void {
  logCounts.all += change * lines.length
  for (const line of lines) {
    logCounts[line.source === 'launcher' ? 'launcher' : line.category] += change
    if (logLevel(line)) logCounts.problems += change
  }
}

function formatPlainLog(line: StoredLogLine): string {
  return `[${line.timestamp}] [${line.source}] ${line.text}\n`
}

function createLogRowElement(line: StoredLogLine): HTMLDivElement {
  const row = document.createElement('div')
  row.className = 'log-row'
  row.dataset.source = line.source
  row.dataset.level = logLevel(line)

  const time = document.createElement('span')
  time.className = 'log-time'
  time.textContent = line.timestamp

  const src = document.createElement('span')
  src.className = 'log-src'
  src.textContent = line.source === 'stdout' ? 'OUT' : line.source === 'stderr' ? 'ERR' : 'SYS'

  const msg = document.createElement('span')
  msg.className = 'log-msg'
  msg.textContent = line.text

  row.append(time, src, msg)
  return row
}

function updateConsoleFilterCounts(): void {
  const counts = logCounts
  for (const [key] of consoleFilters) {
    const counter = el('log-count-' + key)
    if (counter) counter.textContent = String(counts[key])
  }
  if (tab === 'Console') {
    const meta = el('topbar-meta')
    if (meta) meta.textContent = getTopbarSubtitle()
  }
}

function renderConsole(): string {
  const counts = logCounts
  const filters = consoleFilters.map(([key, label]) => `
    <button type="button" class="btn sm ghost filter-pill" data-log-filter="${key}" aria-pressed="${logFilter === key}">
      <span>${tx(label)}</span><span class="filter-pill-count" id="log-count-${key}">${counts[key]}</span>
    </button>`).join('')
  return `
    <div class="console-shell">
      <div class="console-toolbar">
        <div class="pill-bar" role="group" aria-label="${tx('Log filter')}">${filters}</div>
        <label class="search-wrap">
          <span class="search-icon">${icons.search}</span>
          <input class="input" type="search" id="log-search" value="${esc(logSearch)}"
            placeholder="${tx('Filter lines…')}" aria-label="${tx('Filter log lines')}" autocomplete="off" spellcheck="false">
        </label>
      </div>
      <div class="console-surface">
        <div class="console-output" id="log-console" role="log" aria-label="${tx('Process output')}" tabindex="0"></div>
        <button type="button" class="btn sm primary jump-latest" id="jump-latest" data-action="jump-latest" hidden>${tx('Jump to latest')}</button>
      </div>
      <div class="console-actions log-footer">
        <button type="button" class="btn sm filter-pill console-autoscroll" id="toggle-autoscroll" data-action="toggle-autoscroll" aria-pressed="${autoScroll}">${tx('Auto-scroll')}</button>
        <button type="button" class="btn sm" id="copy-logs-btn" data-action="copy-logs">${icons.copy}${tx('Copy')}</button>
        <button type="button" class="btn sm" id="clear-logs-btn" data-action="clear-logs">${tx('Clear')}</button>
        <button type="button" class="btn sm" data-action="export-log">导出日志</button>
        <button type="button" class="btn sm" data-action="open-logs">${icons.folder}${tx('Open Logs Folder')}</button>
      </div>
    </div>`
}

function appendConsoleLines(lines: StoredLogLine[], reset = false): void {
  const output = el('log-console')
  if (!output) return

  const matching = filteredLogs(lines)

  if (reset) {
    output.replaceChildren()
    if (!matching.length) {
      output.innerHTML = `<div class="console-empty">${logLines.length ? tx('No lines match.') : tx('No logs yet. Start the game or prepare shaders.')}</div>`
      return
    }
  } else {
    const empty = output.querySelector('.console-empty')
    if (!matching.length) {
      if (empty) empty.textContent = t('No lines match.')
      return
    }
    if (empty) empty.remove()
  }

  const fragment = document.createDocumentFragment()
  for (const line of matching) fragment.append(createLogRowElement(line))
  output.append(fragment)

  while (output.childElementCount > MAX_LOG_LINES) {
    output.firstElementChild?.remove()
  }

  if (autoScroll) {
    output.scrollTop = output.scrollHeight
    const jump = el('jump-latest')
    if (jump) jump.hidden = true
  }
}

/* ============================================================================
 * PALETTE STUDIO (Slide-over Drawer)
 * ============================================================================ */

function setPaletteOpen(next: boolean): void {
  paletteOpen = next
  const drawer = el('palette-drawer')
  const backdrop = el('drawer-backdrop')
  const trigger = el('palette-trigger')
  if (drawer) {
    drawer.classList.toggle('open', next)
    drawer.setAttribute('aria-hidden', String(!next))
  }
  if (backdrop) backdrop.classList.toggle('open', next)
  if (trigger) trigger.setAttribute('aria-expanded', String(next))

  if (next) {
    drawPaletteDrawer()
    window.setTimeout(() => {
      drawer?.querySelector<HTMLElement>('button, input')?.focus()
    }, 50)
  } else {
    trigger?.focus()
  }
}

function drawPaletteDrawer(): void {
  const body = el('palette-drawer-body')
  const resetBtn = el<HTMLButtonElement>('palette-reset-btn')
  if (!body) return

  const activePreset = detectActivePreset(config.theme)
  const custom = hasCustomTokenOverrides(config.theme)
  const resolved = resolveEffectiveTokens(config.theme)

  const presetsHtml = PALETTE_PRESETS.map(preset => {
    const isPressed = preset.id === activePreset && !custom
    return `
      <button type="button" class="preset-card" data-preset="${preset.id}" aria-pressed="${isPressed}">
        <span class="preset-card-left">
          <span class="preset-chip" aria-hidden="true">
            <span style="background:${preset.tokens.bg}"></span>
            <span style="background:${preset.tokens.surface}"></span>
            <span style="background:${preset.tokens.accent}"></span>
          </span>
          <span>
            <span class="preset-name">${esc(preset.name)}</span><br>
            <span class="preset-tagline">${esc(preset.tagline)}</span>
          </span>
        </span>
        <span class="preset-check">${icons.check}</span>
      </button>`
  }).join('')

  const coreHtml = CORE_TOKEN_KEYS.map(key => {
    const meta = THEME_TOKENS.find(t => t.key === key)!
    const val = resolved[key]
    return `
      <div class="swatch-field">
        <span class="swatch-field-label">${esc(meta.label)}</span>
        <div class="swatch-input-row">
          <input type="color" class="swatch-picker" data-swatch-picker="${key}" value="${val}" aria-label="${esc(meta.label)} color picker">
          <input type="text" class="swatch-hex" data-swatch-hex="${key}" value="${val}" maxlength="7" spellcheck="false" aria-label="${esc(meta.label)} hex">
        </div>
      </div>`
  }).join('')

  const allTokensHtml = THEME_TOKENS.map(meta => {
    const val = resolved[meta.key]
    return `
      <div class="token-row">
        <span class="token-row-label" title="--${meta.key}">${esc(meta.label)}</span>
        <input type="color" class="swatch-picker" data-swatch-picker="${meta.key}" value="${val}" aria-label="${esc(meta.label)} picker">
        <input type="text" class="swatch-hex" data-swatch-hex="${meta.key}" value="${val}" maxlength="7" spellcheck="false" aria-label="${esc(meta.label)} hex">
      </div>`
  }).join('')

  body.innerHTML = `
    <div>
      <div class="drawer-section-label">Color Presets</div>
      <div class="preset-list">${presetsHtml}</div>
    </div>
    <div>
      <div class="drawer-section-label">Quick Swatches</div>
      <div class="swatch-grid">${coreHtml}</div>
    </div>
    <details class="tokens-disclosure" id="palette-tokens-disclosure"${tokensOpen ? ' open' : ''}>
      <summary>
        <span>All 14 CSS Tokens</span>
        <span class="chevron">${icons.chevron}</span>
      </summary>
      <div class="token-list">${allTokensHtml}</div>
    </details>`

  if (resetBtn) {
    resetBtn.textContent = custom ? 'Reset Overrides' : 'Reset Default'
    resetBtn.disabled = !custom && activePreset === 'ember'
  }
}

function applyTokenColorChange(tokenKey: string, hexValue: string, fromCoreAccent = false): void {
  const normalized = normalizeHex(hexValue)
  if (!isValidHex(normalized)) return

  if (detectActivePreset(config.theme) === 'ink') {
    const inkTokens = getPreset('ink').tokens
    config.theme.colors = { ...inkTokens, ...config.theme.colors }
  }

  config.theme.colors[tokenKey] = normalized

  if (fromCoreAccent && tokenKey === 'accent') {
    const autoInk = contrastInkForHex(normalized)
    config.theme.colors['accent-fg'] = autoInk
    for (const input of document.querySelectorAll<HTMLInputElement>(
      `[data-swatch-picker="accent-fg"], [data-swatch-hex="accent-fg"]`,
    )) {
      input.value = autoInk
      input.removeAttribute('aria-invalid')
    }
  }

  for (const input of document.querySelectorAll<HTMLInputElement>(
    `[data-swatch-picker="${CSS.escape(tokenKey)}"], [data-swatch-hex="${CSS.escape(tokenKey)}"]`,
  )) {
    if (document.activeElement !== input) input.value = normalized
    input.removeAttribute('aria-invalid')
  }

  applyThemeToDocument(config.theme)
  updatePaletteTrigger()

  const activePreset = detectActivePreset(config.theme)
  const custom = hasCustomTokenOverrides(config.theme)
  for (const btn of document.querySelectorAll<HTMLButtonElement>('.preset-card[data-preset]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.preset === activePreset && !custom))
  }
  const resetBtn = el<HTMLButtonElement>('palette-reset-btn')
  if (resetBtn) {
    resetBtn.textContent = custom ? 'Reset Overrides' : 'Reset Default'
    resetBtn.disabled = !custom && activePreset === 'ember'
  }

  scheduleColorSave()
}

/* ============================================================================
 * Main View Renderer
 * ============================================================================ */

const LONG_PAGES: Tab[] = ['Home', 'Settings', 'Saves', 'Mods', 'Setup']
let longScrollTarget: Tab | null = null
let longSpyBusy = false

function longPageTop(page: HTMLElement, canvas: HTMLElement): number {
  return page.getBoundingClientRect().top - canvas.getBoundingClientRect().top + canvas.scrollTop
}

/** Mirrors upstream long-page.ts: the last page that starts above 40% of the viewport is current. */
function longPageFromScroll(canvas: HTMLElement): Tab | null {
  const pages = Array.from(canvas.querySelectorAll<HTMLElement>('#pane > .gbt-long-page'))
  if (!pages.length) return null
  const line = canvas.getBoundingClientRect().top + canvas.clientHeight * 0.4
  let current = pages[0].dataset.page as Tab
  for (const page of pages) if (page.getBoundingClientRect().top <= line) current = page.dataset.page as Tab
  return current
}

function onLongScroll(): void {
  const canvas = el('canvas')
  if (!canvas || longSpyBusy || !LONG_PAGES.includes(tab)) return
  const current = longPageFromScroll(canvas)
  if (!current || current === tab) return
  // Crossing into a new page refreshes that page's data and its top-level controls.
  tab = current
  longSpyBusy = true
  renderPane()
  requestAnimationFrame(() => { longSpyBusy = false })
}

/** Port of Vodka Continued 1.0.2's main GUI rule: all main sections live in one scroll area. */
function renderLongPages(pane: HTMLElement): void {
  const canvas = el('canvas')
  const keep = canvas?.scrollTop ?? 0
  const actual = tab
  const bodies = new Map<Tab, string>()
  for (const name of LONG_PAGES) {
    tab = name
    if (name === 'Home') bodies.set(name, renderHome())
    else if (name === 'Settings') bodies.set(name, renderSettings())
    else if (name === 'Saves') bodies.set(name, renderSaves())
    else if (name === 'Mods') bodies.set(name, meritCard() + renderExtraMods() + (vodkaAtLeast('v0.7.0')
      ? renderMods(mods, config.paths.modsDir, config.launch.disableNativeMods, modsLocked())
      : '<section class="card"><p class="setting-desc">管理其他原生模组、VISE 插件与脚本需要 VODKA v0.7.0 或更高版本。</p><button class="btn sm" data-tab="Play">前往开始游戏</button></section>'))
    else bodies.set(name, renderSetup() + toolCard('线路维护', [['heap','NVIDIA 着色器堆'],['defender','Defender 缓存白名单'],['relocate','重新定位兼容层'],['auto-path','恢复自动识别']]) + toolCard('中文启动器', [['docs','中文说明'],['about','关于与二维码']]))
  }
  tab = actual
  pane.innerHTML = LONG_PAGES.map(name => `<section class="page gbt-long-page" id="page-${name}" data-page="${name}" role="tabpanel" aria-label="${esc(t(name))}">${bodies.get(name)}</section>`).join('')
  drawSettingsTabContent()
  if (canvas) canvas.scrollTop = keep
}

function renderPane(): void {
  const canvas = el('canvas')
  const pane = el('pane')
  if (!canvas || !pane) return

  canvas.classList.toggle('is-console', tab === 'Console')
  canvas.classList.toggle('is-multiplayer', tab === 'Multiplayer')
  if (tab === 'Benchmark' && !vodkaAtLeast('v0.9.0')) tab = 'Setup'
  const long = LONG_PAGES.includes(tab)
  canvas.dataset.pages = long ? 'long' : 'single'
  canvas.dataset.screen = tab === 'Console' ? 'Logs' : primaryTab() === 'Setup' && tab !== 'Benchmark' ? 'System' : tab
  canvas.dataset.sub = tab === 'Setup' ? 'Health' : tab
  sectionTabs()
  closeDropdown(pane)
  pane.setAttribute('aria-labelledby', 'tab-' + primaryTab())

  if (long) {
    renderLongPages(pane)
  } else switch (tab) {
    case 'Play':
      pane.innerHTML = renderPlay()
      void refreshVodkaZhStatus()
      if (trackState.track === 'victory') pane.querySelector('[aria-label="Quick graphics settings"]')?.remove()
      break
    case 'Benchmark':
      pane.innerHTML = benchmarkPage.render()
      benchmarkPage.mounted()
      break
    case 'Runtimes':
      pane.innerHTML = renderRuntimes()
      wireComponentMenus()
      drawRuntimeProgress()
      break
    case 'Trainers':
      pane.innerHTML = renderTrainers()
      break
    case 'Multiplayer':
      lobby.mount(pane)
      break
    case 'Console':
      pane.innerHTML = renderConsole()
      appendConsoleLines(logLines, true)
      wireConsoleScroll()
      break
  }

  syncDropdowns(pane)
  updateChrome()
  positionMarks()
  if (long) {
    if (longScrollTarget) {
      const target = document.getElementById('page-' + longScrollTarget)
      longScrollTarget = null
      if (target) canvas.scrollTop = longPageTop(target, canvas)
    }
    if (!longDataLoaded) {
      longDataLoaded = true
      void refreshLongPageData()
    }
  }
}

let longDataPending = false
let longDataLoaded = false
/** Load each long-page section's data without needing its tab to be selected. */
async function refreshLongPageData(): Promise<void> {
  if (longDataPending) return
  longDataPending = true
  try {
    await Promise.allSettled([refreshSettings(), refreshSaveSources(), refreshMods(), refreshTrainers()])
  } finally { longDataPending = false }
  if (LONG_PAGES.includes(tab)) renderPane()
}

function wireConsoleScroll(): void {
  const search = el<HTMLInputElement>('log-search')
  search?.addEventListener('input', () => {
    logSearch = search.value
    appendConsoleLines(logLines, true)
  })
  const output = el('log-console')
  if (!output) return
  output.addEventListener('scroll', () => {
    const atBottom = output.scrollHeight - output.scrollTop - output.clientHeight < 36
    const jump = el('jump-latest')
    if (!atBottom && autoScroll) {
      autoScroll = false
      const btn = el('toggle-autoscroll')
      if (btn) btn.setAttribute('aria-pressed', 'false')
      if (jump) jump.hidden = false
    } else if (atBottom && !autoScroll) {
      if (jump) jump.hidden = true
    }
  })
}

/* ============================================================================
 * Backend Data Sync & IPC Actions
 * ============================================================================ */

async function refreshReady(): Promise<void> {
  const allKeys: (keyof Paths)[] = ['gameDir', 'larpExe', 'dataDir', 'cacheDir', 'bindings', 'shaderReplace']
  const requiredKeys: (keyof Paths)[] = ['gameDir']
  const snapshot = allKeys.map(k => config.paths[k])

  const results = await Promise.allSettled(
    allKeys.map((key, i) => invoke<void>('check_path', { key, path: snapshot[i] })),
  )

  if (allKeys.some((k, i) => config.paths[k] !== snapshot[i])) return

  const wasReady = ready
  allKeys.forEach((key, i) => {
    const field = pathFields.find(f => f.key === key)!
    const raw = snapshot[i]
    const res = results[i]
    if (res.status === 'fulfilled') {
      if (field.optional && !raw) {
        pathStates[key] = { state: 'optional', detail: key === 'shaderReplace' ? 'Auto' : 'Optional' }
      } else {
        pathStates[key] = { state: 'ok', detail: field.optional ? 'Active' : 'Ready' }
      }
    } else {
      const reason = String(res.reason ?? 'Invalid path')
      pathStates[key] = {
        state: raw ? 'error' : 'missing',
        detail: raw ? reason : 'Not set',
      }
    }
  })

  ready = requiredKeys.every(k => pathStates[k].state === 'ok')
  if (tab === 'Play' && (wasReady !== ready || !ready)) {
    renderPane()
  } else if (tab === 'Play') {
    updateFactsBar()
    updateChrome()
  } else if (tab === 'Settings' && (settingsTab === 'game' || settingsTab === 'launcher' || settingsTab === 'advanced')) {
    drawSettingsTabContent()
    updateChrome()
  } else {
    updateChrome()
  }
}

// The engine's in-game menu uses its own `language` setting. When the player has
// not chosen a specific language (still auto/default) follow the launcher language,
// so a Chinese launcher gets the Chinese F10 menu instead of the OS UI language.
function ensureGameMenuLanguage(): void {
  const launcherLanguage = config.language
  const def = definitions.get('language')
  if (!launcherLanguage || !def) return
  const current = values['language'] ?? 'default'
  if (current !== 'default' && current !== 'auto' && current !== 'system' && current !== '') return
  if (!def.choices.includes(launcherLanguage)) return
  pendingSettingWrites['language'] = launcherLanguage
  void flushSettingWrites()
}

async function refreshSettings(report = false): Promise<void> {
  if (savingCount > 0 || Object.keys(pendingSettingWrites).length > 0 || !config.paths.dataDir) return
  const request = ++settingsRequest
  try {
    const snapshot = await invoke<Values>('load_settings', { dataDir: config.paths.dataDir, track: trackState.track })
    if (request !== settingsRequest) return
    const changed = JSON.stringify(snapshot) !== JSON.stringify(values)
    values = snapshot
    if (changed) {
      if (tab === 'Play') updateQuickGraphics()
      else if (tab === 'Settings') refreshSettingsViewPreservingFocus()
    }
    if (report) setNotice('Reloaded settings.ini from disk.')
    ensureGameMenuLanguage()
  } catch (error) {
    if (report && request === settingsRequest) setNotice(error, true)
  }
}

function changeCachePath(value: string): Promise<boolean> {
  if (cacheEdit?.value === value) return cacheEdit.done
  const previous = cacheEdit?.done
  const edit = { value, done: Promise.resolve(true) }
  cacheEdit = edit
  edit.done = (async () => {
    await previous
    if (edit !== cacheEdit) return false
    try {
      await invoke('check_path', { key: 'cacheDir', path: value })
      if (edit !== cacheEdit) return false
      if (value !== config.paths.cacheDir) await saveConfig(t('Shader Cache Directory'), value)
      return edit === cacheEdit
    } catch (error) {
      if (edit === cacheEdit) setNotice(error, true)
      return false
    } finally {
      if (edit === cacheEdit) {
        cacheEdit = undefined
        const input = el<HTMLInputElement>('path-cacheDir')
        if (input && input.value.trim() === value) input.value = input.title = config.paths.cacheDir
        await refreshReady()
      }
    }
  })()
  return edit.done
}

async function changePath(key: keyof Paths | 'mfgUnlocker', value: string): Promise<void> {
  if (key === 'cacheDir') {
    await changeCachePath(value)
    return
  }
  const previous = key === 'mfgUnlocker' ? config.launch.mfgUnlocker : config.paths[key]
  if (value === previous) return
  const input = el<HTMLInputElement>('path-' + key)
  try {
    await invoke<void>('check_path', { key, path: value })
    if (key === 'dataDir') {
      await flushSettingWrites()
      const checked = await trackCall<{path:string;exists:boolean}>('check-save',value)
      if (!checked.exists && !await decide('创建存档目录',checked.path,'创建并使用','返回')) { if (input) input.value = previous; return }
      value = await trackCall<string>('set-save', checked.path)
      trackState.save = value
      trackState.saveAvailable = true
    }
    if (key === 'gameDir' || key === 'bindings') {
      const previousFailure = bindingsFailure
      if (bindingsSaveTimer !== undefined) void persistBindings()
      await bindingsQueue
      if (bindingsFailure && bindingsFailure !== previousFailure) throw bindingsFailure.error
    }
    if (key === 'gameDir') await trackCall('set-game', value)
    if (key === 'bindings') config.bindingsManual = !!value
    if (key === 'larpExe') {
      await trackCall('set-core', value)
      await readTracks()
    }
    if (key === 'mfgUnlocker') config.launch.mfgUnlocker = value
    else config.paths[key] = value
    if (input) input.value = input.title = value
    setNotice()
    await saveConfig(key === 'mfgUnlocker' ? 'Custom MFG DLL' : pathFields.find(f => f.key === key)?.label)

    if (key === 'dataDir') {
      settingsRequest++
      values = {}
      await refreshSettings()
      if (previous) {
        setNotice(`存档目录已更改。原存档仍在“${previous}”，可从“存档”页导入。`)
      }
    }
    if (key === 'bindings' || key === 'gameDir') {
      bindingsState = undefined
      await refreshBindings()
    }
    if (key === 'larpExe') {
      packages = []
      runtimesChecked = false
      runtimeRequest++
      void refreshRuntimes(tab === 'Runtimes')
    }
    if (tab === 'Settings') drawSettingsTabContent()
    await refreshReady()
  } catch (error) {
    if (input && (key === 'mfgUnlocker' ? config.launch.mfgUnlocker : config.paths[key]) === previous) {
      input.value = previous
    }
    setNotice(error, true)
  }
}

async function pickPath(key: keyof Paths | 'mfgUnlocker'): Promise<void> {
  const field = pathFields.find(f => f.key === key)
  const ext = key === 'mfgUnlocker' ? 'dll' : field?.ext
  const current = key === 'mfgUnlocker' ? config.launch.mfgUnlocker : config.paths[key]
  const chosen = await open({
    title: t('Select {0}',t(field?.label ?? 'MFG-Unlocker DLL')),
    directory: !ext,
    multiple: false,
    defaultPath: current || undefined,
    filters: ext ? [{ name: ext.toUpperCase() + ' files', extensions: [ext] }] : undefined,
  })
  if (typeof chosen === 'string') await changePath(key, chosen)
}

async function launchProcess(kind: ProcessKind): Promise<boolean> {
  if (modsBusy || trackBusy || isBusyProcess() || runtimeBusy) return false
  if (kind === 'play' && !trackState.tracks.find(item => item.id === trackState.track)?.installed) {
    el('tab-Play')?.click()
    await trackAction('gbt-install')
    return false
  }
  if (kind === 'play' && !ready) return false
  starting = true
  resetLiveMetrics(kind)
  updateChrome()
  setNotice()

  try {
    if (kind !== 'profile' && cacheEdit && !await cacheEdit.done) return false
    const previousFailure = bindingsFailure
    await flushSettingWrites()
    if (bindingsSaveTimer !== undefined) void persistBindings()
    await Promise.all([configQueue, settingsQueue, bindingsQueue])
    if (bindingsFailure && bindingsFailure !== previousFailure) throw bindingsFailure.error
    let launchConfig = config
    if (kind === 'play') {
      await readTracks()
      if (trackState.track !== 'victory' && !trackState.saveAvailable) await chooseSharedSave()
      let vodkaInstall: VodkaInstall
      if (config.autoCheckUpstream !== false) {
        const vodka = selectedVodka()
        if (vodka?.installed) {
          // A slow/offline check must not hold up a working local game.
          const release = await Promise.race([
            checkVodka().catch(() => undefined),
            new Promise<undefined>(resolve => window.setTimeout(resolve, 4500)),
          ])
          if (release) vodkaInstall = await offerVodka(vodka, release, 'play')
        } else if (!vodka) {
          const request = workRequest(trackCall,trackState.track)
          setNotice('正在检查线路更新…')
          const offer = await request<{tag:string;stamp:string;title?:string;notes?:string;zhSupported?:boolean} | ''>('offer')
          if (offer) {
            const current = trackState.tracks.find(track => track.id === trackState.track)?.version || '未知'
            if (offer.zhSupported === false) {
              await decide(
                'More Better 新版本尚未适配中文运行时',
                '当前版本：' + current + '\n上游版本：' + offer.tag + '\n\n此次继续使用当前版本。可前往「线路」手动安装上游原版，保留旧版 0.7 中文目录。\n\n上游更新内容\n' + releaseDetails(offer.notes, offer.title),
                '知道了', '关闭')
              await request('skip',{value:offer.stamp})
            } else {
              const update = await decide('线路有新版本','当前版本：' + current + '\n上游版本：' + offer.tag + '\n\n更新内容\n' + releaseDetails(offer.notes, offer.title),'更新并启动','使用已安装版本')
              if (update === undefined) return false
              if (update) await trackCall('install',trackState.track)
              else await request('skip',{value:offer.stamp})
            }
          }
        }
      }
      // An explicit original install during this launch already includes consent for English.
    const continuedZh = trackState.track === 'vodka-continued'
      && trackState.tracks.some(t => t.id === 'vodka-continued' && t.installed)
    if ((selectedVodka()?.installed || continuedZh) && vodkaInstall !== 'original' && !await repairVodkaZh(true)) return false
      setNotice()
      const applied = await trackCall<UnifiedStatus>('workspace', JSON.stringify({op:'unified-input-apply', track: trackState.track}))
      unifiedInput = applied
      unifiedInputError = ''
      if (applied.enabled && trackState.track === 'vodka' && config.paths.gameDir) {
        launchConfig = { ...config, paths: { ...config.paths, bindings: config.paths.gameDir.replace(/[\\/]+$/, '') + '\\bindings.ini' } }
      }
      if (trackState.track === 'vodka' && config.launch.autoRuntimes && config.paths.larpExe) {
        await refreshRuntimes(false)
        const pending = selectedRuntimes().pending
        if (pending.length) {
          setNotice('正在自动安装推荐运行库（' + pending.length + ' 项）…')
          await installRuntimeIds(pending.map(pkg => pkg.id))
          await refreshRuntimes(false)
          const remaining = selectedRuntimes().pending
          if (remaining.length) throw new Error('自动安装运行库未完成：' + remaining.map(pkg => pkg.title).join('、'))
          setNotice()
        }
      }
    }
    if (kind === 'play' && (!vodkaAtLeast('v0.9.0') || trackResolution() !== launchConfig.launch.resolution)) {
      launchConfig = { ...launchConfig, launch: { ...launchConfig.launch, noLetterbox: false, resolution: trackResolution() } }
    }
    if (kind === 'play') {
      // Optional external injector: only launches when GTA6Master is installed
      // and the selected track is one of its supported VODKA runtimes.
      try {
        await trackCall<string>('workspace', JSON.stringify({ op: 'extra-trainer-autostart', track: trackState.track, value: 'gta6master' }))
      } catch { /* an optional trainer must never block game launch */ }
    }
    await invoke<void>('start_process', { config: launchConfig, kind, changes: {}, track: kind === 'profile' ? 'vodka' : trackState.track })
    return true
  } catch (error) {
    telemetry.startedAt = null
    setNotice(error, true)
    return false
  } finally {
    starting = false
    updateChrome()
  }
}

async function stopProcess(): Promise<void> {
  if (stopping || !process?.active) return
  stopping = true
  updateChrome()
  try {
    await invoke<void>('stop_process')
  } catch (error) {
    stopping = false
    setNotice(error, true)
    updateChrome()
  }
}

async function refreshRuntimes(rerender = true): Promise<void> {
  const request = ++runtimeRequest
  runtimeLoading = true
  if (rerender && tab === 'Runtimes') renderPane()
  try {
    const next = await invoke<Package[]>('runtime_status', { larpExe: config.paths.larpExe })
    if (request === runtimeRequest) {
      packages = next
      runtimesChecked = true
    }
  } catch (error) {
    if (request === runtimeRequest && rerender) setNotice(error, true)
  } finally {
    if (request === runtimeRequest) {
      runtimeLoading = false
      if (tab === 'Runtimes') renderPane()
      else if (tab === 'Play') {
        updateQuickGraphics()
        updateFactsBar()
      } else if (tab === 'Settings' && (settingsTab === 'graphics' || settingsTab === 'upscaling')) {
        drawSettingsTabContent()
        updateChrome()
      } else {
        updateChrome()
      }
    }
  }
}

async function installRuntimeIds(ids: string[]): Promise<void> {
  if (runtimeBusy || isBusyProcess() || !config.paths.larpExe || !ids.length) return
  runtimeBusy = true
  runtimeRequest++
  runtimeLoading = false
  setNotice()
  updateChrome()

  try {
    const larpExe = config.paths.larpExe
    for (const id of ids) {
      runtimeProgress = { id, message: `Installing ${id}…`, bytes: 0, total: null }
      updateChrome()
      drawRuntimeProgress()
      packages = await invoke<Package[]>('install_runtimes', { larpExe, id })
    }
    runtimesChecked = true
    setNotice('已安装并校验所选运行库。')
  } catch (error) {
    setNotice(error, true)
    await refreshRuntimes(false)
  } finally {
    runtimeBusy = false
    runtimeProgress = undefined
    if (tab === 'Runtimes') renderPane()
    else if (tab === 'Play') {
      updateQuickGraphics()
      updateFactsBar()
    } else if (tab === 'Settings') {
      drawSettingsTabContent()
      updateChrome()
    } else {
      updateChrome()
    }
  }
}

async function runRuntimeAction(act: string, id?: string): Promise<void> {
  if (act === 'all') return installRuntimeIds(selectedRuntimes().pending.map(pkg => pkg.id))
  if (runtimeBusy || isBusyProcess() || !config.paths.larpExe) return
  let files: string[] = []
  if (act === 'import') {
    const selection = await open({
      title: t('Import runtime files'),
      multiple: true,
      filters: [{ name: 'Runtime files', extensions: ['dll', 'zip', 'nupkg', 'txt'] }],
    })
    files = Array.isArray(selection) ? selection : selection ? [selection] : []
    if (!files.length || runtimeBusy || isBusyProcess()) return
  }

  runtimeBusy = true
  runtimeRequest++
  runtimeLoading = false
  runtimeProgress = {
    id: id ?? act,
    message: 'Preparing…',
    bytes: 0,
    total: null,
  }
  updateChrome()
  drawRuntimeProgress()
  setNotice()

  try {
    const larpExe = config.paths.larpExe
    packages =
      act === 'import'
        ? await invoke<Package[]>('import_runtime', { larpExe, id, files })
        : await invoke<Package[]>('install_runtimes', { larpExe, id: act })
    runtimesChecked = true
    setNotice(act === 'import' ? 'Verified and imported runtime files.' : 'Runtime installation complete.')
  } catch (error) {
    setNotice(error, true)
    await refreshRuntimes(false)
  } finally {
    runtimeBusy = false
    runtimeProgress = undefined
    if (tab === 'Runtimes') renderPane()
    else if (tab === 'Play') {
      updateQuickGraphics()
      updateFactsBar()
    } else if (tab === 'Settings') {
      drawSettingsTabContent()
      updateChrome()
    } else {
      updateChrome()
    }
  }
}

async function openRuntimeFolderDialog(pkgId: string): Promise<void> {
  const root = larpRootDir()
  if (!root) return
  const pkg = packages.find(p => p.id === pkgId)
  const targetDir = pkg && pkg.status !== 'Missing' && pkg.folder ? `${root}\\${pkg.folder}` : root
  try {
    await open({
      title: pkg ? `${pkg.title} — ${targetDir}` : `Runtime Directory — ${root}`,
      directory: true,
      multiple: false,
      defaultPath: targetDir,
    })
  } catch {
    await open({
      title: `Runtime Directory — ${root}`,
      directory: true,
      multiple: false,
      defaultPath: root,
    })
  }
}

/* ============================================================================
 * Settings Mutation & Presets
 * ============================================================================ */

function setLaunchOptionValue(key: keyof LaunchOptions, value: string | boolean | number | null): void {
  if (key === 'console' && typeof value === 'string') {
    applyConsoleProfile(value)
    return
  }
  const before = key === 'dlssInt8' && vodkaAtLeast('v0.9.0') ? selectedFrameGenProvider() : undefined
  Object.assign(config.launch, { [key]: value })
  if (before) {
    const after = selectedFrameGenProvider()
    if (before !== after && after !== 'none') config.launch.useMfgUnlocker = after === 'unlocker'
  }
  if (key === 'console') clampLegacyNative()
  const field = launchFields.find(f => f.key === key)
  const label = key === 'resolution' ? 'Resolution' : field?.label ?? key
  const valStr = typeof value === 'boolean' ? (value ? 'On' : 'Off') : value == null ? 'Default' : formatChoiceLabel(String(value))
  void saveConfig([t(label), t(valStr)].join(' · ')).catch(() => undefined)
  refreshSettingsViewPreservingFocus()
}

function handleLaunchInput(target: HTMLInputElement | HTMLSelectElement, key: keyof LaunchOptions): void {
  if (!target.reportValidity()) return
  const field = launchFields.find(f => f.key === key)
  let value: string | boolean | number | null = target.value
  if (target instanceof HTMLInputElement) {
    if (target.type === 'checkbox') value = target.checked
    else if (target.type === 'number') value = target.value === '' ? null : target.valueAsNumber
  } else if (key === 'subrenderWorkers') {
    value = Number(target.value)
  }
  if (
    typeof value === 'number' &&
    (!Number.isFinite(value) || (field?.control === 'integer' && !Number.isSafeInteger(value)))
  ) {
    setNotice(`Enter a valid number for ${field?.label ?? key}.`, true)
    return
  }
  setLaunchOptionValue(key, value)
}

function applyBestPreset(): void {
  const nvidia = isNvidiaGpu()
  if (nvidia) {
    config.launch.useMfgUnlocker = true
    void saveConfig('MFG-Unlocker: On').catch(() => undefined)
    pendingSettingWrites.upscaler = 'dlss'
    pendingSettingWrites.upscaler_mode = 'quality'
    pendingSettingWrites.frame_generation = '2x'
    pendingSettingWrites.frame_generator = 'dlss'
    pendingSettingWrites.reflex = 'on'
    values.upscaler = 'dlss'
    values.upscaler_mode = 'quality'
    values.frame_generation = '2x'
    values.frame_generator = 'dlss'
    values.reflex = 'on'
    void flushSettingWrites('DLSS Quality + DLSS FG 2× + Reflex')
  } else {
    pendingSettingWrites.upscaler = 'fsr'
    pendingSettingWrites.upscaler_mode = 'quality'
    pendingSettingWrites.frame_generation = '2x'
    pendingSettingWrites.frame_generator = 'fsr'
    values.upscaler = 'fsr'
    values.upscaler_mode = 'quality'
    values.frame_generation = '2x'
    values.frame_generator = 'fsr'
    void flushSettingWrites('FSR Quality + FSR FG 2×')
  }
  refreshSettingsViewPreservingFocus()
}

async function resetActiveSettingsTab(): Promise<void> {
  if (trackState.track === 'victory') return
  if (settingsTab === 'keybinds') {
    capturingBind = null
    await persistBindings(t('Keybinds reset'), true)
    return
  }

  const resetKeys = (keys: string[]) => {
    let launchChanged = false
    for (const key of keys) {
      if (!supportsField(key)) continue
      if (key === 'resolution') {
        config.launch.resolution = boot.defaultLaunch.resolution
        launchChanged = true
        continue
      }
      const def = definitions.get(key)
      if (def && !def.launchOnly) {
        delete values[key]
        pendingSettingWrites[key] = 'default'
      } else if (key in boot.defaultLaunch) {
        Object.assign(config.launch, { [key]: boot.defaultLaunch[key as keyof LaunchOptions] })
        launchChanged = true
      }
    }
    return launchChanged
  }

  let launchChanged = false
  let tabLabel = ''
  if (selectedVodka()) {
    tabLabel = t(categories.find(category => category.id === settingsTab)?.label ?? '')
    launchChanged = resetKeys(sectionGroups(settingsTab).flatMap(([, keys]) => keys))
  } else if (settingsTab === 'graphics') {
    tabLabel = 'Graphics'
    launchChanged = resetKeys(usingForeignSettings() ? foreignKeys('graphics') : [...graphicsTabFields, ...postfxFields, ...worldFields])
  } else if (settingsTab === 'upscaling') {
    tabLabel = 'Upscaling & Frame Gen'
    launchChanged = resetKeys(usingForeignSettings() ? foreignKeys('upscaling') : upscalingTabFields)
  } else if (settingsTab === 'advanced') {
    tabLabel = 'Advanced'
    const allAdv = usingForeignSettings()
      ? foreignKeys('advanced')
      : [
          ...advancedEngineFields,
          ...advancedOverrideFields,
          ...[...definitions.values()].filter(d => d.advanced).map(d => d.key),
        ]
    launchChanged = resetKeys(allAdv)
  }

  drawSettingsTabContent()
  if (launchChanged) await saveConfig(`${tabLabel} reset`)
  await flushSettingWrites(`${tabLabel} reset`)
}

/* ============================================================================
 * PC Setup
 * ============================================================================ */

let setupChecks: SetupCheck[] = []
let setupLoading = false
let setupBusy: string | null = null
let setupResults: Record<string, string> = {}
let saveSources: SaveSource[] | null = null
let savesExtra: string | null = null
let saveSourceRequest = 0

let backupNames: string[] | null = null
let savesLoadError = ''
let backupLoadError = ''

function validBackupName(name: string): boolean {
  return /^(?:auto-before-restore-)?\d{10,}(?:-\d+)?$/.test(name)
}

function backupStamp(name: string): number {
  return Number(name.replace(/^auto-before-restore-/, '').split('-')[0])
}

function saveDate(stamp: number): string {
  return stamp ? new Date(stamp * 1000).toLocaleString() : t('unknown date')
}

function saveChangesBlocked(): boolean {
  return !!setupBusy || trackBusy || starting || isBusyProcess() || runtimeBusy || updateInstalling || benchmarkActive
}

async function refreshSaveSources(): Promise<void> {
  const request = ++saveSourceRequest
  const dataDir = config.paths.dataDir
  const extra = savesExtra
  if (!dataDir) return
  const current = () => request === saveSourceRequest && dataDir === config.paths.dataDir
  const redraw = () => { if (current() && tab === 'Saves') renderPane() }
  saveSources = backupNames = null
  backupLoadError = savesLoadError = ''
  redraw()
  await Promise.all([
    invoke<string[]>('list_save_backups').then(names => {
      if (current()) backupNames = names.filter(validBackupName).sort((a,b) => backupStamp(b) - backupStamp(a) || b.localeCompare(a, undefined, { numeric: true }))
    }, error => { if (current()) backupLoadError = String(error) }).then(redraw),
    invoke<SaveSource[]>('find_saves', { dataDir, extra }).then(sources => {
      if (!current()) return
      saveSources = sources.filter(source => source.dataDir !== dataDir)
      if (extra && !saveSources.some(source => source.chosen) && tab === 'Saves') {
        setNotice('所选文件夹中没有可导入的剧情存档，或它与当前存档目录相同。', true)
      }
    }, error => { if (current()) savesLoadError = String(error) }).then(redraw),
  ])
}

/** Mirrors `pcsetup::recommended_preset` (Rust): console and texture detail by VRAM. */
function recommendedPreset(): { console: string; texture: string } | null {
  const gb = (hardware?.vramBytes ?? 0) / 2 ** 30
  if (gb <= 0) return null
  if (gb < 7) return { console: 'series-s', texture: '2 levels down' }
  if (gb < 11) return { console: 'series-s', texture: 'default' }
  return null
}

async function refreshSetup(): Promise<void> {
  if (setupLoading) return
  setupLoading = true
  if (tab === 'Setup') renderPane()
  try {
    const checks = await invoke<SetupCheck[]>('pc_checks', {
      config,
      console: config.launch.console,
      texture: settingValue('texture_detail'),
    })
    setupChecks = checks
  } catch (error) {
    setNotice(error, true)
  } finally {
    setupLoading = false
    if (tab === 'Setup') renderPane()
    updateSetupBadge()
  }
}

function updateSetupBadge(): void {
  const badge = el('nav-badge-setup')
  if (!badge) return
  const problems = setupChecks.filter(c => c.status === 'bad' || c.status === 'warn').length
  badge.hidden = problems === 0
  badge.textContent = String(problems)
}

async function applySetupFix(id: string): Promise<boolean> {
  setupBusy = id
  if (tab === 'Setup') renderPane()
  try {
    if (id === 'preset') {
      const preset = recommendedPreset()
      if (preset) {
        if (config.launch.console !== preset.console) {
          config.launch.console = preset.console
          await saveConfig('Console: Series S')
        }
        clampLegacyNative()
        if (preset.texture !== 'default' && settingValue('texture_detail') !== preset.texture) {
          saveTitleSetting('texture_detail', preset.texture, 'Texture Detail')
          await flushSettingWrites('Recommended settings')
        }
      }
      setupResults[id] = 'Recommended settings applied.'
    } else if (id === 'gpu') {
      await invoke<void>('open_link', { name: 'larpcity-releases' })
    } else if (id === 'driver') {
      await invoke<void>('open_link', { name: 'nvidia-driver' })
    } else {
      setupResults[id] = await invoke<string>('pc_fix', { config, id })
    }
    return true
  } catch (error) {
    setupResults[id] = String(error)
    return false
  } finally {
    setupBusy = null
  }
}

async function applyAllSetupFixes(): Promise<void> {
  // Links (AMD notice, driver page) are not fixes: leave them to their buttons.
  const fixable = setupChecks.filter(c => c.fix && c.id !== 'gpu' && c.id !== 'driver')
  for (const check of fixable) await applySetupFix(check.id)
  await refreshSetup()
  const reboot = fixable.some(c => c.reboot)
  setNotice(reboot ? 'Recommended fixes applied. Restart Windows so the pagefile / GPU scheduling changes take effect.' : 'Recommended fixes applied.')
}

function renderSetupRow(check: SetupCheck): string {
  const dot = check.status === 'ok' ? 'ok' : check.status === 'info' ? 'hollow' : 'warn'
  const label = check.status === 'ok' ? 'OK' : check.status === 'bad' ? 'Fix needed' : check.status === 'warn' ? 'Recommended' : 'Info'
  const busy = setupBusy === check.id
  const result = setupResults[check.id]
  const flags = [check.admin ? 'asks for admin' : '', check.reboot ? 'needs a restart' : ''].filter(Boolean).join(' · ')
  return `
    <article class="runtime-row setup-row" data-status="${esc(check.status)}">
      <div class="runtime-info">
        <div class="runtime-title-line">
          <span class="dot ${dot}"></span>
          <h2 class="runtime-title">${esc(check.title)}</h2>
          <span class="runtime-tag setup-tag-${esc(check.status)}">${label}</span>
        </div>
        <p class="runtime-detail">${esc(check.detail)}</p>
        ${result ? `<p class="runtime-files-note">${esc(result)}</p>` : ''}
      </div>
      <div class="runtime-actions">
        ${
          check.fix
            ? `<button type="button" class="btn sm ${check.status === 'bad' ? 'primary' : ''}" data-action="setup-fix" data-fix="${esc(check.id)}"${busy || setupBusy || setupLoading || runtimeBusy || isBusyProcess() || updateInstalling ? ' disabled' : ''} title="${esc(flags)}">
                ${busy ? icons.refresh : icons.check}<span>${esc(busy ? 'Applying…' : check.fix)}</span>
              </button>`
            : ''
        }
        ${flags && check.fix ? `<span class="setup-flags">${esc(flags)}</span>` : ''}
      </div>
    </article>`
}

function renderSaves(): string {
  const dataDir = config.paths.dataDir
  if (!dataDir) return `<button type="button" class="btn" data-action="gbt-save">${tx('Choose data folder')}</button>`
  const disabled = saveChangesBlocked() ? ' disabled' : ''
  const destination = `data-destination="${esc(dataDir)}"`
  const backups = (backupNames ?? []).map(name => `
    <article class="runtime-row" data-backup-row="${esc(name)}">
      <div class="runtime-info">
        <h3 class="runtime-title">${tx(name.startsWith('auto-before-restore-') ? 'Before restore' : 'Manual backup')}</h3>
        <p class="runtime-detail" title="${esc(name)}">${esc(saveDate(backupStamp(name)))}</p>
      </div>
      <div class="runtime-actions">
        <button type="button" class="btn ghost" data-action="gbt-save-restore" data-backup="${esc(name)}" ${destination}${disabled}>${tx('Restore backup')}</button>
      </div>
    </article>`).join('')
  const sources = (saveSources ?? []).map((src, index) => {
    const result = setupResults['saves:' + JSON.stringify([dataDir, src.dataDir])]
    return `<article class="runtime-row">
      <div class="runtime-info">
        <h3 class="runtime-title">${tx(src.label)}</h3>
        <p class="runtime-detail">${src.slots === 1 ? tx('1 save slot') : tx('{0} save slots', src.slots)}</p>
        <bdi dir="ltr" class="runtime-detail save-path">${esc(src.dataDir)}</bdi>
        <p class="runtime-detail">${tx('Newest save {0}', saveDate(src.newest))}</p>
        ${result ? `<p class="runtime-files-note">${esc(result)}</p>` : ''}
      </div>
      <div class="runtime-actions">
        <button type="button" class="btn sm primary" id="save-source-${index}" data-action="saves-import" data-source="${esc(src.dataDir)}" ${destination}${disabled}>${icons.download}${tx('Import…')}</button>
      </div>
    </article>`
  }).join('')
  return `<div class="runtimes-stack saves-page">
    <section class="save-current" aria-labelledby="saves-heading">
      <div class="page-head">
        <div><h1 id="saves-heading" tabindex="-1">${tx('Current saves')}</h1>
          <bdi dir="ltr" class="runtime-detail save-path">${esc(dataDir)}</bdi>
        </div>
        <div class="runtime-actions">
          <button type="button" class="btn ghost" data-action="gbt-save"${disabled}>更改共用存档目录</button>
          <button type="button" class="btn" data-action="saves-refresh"${disabled}>${icons.refresh}${tx('Refresh')}</button>
          <button type="button" class="btn primary" id="saves-backup" data-action="gbt-save-backup" ${destination}${disabled}>${tx('Back up now')}</button>
        </div>
      </div>
      ${setupBusy ? `<p role="status" class="runtime-detail">正在处理存档…</p>` : ''}
    </section>
    <div class="page-cols">
      <section class="page-main" aria-labelledby="save-backups-heading">
        <div class="card-head"><h2 class="card-title" id="save-backups-heading">${tx('Backups')}</h2></div>
        <p class="runtime-detail">恢复前会自动备份当前存档。仅恢复游戏存档，不改设置和其他文件。</p>
        ${backups || `<p class="save-empty">${backupLoadError ? esc(backupLoadError) : backupNames ? tx('No backups yet.') : tx('Loading backups…')}</p>`}
      </section>
      <section class="side-card" aria-labelledby="save-source-heading">
        <h2 id="save-source-heading">${tx('Import from another install')}</h2>
        <p>${tx('Your current saves are backed up first.')}</p>
        ${sources || `<p>${savesLoadError ? esc(savesLoadError) : saveSources === null ? tx('Looking for saves…') : tx('No other saves found. Pick a folder to search another location.')}</p>`}
        <button type="button" class="btn" id="saves-browse" data-action="saves-browse"${disabled}>${icons.folder}${tx('Pick folder')}</button>
      </section>
    </div>
  </div>`
}

let passedChecksOpen = false

function renderHardware(): string {
  const hw = hardware
  const unknown = t('Not reported')
  const driver = setupChecks.find(check => check.id === 'driver')
  // Older backends expose only the NVIDIA setup check with its recommendation.
  const version = hw?.driverVersion || driver?.detail.match(/^Version (\d+(?:\.\d+)*)\.(?: |$)/)?.[1]
  const facts = [
    [t('Graphics'), compactGpuName(hw?.gpu)],
    [t('VRAM'), hw?.vramBytes ? t('{0} GB', Math.round(hw.vramBytes / 2 ** 30)) : unknown],
    [t('Driver'), version || (driver?.detail ? t(driver.detail) : setupLoading ? t('Checking…') : t('Not reported'))],
    [t('CPU'), hw?.logicalCores ? t('{0} threads', hw.logicalCores) : unknown],
    [t('OS'), hw?.os || unknown],
  ]
  return `<dl class="system-hardware">${facts.map(([label, value]) =>
    `<div><dt>${esc(label)}</dt><dd><bdi>${esc(value)}</bdi></dd></div>`).join('')}</dl>`
}

function renderSetup(): string {
  const passed = setupChecks.filter(c => c.status === 'ok')
  const remaining = ['bad', 'warn', 'info'].flatMap(status => setupChecks.filter(c => c.status === status))
  const problems = remaining.filter(c => c.status !== 'info').length
  const fixable = setupChecks.filter(c => c.fix && c.id !== 'gpu' && c.id !== 'driver')
  const locked = setupBusy || setupLoading || runtimeBusy || isBusyProcess() || updateInstalling
  return `
    <div class="runtimes-stack system-page">
      <div class="page-head">
        <div><h1 id="health-title">${tx('PC Setup')}</h1>
          <p id="health-note" role="status">${setupLoading ? tx('Checking…') : problems ? tx('{0} to look at', problems) : setupChecks.length ? tx('All good') : tx('Not checked')}</p>
        </div>
        <button type="button" class="btn" id="setup-recheck" data-action="setup-recheck"${locked ? ' disabled' : ''}>${icons.refresh}${tx('Recheck all')}</button>
      </div>
      ${renderHardware()}
      <div class="page-cols">
        <section class="page-main" aria-labelledby="recommendations-heading">
          <div class="card-head">
            <h2 class="card-title" id="recommendations-heading">${tx('PC recommendations')}</h2>
            ${fixable.length ? `<button type="button" class="btn sm" id="setup-apply-all" data-action="setup-apply-all"${locked ? ' disabled' : ''}>
              ${icons.check}${tx('Apply all recommended ({0})', fixable.length)}</button>` : ''}
          </div>
          ${remaining.map(renderSetupRow).join('')}
          ${!setupChecks.length && !setupLoading ? `<p class="runtime-detail">${tx('No PC checks available.')}</p>` : ''}
          ${passed.length ? `<details id="passed-checks"${passedChecksOpen ? ' open' : ''}>
            <summary>${icons.check}${passed.length === 1 ? tx('1 check passed') : tx('{0} checks passed', passed.length)}
              <span class="checks-show">${tx('Show')}</span><span class="checks-hide">${tx('Hide')}</span>
            </summary>
            ${passed.map(renderSetupRow).join('')}
          </details>` : ''}
        </section>
        <aside class="side-card">
          <h2>${tx('Need help?')}</h2>
          <p>${tx('Nothing changes until you press a button.')}</p>
          <button type="button" class="btn" data-tab="Console">${tx('Logs')}</button>
          <button type="button" class="btn ghost" data-action="open-logs">${icons.folder}${tx('Open Logs Folder')}</button>
        </aside>
      </div>
    </div>`
}

function selectTab(next: Tab, focus = false): void {
  if (tab !== next) {
    if (tab === 'Multiplayer') lobby.unmount()
    if (next === 'Mods') { mods = undefined; meritStatus = undefined; meritError = '' }
    tab = next
    const targetLong = LONG_PAGES.includes(next)
    if (targetLong) longScrollTarget = next
    if (notice && !notice.error) setNotice()
    renderPane()
    const canvas = el('canvas')
    if (canvas && !targetLong) canvas.scrollTop = 0
    if (tab === 'Settings' || tab === 'Play') void refreshSettings()
    if (tab === 'Play' || tab === 'Settings' || tab === 'Setup') void syncTrackState()
    if (tab === 'Runtimes' && !runtimeBusy) void refreshRuntimes()
    if (tab === 'Mods') { void refreshMods(); void refreshTrainers() }
    if (tab === 'Trainers') void refreshTrainers()
    if (tab === 'Setup') void refreshSetup()
    if (tab === 'Saves') void refreshSaveSources().then(() => { if (tab === 'Saves') renderPane() }).catch(e => setNotice(e, true))
  }
  if (focus) el('tab-' + primaryTab())?.focus()
}

/* ============================================================================
 * Named Actions
 * ============================================================================ */

async function runAction(name: string, triggerBtn?: HTMLButtonElement): Promise<void> {
  if (name.startsWith('profile-')) return runProfileAction(name)
  if (name.startsWith('gbt-') && name !== 'gbt-save-backup' && name !== 'gbt-save-restore') return trackAction(name)
  switch (name) {
    case 'open-cache': {
      const input = el<HTMLInputElement>('path-cacheDir')
      if (!input) break
      if (selectedVodka() && !await changeCachePath(input.value.trim())) break
      await invoke('open_cache', { path: input.value.trim() })
      break
    }
    case 'dismiss-shader-result':
      shaderResult = undefined
      updateShaderDrawer()
      break
    case 'meritline-install':
    case 'meritline-update':
    case 'meritline-enable':
    case 'meritline-disable':
    case 'meritline-remove': {
      const action = name.slice('meritline-'.length)
      const download = action === 'install' || action === 'update'
      await changeMods(async () => {
        setNotice()
        meritStatus = await meritAction(action)
        setNotice(action === 'remove' ? '已移除成就模组，本机成就进度已保留。' :
          download ? '成就模组已通过 SHA-256 校验，下次启动游戏时生效。' : '已保存成就模组设置。')
      }, download ? '正在下载并校验…' : '正在处理…')
      break
    }
    case 'mods-refresh':
      await Promise.all([refreshMods(), refreshTrainers()])
      break
    case 'mods-open':
      if (vodkaAtLeast('v0.7.0')) await invoke('open_mods_folder', { config, kind: triggerBtn?.dataset.folder })
      break
    case 'mods-clear':
    case 'mods-browse':
      await changeMods(() => chooseModFolder(name === 'mods-clear'))
      break
    case 'dismiss-notice':
      setNotice()
      break
    case 'notice-open-runtimes':
      selectTab('Runtimes')
      break
    case 'notice-pick-game':
      settingsTab = 'game'
      selectTab('Settings')
      await pickPath('gameDir')
      break
    case 'notice-open-setup':
      selectTab('Setup')
      break
    case 'notice-open-graphics':
      settingsTab = 'graphics'
      selectTab('Settings')
      break
    case 'saves-refresh':
      await refreshSaveSources()
      break
    case 'gbt-save-backup':
    case 'gbt-save-restore': {
      if (saveChangesBlocked()) return
      const dataDir = config.paths.dataDir
      if (!dataDir) { setNotice('还没有选择存档目录。', true); return }
      if (triggerBtn?.dataset.destination && triggerBtn.dataset.destination !== dataDir) return
      const restore = name === 'gbt-save-restore'
      const activeTab = tab
      let backup = triggerBtn?.dataset.backup
      if (restore) {
        const names = (await invoke<string[]>('list_save_backups')).filter(validBackupName)
        backup ??= names.filter(item => !item.startsWith('auto-')).sort((a,b) => a.localeCompare(b, undefined, { numeric: true })).pop()
        if (!backup || !names.includes(backup)) { setNotice('没有找到可恢复的存档备份。', true); return }
        if (!await decide('恢复存档备份', '备份：' + backup + '\n目标：' + dataDir +
          '\n\n恢复前会自动备份当前存档。仅恢复游戏存档，不改设置和其他文件。', '恢复备份', '取消')) return
      }
      if (activeTab !== tab || dataDir !== config.paths.dataDir || saveChangesBlocked()) return
      setupBusy = name
      trackBusy = true
      updateChrome()
      try {
        if (restore) {
          await invoke<string>('restore_saves', { dataDir, name: backup })
          setNotice('已恢复存档备份：' + backup)
        } else {
          const result = await invoke<string>('backup_saves', { dataDir })
          const [path, bytes] = result.split('|')
          setNotice('已备份存档：' + path + (bytes ? '（' + Math.round(Number(bytes) / 1024) + ' KB）' : ''))
        }
        if (tab === 'Saves') await refreshSaveSources()
      } finally {
        setupBusy = null
        trackBusy = false
        if (tab === 'Saves') renderPane()
        else updateChrome()
      }
      break
    }
    case 'gbt-quick-play': {
      try {
        const lnk = await invoke<string>('create_quick_play_shortcut')
        setNotice('已创建桌面快捷方式：' + lnk)
      } catch (error) {
        setNotice(error, true)
      }
      break
    }
    case 'hero-play':
    case 'prepare-play':
      playAfterShaders = true
      if (!await launchProcess('shaders')) playAfterShaders = false
      break
    case 'topbar-launch':
      if (process?.active) await stopProcess()
      else await launchProcess('play')
      break
    case 'stop-process':
      await stopProcess()
      break
    case 'rail-status':
      if (process?.active || process?.failed) selectTab('Console')
      else selectTab('Play')
      break
    case 'open-palette':
      setPaletteOpen(!paletteOpen)
      break
    case 'close-palette':
      setPaletteOpen(false)
      break
    case 'win-min':
      await getCurrentWindow().minimize()
      break
    case 'win-max':
      await getCurrentWindow().toggleMaximize()
      await syncWindowMaxState()
      break
    case 'win-close':
      await getCurrentWindow().close()
      break
    case 'palette-reset': {
      const activePreset = detectActivePreset(config.theme)
      const custom = hasCustomTokenOverrides(config.theme)
      config.theme = custom ? buildThemeForPreset(activePreset) : buildThemeForPreset('ember')
      applyThemeToDocument(config.theme)
      drawPaletteDrawer()
      updatePaletteTrigger()
      await saveConfig()
      break
    }
    case 'palette-copy': {
      const css = formatCssTokensSnippet(config.theme)
      await navigator.clipboard.writeText(css)
      if (triggerBtn) {
        const prev = triggerBtn.innerHTML
        triggerBtn.innerHTML = `${icons.check}<span>Copied</span>`
        window.clearTimeout(copyFeedbackTimer)
        copyFeedbackTimer = window.setTimeout(() => {
          triggerBtn.innerHTML = prev
        }, 1600)
      }
      break
    }
    case 'toggle-vram':
      vramOpen = !vramOpen
      drawVramCard()
      el('vram-toggle')?.focus({ preventScroll: true })
      break
    case 'changed-filter':
      changedOnly = !changedOnly
      drawSettingsTabContent()
      break
    case 'clear-search': {
      globalSearch = ''
      const inp = el<HTMLInputElement>('settings-global-search')
      if (inp) {
        inp.value = ''
        inp.focus()
      }
      drawSettingsTabContent()
      break
    }
    case 'apply-best-preset':
      applyBestPreset()
      break
    case 'vram-trim':
      await applyVramTrim()
      break
    case 'vram-undo':
      await undoVramTrim()
      break
    case 'install-dlss-fg': {
      if (vodkaAtLeast('v0.9.0')) {
        await installRuntimeIds(selectedRuntimes().pending.map(pkg => pkg.id).filter(id => ['streamline', 'mfg', 'dlss-int8'].includes(id)))
        break
      }
      const stack = dlssFgStackState()
      const toInstall = stack.missingIds.length ? stack.missingIds : ['streamline', 'mfg']
      await installRuntimeIds(toInstall)
      if (isNvidiaGpu()) {
        applyBestPreset()
      }
      break
    }
    case 'reload-settings':
      await refreshSettings(true)
      break
    case 'reload-bindings':
      capturingBind = null
      capturingUnified = null
      await refreshBindings(true)
      break
    case 'unified-reload':
      capturingUnified = null
      await flushUnifiedSaves()
      await refreshUnifiedInput(true)
      break
    case 'unified-reset':
      await unifiedAction('unified-input-reset')
      break
    case 'unified-apply':
      await unifiedAction('unified-input-apply')
      break
    case 'reset-tab':
      await resetActiveSettingsTab()
      break
    case 'refresh-runtimes':
      await refreshRuntimes()
      break
    case 'copy-runtime-dir': {
      const dir = larpRootDir()
      if (!dir) break
      await navigator.clipboard.writeText(dir)
      setNotice('Copied runtime directory path.')
      break
    }
    case 'toggle-autoscroll': {
      autoScroll = !autoScroll
      if (triggerBtn) triggerBtn.setAttribute('aria-pressed', String(autoScroll))
      if (autoScroll) {
        const output = el('log-console')
        if (output) output.scrollTop = output.scrollHeight
        const jump = el('jump-latest')
        if (jump) jump.hidden = true
      }
      break
    }
    case 'jump-latest': {
      autoScroll = true
      const toggleBtn = el('toggle-autoscroll')
      if (toggleBtn) toggleBtn.setAttribute('aria-pressed', 'true')
      const output = el('log-console')
      if (output) output.scrollTop = output.scrollHeight
      const jump = el('jump-latest')
      if (jump) jump.hidden = true
      break
    }
    case 'export-log':
      setNotice('日志已导出到 ' + await invoke<string>('export_log'))
      break
    case 'copy-logs': {
      const visible = filteredLogs()
      if (!visible.length) break
      await navigator.clipboard.writeText(visible.map(formatPlainLog).join(''))
      if (triggerBtn) {
        const prev = triggerBtn.innerHTML
        triggerBtn.innerHTML = `${icons.check}<span>Copied</span>`
        window.setTimeout(() => {
          triggerBtn.innerHTML = prev
        }, 1400)
      }
      break
    }
    case 'clear-logs':
      countLogLines(logLines, -1)
      logLines = []
      updateConsoleFilterCounts()
      appendConsoleLines([], true)
      setNotice()
      break
    case 'open-logs':
      await invoke<void>('open_logs')
      break
    case 'refresh-trainers':
      await refreshTrainers()
      break
    case 'open-link':
      await invoke<void>('open_link', { name: triggerBtn?.dataset.link ?? '' })
      break
    case 'setup-recheck':
      setupResults = {}
      await refreshSetup()
      break
    case 'setup-fix': {
      const id = triggerBtn?.dataset.fix ?? ''
      if (id) {
        await applySetupFix(id)
        await refreshSetup()
      }
      break
    }
    case 'setup-apply-all':
      await applyAllSetupFixes()
      break
    case 'saves-browse': {
      const chosen = await open({ title: t('Select your LarpCity folder'), directory: true, multiple: false })
      if (typeof chosen === 'string') {
        savesExtra = chosen
        await refreshSaveSources()
        renderPane()
      }
      break
    }
    case 'saves-import': {
      const source = triggerBtn?.dataset.source ?? ''
      const destination = triggerBtn?.dataset.destination ?? ''
      if (source && destination && destination === config.paths.dataDir && !saveChangesBlocked()) {
        if (!await decide('导入剧情存档', '来源：' + source + '\n目标：' + destination + '\n导入前会备份目标目录中的现有存档。', '备份并导入', '取消')) return
        if (tab !== 'Saves' || destination !== config.paths.dataDir || saveChangesBlocked()) return
        setupBusy = 'saves'
        trackBusy = true
        renderPane()
        try {
          setupResults['saves:' + JSON.stringify([destination, source])] = await invoke<string>('import_saves', { source, dataDir: destination })
        } catch (error) {
          setupResults['saves:' + JSON.stringify([destination, source])] = String(error)
        } finally {
          setupBusy = null
          trackBusy = false
          renderPane()
        }
      }
      break
    }
    case 'check-update':
      await checkForUpdates(true)
      break
    case 'install-update':
      await installUpdate()
      break
    case 'dismiss-update':
      updateDismissed = true
      drawUpdateUi()
      break
  }
}

/* ============================================================================
 * Auto-Updater (GitHub Releases, git.gtahub.st mirror)
 * ============================================================================ */

function drawUpdateUi(): void {
  const version = boot?.appVersion || '0.2.0'
  const latest = updateInfo?.latestVersion.replace(/^v/i, '') || ''
  const railBtn = el<HTMLButtonElement>('rail-update-btn')
  if (railBtn) {
    railBtn.disabled = updateChecking || updateInstalling
    railBtn.classList.remove('has-update')
    if (updateInstalling) {
      railBtn.innerHTML = `<span class="dot live"></span><span class="rail-update-label">${esc(t('Updating…'))}</span>`
    } else if (updateChecking) {
      railBtn.innerHTML = `<span class="rail-update-ver">v${esc(version)}</span><span class="rail-update-label">${esc(t('Checking…'))}</span>`
    } else {
      railBtn.innerHTML = `<span class="rail-update-ver">v${esc(version)}</span><span class="rail-update-label">${esc(t('Check updates'))}</span>`
      railBtn.title = `检查中文启动器 v${version} 更新`
    }
  }

  const banner = el('update-banner')
  if (!banner) return
  // Launcher updates are announced by the confirmation dialog only. The banner is
  // reserved for install progress after the user accepts that dialog.
  const show = updateInstalling
  banner.hidden = !show
  if (!show) return

  if (updateInstalling) {
    const p = updateProgress
    const msg = p?.message || 'Preparing update…'
    const hasTotal = p?.total != null && p.total > 0
    const pct = hasTotal ? Math.min(100, Math.round((p!.bytes / p!.total!) * 100)) : null
    const detail =
      p?.stage === 'downloading' && hasTotal
        ? `${formatBytes(p.bytes)} / ${formatBytes(p.total!)} (${pct}%)`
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
    return
  }

  if (updateInfo?.updateAvailable) {
    const sizeText = updateInfo.assetSize ? ` · ${formatBytes(updateInfo.assetSize)}` : ''
    const busy = isBusyProcess() || runtimeBusy
    banner.innerHTML = `
      <div class="update-banner-head">
        <div class="update-banner-copy">
          <strong>中文启动器有新版本 v${esc(latest)}</strong>
          <small>当前 v${esc(updateInfo.currentVersion)}${esc(sizeText)} · SHA-256 校验</small>
          <strong>更新内容</strong>
          <div class="release-notes" tabindex="0">${esc(releaseDetails(updateInfo.notes))}</div>
        </div>
        <div class="update-banner-actions">
          <button type="button" class="btn sm ghost" data-action="dismiss-update">${esc(t('Later'))}</button>
          <button type="button" class="btn sm primary" data-action="install-update"${busy ? ' disabled' : ''}>
            <span>更新并重启</span>
          </button>
        </div>
      </div>`
  }
}

async function checkForUpdates(manual: boolean): Promise<void> {
  if (updateChecking || updateInstalling) return
  updateChecking = true
  drawUpdateUi()
  try {
    const info = await invoke<UpdateInfo>('check_update')
    updateInfo = info
    if (info.updateAvailable) {
      updateDismissed = false
    } else if (manual) {
      setNotice(`中文启动器 v${info.currentVersion} 当前已是最新版本，可以开始游戏。`)
    }
  } catch (error) {
    if (manual) setNotice(error, true)
  } finally {
    updateChecking = false
    drawUpdateUi()
  }
  // The confirmation dialog is the single launcher-update prompt (it contains
  // version, notes and update/later buttons). The main-window banner stays hidden
  // until the user accepts, then only shows installation progress.
  if (updateInfo?.updateAvailable && !updateDismissed && !document.querySelector('dialog[open]') && !isBusyProcess() && !starting && !runtimeBusy) {
    const offer = updateInfo
    const accept = await decide('中文启动器有新版本 ' + offer.latestVersion,
      '当前 v' + offer.currentVersion + '\n启动器更新目录：' + trackState.installDir +
      '\n\n更新内容\n' + releaseDetails(offer.notes), '更新并重启', '稍后更新')
    if (updateInfo !== offer) return
    if (accept) await installUpdate()
    else {
      updateDismissed = true
      drawUpdateUi()
    }
  } else if (manual && updateInfo?.updateAvailable) {
    el('update-banner')?.scrollIntoView({ block: 'nearest' })
  }
}

async function installUpdate(): Promise<void> {
  if (updateInstalling || !updateInfo?.updateAvailable) return
  if (isBusyProcess()) {
    setNotice('Stop VODKA before installing an update.', true)
    return
  }
  if (runtimeBusy) {
    setNotice('Wait for runtime installation to finish before updating.', true)
    return
  }
  updateInstalling = true
  updateDismissed = false
  updateProgress = { stage: 'checking', message: 'Starting update…', bytes: 0, total: null }
  updateChrome()
  try {
    await invoke<void>('install_update', { tag: updateInfo!.latestVersion })
  } catch (error) {
    updateInstalling = false
    updateProgress = undefined
    setNotice(error, true)
    updateChrome()
  }
}

/* ============================================================================
 * Event Delegation & Keyboard Navigation
 * ============================================================================ */

function wireEvents(): void {
  bindProfiles(app)
  el('launch-menu')!.addEventListener('click', event => {
    if ((event.target as Element).closest('button')) el('launch-menu')?.hidePopover()
  })
  el<HTMLInputElement>('play-after')!.onchange = event => { playAfterShaders = (event.target as HTMLInputElement).checked }
  document.addEventListener('toggle', event => {
    if (event.target instanceof HTMLDetailsElement && event.target.id === 'passed-checks' && event.target.isConnected) {
      passedChecksOpen = event.target.open
    }
  }, true)
  installDropdowns(app, () => !!capturingBind || !!capturingUnified)
  const focusSetting = (event: Event) => {
    if (tab !== 'Settings') return
    const target = event.target as Element
    const art = target.closest<HTMLElement>('.look')
    if (art) showPresetInfo(art.dataset.profile)
    const row = target.closest<HTMLElement>('#settings-content .setting-row')
    if (row && !row.classList.contains('focused')) selector.showRow(row)
  }
  app.addEventListener('focusin', focusSetting)
  app.addEventListener('pointerover', focusSetting)
  app.addEventListener('keydown', event => {
    if (event.defaultPrevented || tab !== 'Settings' || capturingBind || capturingUnified) return
    const target = event.target as HTMLElement
    const presets = target.closest('.looks')
    const tabs = target.closest('.tab-track')
    if ((presets || tabs) && ['ArrowLeft','ArrowRight'].includes(event.key)) {
      const items = [...(presets || tabs)!.querySelectorAll<HTMLButtonElement>('button:enabled')]
      const i = items.indexOf(target as HTMLButtonElement)
      const next = items[(i + (event.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length]
      next?.focus()
      if (tabs) next?.click()
      event.preventDefault()
    } else if (target.closest('#settings-content, .looks')) selector.rowShortcut(event)
  })
  app.addEventListener('click', async event => {
    const target = event.target as HTMLElement

    if (target.id === 'drawer-backdrop') {
      setPaletteOpen(false)
      return
    }

    const button = target.closest<HTMLButtonElement>('button')
    if (!button) return

    try {
      if (button.dataset.uiScale) {
        writeUiScale(button.dataset.uiScale)
        for (const b of document.querySelectorAll<HTMLButtonElement>('[data-ui-scale]')) {
          b.setAttribute('aria-pressed', String(b.dataset.uiScale === button.dataset.uiScale))
          b.setAttribute('aria-checked', String(b.dataset.uiScale === button.dataset.uiScale))
        }
        await applyUiScale()
        return
      } else if (button.dataset.kbCancel) {
        capturingBind = null
        capturingUnified = null
        drawSettingsTabContent()
        return
      } else if (button.dataset.kbBindEsc) {
        commitCapturedKey('Esc')
        return
      } else if (button.dataset.kbCapture) {
        const action = button.dataset.kbCapture
        const index = button.dataset.kbIndex !== undefined ? Number.parseInt(button.dataset.kbIndex, 10) : null
        if (button.dataset.kbUnified && unifiedInput) {
          capturingUnified = { id: action, index: Number.isNaN(index as number) ? null : index }
          capturingBind = null
        } else {
          capturingBind = { action, index: Number.isNaN(index as number) ? null : index }
          capturingUnified = null
        }
        drawSettingsTabContent()
        return
      } else if (button.dataset.kbRemove && button.dataset.kbIndex !== undefined) {
        const action = button.dataset.kbRemove
        const idx = Number.parseInt(button.dataset.kbIndex, 10)
        if (button.dataset.kbUnified && unifiedInput) {
          const row = unifiedInput.rows?.find(r => r.id === action)
          if (row) {
            const list = parseUnifiedKeys(row.value)
            if (idx >= 0 && idx < list.length) {
              list.splice(idx, 1)
              updateUnifiedRow(action, list.length ? list.join(', ') : 'none')
            }
          }
          return
        }
        if (!bindingsState) return
        const list = [...(bindingsState.keys[action] ?? [])]
        if (idx >= 0 && idx < list.length) {
          list.splice(idx, 1)
          bindingsState.keys[action] = list
          drawSettingsTabContent()
          void persistBindings('Keybind removed')
        }
        return
      } else if (button.dataset.kbSprint && bindingsState) {
        bindingsState.sprintMode = button.dataset.kbSprint as SprintMode
        drawSettingsTabContent()
        void persistBindings('Sprint mode saved')
        return
      } else if (button.dataset.kbPrompts && bindingsState) {
        bindingsState.prompts = button.dataset.kbPrompts as PromptStyle
        drawSettingsTabContent()
        void persistBindings('Button prompts saved')
        return
      } else if (button.dataset.kbAutocenter && bindingsState) {
        bindingsState.vehicleAutoCenter = button.dataset.kbAutocenter as AutoCenterMode
        drawSettingsTabContent()
        void persistBindings('Vehicle auto-center saved')
        return
      } else if (button.dataset.jumpSettings) {
        capturingBind = null
        capturingUnified = null
        globalSearch = ''
        changedOnly = false
        settingsTab = button.dataset.jumpSettings === 'game' && selectedVodka() ? 'launcher' : button.dataset.jumpSettings as SettingsTab
        selectTab('Settings')
      } else if (button.dataset.tab) {
        capturingBind = null
        capturingUnified = null
        selectTab(button.dataset.tab as Tab)
      } else if (button.dataset.settingsTab) {
        capturingBind = null
        capturingUnified = null
        globalSearch = ''
        changedOnly = false
        settingsTab = button.dataset.settingsTab as SettingsTab
        drawSettingsTabContent()
        const canvas = el('canvas')
        if (canvas) canvas.scrollTop = 0
      } else if (button.dataset.action) {
        await runAction(button.dataset.action, button)
      } else if (button.dataset.pick) {
        await pickPath(button.dataset.pick as keyof Paths | 'mfgUnlocker')
      } else if (button.dataset.clearPath) {
        await changePath(button.dataset.clearPath as keyof Paths | 'mfgUnlocker', '')
      } else if (button.dataset.process) {
        await launchProcess(button.dataset.process as ProcessKind)
      } else if (button.dataset.runtime) {
        await runRuntimeAction(button.dataset.runtime, button.dataset.package)
      } else if (button.dataset.openRuntimeFolder !== undefined) {
        await openRuntimeFolderDialog(button.dataset.openRuntimeFolder)
      } else if (button.dataset.step && button.closest('.setting-row')) {
        selector.stepRow(button.closest<HTMLElement>('.setting-row')!, Number(button.dataset.step))
      } else if (button.dataset.rowReset !== undefined) {
        document.querySelector<HTMLButtonElement>('.setting-row.focused .revert-btn')?.click()
      } else if (button.dataset.use) {
        const key = button.dataset.use
        vramOpen = false
        const owner = activeCategories().find(({id}) => sectionGroups(id).some(([, keys]) => keys.includes(key)))
        if (owner) {
          globalSearch = ''
          changedOnly = false
          settingsTab = owner.id
          drawSettingsTabContent()
          const row = el('row-' + key)
          row?.focus({ preventScroll: true })
          row?.scrollIntoView({ block: 'center' })
        }
      } else if (button.dataset.qualityPreset) {
        applyQualityPreset(button.dataset.qualityPreset)
      } else if (button.dataset.presetUndo !== undefined) {
        applyPresetUndo()
      } else if (button.dataset.segKind && button.dataset.segKey && button.dataset.segValue !== undefined) {
        const kind = button.dataset.segKind
        const key = button.dataset.segKey
        const val = button.dataset.segValue
        if (kind === 'setting') {
          saveTitleSetting(key, val)
          refreshSettingsViewPreservingFocus()
        } else {
          setLaunchOptionValue(key as keyof LaunchOptions, val)
        }
      } else if (button.dataset.revertKind && button.dataset.revertKey) {
        const kind = button.dataset.revertKind
        const key = button.dataset.revertKey
        if (kind === 'setting') {
          saveTitleSetting(key, 'default')
          refreshSettingsViewPreservingFocus()
        } else if (key === 'mfgUnlocker') {
          await changePath('mfgUnlocker', '')
        } else {
          const defVal = boot.defaultLaunch[key as keyof LaunchOptions]
          setLaunchOptionValue(key as keyof LaunchOptions, defVal)
        }
      } else if (button.dataset.logFilter) {
        logFilter = button.dataset.logFilter as ConsoleFilter
        for (const b of document.querySelectorAll<HTMLButtonElement>('[data-log-filter]')) {
          b.setAttribute('aria-pressed', String(b.dataset.logFilter === logFilter))
        }
        appendConsoleLines(logLines, true)
      } else if (button.dataset.preset) {
        const nextPreset = button.dataset.preset as PresetId
        config.theme = buildThemeForPreset(nextPreset)
        applyThemeToDocument(config.theme)
        drawPaletteDrawer()
        updatePaletteTrigger()
        await saveConfig()
      }
    } catch (error) {
      setNotice(error, true)
    }
  })

  app.addEventListener('change', event => {
    const target = event.target as HTMLInputElement | HTMLSelectElement
    if (target instanceof HTMLInputElement && target.dataset.unifiedEnabled !== undefined) {
      void unifiedAction('unified-input-toggle', target.checked ? '1' : '0')
      return
    }
    if (target instanceof HTMLInputElement && target.dataset.unifiedBool && unifiedInput) {
      updateUnifiedRow(target.dataset.unifiedBool, target.checked ? '1' : '0')
      return
    }
    if (target.dataset.slider) {
      refreshSettingsViewPreservingFocus()
    } else if (target.id === 'gbt-track') {
      void trackAction('gbt-select', target.value)
    } else if (target instanceof HTMLInputElement && target.dataset.mod) {
      const change = JSON.parse(decodeURIComponent(target.dataset.mod)) as ModChange
      const enabled = target.checked
      void changeMods(() => setMod(change, enabled))
    } else if (target.dataset.autoCheck) {
      config.autoCheckUpdates = target.value === 'on'
      void saveConfig(t('Launcher updates')).catch(() => undefined)
    } else if (target.dataset.autoCheckUpstream) {
      config.autoCheckUpstream = target.value === 'on'
      void saveConfig(t('Upstream updates')).catch(() => undefined)
    } else if (target.dataset.launcherLanguage) {
      const nextLang = setLanguage(target.value) as Language
      config.language = nextLang
      syncShellTranslations()
      renderPane()
      updateChrome()
      void saveConfig(t('Launcher Language')).catch(() => undefined)
    } else if (target.dataset.path) {
      void changePath(target.dataset.path as keyof Paths | 'mfgUnlocker', target.value.trim())
    } else if (target instanceof HTMLInputElement && target.dataset.titleSwitch) {
      const key = target.dataset.titleSwitch
      const off = titleSwitchOff[key]
      if (!off || !selectedVodka()) return
      saveTitleSetting(key, target.checked ? 'on' : off)
      refreshSettingsViewPreservingFocus()
    } else if (target.dataset.setting) {
      saveTitleSetting(target.dataset.setting, target.value)
      refreshSettingsViewPreservingFocus()
    } else if (target.dataset.option === 'aspectRatio' && vodkaAtLeast('v0.9.0')) {
      setLaunchOptionValue('resolution', resolutionForAspect(target.value, config.launch, trackResolutionChoices(), hardware))
    } else if (target.dataset.option) {
      handleLaunchInput(target, target.dataset.option as keyof LaunchOptions)
    } else if (target.dataset.kbBool && bindingsState) {
      const key = target.dataset.kbBool as
        | 'nativeAim'
        | 'invertY'
        | 'menuMouse'
        | 'keyboardDriving'
        | 'nativeActions'
        | 'aircraftBumperYaw'
        | 'aircraftTenkeyless'
        | 'wheelWeaponSwitch'
      bindingsState[key] = (target as HTMLInputElement).checked
      void persistBindings('Saved')
    } else if (target.dataset.kbNum && bindingsState) {
      const key = target.dataset.kbNum as 'aimSensitivity' | 'sensitivity'
      const parsed = Number.parseFloat(target.value)
      if (Number.isFinite(parsed) && parsed > 0) {
        bindingsState[key] =
          key === 'aimSensitivity'
            ? Math.min(0.05, Math.max(0.00005, parsed))
            : Math.min(5, Math.max(0.005, parsed))
        drawSettingsTabContent()
        void persistBindings('Sensitivity saved')
      } else {
        target.value = String(bindingsState[key])
      }
    } else if (target.dataset.swatchHex) {
      const token = target.dataset.swatchHex
      if (!isValidHex(target.value)) {
        const resolved = resolveEffectiveTokens(config.theme)
        target.value = resolved[token]
        target.removeAttribute('aria-invalid')
      }
    }
  })

  app.addEventListener('input', event => {
    const target = event.target as HTMLInputElement

    if (target.id === 'settings-global-search') {
      globalSearch = target.value
      const caret = target.selectionStart
      drawSettingsTabContent()
      const next = el<HTMLInputElement>('settings-global-search')
      if (next) {
        next.focus()
        if (caret != null) next.setSelectionRange(caret, caret)
      }
      return
    }
    if (target.dataset.slider) {
      const key = target.dataset.slider
      const idx = Number.parseInt(target.value, 10)
      if (key === 'upscaler_sharpening') {
        const steps = ['off', '0.1', '0.2', '0.3', '0.4', '0.5', '0.6', '0.7', '0.8', '0.9', '1']
        saveTitleSetting(key, steps[idx] ?? 'default', undefined, 180)
        syncSliderInPlace(key)
      } else if (percentageKeys.has(key)) {
        const choice = definitions.get(key)?.choices[idx]
        if (choice) saveTitleSetting(key, choice, undefined, 180)
        syncSliderInPlace(key)
      } else if (key === 'first_person_fov' || hdrSliderFields.includes(key)) {
        saveTitleSetting(key, fovSetting(definitions.get(key)?.choices ?? [], idx), undefined, 180)
        syncSliderInPlace(key)
      } else if (key === 'gamma') {
        saveTitleSetting(key, String(idx), undefined, 180)
        syncSliderInPlace(key)
      }
    } else if (target.dataset.kbRange && bindingsState) {
      const key = target.dataset.kbRange as 'aimSensitivity' | 'sensitivity'
      const parsed = Number.parseFloat(target.value)
      if (Number.isFinite(parsed) && parsed > 0) {
        bindingsState[key] = parsed
        const min = Number.parseFloat(target.min)
        const max = Number.parseFloat(target.max)
        const pct = Math.max(0, Math.min(100, ((parsed - min) / (max - min)) * 100))
        target.style.setProperty('--fill', `${pct}%`)
        const numInput = document.querySelector<HTMLInputElement>(`input[data-kb-num="${key}"]`)
        if (numInput) numInput.value = String(parsed)
        scheduleBindingsSave('Sensitivity saved')
      }
    } else if (target.dataset.swatchPicker) {
      const key = target.dataset.swatchPicker
      const isCore = CORE_TOKEN_KEYS.includes(key as (typeof CORE_TOKEN_KEYS)[number])
      applyTokenColorChange(key, target.value, isCore)
    } else if (target.dataset.swatchHex) {
      const key = target.dataset.swatchHex
      if (isValidHex(target.value)) {
        const isCore = CORE_TOKEN_KEYS.includes(key as (typeof CORE_TOKEN_KEYS)[number])
        applyTokenColorChange(key, target.value, isCore)
      } else {
        target.setAttribute('aria-invalid', 'true')
      }
    }
  })

  app.addEventListener(
    'toggle',
    event => {
      const target = event.target as HTMLElement
      if (target.id === 'palette-tokens-disclosure') {
        tokensOpen = (target as HTMLDetailsElement).open
      } else if (target.id === 'kb-look-disclosure' || target.id === 'unified-look-disclosure') {
        lookKeysOpen = (target as HTMLDetailsElement).open
      }
    },
    true,
  )

  document.addEventListener(
    'keydown',
    event => {
      if (capturingBind || capturingUnified) {
        event.preventDefault()
        event.stopPropagation()
        if (event.key === 'Escape') {
          capturingBind = null
          capturingUnified = null
          drawSettingsTabContent()
          return
        }
        const token = domKeyToToken(event)
        if (token) commitCapturedKey(token)
        return
      }
      if (event.key === 'Escape' && paletteOpen) {
        event.preventDefault()
        setPaletteOpen(false)
        return
      }

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault()
      if (tab !== 'Settings') selectTab('Settings')
      else drawSettingsTabContent()
      el<HTMLInputElement>('settings-global-search')?.focus()
      return
    }

    if (!(event.target instanceof HTMLElement)) return
    const nav = event.target.closest('.nav[role="tablist"], #section-tabs .tab-track')
    if (!nav) return
    const tabIds = Array.from(nav.querySelectorAll<HTMLElement>('[data-tab]'), button => button.dataset.tab as Tab)
    const index = tabIds.indexOf(nav.classList.contains('nav') ? primaryTab() : tab)
    switch (event.key) {
      case 'ArrowUp':
      case 'ArrowLeft':
        selectTab(tabIds[(index + tabIds.length - 1) % tabIds.length], true)
        break
      case 'ArrowDown':
      case 'ArrowRight':
        selectTab(tabIds[(index + 1) % tabIds.length], true)
        break
      case 'Home':
        selectTab(tabIds[0], true)
        break
      case 'End':
        selectTab(tabIds[tabIds.length - 1], true)
        break
      default:
        return
    }
    if (nav.classList.contains('tab-track')) el('system-' + tab)?.focus()
    event.preventDefault()
  }, true)

  document.addEventListener(
    'mousedown',
    event => {
      if (!capturingBind && !capturingUnified) return
      const target = event.target as HTMLElement | null
      if (target?.closest('[data-kb-cancel], [data-kb-bind-esc]')) return
      event.preventDefault()
      event.stopPropagation()
      const token = mouseButtonToToken(event.button)
      if (token) commitCapturedKey(token)
    },
    true,
  )

  document.addEventListener(
    'contextmenu',
    event => {
      if (capturingBind || capturingUnified) {
        event.preventDefault()
      }
    },
    true,
  )

  document.addEventListener(
    'wheel',
    event => {
      if ((!capturingBind && !capturingUnified) || event.deltaY === 0) return
      event.preventDefault()
      event.stopPropagation()
      commitCapturedKey(event.deltaY < 0 ? 'WheelUp' : 'WheelDown')
    },
    { capture: true, passive: false },
  )

  window.addEventListener('focus', () => {
    void refreshSettings()
    void syncTrackState()
  })

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return
    void refreshSettings()
    void syncTrackState()
  })

  window.setInterval(() => {
    if (!document.hidden && (tab === 'Settings' || tab === 'Play')) {
      void refreshSettings()
    }
  }, 2500)


  window.setInterval(() => {
    if (!process?.active || !telemetry.startedAt) return
    updateTopbarLiveChip()
    updateHeroLiveReadout()
    updateShaderDrawer()
    const statusText = el('rail-status-text')
    if (statusText && process.kind === 'play') {
      statusText.textContent = `Running · ${formatDuration(Date.now() - telemetry.startedAt)}`
    }
  }, 1000)
}

/* ============================================================================
 * Shell Bootstrap
 * ============================================================================ */

/* ============================================================================
 * UI Scale: the whole page zooms with the window (like a console launcher), so a
 * maximized window on a big screen gets bigger type and controls instead of empty
 * space. Design size 1040x700 = 100 %. A fixed scale can be picked in Appearance.
 * ============================================================================ */

const UI_SCALE_KEY = 'vodka.uiScale'
const UI_SCALE_CHOICES: [string, string][] = [
  ['auto', 'Auto'],
  ['0.9', '90%'],
  ['1', '100%'],
  ['1.15', '115%'],
  ['1.3', '130%'],
]
let appliedZoom = 0

function readUiScale(): string {
  try {
    const value = localStorage.getItem(UI_SCALE_KEY)
    return value && UI_SCALE_CHOICES.some(([v]) => v === value) ? value : 'auto'
  } catch {
    return 'auto'
  }
}

function writeUiScale(value: string): void {
  try {
    localStorage.setItem(UI_SCALE_KEY, value)
  } catch {
    // storage unavailable: the choice lasts for this session only
  }
}

async function autoUiZoom(): Promise<number> {
  try {
    const win = getCurrentWindow()
    const [size, factor] = await Promise.all([win.innerSize(), win.scaleFactor()])
    const fit = Math.min(size.width / factor / 1040, size.height / factor / 700)
    return Math.min(1.5, Math.max(0.85, Math.round(fit * 20) / 20))
  } catch {
    return 1
  }
}

async function applyUiScale(): Promise<void> {
  const pref = readUiScale()
  const zoom = pref === 'auto' ? await autoUiZoom() : Number(pref)
  if (!Number.isFinite(zoom) || Math.abs(zoom - appliedZoom) < 0.001) return
  appliedZoom = zoom
  try {
    await getCurrentWebview().setZoom(zoom)
  } catch {
    // outside Tauri (vite dev in a browser): CSS zoom is close enough
    document.documentElement.style.zoom = String(zoom)
  }
}

function renderUiScaleControl(): string {
  const current = readUiScale()
  return `<div class="segmented" role="radiogroup" aria-label="Interface size">${UI_SCALE_CHOICES.map(
    ([value, label]) =>
      `<button type="button" class="seg-btn" data-ui-scale="${value}" aria-pressed="${value === current}">${label}</button>`,
  ).join('')}</div>`
}

async function syncWindowMaxState(): Promise<void> {
  try {
    const maximized = await getCurrentWindow().isMaximized()
    const frame = el('app-frame')
    if (frame) frame.classList.toggle('is-maximized', maximized)
    const btn = el<HTMLButtonElement>('win-max-btn')
    if (btn) {
      btn.innerHTML = maximized ? icons.winRestore : icons.winMax
      btn.setAttribute('aria-label', maximized ? 'Restore window' : 'Maximize window')
      btn.title = maximized ? 'Restore' : 'Maximize'
    }
  } catch {
    // Ignore when running outside Tauri window context
  }
}

function syncShellTranslations(): void {
  for (const item of TABS) {
    const labelEl = document.querySelector<HTMLElement>(`#tab-${item.id} .dawn-nav-label`)
    if (labelEl) labelEl.textContent = t(item.label)
  }
  const updateLabel = document.querySelector<HTMLElement>('#rail-update-btn .rail-update-label')
  if (updateLabel && !updateInfo?.updateAvailable && !updateInstalling) {
    updateLabel.textContent = t('Check updates')
  }
  const shadersSpan = document.querySelector<HTMLElement>('.actionbar [data-process="shaders"] span')
  if (shadersSpan) shadersSpan.textContent = t('Prepare Shaders')
  const drawerTitle = document.querySelector<HTMLElement>('.drawer-head-title span')
  if (drawerTitle) drawerTitle.textContent = t('Palette Studio')
  fitShell()
}

let splashStartedAt: number | null = null
let splashDismissRequested = false
let splashDismissed = false

function dismissSplashNow(): void {
  if (splashDismissed) return
  splashDismissed = true
  const splash = el('boot-splash')
  if (!splash) return
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    splash.remove()
    return
  }
  splash.classList.add('is-leaving')
  const cleanup = () => splash.remove()
  splash.addEventListener('transitionend', cleanup, { once: true })
  window.setTimeout(cleanup, 240)
}

function scheduleSplashDismiss(): void {
  if (!splashDismissRequested || splashDismissed) return
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    dismissSplashNow()
    return
  }
  if (splashStartedAt === null) return
  // Dissolve as soon as Dawn's 483ms animation completes (no extra hold).
  const remaining = Math.max(0, 490 - (performance.now() - splashStartedAt))
  window.setTimeout(dismissSplashNow, remaining)
}

function startBootSplash(): void {
  const splash = el('boot-splash')
  if (!splash || splashDismissed || splashStartedAt !== null) return
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    splashStartedAt = performance.now()
    scheduleSplashDismiss()
    return
  }
  const begin = () => {
    if (splashDismissed || splashStartedAt !== null) return
    splash.classList.add('is-playing')
    splashStartedAt = performance.now()
    scheduleSplashDismiss()
  }
  const kick = () => requestAnimationFrame(begin)
  if (document.visibilityState === 'hidden') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'hidden') kick()
    }, { once: true })
  } else {
    kick()
  }
}

function playBrandIntro(): void {
  splashDismissRequested = true
  startBootSplash()
  scheduleSplashDismiss()
}

function positionMarks(): void {
  for (const mark of document.querySelectorAll<HTMLElement>('.slab, .ul')) {
    const selected = mark.parentElement?.querySelector<HTMLElement>('[aria-selected=true]')
    mark.style.setProperty('--x', (selected ? selected.offsetLeft : 0) + 'px')
    mark.style.setProperty('--w', (selected ? selected.offsetWidth : 0) + 'px')
    // Paint the initial selection at full width. Only subsequent moves slide.
    if (selected && !mark.classList.contains('placed')) {
      mark.getBoundingClientRect()
      mark.classList.add('placed')
    }
    if (selected && mark.parentElement && mark.parentElement.scrollWidth > mark.parentElement.clientWidth) {
      selected.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }
}

function fitTopBar(): void {
  const top = app.querySelector<HTMLElement>('.top')
  const nav = top?.querySelector<HTMLElement>('.nav')
  if (!top || !nav) return
  // Measure only tab boxes. The animated slab and badge can extend beyond them.
  const tabs = nav.querySelectorAll<HTMLElement>('.nv')
  const overflows = () => {
    const first = tabs[0].getBoundingClientRect()
    const last = tabs[tabs.length - 1].getBoundingClientRect()
    const span = Math.max(first.right, last.right) - Math.min(first.left, last.left)
    const padding = parseFloat(getComputedStyle(nav).paddingInlineStart)
    return span + 2 * padding > nav.getBoundingClientRect().width + 0.5
  }
  // Keep the official domain visible as long as the navigation fits.
  top.classList.remove('compact-links', 'support-icons', 'icon-links', 'tight-nav')
  if (!overflows()) return
  top.classList.add('compact-links')
  if (!overflows()) return
  top.classList.add('support-icons')
  if (overflows()) top.classList.add('icon-links')
  if (overflows()) top.classList.add('tight-nav')
}

function fitHomeScene(): void {
  const frame = el('app-frame')
  const height = el('home-view')?.offsetHeight
  if (frame) {
    if (height) frame.style.setProperty('--sky-height', height + 'px')
    else frame.style.removeProperty('--sky-height')
  }
}

function fitShell(): void {
  fitTopBar()
  fitHomeScene()
  positionMarks()
}

function launchNotices(): string {
  return `
      <section id="crash-card" tabindex="-1" aria-labelledby="crash-title" hidden></section>
      <div class="update-banner" id="update-banner" role="region" aria-label="${tx('VODKA update')}" hidden></div>
      <div class="callout" id="shader-result" hidden>
        <p class="callout-text" id="shader-result-text" role="status"></p>
        <button type="button" class="btn sm ghost" data-action="dismiss-shader-result">${tx('Dismiss')}</button>
      </div>
      <div class="shader-drawer" id="shader-drawer" aria-label="${tx('Shader preparation')}" hidden>
        <div class="shader-drawer-top">
          <div class="shader-drawer-title">
            <span class="shader-drawer-msg" id="shader-msg">${tx('Starting…')}</span>
          </div>
        </div>
        <p class="callout-text" id="shader-compile-limit" role="status" hidden></p>
        <dl class="shader-counters">
          <div class="shader-counter"><dt id="shader-counter-label">${tx('Processed')}</dt><dd id="shader-c-translated">—</dd></div>
          <div class="shader-counter"><dt>${tx('Cached')}</dt><dd id="shader-c-cached">—</dd></div>
          <div class="shader-counter"><dt>${tx('Pipelines')}</dt><dd id="shader-c-pipelines">—</dd></div>
          <div class="shader-counter"><dt>${tx('Elapsed')}</dt><dd id="shader-c-elapsed">00:00</dd></div>
        </dl>
      </div>

      `
}

function actionbar(): string {
  return `<footer class="actionbar">
    <button type="button" class="rail-update-btn" id="rail-update-btn" data-action="check-update"></button>
    <button type="button" class="foot-status" id="foot-status" data-action="rail-status" title="${tx('Show details')}"><span id="rail-status-dot" hidden></span>
      <strong id="rail-status-text"></strong>
      <span id="rail-status-detail"></span>
    </button>
    <div class="shader-progress" id="shader-progress" hidden>
      <div><span id="shader-pct" class="shader-pct">…</span><span id="shader-eta"></span></div>
      <div class="progress-track indeterminate" id="shader-track" role="progressbar" aria-label="${tx('Shader preparation progress')}">
        <div class="progress-fill" id="shader-fill"></div>
      </div>
    </div>
    <label id="play-after-label" hidden>
      <input type="checkbox" id="play-after">${tx('Play when done')}
    </label>
    <div class="key-hints" id="key-hints"></div>
    <div class="launch-group">
      <button type="button" class="btn primary btn-launch" id="topbar-launch" data-action="topbar-launch" disabled>
        ${icons.play}<span>${tx('Play')}</span>
      </button>
      <button type="button" class="btn primary" id="launch-more" popovertarget="launch-menu" aria-label="${tx('More launch options')}" title="${tx('More launch options')}">${icons.chevron}</button>
      <div class="action-menu" popover id="launch-menu" role="group" aria-label="${tx('More launch options')}">
        <button type="button" data-process="play">${icons.play}<span id="launch-now">${tx('Play now (may stutter)')}</span></button>
        <button type="button" data-action="prepare-play" id="prepare-play">${icons.shaders}${tx('Prepare & play')}</button>
        <button type="button" data-process="shaders">${icons.shaders}${tx('Prepare shaders only')}</button>
        <button type="button" data-jump-settings="game">${icons.settings}${tx('Launch options')}</button>
        <button type="button" data-tab="Mods">${icons.mods}${tx('Mods')}</button>
      </div>
    </div>
  </footer>`
}

function mountShell(): void {
  const websiteIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><ellipse cx="12" cy="12" rx="4" ry="10"/><path d="M2 12h20"/></svg>`
  const websiteTitle = tx('Open the official VODKA website (vodka.build)')
  const brandMark = `<img class="brand-mark" src="/brand/continued.svg" width="36" height="36" alt="" draggable="false" data-tauri-drag-region>`
  closeDropdown(app)
  app.innerHTML = `
    <div class="app-frame" id="app-frame">
      <div class="titlebar" data-tauri-drag-region>
        <div class="win-controls" role="group" aria-label="${tx('Window controls')}">
          <button type="button" class="win-btn" data-action="win-min" title="${tx('Minimize')}" aria-label="${tx('Minimize window')}">${icons.winMin}</button>
          <button type="button" class="win-btn" id="win-max-btn" data-action="win-max" title="${tx('Maximize')}" aria-label="${tx('Maximize window')}">${icons.winMax}</button>
          <button type="button" class="win-btn close" data-action="win-close" title="${tx('Close')}" aria-label="${tx('Close window')}">${icons.winClose}</button>
        </div>
      </div>

      <header class="top" data-tauri-drag-region>
        <div class="brand" data-tauri-drag-region>${brandMark}<b data-tauri-drag-region>VODKA</b></div>
        <nav class="nav" role="tablist" aria-label="${tx('Primary views')}">
          <span class="slab"></span>
          ${TABS.map(({ id, label }) => `<button type="button" class="nv" id="tab-${id}" role="tab" data-tab="${id}" aria-controls="pane"
            aria-selected="${id === primaryTab()}"><span class="dawn-nav-label">${tx(label)}</span>
            ${id === 'Setup' ? '<span class="badge" id="nav-badge-setup" aria-hidden="true" hidden></span>' : ''}
          </button>`).join('')}
        </nav>
        <div class="grow" data-tauri-drag-region></div>
        <div class="rail-links">
          <button type="button" class="rail-link website" data-action="open-link" data-link="website" aria-label="${websiteTitle}" title="${websiteTitle}">
            <span class="rail-link-icon">${websiteIcon}</span>
            <span class="rail-link-text"><strong dir="ltr">vodka.build</strong><small>${tx('Official website')}</small></span>
          </button>
          <button type="button" class="rail-link" data-action="gbt-tool-about" title="汉化与整合 · A-FEI- · 查看网盘二维码">
            <img src="${netdiskQr}" class="gbt-code" alt="GBTGame 网盘">
            <span class="rail-link-text"><strong>GBTGame</strong><small>A-FEI-</small></span>
          </button>
        </div>
      </header>
      <div id="section-tabs" class="tabs" hidden></div>
      <main class="canvas" id="canvas">
        <div class="canvas-inner">
          <div class="notice error" id="core-mismatch" role="alert" hidden></div>
          <div class="notice" id="notice" role="status" hidden></div>
          <div class="launch-notices">${launchNotices()}</div>

          <div id="pane" role="tabpanel"></div>
        </div>
      </main>

      ${actionbar()}
      <div class="update-banner" id="update-progress" role="status" hidden></div>
    </div>

    <div class="drawer-backdrop" id="drawer-backdrop"></div>
    <aside class="palette-drawer" id="palette-drawer" role="dialog" aria-modal="true" aria-label="${tx('Palette Studio')}" aria-hidden="true">
      <div class="drawer-head">
        <span class="drawer-head-title">${icons.palette}<span>${tx('Palette Studio')}</span></span>
        <button type="button" class="btn sm icon-only ghost" data-action="close-palette" aria-label="${tx('Close Palette Studio')}">${icons.close}</button>
      </div>
      <div class="drawer-body" id="palette-drawer-body"></div>
      <div class="drawer-foot">
        <button type="button" class="btn sm" id="palette-reset-btn" data-action="palette-reset">${tx('Reset')}</button>
        <button type="button" class="btn sm primary" data-action="palette-copy">${icons.copy}<span>${tx('Copy CSS Tokens')}</span></button>
      </div>
    </aside>`

  el('canvas')?.addEventListener('scroll', onLongScroll, { passive: true })
  window.addEventListener('resize', fitShell)
  void document.fonts.ready.then(fitShell)
  new ResizeObserver(fitShell).observe(app.querySelector('.top')!)
  fitShell()
}

async function main(): Promise<void> {
  startBootSplash()
  boot = await invoke<Bootstrap>('bootstrap')
  config = boot.config
  await readTracks()
  if (boot.firstRun) { config.launch.console = trackState.console; boot.firstRun = false }
  setLanguage(config.language)
  if (!config.paths.gameDir || !trackState.tracks.some(item => item.id === trackState.track && item.installed)) tab = 'Play'
  mountShell()
  connectProfiles({get config() { return config }, blocked: profileEditBlocked, edit: editProfile, notice: setNotice})
  connectBenchmark({
    get config() { return config }, get tab() { return tab }, get process() { return process },
    get values() { return values }, get definitions() { return definitions },
    get benchmarkActive() { return benchmarkActive }, set benchmarkActive(value) { benchmarkActive = value },
    updateChrome, renderPane, resolutionOptions, formatChoiceLabel,
    isBusyProcess: () => starting || !!process?.active || runtimeBusy || trackBusy || updateInstalling,
    shadersReady: profile => (!profile || config.launch.console === profile) && !!shaderResult && !shaderResult.interrupted,
    async flushPendingWrites() {
      await flushSettingWrites()
      await Promise.all([configQueue, settingsQueue, bindingsQueue])
    },
  })
  localizeWindow()
  syncShellTranslations()
  definitions = new Map(boot.definitions.map(def => [def.key, def]))
  await invoke<void>('reconcile_track_settings', { dataDir: config.paths.dataDir, track: trackState.track }).catch(() => undefined)
  await loadSettingsSchema(trackState.track)

  await Promise.all([
    listen<ProcessStatus>('process-status', ({ payload }) => {
      const wasActive = !!process?.active
      process = payload
      if (process.active && !wasActive) resetLiveMetrics(process.kind)
      if (!process.active) {
        if (process.kind === 'shaders') {
          shaderResult = { interrupted: process.failed || stopping || !!process.cancelled }
          if (playAfterShaders && !shaderResult.interrupted) window.setTimeout(() => void launchProcess('play'), 0)
          playAfterShaders = false
        }
        stopping = false
        telemetry.startedAt = null
        if (process.failed && process.message) {
          const refined = refineFailureNotice(process)
          setNotice(refined.text, true, refined.actions)
        } else {
          setNotice(process.message, process.failed)
        }
        if (process.kind === 'play') void refreshSettings()
      }
      updateChrome()
    }),
    listen<LogLine[]>('process-log', ({ payload }) => {
      const ts = formatTimestamp()
      const currentKind = process?.kind
      const stamped: StoredLogLine[] = payload.map(line => {
        ingestLogMetrics(line)
        const looksShader =
          currentKind === 'shaders' ||
          /^(?:PROGRESS |programs\s+\d+|containers\s+\d+|DXIL\s+|replaced\s+\d+)/i.test(line.text.trim())
        return {
          ...line,
          category: looksShader ? 'shaders' : 'game',
          timestamp: ts,
        }
      })
      logLines.push(...stamped)
      countLogLines(stamped, 1)
      const evicted = logLines.length > MAX_LOG_LINES ? logLines.splice(0, logLines.length - MAX_LOG_LINES) : []
      countLogLines(evicted, -1)
      if (tab === 'Console') {
        updateConsoleFilterCounts()
        const output = el('log-console')
        // Retire the visible subset too, so Copy never disagrees with the screen.
        if (output && evicted.length) {
          const removed = filteredLogs(evicted).length
          for (let i = 0; i < removed; i++) output.firstElementChild?.remove()
        }
        if (!output?.childElementCount || stamped.length >= MAX_LOG_LINES) {
          appendConsoleLines(logLines, true)
        } else appendConsoleLines(stamped)
      }
    }),
    listen<RuntimeProgress>('runtime-progress', ({ payload }) => {
      runtimeProgress = payload
      updateTopbarLiveChip()
      if (tab === 'Runtimes') drawRuntimeProgress()
    }),
    listen<string>('track-progress',({payload})=>{ if (!trackProgress(payload)) setNotice(payload) }),
    listen<UpdateProgress>('update-progress', ({ payload }) => {
      updateProgress = payload
      drawUpdateUi()
    }),
  ])

  applyThemeToDocument(config.theme)
  wireEvents()
  renderPane()
  playBrandIntro()
  if (boot.quickPlay) {
    try {
      await refreshReady()
      void refreshRuntimes(false)
      await launchProcess('play')
    } catch {
      // Failures surface through the normal notice.
    }
  }
  void syncWindowMaxState()
  void applyUiScale()
  window.addEventListener('resize', () => {
    void syncWindowMaxState()
    void applyUiScale()
  })

  if (boot.notice) {
    setNotice(boot.notice + '\n' + boot.configPath, true)
  }

  void refreshReady()
  void refreshSettings()
  void refreshBindings()
  if (config.paths.larpExe) {
    void refreshRuntimes(false)
  }
  drawUpdateUi()
  if (boot.justUpdated && await decide('已更新至 v' + boot.appVersion,
      releaseDetails(launcherNotes), '前往模组', '知道了')) selectTab('Mods')
  if (config.autoCheckUpstream !== false) void checkSelectedVodka()
  if (!boot.quickPlay && config.autoCheckUpdates !== false) {
    window.setTimeout(() => {
      void checkForUpdates(false)
    }, 1200)
  }

  void refreshSetup()

  void invoke<Hardware>('hardware_info')
    .then(result => {
      hardware = result
      updateChrome()
      if (tab === 'Play') {
        updateFactsBar()
        updateQuickGraphics()
      } else if (tab === 'Settings' && (settingsTab === 'graphics' || settingsTab === 'upscaling')) {
        drawSettingsTabContent()
      }
      const meta = el('topbar-meta')
      if (meta && tab === 'Play') meta.textContent = getTopbarSubtitle()
    })
    .catch(error => setNotice(error, true))
}

void main().catch(error => {
  el('boot-splash')?.remove()
  if (el('notice')) setNotice(error, true)
  else app.textContent = String(error)
})
