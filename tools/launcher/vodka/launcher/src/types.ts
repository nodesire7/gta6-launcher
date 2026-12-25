export type Values = Record<string, string>
export type Language =
  | 'en'
  | 'zh-CN'
  | 'zh-TW'
  | 'es'
  | 'pt-BR'
  | 'fr'
  | 'de'
  | 'ru'
  | 'it'
  | 'pl'
  | 'tr'
  | 'ko'
export type Tab = 'Home' | 'Saves' | 'Benchmark' | 'Play' | 'Setup' | 'Settings' | 'Runtimes' | 'Mods' | 'Trainers' | 'Multiplayer' | 'Console'
export type ProcessKind = 'play' | 'shaders' | 'profile'
export type SettingsTab = 'display' | 'controls' | 'launcher' | 'graphics' | 'upscaling' | 'keybinds' | 'game' | 'advanced'
export type SprintMode = 'click' | 'hold' | 'tap' | 'holda'
export type PromptStyle = 'auto' | 'keys' | 'xbox' | 'playstation'
export type AutoCenterMode = 'auto' | 'off' | 'on'
export type LogFilter = 'all' | 'game' | 'shaders'
export type BackendPresetId = 'ember' | 'obsidian' | 'paper' | 'vice' | 'ocean' | 'leonida' | 'zinc' | 'chalk'
export type PresetId = BackendPresetId | 'ink'

export interface Paths {
  gameDir: string
  larpExe: string
  dataDir: string
  cacheDir: string
  bindings: string
  shaderReplace: string
  modsDir: string
}

export interface LaunchOptions {
  noLetterbox: boolean
  rainFix: boolean
  console: string
  resolution: string
  skipIntro: boolean
  streamBudget: number | null
  cardBudget: number | null
  keptMipsMb: number | null
  ultimateEdition: boolean
  viceCityPack: boolean
  dlssPreset: string
  dlssInt8: string
  rt: string
  mipBias: number | null
  subrenderWorkers: number
  lazyPipelines: boolean
  prepareMode: 'full' | 'balanced' | 'fast'
  perfOverlay: boolean
  hidePipelineBanner: boolean
  autoMinimize: boolean
  autoRuntimes: boolean
  gameLanguage: string
  ultrawide: boolean
  disableNativeMods: boolean
  allowTearing: boolean
  vsync: boolean
  asyncCompute: boolean
  weatherFix: boolean
  gpuCrashDiagnostics: boolean
  dsInput: 'auto' | 'native' | 'sdl'
  dsTriggers: boolean
  dsTriggerStrength: string
  dsLightbar: string
  dsHaptics: boolean
  dstorageCacheGb: number | null
  useMfgUnlocker: boolean
  mfgUnlocker: string
}

export interface Theme {
  preset: string
  colors: Values
}

export interface Config {
  activeProfile: string
  profiles: Record<string, { launch: LaunchOptions; settings: Values }>
  selectedLaunchTrack?: string
  trackLaunches?: Record<string, LaunchOptions>
  rainFixDefaultV090: boolean
  bindingsManual?: boolean | null
  paths: Paths
  launch: LaunchOptions
  theme: Theme
  language: Language
  autoCheckUpdates?: boolean
  autoCheckUpstream?: boolean
  linux?: { pins: Values }
}

export interface Definition {
  key: string
  label: string
  description: string
  choices: string[]
  defaultDetail: string | null
  advanced: boolean
  launchOnly: boolean
}

export interface Bootstrap {
  justUpdated: boolean
  quickPlay?: boolean
  firstRun: boolean
  appVersion: string
  config: Config
  configPath: string
  defaultLaunch: LaunchOptions
  singleKeyActions: string[]
  definitions: Definition[]
  notice: string | null
}

export interface UpdateInfo {
  currentVersion: string
  latestVersion: string
  updateAvailable: boolean
  releaseName: string
  releaseUrl: string
  notes: string
  assetUrl: string | null
  assetSize: number | null
  checksumsUrl: string | null
  source?: string
}

export interface UpdateProgress {
  stage: string
  message: string
  bytes: number
  total: number | null
}

export interface Hardware {
  vendorId?: number | null
  gpu: string | null
  arch?: string | null
  vramBytes: number | null
  driverVersion?: string | null
  displayWidth?: number | null
  displayHeight?: number | null
  logicalCores: number
  os: string
}

export interface ProcessStatus {
  cancelled?: boolean
  startupError?: 'agility' | 'gameBuild' | null
  kind: ProcessKind
  active: boolean
  message: string
  done: number | null
  total: number | null
  failed: boolean
}

export interface LogLine {
  source: string
  text: string
}

export interface StoredLogLine extends LogLine {
  category: 'game' | 'shaders'
  timestamp: string
}

export interface Package {
  id: string
  title: string
  detail: string
  folder: string
  status: 'Verified' | 'Installed' | 'Missing'
  missing: string[]
  mismatched: string[]
}

export interface RuntimeProgress {
  id: string
  message: string
  bytes: number
  total: number | null
}

export interface PathCheckState {
  state: 'ok' | 'missing' | 'optional' | 'error'
  detail: string
}

export interface LiveTelemetry {
  hasIntervalTotal?: boolean
  startedAt: number | null
  fps: number | null
  frameMs: number | null
}

export interface Bindings {
  enabled: boolean
  sensitivity: number
  nativeAim: boolean
  aimSensitivity: number
  invertY: boolean
  menuMouse: boolean
  prompts: PromptStyle
  keyboardDriving: boolean
  vehicleAutoCenter: AutoCenterMode
  nativeActions: boolean
  aircraftBumperYaw: boolean
  aircraftTenkeyless: boolean
  wheelWeaponSwitch: boolean
  sprintMode: SprintMode
  keys: Record<string, string[]>
}

export interface BindingsPayload {
  path: string
  exists: boolean
  bindings: Bindings
}

export interface SetupCheck {
  id: string
  title: string
  status: 'ok' | 'warn' | 'bad' | 'info'
  detail: string
  fix?: string | null
  admin: boolean
  reboot: boolean
}

export interface SaveSource {
  dataDir: string
  label: string
  chosen: boolean
  slots: number
  newest: number
}
