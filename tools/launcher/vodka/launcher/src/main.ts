import { ShaderStats } from './shaderStats'
import netdiskQr from '../../../../../zh-cn/assets/gbtgame-qr.svg?url'
import { esc } from './ui'
import { renderMeritline, renderMods, type MeritStatus, type ModChange, type ModList } from './mods'
import './mods.css'
import { runtimePlan, vendor } from './runtimePlan'
import { updateFrameMetrics } from './frameMetrics'
import { evaluateConfigFit, fitSignature, trimEdits } from './budget'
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

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'Play', label: 'Play', icon: icons.play },
  { id: 'Setup', label: 'PC Setup', icon: icons.setup },
  { id: 'Settings', label: 'Settings', icon: icons.settings },
  { id: 'Runtimes', label: 'Runtimes', icon: icons.runtimes },
  { id: 'Mods', label: 'Mods', icon: icons.folder },
  { id: 'Trainers', label: 'Trainers', icon: icons.spark },
  { id: 'Multiplayer', label: 'Multiplayer', icon: icons.multiplayer },
  { id: 'Console', label: 'Console', icon: icons.console },
]

const TITLE_CASE: Values = {
  default: 'Auto',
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
let tab: Tab = 'Play'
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
  id: string
  name: string
  root: string | null
  version: string
  installed: boolean
  recommended: boolean
  officialKeys?: boolean
}
interface TrackState {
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
    definitions = new Map(list.map(def => [def.key, def]))
  } catch {
    // Keep the previous schema when the backend cannot answer.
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
  trackState = await trackCall<TrackState>('state')
  if (!trackState.tracks.some(track => track.id === trackState.track)) trackState.track = trackState.tracks[0].id
  const previousBinding = config.paths.bindings
  const previousGame = config.paths.gameDir
  config.paths.gameDir = trackState.game || ''
  const vodka = trackState.tracks.find(track => track.id === 'vodka')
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
    config.paths.larpExe = vodka.installed ? vodka.root + '\\vodka.exe' : ''
  }
  config.paths.dataDir = trackState.saveAvailable ? trackState.save! : ''
  if ((bindingsState || bindingsError) && (previousBinding !== config.paths.bindings || previousGame !== config.paths.gameDir)) {
    bindingsState = undefined
    await refreshBindings()
  }
}
let trackSyncBusy = false
let trackSyncAt = 0

/**
 * Re-read the installed runtimes and their versions. Called when the window
 * regains focus, when a tab is opened and on a slow timer, so runtimes
 * installed outside the launcher (or by another launcher instance) are
 * recognised without restarting the exe.
 */
async function syncTrackState(): Promise<void> {
  if (trackSyncBusy || trackBusy || modsBusy || runtimeBusy || updateInstalling || starting || stopping) return
  const now = Date.now()
  if (now - trackSyncAt < 1500) return
  trackSyncAt = now
  trackSyncBusy = true
  try {
    const previous = JSON.stringify(trackState)
    const previousTrack = trackState.track
    await readTracks()
    if (JSON.stringify(trackState) === previous && trackState.track === previousTrack) return
    if (trackState.track !== previousTrack) {
      if (config.paths.dataDir) {
        await invoke<void>('activate_track_settings', { dataDir: config.paths.dataDir, track: trackState.track }).catch(() => undefined)
      }
      await loadSettingsSchema(trackState.track)
      void refreshSettings()
    }
    await saveConfig()
    updateChrome()
    void refreshReady()
    if (tab === 'Play' || tab === 'Setup') renderPane()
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
  trackState.save = config.paths.dataDir = path
  await invoke<void>('activate_track_settings', { dataDir: path, track: trackState.track }).catch(() => undefined)
  ++saveSourceRequest
  savesExtra = null
  saveSources = null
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
let declinedVodka = ''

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
async function offerVodka(track: LauncherTrack, release: VodkaRelease, mode: 'manual' | 'play' | 'automatic'): Promise<void> {
  if (!vodkaUpdateAvailable(track.version, release.tag)) {
    if (mode === 'manual') setNotice('VODKA 当前已是最新版本' + (track.version ? '（' + track.version + '）' : '') + '，可以开始游戏。')
    return
  }
  const key = [track.root,track.version,release.tag].join('|')
  if (mode !== 'manual' && declinedVodka === key) return
  const info = '本地版本：' + (track.version || '版本未知') + '　上游版本：' + release.tag + '\n更新目录：' + track.root
  const accept = await decide(track.version ? 'VODKA 有新版本，是否更新？' : '要更新到上游 VODKA 版本吗？',
    info + '\n\n更新内容\n' + (release.tag === 'v0.7.0'
      ? '新增实验性 Radeon RDNA 2 及更新显卡支持、后台顺序写入存档、第一人称视野和模组管理。着色器可选择快速、均衡或完整准备，升级时请保留缓存。另有键盘扳机、飞行操作、光追阴影与反射修复。'
      : releaseDetails(release.notes, release.title)),
    mode === 'play' ? '是，更新并启动' : mode === 'manual' ? '更新' : '是，立即更新',
    mode === 'play' ? '否，直接启动' : mode === 'manual' ? '跳过' : '否，保留当前版本')
  if (!accept) {
    declinedVodka = key
    return
  }
  setNotice('正在更新 VODKA 至 ' + release.tag + '…')
  await workRequest(trackCall,'vodka')('install-vodka',{value:release.tag})
  await readTracks()
  setNotice('已更新至 VODKA ' + release.tag)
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
  const target = trackState.tracks.find(track => track.id === trackState.track)?.root
  const opts = trackState.tracks.map(track =>
    '<option value="' + esc(track.id) + '"' + (track.id === trackState.track ? ' selected' : '') + '>' +
    esc(track.name + ' · ' + (track.installed ? track.version || '已安装' : '未安装') + (track.recommended ? ' · 推荐' : '')) + '</option>').join('')
  return '<section class="quick-card gbt-panel"><div class="section-head"><h2 class="section-title">启动线路</h2><button class="btn sm" data-action="gbt-refresh-tracks" title="重新扫描已安装的线路">刷新线路</button></div>' +
    '<div class="setting-row"><div class="select-wrap"><select class="select-native" id="gbt-track" aria-label="启动线路">' + opts +
    '</select><span class="select-chevron">' + icons.chevron + '</span></div>' +
    '<button class="btn sm" data-action="gbt-install">' + (vodka?.installed ? '检查 VODKA 更新' : (trackState.tracks.find(track => track.id === trackState.track)?.installed ? '检查更新' : '安装线路')) + '</button></div>' +
    (vodka ? '<p class="setting-desc" id="gbt-vodka-version">' + esc(versionText(vodka)) + '</p>' : '') +
    '<p class="setting-desc" id="gbt-track-root">线路目录：' + esc(target || '未识别，请重新定位') + '</p>' +
    '<div class="setting-row"><div class="setting-info"><div class="setting-label">共用存档目录</div><p class="setting-desc">' +
    esc(trackState.save ? trackState.save + (trackState.saveAvailable ? '' : '（不可用）') : '首次启动时选择，所有线路共用。') +
    '</p></div><button class="btn sm" data-action="gbt-save">选择或输入路径</button></div>' +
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
    else if (name === 'gbt-select') {
      const previous = trackState.track
      if (id !== previous && config.paths.dataDir) {
        await invoke<void>('capture_track_settings', { dataDir: config.paths.dataDir, track: previous })
      }
      await trackCall('select', id)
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
      setNotice('正在安装 VODKA ' + selected + '…')
      await request('vodka-rollback', { value: selected })
      if (vodkaRelease) declinedVodka = [vodka.root, selected, vodkaRelease.tag].join('|')
      setNotice('已切换至 VODKA ' + selected)
    }
    else if (name === 'gbt-refresh-tracks') {
      setNotice('正在刷新线路…')
    }
    else if (name === 'gbt-install') {
      const vodka = selectedVodka()
      const selected = trackState.tracks.find(track => track.id === trackState.track)
      if (vodka?.installed) {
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
            '当前版本：' + current + '\n上游版本：' + offer.tag + '\n\n此 More Better 版本的界面文字位于新引擎内，需要配套的本地化运行时才能继续使用中文覆盖。旧翻译表会保留；在配套运行时发布前，此版本暂不安装，当前中文版本继续可用。\n\n上游更新内容\n' + releaseDetails(offer.notes, offer.title),
            '知道了', '关闭')
          setNotice('More Better ' + offer.tag + ' 尚未适配中文运行时，已暂缓更新，继续使用当前中文版本。')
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
      await openTool(name.slice('gbt-tool-'.length), trackCall, selected.id, selected.name, selected.root, domKeyToToken, selected.id === 'vodka' ? config.paths.bindings : '')
      if (name === 'gbt-tool-input') await refreshBindings()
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
      void refreshSettings()
    }
    await saveConfig()
    await refreshReady()
  } catch (error) {
    setNotice(error, true)
  } finally {
    trackBusy = false
    renderPane()
    if (name === 'gbt-select' && config.autoCheckUpstream !== false) void checkSelectedVodka()
    if (tab === 'Mods') void refreshMods()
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
let logFilter: LogFilter = 'all'
let autoScroll = true
let search = ''
let globalSearch = ''
let settingsTab: SettingsTab = 'graphics'
let untestedOpen = false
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
    || /^PRO (?:500|1000|2000|3000|4000|4500|5000|6000) Blackwell(?: Generation)?$/i.test(model)
}

function isIntelGpu(): boolean {
  return vendor(hardware) === 'intel'
}

function selectedRuntimes() {
  return runtimePlan(packages, hardware, {
    upscaler: settingValue('upscaler'), generator: settingValue('frame_generator'),
    generation: settingValue('frame_generation'), rr: settingValue('ray_reconstruction'),
    int8: config.launch.dlssInt8 !== 'off', unlocker: config.launch.useMfgUnlocker,
    frameWarp: settingValue('frame_warp'),
  })
}

function frameGenerationOptions(): SegmentedOption[] {
  const gen = settingValue('frame_generator')
  const xessNonIntel = gen === 'xess' && !isIntelGpu()
  const fsrOnly2x = gen === 'fsr'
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
  return starting || !!process?.active
}

function settingValue(key: string): string {
  return pendingSettingWrites[key] ?? values[key] ?? 'default'
}

function isTitleModified(key: string): boolean {
  return settingValue(key) !== 'default'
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
  if (key === 'neural_rendering' || key === 'neural_rendering_scale') {
    // A stale preference must always be switchable off; the runtime validates
    // the selected adapter, model signature and driver itself.
    const nrEnabled = settingValue('neural_rendering') === 'on'
    if (key === 'neural_rendering' && nrEnabled) return { disabled: false }
    const rtx = hardware?.vendorId === 0x10de && neuralRenderingGpu(hardware?.gpu ?? '')
    if (!rtx) return { disabled: true, offHint: '此选项需要 GeForce RTX 20／30／40／50 系列显卡。' }
    if (!['default', 'dlss', 'fsr', 'xess'].includes(up)) {
      return { disabled: true, offHint: 'Choose DLSS, FSR or XeSS to adjust this.' }
    }
    if (key === 'neural_rendering_scale' && !nrEnabled) return { disabled: true }
  }
  if (key === 'upscaler_mode' || key === 'upscaler_sharpening') {
    if (up === 'off') return { disabled: true, offHint: 'Only when Upscaler is enabled.' }
  }
  if (key === 'dlssPreset' || key === 'ray_reconstruction' || key === 'dlssInt8') {
    if (up === 'off' || up === 'fsr' || up === 'xess') {
      return { disabled: true, offHint: 'Only when Upscaler is set to DLSS or Auto.' }
    }
  }
  if (key === 'upscaler_sharpener') {
    if (up === 'off' || up === 'fsr' || up === 'xess') {
      return { disabled: true, offHint: 'Only when Upscaler is set to DLSS or Auto (FSR/XeSS handle sharpening).' }
    }
    const sharp = settingValue('upscaler_sharpening')
    if (sharp === 'off') {
      return { disabled: true, offHint: 'Turn on Upscaler Sharpening above to choose RCAS or CAS.' }
    }
  }
  if (key === 'frame_generator') {
    if (fgOff) return { disabled: true, offHint: 'Turn on Frame Generation above to choose DLSS, FSR, or XeSS.' }
  }
  if (key === 'useMfgUnlocker') {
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
  const write = settingsQueue.then(() => invoke<Values>('save_settings', { dataDir, changes: batch, track: trackState.track }))
  settingsQueue = write
    .then(result => {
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
  if (key === 'frame_generator' && (nextValue === 'fsr' || (nextValue === 'xess' && !isIntelGpu()))) {
    const fg = settingValue('frame_generation')
    if (fg === '3x' || fg === '4x') {
      values.frame_generation = '2x'
      pendingSettingWrites.frame_generation = '2x'
    }
  }

  const readable = label ?? definitions.get(key)?.label ?? key
  const valLabel = nextValue === 'default' ? 'Auto' : formatChoiceLabel(nextValue)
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
  if (tab === 'Setup') return esc(t('PC Setup'))
  if (tab !== 'Play') return esc(t(tab))
  if (process?.active && process.kind === 'play') return 'Playing <b>GTA VI</b>'
  if (process?.active && process.kind === 'shaders') return esc(t('Prepare Shaders'))
  if (!ready) return 'Set up <b>VODKA</b>'
  return esc(t('Ready to play'))
}

function getTopbarSubtitle(): string {
  switch (tab) {
    case 'Play':
      return trackState?.tracks.find(track => track.id === trackState.track)?.name ?? 'VODKA'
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
  const merit = tab === 'Mods' ? el('meritline') : null
  if (merit && merit.dataset.busy !== String(modOperationBusy())) merit.outerHTML = meritCard()
  const modsPage = tab === 'Mods' ? el('pane')?.querySelector<HTMLElement>('.mods-page') : null
  if (modsPage && modsPage.dataset.busy !== String(modsLocked())) {
    modsPage.outerHTML = renderMods(mods, config.paths.modsDir, config.launch.disableNativeMods, modsLocked())
  }
  for (const btn of document.querySelectorAll<HTMLButtonElement>('.nav-item[data-tab]')) {
    const selected = btn.dataset.tab === tab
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
    } else if (ready) {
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

  const quickLaunch = el<HTMLButtonElement>('topbar-launch')
  if (quickLaunch) {
    const isRunning = !!process?.active
    const label = isRunning
      ? stopping
        ? process?.kind === 'play' ? t('Stopping…') : t('Canceling…')
        : process?.kind === 'play' ? t('Stop') : t('Cancel')
      : starting
        ? t('Starting…')
        : t('Play')
    quickLaunch.innerHTML = `${isRunning ? icons.stop : icons.play}<span>${esc(label)}</span>`
    quickLaunch.classList.toggle('is-running', isRunning)
    quickLaunch.disabled = modsBusy || trackBusy || stopping || starting || runtimeBusy || updateInstalling || (!isRunning && !ready)
    quickLaunch.title = !isRunning && !ready ? 'Finish setup on the Play page first' : ''
  }

  for (const control of app.querySelectorAll<HTMLButtonElement | HTMLSelectElement>('[data-action^="gbt-"], #gbt-track')) {
    control.disabled = trackBusy || isBusyProcess() || runtimeBusy || updateInstalling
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
  return `<div class="segmented" role="radiogroup" aria-label="${esc(key)}">${options
    .map(opt => {
      const pressed = opt.matches ? opt.matches.includes(current) : current === opt.value
      const needsRtx = vendor(hardware) === 'amd' && (key === 'upscaler' || key === 'frame_generator') && opt.value === 'dlss'
      const isDisabled = disabled || needsRtx || Boolean(opt.disabled)
      const titleAttr = opt.title ? ` title="${esc(opt.title)}"` : ''
      return `<button type="button" class="seg-btn" data-seg-kind="${kind}" data-seg-key="${esc(key)}" data-seg-value="${esc(opt.value)}" aria-pressed="${pressed}"${titleAttr}${isDisabled ? ' disabled' : ''}>${esc(t(opt.label))}</button>`
    })
    .join('')}</div>`
}

function formatSliderReadout(
  key: string,
  val: string,
): { text: string; isDefault: boolean; index: number; min: number; max: number; pct: number } {
  if (key === 'first_person_fov') return fovSlider(definitions.get(key)?.choices ?? [], val, t('Default'))
  if (key === 'upscaler_sharpening') {
    const steps = ['off', '0.1', '0.2', '0.3', '0.4', '0.5', '0.6', '0.7', '0.8', '0.9', '1']
    if (val === 'default') return { text: 'Auto (0.2)', isDefault: true, index: 2, min: 0, max: 10, pct: 20 }
    if (val === 'off') return { text: 'Off', isDefault: false, index: 0, min: 0, max: 10, pct: 0 }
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
    return { text: 'Auto (2.40)', isDefault: true, index: 15, min: 0, max: 30, pct: 50 }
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
  return t('Default ({0} · {1})', formatChoiceLabel(size), isSeriesS() ? 'Series S' : 'Series X')
}

function renderResolutionSelectHtml(id: string): string {
  const resDef = definitions.get('resolution')
  const choices = resDef?.choices ?? ['1280x720', '1600x900', '1920x1080', '2560x1440', '3840x2160']
  const current = config.launch.resolution
  const opts: [string, string][] = [
    ['default', defaultResolutionLabel()],
    ...choices.map(c => [c, formatChoiceLabel(c)] as [string, string]),
  ]
  return `
    <div class="select-wrap">
      <select id="${id}" class="select-native" data-option="resolution">
        ${opts.map(([v, l]) => `<option value="${esc(v)}"${current === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}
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

function applyConsoleProfile(id: string): void {
  if (!['series-s', 'series-x', 'ps5-pro'].includes(id)) return
  if (id === 'ps5-pro' && (usingForeignSettings() || trackState.track === 'victory')) return
  const edit = consoleProfileEdit(id)
  capturePresetUndo(edit)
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
  capturePresetUndo({ launch: {}, settings })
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

function renderQualityPresetRowHtml(): string {
  return `<div class="setting-row" data-row-key="quality-preset">
    <div class="setting-info">
      <div class="setting-label-row"><span class="setting-label">${esc(t('Quality preset'))}</span></div>
      <p class="setting-desc">${esc(t('Starting point for upscaling mode, draw distance, crowds and traffic. Frame generation stays under your control.'))}</p>
    </div>
    <div class="setting-control-cell">
      ${renderQualityPresetButtonsHtml()}
      ${renderPresetUndoButtonHtml()}
    </div>
  </div>`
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
    config.launch.resolution,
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
  const { console: profile, resolution } = config.launch
  const backend = settingValue('upscaler')
  const opts = ['default', ...choices].map(mode => {
    const label = mode === 'default' ? t('Auto') : formatChoiceLabel(mode)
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

const vramFitPartNames: Record<string, string> = {
  console: '主机档位', resolution: '分辨率', upscaler_mode: '超分模式',
  ray_reconstruction: '光线重建', neural_rendering: '神经渲染',
  frame_generation: '帧生成', frame_warp: '帧扭曲',
}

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

function vramReasonText(reason: { key: string; params: string[] }): string {
  if (reason.key.startsWith('DLSS preset {0}')) {
    return `DLSS 预设 ${reason.params[0] ?? ''} 在 Turing / Ampere 上开销较高，建议改用预设 K。`
  }
  if (reason.key.startsWith('Likely too much')) return '按上游模型估算可能超出显存预算，可能出现卡顿或贴图变糊。'
  if (reason.key.startsWith('Fits.')) return '接近预算：繁忙场景中的远处贴图可能变糊。'
  return reason.key
}

function renderVramFitCard(): string {
  if (!vramFitAvailable()) return ''
  const fit = currentVramFit()
  if (!fit.budget_gb) return ''

  const inputs = vramFitInputs()
  const signature = fitSignature(hardware, config, inputs)
  if (vramTrimUndo && vramTrimUndo.signature !== signature) vramTrimUndo = undefined

  const targets = new Map<string, string>()
  for (const action of fit.trim_actions) targets.set(action.key, action.value)
  const canTrim = fit.verdict === 'over' && fit.trim_actions.length > 0
  let after = ''
  if (canTrim) {
    const edit = trimEdits(config, inputs, fit.trim_actions)
    const next = evaluateConfigFit(
      hardware,
      { ...config, launch: { ...config.launch, ...edit.apply.launch } },
      { ...inputs, ...edit.apply.settings },
    )
    after = `应用后按同一模型估算约 ${next.estimated_gb.toFixed(1)} GB。`
  }

  const verdict = fit.verdict === 'over' ? '超出显存预算' : fit.verdict === 'tight' ? '接近预算上限' : '在显存预算内'
  const reasons = fit.verdict === 'fits'
    ? '<p>当前设置预估在预算内。</p>'
    : fit.reasons.map(reason => `<p>${esc(vramReasonText(reason))}</p>`).join('')
  const changes = [...targets].map(([key, value]) =>
    `<span>${esc(vramControlLabel(key))} → ${esc(vramChoiceLabel(value))}</span>`).join('')
  const breakdown = fit.segments.map(part =>
    `<li>${esc(vramFitPartNames[part.id] ?? part.labelKey)} · ${part.gb.toFixed(1)} GB</li>`).join('')
  const buttons = [
    canTrim ? `<button type="button" class="btn sm primary" data-action="vram-trim">Trim to fit · 应用 ${targets.size} 项调整</button>` : '',
    vramTrimUndo ? '<button type="button" class="btn sm" data-action="vram-undo">撤销裁剪</button>' : '',
  ].join('')

  return `<section class="vram-fit-card vram-fit-${fit.verdict}" aria-label="显存估算">
    <div class="vram-fit-head">
      <strong>显存估算 · ${esc(verdict)}</strong>
      <span>约 ${fit.estimated_gb.toFixed(1)} GB / 预算约 ${fit.budget_gb.toFixed(1)} GB（显卡 ${fit.total_vram_gb.toFixed(1)} GB）</span>
    </div>
    <div class="vram-fit-reasons">${reasons}<span class="vram-fit-note">按上游 VODKA 模型估算，不代表实测占用，也不是精确值。</span></div>
    ${breakdown ? `<details class="vram-fit-details"><summary>估算构成</summary><ul>${breakdown}</ul></details>` : ''}
    ${changes ? `<p class="vram-fit-changes"><strong>将调整：</strong>${changes}</p><p>${esc(after)}</p>` : ''}
    ${buttons ? `<div class="vram-fit-actions">${buttons}</div>` : ''}
  </section>`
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
    <section class="onboarding-card" aria-label="First-time setup">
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
            t('Starting point for upscaling mode, draw distance, crowds and traffic.'),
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

function renderPlay(): string {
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
        <div class="callout" id="shader-result" hidden>
          <p class="callout-text" id="shader-result-text" role="status"></p>
          <button type="button" class="btn sm ghost" data-action="dismiss-shader-result">${esc(t('Dismiss'))}</button>
        </div>
        <div class="shader-drawer" id="shader-drawer" aria-label="Shader preparation" hidden>
          <div class="shader-drawer-top">
            <div class="shader-drawer-title">
              <span class="dot live"></span>
              <span>Preparing Shaders</span>
              <span class="shader-drawer-msg" id="shader-msg">Starting…</span>
            </div>
            <div class="shader-drawer-right">
              <span class="shader-pct" id="shader-pct">…</span>
              <button type="button" class="btn sm" id="shader-cancel" data-action="stop-process">Cancel</button>
            </div>
          </div>
          <div class="progress-track indeterminate" id="shader-track" role="progressbar" aria-label="Shader preparation progress">
            <div class="progress-fill" id="shader-fill"></div>
          </div>
          <dl class="shader-counters">
            <div class="shader-counter"><dt id="shader-counter-label">Processed</dt><dd id="shader-c-translated">—</dd></div>
            <div class="shader-counter"><dt>Cached</dt><dd id="shader-c-cached">—</dd></div>
            <div class="shader-counter"><dt>Pipelines</dt><dd id="shader-c-pipelines">—</dd></div>
            <div class="shader-counter"><dt>Elapsed</dt><dd id="shader-c-elapsed">00:00</dd></div>
          </dl>
        </div>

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
  const current = isRes ? config.launch.resolution : displayChoice(def.key)
  const modified = isRes ? isLaunchModified('resolution') : isTitleModified(def.key)
  const dim = getFieldDimState(def.key)
  const id = 'setting-' + def.key
  const foreign = usingForeignSettings()
  const desc = dim.disabled && dim.offHint ? dim.offHint : (foreign ? def.description : friendlyDescriptions[def.key] ?? def.description)

  let controlHtml = ''
  let cellClass = 'setting-control-cell'

  if (!foreign && !isRes && (def.key === 'upscaler_sharpening' || def.key === 'gamma' || def.key === 'first_person_fov')) {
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
    const defaultLabel = isRes
      ? defaultResolutionLabel()
      : def.defaultDetail
        ? `${t('Auto')} (${t(formatChoiceLabel(def.defaultDetail))})`
        : t('Auto')
    const opts: [string, string][] = [
      ['default', defaultLabel],
      ...choicesFor(def.key, def.choices).map(choice => [choice, t(formatChoiceLabel(choice))] as [string, string]),
    ]
    const attr = isRes ? 'data-option="resolution"' : `data-setting="${esc(def.key)}"`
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
          <label class="setting-label" for="${id}">${esc(t(def.label))}</label>
          <span class="mod-dot" title="${esc(t('Modified from default'))}"></span>
        </div>
        <p class="setting-desc">${esc(t(desc))}</p>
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
  const id = field.control === 'dll' ? 'path-mfgUnlocker' : 'option-' + field.key
  const val = field.key === 'console' ? activeConsoleProfile() : config.launch[field.key]
  const modified = isLaunchModified(field.key)
  const dim = getFieldDimState(field.key)

  let desc = dim.disabled && dim.offHint ? dim.offHint : field.description
  let extraAction = ''

  if (field.key === 'useMfgUnlocker' && !dim.disabled) {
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
        <input id="${id}" type="checkbox" data-option="${esc(field.key)}"${val ? ' checked' : ''}${dim.disabled ? ' disabled' : ''}>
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

function renderFieldByKey(key: string): string {
  const def = definitions.get(key)
  if (def) return renderTitleSettingRow(def)
  const lf = launchFields.find(f => f.key === key)
  if (lf) return renderLaunchFieldRow(lf)
  return ''
}

function renderUpscalingCallout(): string {
  const nvidia = isNvidiaGpu()
  const stack = dlssFgStackState()

  if (!nvidia) {
    return `
      <div class="callout" role="note">
        <div class="callout-body">
          <span class="callout-icon">${icons.info}</span>
          <p class="callout-text">
            <strong>Recommended Setup:</strong> Enable <strong>FSR Quality</strong> and <strong>FSR 2× Frame Generation</strong> for smooth 60+ FPS on AMD and Intel GPUs.
          </p>
        </div>
        <div class="callout-actions">
          <button type="button" class="btn sm primary" data-action="apply-best-preset">Apply FSR 2× Setup</button>
        </div>
      </div>`
  }

  const needsInstall = stack.checked && (!stack.streamlineReady || !stack.mfgReady)
  return `
    <div class="callout" role="note">
      <div class="callout-body">
        <span class="callout-icon">${icons.spark}</span>
        <p class="callout-text">
          <strong>Native DLSS Frame Gen (RTX 20/30/40/50):</strong> Built-in <strong>MFG-Unlocker v1.7.3</strong> unlocks NVIDIA Streamline DLSS Frame Generation (2×–4×) + Reflex with far cleaner image quality than FSR Frame Gen.
        </p>
      </div>
      <div class="callout-actions">
        ${
          needsInstall
            ? `<button type="button" class="btn sm primary" data-action="install-dlss-fg">${icons.download}<span>Install DLSS FG + MFG</span></button>`
            : ''
        }
        <button type="button" class="btn sm ${needsInstall ? '' : 'primary'}" data-action="apply-best-preset">Apply Best RTX Setup</button>
      </div>
    </div>`
}

function renderDlssRuntimeCallouts(): string {
  if (!runtimesChecked) return ''
  const dlssAvailable = !getFieldDimState('dlssInt8').disabled
  const fg = settingValue('frame_generation')
  const fgActive = fg !== 'default' && fg !== 'off'
  const wantsXess = settingValue('upscaler') === 'xess' || (fgActive && settingValue('frame_generator') === 'xess')
  const nrId = /GeForce\s+RTX\s+50\d\d/i.test(hardware?.gpu ?? '') ? 'dlss-nr' : 'dlss-nr-compat'
  const features = [
    { enabled: wantsXess, id: 'xess', label: 'Intel XeSS 3.0.2' },
    { enabled: dlssAvailable && settingValue('ray_reconstruction') === 'on', id: 'dlss-rr', label: 'DLSS Ray Reconstruction' },
    { enabled: isNvidiaGpu() && settingValue('frame_warp') === 'on', id: 'dlss-latewarp', label: 'NVIDIA Reflex 2 Frame Warp' },
    { enabled: settingValue('neural_rendering') === 'on' && (hardware?.vendorId === 0x10de || vendor(hardware) === 'nvidia'), id: nrId, label: 'DLSS 5 Neural Rendering' },
    { enabled: dlssAvailable && config.launch.dlssInt8 !== 'off', id: 'dlss-int8', label: 'DLSS INT8 Accelerator' },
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
      if (tab === 'Settings' && settingsTab === 'keybinds') drawSettingsTabContent()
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
      if (tab === 'Settings' && settingsTab === 'keybinds') drawSettingsTabContent()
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
    const existingIdx = current.findIndex(k => k.toLowerCase() === token.toLowerCase())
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
  const existingIdx = current.findIndex(k => k.toLowerCase() === token.toLowerCase())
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
    return `<button type="button" class="theme-chip" data-preset="${p.id}" aria-pressed="${pressed}" title="${esc(p.tagline)}">
      <span class="theme-chip-dots" aria-hidden="true">
        <span style="background:${p.tokens.bg}"></span>
        <span style="background:${p.tokens.surface}"></span>
        <span style="background:${p.tokens.accent}"></span>
      </span>
      <span>${esc(p.name)}</span>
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
        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label-row">
              <label class="setting-label" for="launcher-language">${esc(t('Launcher Language'))}</label>
            </div>
            <p class="setting-desc">${esc(t('Changes the language of the VODKA launcher interface.'))}</p>
          </div>
          <div class="setting-control-cell wide">${langSelectHtml}</div>
        </div>
        <div class="setting-row">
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
        <div class="setting-row">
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
        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label-row">
              <span class="setting-label">${esc(t('Interface size'))}</span>
            </div>
            <p class="setting-desc">${esc(t('Auto grows the launcher with its window, so a maximized window on a big screen gets bigger text and controls.'))}</p>
          </div>
          <div class="setting-control-cell">${renderUiScaleControl()}</div>
        </div>
        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label-row">
              <span class="setting-label">${esc(t('Color Theme'))}</span>
            </div>
            <p class="setting-desc">${esc(t('Applies to the VODKA launcher and all in-game overlays (F9 performance HUD, F10 menu, pipeline progress). Default: Ember.'))}</p>
          </div>
          <div class="setting-control-cell">
            <div class="theme-presets-inline">${chips}</div>
          </div>
        </div>
        <div class="setting-row">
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
    rows.push(
      ['F10', f10],
      ['F9', '性能面板：帧率、帧时间、低帧、显存、管线数等；重复按切换显示档位/隐藏'],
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

  const groupsHtml = keybindGroups
    .map(group => {
      const rowsHtml = group.actions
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
          <div class="flat-rows">${rowsHtml}</div>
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

    <div class="adv-section">
      <h3 class="adv-section-title">DualSense Controller</h3>
      <div class="flat-rows">${dualsenseFields.map(renderFieldByKey).join('')}</div>
    </div>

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
    if (tab === 'Settings' && settingsTab === 'keybinds') drawSettingsTabContent()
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
  if (tab === 'Settings' && settingsTab === 'keybinds') drawSettingsTabContent()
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
    if (tab === 'Settings' && settingsTab === 'keybinds') drawSettingsTabContent()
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
  if (tab === 'Settings' && settingsTab === 'keybinds') drawSettingsTabContent()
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

function drawSettingsTabContent(): void {
  const host = el('settings-content')
  if (!host) return

  // Update underline tabs active state
  for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-settings-tab]')) {
    const active = btn.dataset.settingsTab === settingsTab
    btn.setAttribute('aria-selected', String(active))
  }

  // Update Reset Tab button label/visibility
  const resetBtn = el<HTMLButtonElement>('reset-tab-btn')
  if (resetBtn) {
    resetBtn.hidden = settingsTab === 'game' || trackState.track === 'victory'
  }

  if (trackState.track === 'victory' && settingsTab !== 'game') {
    const notice = `<div class="callout" role="note"><div class="callout-body"><span class="callout-icon">${icons.info}</span><p class="callout-text">VIctory Bogdy 由本启动器直接下载并启动引擎。图形与引擎设置由游戏内菜单管理（<kbd>F10</kbd> 设置菜单、<kbd>F1</kbd> 画面选项、<kbd>F3</kbd> 统计面板）；Bogdy Menu 的原生热键可在「按键绑定」页修改。</p></div></div>`
    if (settingsTab !== 'keybinds') {
      host.innerHTML = notice
      return
    }
    if (!unifiedInput && !unifiedInputLoading) void refreshUnifiedInput()
    const unifiedOn = unifiedInput?.enabled !== false
    if (!unifiedOn && !bindingsState && !bindingsLoading && !bindingsError) void refreshBindings()
    host.innerHTML = notice + renderNativeHotkeys() + renderUnifiedSection() + (unifiedOn ? '' : toolCard('当前线路输入设置', [['input', '键盘、鼠标与手柄映射']]) + renderKeybindsTab()) + renderVictoryHotkeys()
    void fillVictoryHotkeys()
    return
  }

  const globalQuery = globalSearch.trim().toLowerCase()
  if (globalQuery) {
    const keys = usingForeignSettings()
      ? [...definitions.keys()]
      : [
          ...graphicsTabFields,
          ...postfxFields,
          ...worldFields,
          ...upscalingTabFields,
          ...gameTabLaunchFields,
          ...advancedEngineFields,
          ...advancedOverrideFields,
        ]
    const matches = keys.filter(key => {
      const def = definitions.get(key)
      const field = launchFields.find(item => item.key === key)
      const text = [
        key,
        def?.label,
        def?.description,
        friendlyDescriptions[key],
        field?.label,
        field?.description,
        def?.label ? t(def.label) : '',
        def?.description ? t(def.description) : '',
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return text.includes(globalQuery)
    })
    host.innerHTML = matches.length
      ? `<div class="flat-rows">${matches.map(renderFieldByKey).join('')}</div>`
      : `<div class="empty-state">没有匹配的设置</div>`
    return
  }

  if (usingForeignSettings()) {
    if (settingsTab === 'graphics') {
      host.innerHTML = `<div class="flat-rows">${foreignKeys('graphics').map(renderFieldByKey).join('')}</div>`
      return
    }
    if (settingsTab === 'upscaling') {
      host.innerHTML = `<div class="flat-rows">${foreignKeys('upscaling').map(renderFieldByKey).join('')}</div>`
      return
    }
    if (settingsTab === 'advanced') {
      host.innerHTML = `<div class="flat-rows">${foreignKeys('advanced').map(renderFieldByKey).join('')}</div>`
      return
    }
  }

  if (settingsTab === 'graphics') {
    host.innerHTML = `
      ${renderVramFitCard()}
      ${renderQualityPresetRowHtml()}
      <div class="flat-rows">${graphicsTabFields.map(renderFieldByKey).join('')}</div>
      <div class="adv-section">
        <h3 class="adv-section-title">${esc(t('Post-Processing & Screen Effects'))}</h3>
        <div class="flat-rows">${postfxFields.map(renderFieldByKey).join('')}</div>
      </div>
      <div class="adv-section">
        <h3 class="adv-section-title">${esc(t('World & Performance'))}</h3>
        <div class="flat-rows">${worldFields.map(renderFieldByKey).join('')}</div>
      </div>`
    return
  }

  if (settingsTab === 'upscaling') {
    host.innerHTML = `
      ${renderUpscalingCallout()}
      ${renderDlssRuntimeCallouts()}
      ${renderVramFitCard()}
      <div class="flat-rows">${upscalingTabFields.map(renderFieldByKey).join('')}</div>`
    return
  }

  if (settingsTab === 'keybinds') {
    if (!unifiedInput && !unifiedInputLoading) void refreshUnifiedInput()
    const unifiedOn = unifiedInput?.enabled !== false
    if (!unifiedOn && !bindingsState && !bindingsLoading && !bindingsError) {
      void refreshBindings()
    }
    const official = trackState.tracks.find(track => track.id === trackState.track)?.officialKeys === true
    host.innerHTML = renderNativeHotkeys() + renderUnifiedSection() + (unifiedOn ? '' : toolCard('当前线路输入设置', [['input', '键盘、鼠标与手柄映射']]) + (official ? '' : renderKeybindsTab()))
    return
  }

  if (settingsTab === 'game') {
    host.innerHTML = `
      <div class="flat-rows">
        ${(usingForeignSettings() ? [] : gameTabLaunchFields).map(renderFieldByKey).join('')}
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
              <p class="setting-desc">把当前存档目录整体备份到启动器目录的 save-backups 文件夹。恢复前会自动再备份一次当前存档。</p>
            </div>
            <div class="setting-control-cell">
              <button type="button" class="btn sm" data-action="gbt-save-backup">备份存档</button>
              <button type="button" class="btn sm" data-action="gbt-save-restore">恢复最近备份</button>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-label-row">
                <span class="setting-label">NVIDIA Driver Shader Profile</span>
              </div>
              <p class="setting-desc">Applies NVIDIA driver profile tweaks via <code>vodka nvprofile</code> (may ask for admin rights).</p>
            </div>
            <div class="setting-control-cell">
              <button type="button" class="btn sm" data-process="profile">${icons.spark}<span>Apply NV Profile</span></button>
            </div>
          </div>
        </div>
      </div>`
    updateChrome()
    return
  }

  // Advanced tab: search bar + Engine Tuning + Overrides + Untested 65 engine fields
  const words = search.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const matches = (...parts: string[]): boolean => {
    if (!words.length) return true
    const hay = parts.flatMap(part=>[part,t(part)]).join(' ').toLowerCase()
    return words.every(w => hay.includes(w))
  }

  const filterKeys = (keys: string[], groupLabel: string): string =>
    keys
      .map(key => {
        const def = definitions.get(key)
        if (def && matches(groupLabel, key, def.label, def.description, ...def.choices)) {
          return renderTitleSettingRow(def)
        }
        const lf = launchFields.find(f => f.key === key)
        if (lf && matches(groupLabel, key, lf.label, lf.description, ...(lf.choices?.map(c => c[1]) ?? []))) {
          return renderLaunchFieldRow(lf)
        }
        return ''
      })
      .join('')

  const engineHtml = filterKeys(advancedEngineFields, 'engine performance tuning')
  const overridesHtml =
    filterKeys(advancedOverrideFields, 'overrides entitlements mfg unlocker') +
    (matches('shader replacements folder override', 'shaderReplace') ? renderPathSettingRow('shaderReplace') : '')

  const advancedDefs = [...definitions.values()].filter(def => def.advanced)
  let untestedCount = 0
  const untestedGroupsHtml = advancedGroups
    .map(group => {
      const defs = advancedDefs.filter(
        def =>
          advancedGroup(def) === group &&
          matches('untested engine graphics', group, def.key, def.label, def.description, ...def.choices),
      )
      if (!defs.length) return ''
      untestedCount += defs.length
      return `<div class="adv-group-title">${esc(group)} · ${defs.length}</div>
        <div class="flat-rows inset">${defs.map(renderTitleSettingRow).join('')}</div>`
    })
    .join('')

  let sections = ''
  if (engineHtml) {
    sections += `
      <div class="adv-section">
        <h3 class="adv-section-title">Engine &amp; Performance Tuning</h3>
        <div class="flat-rows">${engineHtml}</div>
      </div>`
  }
  if (overridesHtml) {
    sections += `
      <div class="adv-section">
        <h3 class="adv-section-title">Overrides &amp; Entitlements</h3>
        <div class="flat-rows">${overridesHtml}</div>
      </div>`
  }
  if (untestedGroupsHtml) {
    const isOpen = words.length > 0 || untestedOpen
    sections += `
      <details class="card adv-disclosure" id="advanced-disclosure"${isOpen ? ' open' : ''}>
        <summary>
          <span class="card-head-left">
            <span class="card-title">Untested Title Graphics</span>
            <span class="card-subtitle">${untestedCount} raw engine settings · host effect untested</span>
          </span>
          <span class="chevron">${icons.chevron}</span>
        </summary>
        ${untestedGroupsHtml}
      </details>`
  }

  host.innerHTML = `
    <div class="adv-search-row">
      <div class="search-wrap">
        <span class="search-icon">${icons.search}</span>
        <input type="text" class="input" id="setting-search" value="${esc(search)}"
          placeholder="Filter advanced &amp; engine settings…" autocomplete="off" spellcheck="false" aria-label="Filter advanced settings">
        <button type="button" class="search-clear" id="search-clear" data-action="clear-search" aria-label="Clear search"${search ? '' : ' hidden'}>${icons.close}</button>
      </div>
      <button type="button" class="btn sm ghost" data-action="reload-settings" title="Reload settings.ini from disk">
        ${icons.refresh}<span>Reload INI</span>
      </button>
    </div>
    ${renderVramFitCard()}
    ${sections || `<div class="empty-state">No advanced settings match “${esc(search.trim())}”.</div>`}`
}

function renderSettings(): string {
  return `
    <div class="settings-shell">
      <div class="tabs-row">
        <div class="underline-tabs" role="tablist" aria-label="Settings categories">
          ${settingsTabs
            .map(
              item => `<button type="button" class="underline-tab" role="tab" data-settings-tab="${item.id}" aria-selected="${settingsTab === item.id}">${esc(t(item.label))}</button>`,
            )
            .join('')}
        </div>
        <div class="settings-header-right">
          <input type="search" class="input" id="settings-global-search" style="width:190px" value="${esc(globalSearch)}" placeholder="${esc(t('Search settings'))}" aria-label="${esc(t('Search settings'))}">
          <span class="sync-pill" id="settings-sync-pill"><span class="dot ok"></span><span>${esc(t('Auto-saved'))}</span></span>
          <button type="button" class="link-btn quiet" id="reset-tab-btn" data-action="reset-tab">
            ${icons.revert}<span>${esc(t('Reset tab'))}</span>
          </button>
        </div>
      </div>
      <div class="settings-content" id="settings-content"></div>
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
  if (row) row.classList.toggle('is-modified', isTitleModified(key))
}

function refreshSettingsViewPreservingFocus(): void {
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
    nextFocus?.focus({ preventScroll: true })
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

function renderRuntimeBadgeHtml(status: string): string {
  if (status === 'Verified') return `${icons.shieldCheck}<span>SHA-256 Verified</span>`
  if (status === 'Downloading') return `<span class="dot live"></span><span>Downloading</span>`
  if (status === 'Installed') return `<span class="dot warn"></span><span>Hash Mismatch</span>`
  return `<span class="dot hollow"></span><span>Missing</span>`
}

const trainerTools = [
  { id: 'menyoo', title: 'Menyoo DX12', detail: '管理 Menyoo 的更新、启用状态和车库插件。', action: '管理 Menyoo' },
  { id: 'trainer', title: 'WorldSmith', detail: '安装或更新已安装线路的 WorldSmith 修改器。', action: '管理 WorldSmith' },
  { id: 'trainer-hotfix', title: '车辆及模型列表修复', detail: '为 WorldSmith 安装或撤销列表数据修复。', action: '管理修复' },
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
  if (tab === 'Trainers') renderPane()
  try {
    const result = await trackCall<Record<string,string>>('trainer-status',trackState.track)
    if (request === trainerRequest) trainerStatus = result
  } catch (error) {
    if (request === trainerRequest) trainerStatusError = String(error)
  } finally {
    if (request === trainerRequest) {
      trainerLoading = false
      if (tab === 'Trainers') renderPane()
    }
  }
}

function renderTrainers(): string {
  const rows = trainerTools.map(tool => `<article class="runtime-row">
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

function renderRuntimes(): string {
  const root = larpRootDir()
  const { verified: verifiedCount, pending, recommended, optional } = selectedRuntimes()
  const missingCount = pending.length
  const canInstallAll = missingCount > 0 && !!config.paths.larpExe

  const listHtml = packages.length
    ? [...recommended, ...optional]
        .map((pkg, index) => {
          const isDownloading = runtimeBusy && runtimeProgress?.id === pkg.id
          const status = isDownloading ? 'Downloading' : pkg.status
          const installLabel = pkg.status === 'Installed' ? 'Repair' : 'Install'
          const highlight = runtimeHighlights[pkg.id]
          const folderDisp = pkg.folder ? `${pkg.folder}\\` : '.\\'
          const dotCls =
            status === 'Verified'
              ? 'ok'
              : status === 'Downloading'
                ? 'live'
                : status === 'Installed'
                  ? 'warn'
                  : 'hollow'
          const missingNote = pkg.missing.length ? `Missing: ${pkg.missing.join(', ')}` : ''
          const mismatchNote = pkg.mismatched.length ? `SHA-256 differs: ${pkg.mismatched.join(', ')}` : ''

          return `
            ${index === recommended.length ? '<h3 class="adv-section-title">其他可选运行库</h3>' : ''}
            <article class="runtime-row">
              <div class="runtime-info">
                <div class="runtime-title-line">
                  <span class="dot ${dotCls}" id="rt-dot-${esc(pkg.id)}"></span>
                  <h2 class="runtime-title">${esc(pkg.title)}</h2>
                  ${highlight ? `<span class="runtime-tag">${esc(highlight)}</span>` : ''}
                  <span class="runtime-folder-tag">${esc(folderDisp)}</span>
                </div>
                <p class="runtime-detail">${esc(pkg.detail)}</p>
                ${missingNote ? `<p class="runtime-files-note">${esc(missingNote)}</p>` : ''}
                ${mismatchNote ? `<p class="runtime-files-note">${esc(mismatchNote)}</p>` : ''}
              </div>
              <div class="runtime-actions">
                <span class="verify-badge" id="badge-${esc(pkg.id)}" data-status="${esc(status)}">${renderRuntimeBadgeHtml(status)}</span>
                ${
                  pkg.status !== 'Verified'
                    ? `<button type="button" class="btn sm primary" data-runtime="${esc(pkg.id)}" data-unavailable="${!config.paths.larpExe}">${icons.download}<span>${installLabel}</span></button>`
                    : ''
                }
                <button type="button" class="btn sm" data-runtime="import" data-package="${esc(pkg.id)}" data-unavailable="${!config.paths.larpExe}" title="Import local verified files">
                  ${icons.upload}<span>Import</span>
                </button>
                <button type="button" class="btn sm ghost" data-open-runtime-folder="${esc(pkg.id)}" ${!root ? 'disabled' : ''} title="Open ${esc(runtimeFolderFor(pkg) || 'runtime folder')}">
                  ${icons.folder}<span>Folder</span>
                </button>
              </div>
              <div class="runtime-progress-slot" id="progress-${esc(pkg.id)}" hidden>
                <div class="runtime-progress-meta">
                  <span id="progress-label-${esc(pkg.id)}"></span>
                  <span id="progress-pct-${esc(pkg.id)}"></span>
                </div>
                <div class="progress-track indeterminate" id="progress-track-${esc(pkg.id)}">
                  <div class="progress-fill" id="progress-fill-${esc(pkg.id)}"></div>
                </div>
              </div>
            </article>`
        })
        .join('')
    : `<div class="empty-state">${runtimeLoading ? 'Verifying local runtime SHA-256 digests…' : 'Configure vodka.exe first to inspect runtimes.'}</div>`

  return `
    <div class="runtimes-stack">
      <section class="runtimes-header-bar runtime-overview">
        <div class="runtimes-summary">
          <div class="runtimes-summary-top">
            <span class="card-title">当前配置推荐的运行库</span>
            <span class="readiness-pill">
              <span class="dot ${verifiedCount === recommended.length && recommended.length > 0 ? 'ok' : 'warn'}"></span>
              <span>${packages.length ? `推荐项已校验 ${verifiedCount}/${recommended.length}` : (runtimeLoading ? '正在校验…' : '尚未校验')}</span>
            </span>
          </div>
          <div class="runtimes-dir">
            <span class="runtimes-dir-text" title="${esc(root || 'Not configured')}">${esc(root || 'Configure vodka.exe to set runtime directory')}</span>
            ${root ? `<button type="button" class="btn sm icon-only ghost" data-action="copy-runtime-dir" title="Copy runtime folder path" aria-label="Copy runtime folder path">${icons.copy}</button>` : ''}
          </div>
        </div>
        <div class="runtimes-top-actions">
          <button type="button" class="btn sm" data-action="refresh-runtimes"${runtimeLoading ? ' disabled' : ''}>
            ${icons.refresh}<span>Recheck</span>
          </button>
          <button type="button" class="btn sm" data-open-runtime-folder="" ${!root ? 'disabled' : ''}>
            ${icons.folder}<span>Open Folder</span>
          </button>
          <button type="button" class="btn primary" data-runtime="all" data-unavailable="${!canInstallAll}">
            ${icons.download}<span>${missingCount > 0 ? `安装或修复推荐项（${missingCount}）` : recommended.length ? '推荐运行库已校验' : '等待校验'}</span>
          </button>
        </div>
      </section>

      <section class="card" id="runtime-list" aria-label="Runtime packages">
        ${listHtml}
      </section>
    </div>`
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

function filteredLogs(): StoredLogLine[] {
  if (logFilter === 'all') return logLines
  return logLines.filter(line => line.category === logFilter)
}

function logFilterCounts(): { all: number; game: number; shaders: number } {
  let game = 0
  let shaders = 0
  for (const line of logLines) {
    if (line.category === 'shaders') shaders++
    else game++
  }
  return { all: logLines.length, game, shaders }
}

function formatPlainLog(line: StoredLogLine): string {
  return `[${line.timestamp}] [${line.source}] ${line.text}\n`
}

function createLogRowElement(line: StoredLogLine): HTMLDivElement {
  const row = document.createElement('div')
  row.className = 'log-row'
  row.dataset.source = line.source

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
  const counts = logFilterCounts()
  const cAll = el('log-count-all')
  const cGame = el('log-count-game')
  const cShaders = el('log-count-shaders')
  if (cAll) cAll.textContent = String(counts.all)
  if (cGame) cGame.textContent = String(counts.game)
  if (cShaders) cShaders.textContent = String(counts.shaders)
  if (tab === 'Console') {
    const meta = el('topbar-meta')
    if (meta) meta.textContent = getTopbarSubtitle()
  }
}

function renderConsole(): string {
  const counts = logFilterCounts()
  return `
    <div class="console-shell">
      <div class="console-toolbar">
        <div class="pill-bar" role="group" aria-label="Console output filter">
          <button type="button" class="filter-pill" data-log-filter="all" aria-pressed="${logFilter === 'all'}">
            <span>All</span><span class="filter-pill-count" id="log-count-all">${counts.all}</span>
          </button>
          <button type="button" class="filter-pill" data-log-filter="game" aria-pressed="${logFilter === 'game'}">
            <span>Game</span><span class="filter-pill-count" id="log-count-game">${counts.game}</span>
          </button>
          <button type="button" class="filter-pill" data-log-filter="shaders" aria-pressed="${logFilter === 'shaders'}">
            <span>Shaders</span><span class="filter-pill-count" id="log-count-shaders">${counts.shaders}</span>
          </button>
        </div>
        <div class="console-actions">
          <button type="button" class="filter-pill" id="toggle-autoscroll" data-action="toggle-autoscroll" aria-pressed="${autoScroll}">
            <span>Auto-scroll</span>
          </button>
          <button type="button" class="btn sm" id="copy-logs-btn" data-action="copy-logs">${icons.copy}<span>Copy</span></button>
          <button type="button" class="btn sm" data-action="clear-logs">Clear</button>
          <button type="button" class="btn sm" data-action="export-log">导出日志</button>
          <button type="button" class="btn sm" data-action="open-logs">${icons.folder}<span>Open Logs Folder</span></button>
        </div>
      </div>
      <div class="console-surface">
        <div class="console-output" id="log-console" role="log" aria-label="${esc(t('Process output'))}" tabindex="0"></div>
        <button type="button" class="btn sm primary jump-latest" id="jump-latest" data-action="jump-latest" hidden>Jump to latest</button>
      </div>
    </div>`
}

function appendConsoleLines(lines: StoredLogLine[], reset = false): void {
  const output = el('log-console')
  if (!output) return

  const matching = logFilter === 'all' ? lines : lines.filter(l => l.category === logFilter)

  if (reset) {
    output.replaceChildren()
    if (!matching.length) {
      output.innerHTML = `<div class="console-empty">No ${logFilter === 'all' ? '' : logFilter + ' '}output yet. Launch the game or prepare shaders to stream live logs.</div>`
      return
    }
  } else {
    if (!matching.length) return
    const empty = output.querySelector('.console-empty')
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

function renderPane(): void {
  const canvas = el('canvas')
  const pane = el('pane')
  if (!canvas || !pane) return

  canvas.classList.toggle('is-console', tab === 'Console')
  canvas.classList.toggle('is-multiplayer', tab === 'Multiplayer')
  pane.setAttribute('aria-labelledby', 'tab-' + tab)

  switch (tab) {
    case 'Play':
      pane.innerHTML = renderPlay()
      if (trackState.track === 'victory') pane.querySelector('[aria-label="Quick graphics settings"]')?.remove()
      break
    case 'Setup':
      pane.innerHTML = renderSetup() + toolCard('线路维护', [['heap','NVIDIA 着色器堆'],['defender','Defender 缓存白名单'],['relocate','重新定位兼容层'],['auto-path','恢复自动识别']]) + toolCard('中文启动器', [['docs','中文说明'],['about','关于与二维码']])
      break
    case 'Settings':
      pane.innerHTML = renderSettings()
      drawSettingsTabContent()
      break
    case 'Runtimes':
      pane.innerHTML = renderRuntimes()
      drawRuntimeProgress()
      break
    case 'Mods':
      pane.innerHTML = meritCard() + (vodkaAtLeast('v0.7.0')
        ? renderMods(mods, config.paths.modsDir, config.launch.disableNativeMods, modsLocked())
        : '<section class="card"><p class="setting-desc">管理其他原生模组、VISE 插件与脚本需要 VODKA v0.7.0 或更高版本。</p><button class="btn sm" data-tab="Play">前往开始游戏</button></section>')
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

  updateChrome()
}

function wireConsoleScroll(): void {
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
  } else if (tab === 'Settings' && (settingsTab === 'game' || settingsTab === 'advanced')) {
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
        setNotice(`Data folder changed. Existing saves in "${previous}" were not moved — use PC Setup → Import Saves if you want to copy them here.`)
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

async function launchProcess(kind: ProcessKind): Promise<void> {
  if (modsBusy || trackBusy || isBusyProcess() || runtimeBusy) return
  if (kind === 'play' && !ready) return
  starting = true
  resetLiveMetrics(kind)
  updateChrome()
  setNotice()

  try {
    if (kind !== 'profile' && cacheEdit && !await cacheEdit.done) return
    const previousFailure = bindingsFailure
    await flushSettingWrites()
    if (bindingsSaveTimer !== undefined) void persistBindings()
    await Promise.all([configQueue, settingsQueue, bindingsQueue])
    if (bindingsFailure && bindingsFailure !== previousFailure) throw bindingsFailure.error
    let launchConfig = config
    if (kind === 'play') {
      await readTracks()
      if (trackState.track !== 'victory' && !trackState.saveAvailable) await chooseSharedSave()
      if (config.autoCheckUpstream !== false) {
        const vodka = selectedVodka()
        if (vodka?.installed) {
          // A slow/offline check must not hold up a working local game.
          const release = await Promise.race([
            checkVodka().catch(() => undefined),
            new Promise<undefined>(resolve => window.setTimeout(resolve, 4500)),
          ])
          if (release) await offerVodka(vodka, release, 'play')
        } else if (!vodka) {
          const request = workRequest(trackCall,trackState.track)
          setNotice('正在检查线路更新…')
          const offer = await request<{tag:string;stamp:string;title?:string;notes?:string;zhSupported?:boolean} | ''>('offer')
          if (offer) {
            const current = trackState.tracks.find(track => track.id === trackState.track)?.version || '未知'
            if (offer.zhSupported === false) {
              await decide(
                'More Better 新版本尚未适配中文运行时',
                '当前版本：' + current + '\n上游版本：' + offer.tag + '\n\n此 More Better 版本的界面文字位于新引擎内，需要配套的本地化运行时才能继续使用中文覆盖。旧翻译表会保留；在配套运行时发布前，此版本暂不安装，当前中文版本继续可用。\n\n上游更新内容\n' + releaseDetails(offer.notes, offer.title),
                '知道了', '关闭')
              await request('skip',{value:offer.stamp})
            } else {
              const update = await decide('线路有新版本','当前版本：' + current + '\n上游版本：' + offer.tag + '\n\n更新内容\n' + releaseDetails(offer.notes, offer.title),'更新并启动','使用已安装版本')
              if (update === undefined) return
              if (update) await trackCall('install',trackState.track)
              else await request('skip',{value:offer.stamp})
            }
          }
        }
      }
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
    await invoke<void>('start_process', { config: launchConfig, kind, changes: {}, track: kind === 'profile' ? 'vodka' : trackState.track })
  } catch (error) {
    telemetry.startedAt = null
    setNotice(error, true)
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
      } else if (tab === 'Settings' && settingsTab === 'upscaling') {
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
  Object.assign(config.launch, { [key]: value })
  if (key === 'console') clampLegacyNative()
  const field = launchFields.find(f => f.key === key)
  const label = key === 'resolution' ? 'Resolution' : field?.label ?? key
  const valStr = typeof value === 'boolean' ? (value ? 'On' : 'Off') : value == null ? 'Default' : formatChoiceLabel(String(value))
  void saveConfig(`${label}: ${valStr}`).catch(() => undefined)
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
  if (settingsTab === 'graphics') {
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

async function refreshSaveSources(): Promise<void> {
  const request = ++saveSourceRequest
  const dataDir = config.paths.dataDir
  const extra = savesExtra
  const sources = dataDir ? await invoke<SaveSource[]>('find_saves', { dataDir, extra }) : []
  if (request !== saveSourceRequest || dataDir !== config.paths.dataDir) return
  saveSources = sources
  if (extra && !sources.some(source => source.chosen)) {
    setNotice('所选文件夹中没有可导入的剧情存档，或它与当前存档目录相同。', true)
  }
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
    const [checks] = await Promise.all([
      invoke<SetupCheck[]>('pc_checks', {
        config,
        console: config.launch.console,
        texture: settingValue('texture_detail'),
      }),
      refreshSaveSources(),
    ])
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
            ? `<button type="button" class="btn sm ${check.status === 'bad' ? 'primary' : ''}" data-action="setup-fix" data-fix="${esc(check.id)}"${busy || setupBusy ? ' disabled' : ''} title="${esc(flags)}">
                ${busy ? icons.refresh : icons.check}<span>${esc(busy ? 'Applying…' : check.fix)}</span>
              </button>`
            : ''
        }
        ${flags && check.fix ? `<span class="setup-flags">${esc(flags)}</span>` : ''}
      </div>
    </article>`
}

function renderSaves(): string {
  if (!config.paths.dataDir) return ''
  const list = saveSources ?? []
  const rows = list.length
    ? list
        .map(src => {
          const when = src.newest ? new Date(src.newest * 1000).toLocaleString() : 'unknown date'
          return `
            <article class="runtime-row">
              <div class="runtime-info">
                <div class="runtime-title-line">
                  <span class="dot ok"></span>
                  <h2 class="runtime-title">${esc(src.label)}</h2>
                  <span class="runtime-tag">${src.slots} save${src.slots === 1 ? '' : 's'}</span>
                </div>
                <p class="runtime-detail">${esc(src.dataDir)} · newest ${esc(when)}</p>
                ${setupResults['saves:' + src.dataDir] ? `<p class="runtime-files-note">${esc(setupResults['saves:' + src.dataDir])}</p>` : ''}
              </div>
              <div class="runtime-actions">
                <button type="button" class="btn sm primary" data-action="saves-import" data-source="${esc(src.dataDir)}" data-destination="${esc(config.paths.dataDir)}"${setupBusy ? ' disabled' : ''}>
                  ${icons.download}<span>Import saves</span>
                </button>
              </div>
            </article>`
        })
        .join('')
    : `<div class="empty-state">${saveSources === null ? 'Looking for LarpCity saves…' : 'No LarpCity saves found automatically. Pick the LarpCity folder (the one with larp.exe or its data folder).'}</div>`
  return `
    <section class="runtimes-header-bar">
      <div class="runtimes-summary">
        <div class="runtimes-summary-top">
          <span class="card-title">Coming from LarpCity?</span>
        </div>
        <div class="runtimes-dir"><span class="runtimes-dir-text">Bring your story saves over. Your current VODKA saves are backed up first, never deleted.</span></div>
      </div>
      <div class="runtimes-top-actions">
        <button type="button" class="btn sm" data-action="saves-browse">${icons.folder}<span>Pick folder</span></button>
      </div>
    </section>
    <section class="card" aria-label="LarpCity saves">${rows}</section>`
}

function renderSetup(): string {
  const problems = setupChecks.filter(c => c.status === 'bad' || c.status === 'warn')
  const fixable = setupChecks.filter(c => c.fix && c.id !== 'gpu' && c.id !== 'driver')
  const needsAdmin = fixable.some(c => c.admin)
  const list = setupChecks.length
    ? setupChecks.map(renderSetupRow).join('')
    : `<div class="empty-state">${setupLoading ? 'Checking your PC…' : 'Press Recheck to check your PC.'}</div>`
  return `
    <div class="runtimes-stack">
      <section class="runtimes-header-bar">
        <div class="runtimes-summary">
          <div class="runtimes-summary-top">
            <span class="card-title">PC Setup</span>
            <span class="readiness-pill">
              <span class="dot ${problems.length ? 'warn' : setupChecks.length ? 'ok' : 'hollow'}"></span>
              <span>${setupLoading ? 'Checking…' : problems.length ? `${problems.length} to look at` : setupChecks.length ? 'All good' : 'Not checked'}</span>
            </span>
          </div>
          <div class="runtimes-dir"><span class="runtimes-dir-text">${needsAdmin ? 'Some fixes ask for administrator approval once. ' : ''}Nothing changes until you press a button.</span></div>
        </div>
        <div class="runtimes-top-actions">
          <button type="button" class="btn sm" data-action="setup-recheck"${setupLoading ? ' disabled' : ''}>${icons.refresh}<span>Recheck</span></button>
          <button type="button" class="btn primary" data-action="setup-apply-all"${!fixable.length || setupBusy || setupLoading ? ' disabled' : ''}>
            ${icons.check}<span>${fixable.length ? `Apply all recommended (${fixable.length})` : 'Nothing to fix'}</span>
          </button>
        </div>
      </section>
      <section class="card" aria-label="PC checks">${list}</section>
      ${renderSaves()}
    </div>`
}

function selectTab(next: Tab, focus = false): void {
  if (tab !== next) {
    if (tab === 'Multiplayer') lobby.unmount()
    if (next === 'Mods') { mods = undefined; meritStatus = undefined; meritError = '' }
    tab = next
    if (notice && !notice.error) setNotice()
    renderPane()
    const canvas = el('canvas')
    if (canvas) canvas.scrollTop = 0
    if (tab === 'Settings' || tab === 'Play') void refreshSettings()
    if (tab === 'Play' || tab === 'Settings' || tab === 'Setup') void syncTrackState()
    if (tab === 'Runtimes' && !runtimeBusy) void refreshRuntimes()
    if (tab === 'Mods') void refreshMods()
    if (tab === 'Trainers') void refreshTrainers()
    if (tab === 'Setup') void refreshSetup()
  }
  if (focus) el('tab-' + next)?.focus()
}

/* ============================================================================
 * Named Actions
 * ============================================================================ */

async function runAction(name: string, triggerBtn?: HTMLButtonElement): Promise<void> {
  if (name.startsWith('gbt-')) return trackAction(name)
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
      await refreshMods()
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
    case 'gbt-save-backup': {
      if (!config.paths.dataDir) {
        setNotice('还没有选择存档目录。', true)
        break
      }
      try {
        const result = await invoke<string>('backup_saves', { dataDir: config.paths.dataDir })
        const [path, bytes] = result.split('|')
        setNotice('已备份存档：' + path + (bytes ? '（' + Math.round(Number(bytes) / 1024) + ' KB）' : ''))
      } catch (error) {
        setNotice(error, true)
      }
      break
    }
    case 'gbt-save-restore': {
      if (!config.paths.dataDir) {
        setNotice('还没有选择存档目录。', true)
        break
      }
      try {
        const names = await invoke<string[]>('list_save_backups')
        const backup = names
          .filter(item => !item.startsWith('auto-before-restore'))
          .sort()
          .pop()
        if (!backup) {
          setNotice('还没有可恢复的存档备份。', true)
          break
        }
        const accept = await decide(
          '恢复存档备份',
          '将用下面的备份恢复当前存档目录：\n' + backup + '\n\n恢复前会自动备份当前存档。',
          '恢复备份',
          '取消',
        )
        if (!accept) break
        await invoke<string>('restore_saves', { dataDir: config.paths.dataDir, name: backup })
        setNotice('已恢复存档备份：' + backup)
      } catch (error) {
        setNotice(error, true)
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
    case 'clear-search': {
      search = ''
      const inp = el<HTMLInputElement>('setting-search')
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
      if (source && destination && destination === config.paths.dataDir && !setupBusy) {
        if (!await decide('导入剧情存档', '来源：' + source + '\n目标：' + destination + '\n导入前会备份目标目录中的现有存档。', '备份并导入', '取消')) return
        if (destination !== config.paths.dataDir || setupBusy) return
        setupBusy = 'saves'
        renderPane()
        try {
          setupResults['saves:' + source] = await invoke<string>('import_saves', { source, dataDir: destination })
        } catch (error) {
          setupResults['saves:' + source] = String(error)
        } finally {
          setupBusy = null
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
    railBtn.classList.toggle('has-update', Boolean(updateInfo?.updateAvailable))
    if (updateInstalling) {
      railBtn.innerHTML = `<span class="dot live"></span><span class="rail-update-label">${esc(t('Updating…'))}</span>`
    } else if (updateChecking) {
      railBtn.innerHTML = `<span class="rail-update-ver">v${esc(version)}</span><span class="rail-update-label">${esc(t('Checking…'))}</span>`
    } else if (updateInfo?.updateAvailable) {
      railBtn.innerHTML = `<span class="dot live"></span><span class="rail-update-label">${esc(t('Update v{0}',latest))}</span>`
      railBtn.title = t('VODKA v{0} is available — click to install',latest)
    } else {
      railBtn.innerHTML = `<span class="rail-update-ver">v${esc(version)}</span><span class="rail-update-label">${esc(t('Check updates'))}</span>`
      railBtn.title = `检查中文启动器 v${version} 更新`
    }
  }

  const banner = el('update-banner')
  if (!banner) return
  const show = updateInstalling || (Boolean(updateInfo?.updateAvailable) && !updateDismissed)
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
        settingsTab = button.dataset.jumpSettings as SettingsTab
        selectTab('Settings')
      } else if (button.dataset.tab) {
        capturingBind = null
        capturingUnified = null
        selectTab(button.dataset.tab as Tab)
      } else if (button.dataset.settingsTab) {
        capturingBind = null
        capturingUnified = null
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
        logFilter = button.dataset.logFilter as LogFilter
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
    if (target.id === 'gbt-track') {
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
    } else if (target.dataset.setting) {
      saveTitleSetting(target.dataset.setting, target.value)
      refreshSettingsViewPreservingFocus()
    } else if (target.dataset.option) {
      handleLaunchInput(target, target.dataset.option as keyof LaunchOptions)
    } else if (target.dataset.kbBool && bindingsState) {
      const key = target.dataset.kbBool as
        | 'nativeAim'
        | 'invertY'
        | 'menuMouse'
        | 'keyboardDriving'
        | 'nativeActions'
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
    if (target.id === 'setting-search') {
      if (!search.trim()) untestedOpen = !!el<HTMLDetailsElement>('advanced-disclosure')?.open
      search = target.value
      const caret = target.selectionStart
      drawSettingsTabContent()
      const nextInp = el<HTMLInputElement>('setting-search')
      if (nextInp) {
        nextInp.focus()
        if (caret != null) nextInp.setSelectionRange(caret, caret)
      }
    } else if (target.dataset.slider) {
      const key = target.dataset.slider
      const idx = Number.parseInt(target.value, 10)
      if (key === 'upscaler_sharpening') {
        const steps = ['off', '0.1', '0.2', '0.3', '0.4', '0.5', '0.6', '0.7', '0.8', '0.9', '1']
        saveTitleSetting(key, steps[idx] ?? 'default', undefined, 180)
        syncSliderInPlace(key)
      } else if (key === 'first_person_fov') {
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
    } else if (target.dataset.kbBool && bindingsState) {
      const key = target.dataset.kbBool as
        | 'nativeAim'
        | 'invertY'
        | 'menuMouse'
        | 'keyboardDriving'
        | 'nativeActions'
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
      } else if (target.id === 'advanced-disclosure') {
        untestedOpen = (target as HTMLDetailsElement).open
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
      settingsTab = 'advanced'
      if (tab !== 'Settings') selectTab('Settings')
      else drawSettingsTabContent()
      el<HTMLInputElement>('setting-search')?.focus()
      return
    }

    if (!(event.target instanceof HTMLElement) || !event.target.closest('.rail-nav[role="tablist"]')) return
    const tabIds = TABS.map(t => t.id)
    const index = tabIds.indexOf(tab)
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
    const labelEl = document.querySelector<HTMLElement>(`#tab-${item.id} .nav-label`)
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
}

function mountShell(): void {
  app.innerHTML = `
    <div class="app-frame" id="app-frame">
      <div class="titlebar" data-tauri-drag-region>
        <div class="win-controls" aria-label="Window controls">
          <button type="button" class="win-btn" data-action="win-min" title="Minimize" aria-label="Minimize window">${icons.winMin}</button>
          <button type="button" class="win-btn" id="win-max-btn" data-action="win-max" title="Maximize" aria-label="Maximize window">${icons.winMax}</button>
          <button type="button" class="win-btn close" data-action="win-close" title="Close" aria-label="Close window">${icons.winClose}</button>
        </div>
      </div>

      <div class="shell">
        <aside class="rail" aria-label="Launcher navigation">
          <div class="wordmark" data-tauri-drag-region aria-label="VODKA by skuza">
            <span class="wordmark-name" data-tauri-drag-region>VODKA</span>
            <span class="wordmark-by" data-tauri-drag-region>by skuza</span>
          </div>
          <nav class="rail-nav" role="tablist" aria-orientation="vertical" aria-label="Primary views">
            ${TABS.map(
              item => `
              <button type="button" class="nav-item" id="tab-${item.id}" role="tab"
                data-tab="${item.id}" aria-controls="pane" aria-selected="${item.id === tab}">
                ${item.icon}
                <span class="nav-label">${item.label}</span>
                <span class="nav-meta">
                  ${item.id === 'Runtimes' ? '<span class="nav-pill" id="nav-badge-runtimes" hidden>0</span>' : ''}
                  ${item.id === 'Setup' ? '<span class="nav-pill" id="nav-badge-setup" hidden>0</span>' : ''}
                  ${item.id === 'Console' ? '<span class="dot live" id="nav-dot-console" hidden></span>' : ''}
                </span>
              </button>`,
            ).join('')}
          </nav>
          <div class="rail-footer">
            <button type="button" class="rail-update-btn" id="rail-update-btn" data-action="check-update" title="Check for updates (GitHub, mirror git.gtahub.st)">
              <span class="rail-update-ver">v0.2.0</span>
              <span class="rail-update-label">${esc(t('Check updates'))}</span>
            </button>
          </div>
        </aside>

        <div class="workspace">
          <main class="canvas" id="canvas">
            <div class="canvas-inner">
              <header class="page-head">
                <div class="page-heading">
                  <h1 class="page-title" id="topbar-title">Play</h1>
                  <p class="page-meta" id="topbar-meta"></p>
                </div>
                <aside class="netdisk-rail" aria-label="GBTGame 网盘">
                  <button class="netdisk-link" type="button" data-action="open-link" data-link="gbtgame-netdisk" title="打开 GBTGame 网盘">
                    <img src="${netdiskQr}" width="74" height="74" alt="网盘二维码">
                    <span>pan.gbtgame.me</span>
                  </button>
                </aside>
              </header>
              <div class="update-banner" id="update-banner" role="region" aria-label="VODKA update" hidden></div>
              <div class="notice" id="notice" role="status" hidden></div>
              <div id="pane" role="tabpanel"></div>
            </div>
          </main>
        </div>
      </div>

      <footer class="actionbar">
        <button type="button" class="foot-status" data-action="rail-status" title="Show details">
          <span class="dot" id="rail-status-dot"></span>
          <span class="rail-status-text" id="rail-status-text" aria-live="polite">Initializing…</span>
          <span class="live-chip" id="topbar-live-chip" hidden>
            <span class="dot live"></span>
            <span class="live-chip-label" id="topbar-live-label"></span>
          </span>
        </button>
        <button type="button" class="btn text" data-process="shaders" title="Translate and cache the game's shaders ahead of play">
          ${icons.shaders}<span>Prepare Shaders</span>
        </button>
        <button type="button" class="btn primary btn-launch" id="topbar-launch" data-action="topbar-launch">
          ${icons.play}<span>Play</span>
        </button>
      </footer>
    </div>

    <div class="drawer-backdrop" id="drawer-backdrop"></div>
    <aside class="palette-drawer" id="palette-drawer" role="dialog" aria-label="Palette Studio" aria-hidden="true">
      <div class="drawer-head">
        <span class="drawer-head-title">${icons.palette}<span>Palette Studio</span></span>
        <button type="button" class="btn sm icon-only ghost" data-action="close-palette" aria-label="Close Palette Studio">${icons.close}</button>
      </div>
      <div class="drawer-body" id="palette-drawer-body"></div>
      <div class="drawer-foot">
        <button type="button" class="btn sm" id="palette-reset-btn" data-action="palette-reset">Reset</button>
        <button type="button" class="btn sm primary" data-action="palette-copy">${icons.copy}<span>Copy CSS Tokens</span></button>
      </div>
    </aside>`
}

async function main(): Promise<void> {
  mountShell()
  boot = await invoke<Bootstrap>('bootstrap')
  config = boot.config
  await readTracks()
  if (boot.firstRun) { config.launch.console = trackState.console; boot.firstRun = false }
  setLanguage(config.language)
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
        if (process.kind === 'shaders') shaderResult = { interrupted: process.failed || stopping || !!process.cancelled }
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
      if (logLines.length > MAX_LOG_LINES) {
        logLines.splice(0, logLines.length - MAX_LOG_LINES)
      }
      updateConsoleFilterCounts()
      if (tab === 'Console') appendConsoleLines(stamped)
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
      if (tab === 'Play') {
        updateFactsBar()
        updateQuickGraphics()
      } else if (tab === 'Settings' && settingsTab === 'upscaling') {
        drawSettingsTabContent()
      }
      const meta = el('topbar-meta')
      if (meta && tab === 'Play') meta.textContent = getTopbarSubtitle()
    })
    .catch(error => setNotice(error, true))
}

void main().catch(error => setNotice(error, true))
