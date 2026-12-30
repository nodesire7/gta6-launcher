import { t } from './i18n'
import { flushSettingWrites, forkDefaultProfile, saveConfig } from './persistence'
import { dlssFgStackState, isNvidiaGpu, settingValue } from './render'
import { state } from './state'
import type { LaunchOptions, Values } from './types'
import { views } from './views'

export type GraphicsPreset = {
  launch: Partial<LaunchOptions>
  settings: Values
}

const profiles = [
  { id: 'max-fps', label: 'Max FPS', mode: 'performance', draw: '50%', density: '40%',
    hint: 'Highest FPS. Softer image, far fewer people and cars, distant things missing.' },
  { id: 'performance', label: 'Performance', mode: 'balanced', draw: '70%', density: '50%',
    hint: 'Smooth FPS. Fewer people and cars, shorter view distance.' },
  { id: 'balanced', label: 'Balanced', mode: 'quality', draw: '80%', density: '75%',
    hint: 'Sharp image. Slightly fewer people and cars, slightly shorter view distance.' },
  { id: 'quality', label: 'Quality', mode: 'quality', draw: '100%', density: '100%',
    hint: 'Full draw distance, crowds, and sharp upscaling.' },
  { id: 'max-quality', label: 'Max Quality', mode: 'native', draw: '125%', density: '100%',
    hint: 'Full resolution and more distant detail. For high-end cards.' },
]

// What portwatch-vi.xyz/lab asks of a test (read on 2026-12-27): 4K output from
// 2560x1440, ray tracing on, the upscaler on its Quality mode, no generated frames
// and a frame rate on the picture. Series X, a full crowd and full distance are ours:
// the page compares with the Series X and says nothing about lower settings.
const TEST = 'portwatch'
const testLaunch = { console: 'series-x', resolution: '3840x2160', ultrawide: false, rt: 'hardware' } satisfies Partial<LaunchOptions>
const testExtras: Values = { frame_generation: 'off', perf_overlay: 'full' }

// Detail overrides adapted on 2026-12-17 from recompdev/tequila v0.3.0
// (49973e7, GPL-3.0) and larp-more-better v0.6.3 (GPL-3.0-or-later).
// Only the console selector owns these detail overrides.
const proDetail: Values = {
  bvh_quality: 'ultra',
  rt_directional_shadows: 'low',
  rt_lod_light_shadows: 'on',
  rt_dynamic_shadows: 'on',
  global_illumination_quality: 'high',
  reflection_quality: 'ultra',
  full_reflections: 'on',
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
  volumetrics_quality: 'high',
  water_quality: 'high',
  async_compute_enabled: 'on',
  damage_models_enabled: 'on',
  decal_quality: 'high',
  decoration_resolution_shift: '0',
  deepsurface_quality: 'high',
  fur_display_quality: 'high',
  hair_gpu_memory_budget: 'high',
  hair_simulation_quality: 'high',
  texture_streaming_quality: 'high',
  ped_max_texture_quality: 'ultra',
  ped_prop_max_texture_quality: 'ultra',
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
  weapon_max_texture_quality: 'high',
  map_msaa: 'on',
  vrs_enabled: 'off',
  timecycle_quality: 'medium',
}

// Previous 0.9.0 Pro values so existing Pro profiles keep generation-specific
// ownership without flagging unchanged settings or clearing manual upgrades.
const legacyProDetail: Values = Object.fromEntries(
  Object.entries({
    ...proDetail,
    reflection_quality: 'high',
    volumetrics_quality: 'medium',
    texture_streaming_quality: 'medium',
    ped_max_texture_quality: 'high',
    ped_prop_max_texture_quality: 'high',
    weapon_max_texture_quality: 'medium',
    vrs_enabled: 'on',
  }).filter(([key]) => key !== 'full_reflections'),
)

function currentProTracked(): boolean {
  return beforePro != null
    && beforePro.profile === state.config.activeProfile
    && beforePro.dataDir === state.config.paths?.dataDir
}

function proDetailScore(detail: Values): number {
  return Object.entries(detail).filter(([key, value]) => settingValue(key) === value).length
}

function activeProDetail(): Values | undefined {
  if (state.config.launch.console !== 'series-x') return undefined
  // Pro is stored as Series X plus overrides, with no separate profile ID.
  // A majority distinguishes a customized Pro from isolated Series X tweaks.
  const current = proDetailScore(proDetail)
  if (currentProTracked()) {
    return current > Object.keys(proDetail).length / 2 ? proDetail : undefined
  }
  const legacy = proDetailScore(legacyProDetail)
  if (legacy > current && legacy > Object.keys(legacyProDetail).length / 2) {
    return legacyProDetail
  }
  return current > Object.keys(proDetail).length / 2 ? proDetail : undefined
}

export function activeConsoleProfile() {
  if (state.config.launch.console !== 'series-x') return 'series-s'
  return activeProDetail() ? 'ps5-pro' : 'series-x'
}

export function consoleProfileEdit(id: string): GraphicsPreset {
  const pro = id === 'ps5-pro'
  const owned = pro ? proDetail : activeProDetail()
  if (!owned) {
    return { launch: { console: id }, settings: {} }
  }
  const nvidia = isNvidiaGpu()
  const dlss = nvidia && ['default', 'dlss'].includes(settingValue('upscaler'))
  const settings: Values = {
    ...owned,
    ray_reconstruction: nvidia ? 'on' : 'default',
    reflex: nvidia ? 'boost' : 'default',
  }
  if (!pro) {
    for (const [key, value] of Object.entries(settings)) {
      if (settingValue(key) !== value) delete settings[key]
      else settings[key] = key === 'reflex' && dlss ? 'on' : 'default'
    }
  }
  return { launch: { console: pro ? 'series-x' : id }, settings }
}

export function presetOverrides() {
  const pins = state.config.linux?.pins
  return (['upscaler', 'upscaler_mode', 'frame_generation'] as const).filter(key => pins?.[key])
}

export function smartFrameGeneration(enabled = true): GraphicsPreset {
  // Keep the saved unlocker preference for the next DLSS launch.
  if (!enabled) return { launch: {}, settings: { frame_generation: 'default' } }
  const multiplier = state.config.linux?.pins.frame_generation ?? '2x'
  const { provider, streamlineReady, mfgReady } = dlssFgStackState(multiplier, 'dlss')
  // Never trade away the player's neural rendering preference in an automatic preset.
  const unlock = provider === 'unlocker' && streamlineReady && mfgReady && settingValue('neural_rendering') !== 'on'
  const dlss = streamlineReady && (provider === 'native' || provider === 'int8' || unlock)
  return {
    launch: { useMfgUnlocker: unlock },
    settings: { frame_generator: dlss ? 'dlss' : 'fsr', frame_generation: '2x' },
  }
}

// A preset leaves frame generation as the player has it: it adds delay, and
// DLSS frame generation is part of the most reported driver crash.
export function graphicsPresets() {
  const nvidia = isNvidiaGpu()
  const pins = presetOverrides()
  const tiers = profiles.map(profile => {
    const settings: Values = {
      upscaler: nvidia ? 'dlss' : 'fsr', upscaler_mode: profile.mode,
      texture_detail: profile.id === 'max-fps' ? '1 level down' : 'full',
      draw_scale: profile.draw, lod_scale: 'default',
      crowd_density: profile.density, traffic_density: profile.density,
    }
    for (const key of pins) delete settings[key]
    return { ...profile, launch: {} as Partial<LaunchOptions>, settings }
  })
  const quality = tiers.find(({ id }) => id === 'quality')!
  // XeSS names the same share of the output Ultra Quality.
  const xess = settingValue('upscaler') === 'xess'
  const settings: Values = { ...quality.settings, ...(xess && { upscaler: 'xess', upscaler_mode: 'ultra quality' }), ...testExtras }
  for (const key of pins) delete settings[key]
  return [...tiers, {
    ...quality, id: TEST, label: 'PortWatch test',
    hint: 'What a PortWatch report asks for: 4K output from 1440p, ray tracing on, no frame generation, FPS shown. Made for 12 GB VRAM or more. Without a 4K screen, turn on DSR or VSR first. Your settings come back with the next preset.',
    launch: { ...testLaunch } as Partial<LaunchOptions>, settings,
  }]
}

function matches({ launch, settings }: GraphicsPreset): boolean {
  return Object.entries(launch).every(([key, value]) => state.config.launch[key as keyof LaunchOptions] === value) &&
    Object.entries(settings).every(([key, value]) => settingValue(key) === value)
}

export function testing(): boolean {
  return !state.hardwarePending && matches(graphicsPresets().find(({ id }) => id === TEST)!)
}

/** The test has everything the Quality tier has, and is not that tier. */
export function matchesPreset(preset: GraphicsPreset & { id?: string }): boolean {
  return !state.hardwarePending && matches(preset) && (preset.id === TEST || !testing())
}

/** Where the Performance tier clearly helps and keeps the picture clean: cards of up
 * to 8 GB, and processors of up to 12 threads (on 6 cores it made 74 instead of about 60 FPS). */
export function recommendedTier(): { id: string, why: string } | undefined {
  const bytes = state.hardware?.vramBytes
  const threads = state.hardware?.logicalCores
  if (bytes != null && bytes > 0 && bytes < 8.5 * 2 ** 30) return { id: 'performance', why: 'Recommended for 8 GB' }
  if (threads != null && threads > 0 && threads <= 12) return { id: 'performance', why: 'Recommended for your CPU' }
  return undefined
}

export function needsMoreVram(id: string): boolean {
  const bytes = state.hardware?.vramBytes
  return id === 'ps5-pro' && bytes != null && bytes > 0 && bytes < 11.5 * 2 ** 30
}

export function applyPreset({ launch, settings }: GraphicsPreset, label?: string): void {
  if (Object.keys(launch).length) {
    Object.assign(state.config.launch, launch)
    void saveConfig(Object.keys(settings).length ? undefined : label).catch(() => undefined) // saveConfig reports the error.
  }
  void applyPresetSettings(settings, label)
}

export function applyPresetSettings(settings: Values, label?: string): Promise<void> {
  if (!Object.keys(settings).length) return Promise.resolve()
  for (const [key, value] of Object.entries(settings)) {
    state.pendingSettingWrites[key] = value
    if (value === 'default') delete state.values[key]
    else state.values[key] = value
  }
  return flushSettingWrites(label)
}

let startedOnQuality = false

/** A new installation starts on the Quality preset: everything is shown, and the upscaler renders two
 * thirds of the output (Auto is half of it on Series X). Once, and never over settings that are there. */
export async function startOnQuality(): Promise<void> {
  if (startedOnQuality || !state.boot?.firstRun || state.hardwarePending || !state.settingsLoaded || state.editingProfile) return
  startedOnQuality = true
  const quality = graphicsPresets().find(preset => preset.id === 'quality')!
  if (Object.keys(quality.settings).some(key => settingValue(key) !== 'default')) return
  const saved = applyPresetSettings(quality.settings)
  views.refreshSettingsViewPreservingFocus()
  await saved
}

let historyEntry: { profile: string; dataDir: string; id?: string; undo?: GraphicsPreset; beforeTest?: GraphicsPreset | null } | undefined

export function clearPresetHistory(): void {
  historyEntry = undefined
}

export function presetHistory(currentId?: string) {
  if (currentId && state.settingsLoaded) {
    const { activeProfile: profile, paths: { dataDir } } = state.config
    if (historyEntry?.profile !== profile || historyEntry?.dataDir !== dataDir) {
      historyEntry = { profile, dataDir, id: currentId }
    } else historyEntry.id = currentId
  }
  if (historyEntry?.profile === state.config.activeProfile && historyEntry?.dataDir === state.config.paths.dataDir) {
    return historyEntry
  }
}

// Capture only keys owned by that action, including missing INI overrides.
export function presetUndo(edit: GraphicsPreset): GraphicsPreset {
  const launch = state.config.launch
  return {
    launch: Object.fromEntries(Object.keys(edit.launch).map(key => [key, launch[key as keyof LaunchOptions]])),
    settings: Object.fromEntries(Object.keys(edit.settings).map(key => [key, settingValue(key, 'saved')])),
  }
}

// Keep the original custom mix across tier changes and launcher restarts.
// The immediate Undo action still belongs to the most recent edit.
const sessionMixes = new Map<string, string>()

function mixKey(): string {
  const { activeProfile, paths } = state.config
  return 'vodka.custom-preset.v1:' + JSON.stringify([paths.dataDir, activeProfile])
}

function rememberCustom(undo: GraphicsPreset): void {
  const key = mixKey()
  const snapshot = JSON.stringify(undo)
  try {
    localStorage.setItem(key, snapshot)
    sessionMixes.delete(key)
  } catch {
    // Storage may be disabled. Keep restoration available during this session.
    sessionMixes.set(key, snapshot)
  }
}

// What the test replaced beside a tier's own keys: given back by the next preset, also after a restart.
const extrasKey = () => mixKey().replace('custom-preset', 'before-test')

function rememberExtras(before: GraphicsPreset | null): void {
  const key = extrasKey()
  const snapshot = JSON.stringify(before && { ...before, pending: true })
  try {
    localStorage.setItem(key, snapshot)
    sessionMixes.delete(key)
  } catch {
    sessionMixes.set(key, snapshot)
  }
}

// The test remains responsible for its overrides even if a tier setting changes.
// Older snapshots were never cleared, so trust those only while the test still matches.
function extrasBefore(): GraphicsPreset | undefined {
  const launch: Partial<LaunchOptions> = {}
  const settings: Values = {}
  try {
    const key = extrasKey()
    const saved = JSON.parse(sessionMixes.get(key) ?? localStorage.getItem(key) ?? 'null')
    if (!saved?.launch || !saved.settings || (saved.pending !== true && !testing())) return
    for (const [key, value] of Object.entries(testLaunch)) {
      if (state.config.launch[key as keyof LaunchOptions] === value && typeof saved.launch[key] === typeof value) {
        Object.assign(launch, { [key]: saved.launch[key] })
      }
    }
    for (const [key, expected] of Object.entries(testExtras)) {
      const value = saved.settings[key]
      if (settingValue(key) === expected && typeof value === 'string' && value && !/[\r\n\0]/.test(value)) settings[key] = value
    }
  } catch {
    return
  }
  for (const key of presetOverrides()) delete settings[key]
  return { launch, settings }
}

export function customPreset(): GraphicsPreset | undefined {
  const key = mixKey()
  try {
    const saved = JSON.parse(sessionMixes.get(key) ?? localStorage.getItem(key) ?? 'null')
    if (!saved?.settings) return
    // Only restore keys still owned by a tier, excluding current Linux pins.
    const settings: Values = {}
    const pins: string[] = presetOverrides()
    // Up to 1.1.2 Beta 2 the tiers switched frame generation too. A mix saved then gives it back.
    const earlier = ['frame_generator', 'frame_generation'].filter(name => Object.hasOwn(saved.settings, name) && !pins.includes(name))
    for (const name of [...Object.keys(graphicsPresets()[0].settings), ...earlier]) {
      if (!Object.hasOwn(saved.settings, name) && ['upscaler', 'upscaler_mode'].includes(name)) continue
      const value = saved.settings[name]
      if (typeof value !== 'string' || !value || /[\r\n\0]/.test(value)) return
      settings[name] = value
    }
    const unlocker = saved.launch?.useMfgUnlocker
    return { launch: typeof unlocker === 'boolean' ? { useMfgUnlocker: unlocker } : {}, settings }
  } catch {
    return undefined
  }
}

export function applyWithUndo(edit: GraphicsPreset, label: string, tier?: string): void {
  if (state.hardwarePending || !state.settingsLoaded || state.editingProfile) return
  const id = tier ?? presetHistory()?.id ?? graphicsPresets().find(matchesPreset)?.id
  const beforeTest = tier ? extrasBefore() : undefined
  if (beforeTest && tier !== TEST) {
    edit = { launch: { ...beforeTest.launch, ...edit.launch }, settings: { ...beforeTest.settings, ...edit.settings } }
  }
  const undo = presetUndo(edit)
  const leavingCustom = tier && !beforeTest && !graphicsPresets().some(matchesPreset)
  if (state.config.activeProfile === 'Default') forkDefaultProfile()
  // Test-only settings must not become permanent members of the Custom mix.
  if (leavingCustom) rememberCustom(tier === TEST ? presetUndo(graphicsPresets()[0]) : undo)
  if (tier === TEST) {
    const current = presetUndo({ launch: testLaunch, settings: testExtras })
    rememberExtras({
      launch: { ...current.launch, ...beforeTest?.launch },
      settings: { ...current.settings, ...beforeTest?.settings },
    })
  } else if (beforeTest) rememberExtras(null)
  historyEntry = {
    profile: state.config.activeProfile, dataDir: state.config.paths.dataDir, id, undo,
    beforeTest: tier === TEST ? beforeTest ?? null : beforeTest,
  }
  applyPreset(edit, label)
  views.refreshSettingsViewPreservingFocus()
}

// The saved values the console row's Pro replaced, given back once when the row leaves Pro.
// Only keys still at their Pro value use them.
let beforePro: { profile: string; dataDir: string; settings: Values } | undefined

export function applyConsoleProfile(id: string): void {
  if (!['series-s', 'series-x', 'ps5-pro'].includes(id)) return
  if (state.hardwarePending || !state.settingsLoaded || state.editingProfile) return
  const edit = consoleProfileEdit(id)
  const entering = id === 'ps5-pro' && activeConsoleProfile() !== 'ps5-pro'
  const replaced = entering ? presetUndo(edit).settings : undefined
  const { activeProfile, paths: { dataDir } } = state.config
  if (id !== 'ps5-pro' && beforePro?.profile === activeProfile && beforePro.dataDir === dataDir) {
    // Only keys still at their Pro value are in the edit; edits made under Pro stay.
    for (const key of Object.keys(edit.settings)) {
      const value = beforePro.settings[key]
      if (value && value !== 'default') edit.settings[key] = value
    }
    // Once: no control returns to Pro after the row leaves it, so later values would be stale.
    beforePro = undefined
  }
  applyWithUndo(edit, t('Console profile'))
  // After the edit, which may have forked the Default profile.
  if (replaced) beforePro = { profile: state.config.activeProfile, dataDir: state.config.paths.dataDir, settings: replaced }
}

export function applyGraphicsPreset(id: string): void {
  if (state.hardwarePending || !state.settingsLoaded || state.editingProfile) return
  if (id === 'custom') {
    const saved = customPreset()
    if (saved && graphicsPresets().some(matchesPreset)) applyWithUndo(saved, t('Custom'), id)
    return
  }
  const preset = graphicsPresets().find(item => item.id === id)
  if (!preset || id === TEST && testing()) return
  applyWithUndo(preset, t(preset.label), id)
}

export function undoGraphicsPreset(): void {
  const entry = presetHistory()
  if (!entry?.undo || state.editingProfile) return
  for (const key of presetOverrides()) delete entry.undo.settings[key]
  if (entry.beforeTest !== undefined) rememberExtras(entry.beforeTest)
  applyPreset(entry.undo, t('Undo'))
  entry.undo = undefined
  views.refreshSettingsViewPreservingFocus()
}

export function experimentalOverrides(): string[] {
  // A Pro profile can have extra overrides. Keep its curated detail intact.
  const owned = activeProDetail()
  return [...state.definitions.values()]
    .filter(({ advanced, key }) => advanced && settingValue(key) !== 'default' && settingValue(key) !== owned?.[key])
    .map(def => def.key)
}

export function resetExperimental(): void {
  const settings = Object.fromEntries(experimentalOverrides().map(key => [key, 'default']))
  applyPreset({ launch: {}, settings }, t('Reset'))
  views.refreshSettingsViewPreservingFocus()
}
