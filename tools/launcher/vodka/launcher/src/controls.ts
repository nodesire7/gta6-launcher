import type { Definition, Hardware, LaunchOptions, PathCheckState, Paths, ProcessKind, SettingsTab } from './types'

const requiredPaths: Record<ProcessKind, (keyof Paths)[]> = {
  play: ['gameDir', 'larpExe', 'dataDir', 'cacheDir'],
  shaders: ['gameDir', 'larpExe', 'cacheDir'],
  profile: ['larpExe'],
}

export function pathsReady(kind: ProcessKind, states: Record<keyof Paths, PathCheckState>): boolean {
  return requiredPaths[kind].every(key => states[key].state === 'ok')
}

export interface PathFieldMeta {
  key: keyof Paths
  label: string
  shortLabel: string
  optional?: boolean
  advanced?: boolean
  ext?: string
  help: string
}

export const pathFields: PathFieldMeta[] = [
  {
    key: 'gameDir',
    label: 'Game Folder',
    shortLabel: 'Game',
    help: 'Folder containing game_scarlett_master.exe',
  },
  {
    key: 'larpExe',
    label: 'VODKA Core (vodka.exe)',
    shortLabel: 'vodka.exe',
    ext: 'exe',
    help: 'Path to vodka.exe',
  },
  {
    key: 'dataDir',
    label: 'Data Directory',
    shortLabel: 'Data',
    help: 'Saves and settings.ini',
  },
  {
    key: 'cacheDir',
    label: 'Shader Cache Directory',
    shortLabel: 'Cache',
    help: 'Compiled shaders and pipeline cache',
  },
  {
    key: 'bindings',
    label: 'Mouse & Keyboard Bindings',
    shortLabel: 'Bindings',
    optional: true,
    ext: 'ini',
    help: 'Optional custom bindings.ini file',
  },
  {
    key: 'shaderReplace',
    label: 'Shader Replacements Folder',
    shortLabel: 'Shaders',
    optional: true,
    advanced: true,
    help: 'Leave blank to use bundled shader-replace/',
  },
]

export type LaunchControlType = 'segmented' | 'select' | 'toggle' | 'integer' | 'decimal' | 'dll'

export interface LaunchFieldMeta {
  key: keyof LaunchOptions
  label: string
  description: string
  control: LaunchControlType
  choices?: [string, string][]
  placeholder?: string
  unit?: string
  min?: number
  max?: number
}

const pairChoices = (...values: string[]): [string, string][] => values.map(v => [v, v])

export const launchFields: LaunchFieldMeta[] = [
  {
    key: 'console',
    label: 'Console Profile',
    description: 'Series S saves VRAM. Series X adds detail. PS5 Pro maxes visuals (12 GB+ VRAM).',
    control: 'segmented',
    choices: [
      ['series-s', 'Series S'],
      ['series-x', 'Series X'],
      ['ps5-pro', 'PS5 Pro'],
    ],
  },
  {
    key: 'useMfgUnlocker',
    label: 'Built-in MFG-Unlocker',
    description: 'Automatically unlocks native Streamline DLSS Frame Generation (2×–4×) on GeForce RTX 20/30/40 GPUs.',
    control: 'toggle',
  },
  {
    key: 'perfOverlay',
    label: 'Performance Overlay',
    description: 'Shows frame time, FPS, and VRAM usage on screen (toggle anytime with F9).',
    control: 'toggle',
  },
  {
    key: 'hidePipelineBanner',
    label: 'Hide Compiling Pipelines Banner',
    description: 'Hides the top-of-screen "Compiling pipelines" progress bar while keeping background pipeline compilation active.',
    control: 'toggle',
  },
  {
    key: 'dsInput',
    label: 'PlayStation input',
    description: 'Auto keeps your input overrides. Try SDL if your controller does not respond.',
    control: 'select',
    choices: [
      ['auto', 'Auto'],
      ['native', 'Native input'],
      ['sdl', 'SDL'],
    ],
  },
  {
    key: 'dsTriggers',
    label: 'DualSense Adaptive Triggers',
    description: 'Sends the game\'s own PS5 trigger effects to L2/R2 (gun resistance, the throttle notch in cars), with the PS5 rumble curve and the light bar. USB and Bluetooth; turns on by itself when a DualSense is connected.',
    control: 'toggle',
  },
  {
    key: 'dsTriggerStrength',
    label: 'Trigger Strength',
    description: 'How stiff the adaptive triggers feel.',
    control: 'select',
    choices: [
      ['strong', 'Strong (PS5)'],
      ['medium', 'Medium'],
      ['weak', 'Weak'],
      ['off', 'Off'],
    ],
  },
  {
    key: 'dsLightbar',
    label: 'Light Bar',
    description: 'Dynamic follows the game (police lights flash red and blue, as on PS5).',
    control: 'select',
    choices: [
      ['dynamic', 'Dynamic (game)'],
      ['off', 'Off'],
      ['blue', 'Blue'],
      ['red', 'Red'],
      ['amber', 'Amber'],
      ['magenta', 'Magenta'],
      ['white', 'White'],
    ],
  },
  {
    key: 'dsHaptics',
    label: 'DualSense Haptics (USB)',
    description: 'Plays the game\'s PS5 haptic effects on the controller\'s actuators. USB cable only; the controller speaker stays silent.',
    control: 'toggle',
  },
  {
    key: 'ultrawide',
    label: 'Ultrawide',
    description: 'Loads the bundled VI-Ultrawide mod by outcome: renders at your monitor\'s own resolution (21:9, 32:9) with the HUD and menus fitted to it. Options in ultrawide\\uw-options.ini.',
    control: 'toggle',
  },
  {
    key: 'noLetterbox',
    label: 'Remove letterboxing',
    description: 'Removes the black bars at the top and bottom of cutscenes and the idle camera.',
    control: 'toggle',
  },
  {
    key: 'allowTearing',
    label: 'Allow Tearing (VRR / Low Latency)',
    description: 'Uses DXGI tearing presents for lowest latency and G-SYNC/FreeSync. Turn Off if you see a horizontal tear line on non-VRR or hybrid laptop displays.',
    control: 'toggle',
  },
  {
    key: 'vsync',
    label: 'VSync',
    description: 'Locks presents to your display refresh (sync interval 1) to eliminate screen tearing, including with DLSS Frame Generation when supported by your driver.',
    control: 'toggle',
  },
  {
    key: 'gameLanguage',
    label: 'Game Language',
    description: 'Overrides the in-game text and subtitle language (LARP_GAME_LANGUAGE). Leave on System Default to match Windows.',
    control: 'select',
    choices: [
      ['auto', 'System Default'],
      ['en-US', 'English'],
      ['fr-FR', 'Français'],
      ['de-DE', 'Deutsch'],
      ['it-IT', 'Italiano'],
      ['es-ES', 'Español (España)'],
      ['es-MX', 'Español (Latinoamérica)'],
      ['pt-BR', 'Português (Brasil)'],
      ['pt-PT', 'Português (Portugal)'],
      ['ru-RU', 'Русский'],
      ['pl-PL', 'Polski'],
      ['ko-KR', '한국어'],
      ['zh-CN', '简体中文'],
      ['zh-TW', '繁體中文'],
    ],
  },
  {
    key: 'autoMinimize',
    label: 'Minimize Launcher While Playing',
    description: 'Minimizes the launcher window when the game starts and restores it on exit. Also prevents the launcher window from interfering with NVIDIA Instant Replay.',
    control: 'toggle',
  },
  {
    key: 'autoRuntimes',
    label: 'Install runtimes automatically',
    description: 'Downloads the components your GPU and settings need, such as DLSS or FSR Frame Generation, before you play.',
    control: 'toggle',
  },
  {
    key: 'skipIntro',
    label: 'Skip Intro Movies',
    description: 'Jumps straight past startup logos to the title screen.',
    control: 'toggle',
  },
  {
    key: 'weatherFix',
    label: 'Dynamic Weather Fix (Experimental)',
    description: 'Fixes stuck weather locks, seasonal schedule progression, and day-0 forecast wraparound (ported from sov87/larp-weather-fix). Off by default.',
    control: 'toggle',
  },
  {
    key: 'rainFix',
    label: 'Rain Fix (Experimental)',
    description: 'Restores missing rain in free roam on build 1.0.2.1. Missions and cutscenes keep their own weather.',
    control: 'toggle',
  },
  {
    key: 'asyncCompute',
    label: 'Async Compute Queue',
    description: 'Runs compute workloads on a dedicated D3D12 compute queue for higher 1% lows. Turn Off if you experience GPU device-removed crashes on older drivers.',
    control: 'toggle',
  },
  {
    key: 'prepareMode',
    label: 'Shader preparation',
    description: 'Full prepares the most before play. Balanced uses your play history. Fast saves time but may cause more stutter in new areas.',
    control: 'select',
    choices: [['full', 'Full'], ['balanced', 'Balanced'], ['fast', 'Fast']],
  },
  {
    key: 'gpuCrashDiagnostics',
    label: 'GPU crash details',
    description: 'Save extra details in launcher.log after a GPU crash. May reduce performance.',
    control: 'toggle',
  },
  {
    key: 'lazyPipelines',
    label: 'Lazy Pipeline Compilation',
    description: 'Developer/benchmark shortcut — keep Off for normal gameplay to avoid 2–8s single-threaded compile freezes.',
    control: 'toggle',
  },
  {
    key: 'subrenderWorkers',
    label: 'Rendering threads',
    description: 'Choose Auto to match your CPU or select 5 to 8 rendering threads.',
    control: 'select',
    choices: [['0', 'Auto'], ...pairChoices('5', '6', '7', '8')],
  },
  {
    key: 'dlssPreset',
    label: 'DLSS Render Preset',
    description: 'Transformer / CNN render preset for DLSS. Layer defaults to Preset K.',
    control: 'select',
    choices: [['default', 'Default (K)'], ...pairChoices('M', 'L', 'K', 'J', 'E', 'D', 'C', 'B', 'A')],
  },
  {
    key: 'dlssInt8',
    label: 'DLSS INT8 Acceleration (RTX 20/30)',
    description: 'Hardware INT8 Tensor Core kernels for DLSS SR & Ray Reconstruction on RTX 20/30 GPUs (dlssg_sm86). Auto accelerates RR (all modes) & SR Performance/Ultra Perf; Preset M/L forces INT8 on all quality modes including Quality. With the MFG Unlocker on, the INT8 package does DLSS frame generation itself and the Unlocker is not loaded (the two crash together).',
    control: 'select',
    choices: [
      ['off', 'Off (Stock FP16)'],
      ['auto-precision', 'Auto · Precision (INT8)'],
      ['auto-performance', 'Auto · Performance (INT8 2:4)'],
      ['m-int8', 'Preset M · Precision (INT8)'],
      ['m-perf', 'Preset M · Performance (INT8 2:4)'],
      ['l-int8', 'Preset L · Precision (INT8)'],
      ['l-perf', 'Preset L · Performance (INT8 2:4)'],
    ],
  },
  {
    key: 'mipBias',
    label: 'Texture Mip Bias',
    description: 'Overrides layer texture mip bias. Negative values make textures sharper.',
    control: 'decimal',
    placeholder: 'Auto',
  },
  {
    key: 'streamBudget',
    label: 'Stream Budget',
    description: 'Caps texture and geometry streaming memory requested by the title.',
    control: 'integer',
    min: 1,
    placeholder: 'Default',
    unit: 'MB',
  },
  {
    key: 'cardBudget',
    label: 'Card VRAM Budget',
    description: 'Caps the VRAM allocation budget used by the compatibility layer.',
    control: 'integer',
    min: 1,
    placeholder: 'Default',
    unit: 'MB',
  },
  {
    key: 'keptMipsMb',
    label: 'Texture Retention Cache Budget',
    description: 'Optional MiB cap (LARP_KEPT_MIPS_MB) for keeping streamed texture mips resident in VRAM. Leave blank for Auto (128–512 MiB); 16–32 GB GPUs can raise this (e.g. 1024–2048) to reduce re-uploads.',
    control: 'integer',
    min: 1,
    placeholder: 'Auto',
    unit: 'MiB',
  },
  {
    key: 'dstorageCacheGb',
    label: 'DirectStorage Cache Cap',
    description: 'Maximum decoded data kept in the DirectStorage disk cache.',
    control: 'integer',
    min: 0,
    placeholder: '256',
    unit: 'GB',
  },
  {
    key: 'mfgUnlocker',
    label: 'Custom MFG-Unlocker DLL',
    description: 'Optional override DLL path. Leave blank to use the built-in verified mfg/MFGUnlocker.dll.',
    control: 'dll',
  },
  {
    key: 'ultimateEdition',
    label: 'Ultimate Edition',
    description: 'Owned add-on entitlement · 9PN4LLBR8RCH',
    control: 'toggle',
  },
  {
    key: 'viceCityPack',
    label: 'Vice City Pack',
    description: 'Owned add-on entitlement · 9PLVSSH8849X',
    control: 'toggle',
  },
]

// Changes to launch-only fields must not change legacy runtime defaults.
export const vodka090LaunchFields: Record<string, LaunchFieldMeta> = {
  dlssPreset: {
    key: 'dlssPreset', label: 'DLSS model preset', control: 'select',
    choices: [['default', 'Auto'], ...pairChoices('M', 'L', 'K', 'J', 'E', 'D', 'C', 'B', 'A')],
    description: 'Auto uses M for Performance and L for Ultra Performance on RTX 40 and 50. Otherwise it uses K.',
  },
  ultrawide: {
    key: 'ultrawide', label: 'Ultrawide options (uw-options.ini)', control: 'toggle',
    description: 'Native display size with FOV/HUD options from uw-options.ini. Applies with Resolution set to Auto.',
  },
  streamBudget: {
    key: 'streamBudget', label: 'Texture streaming budget', control: 'integer', min: 512, unit: 'MB', placeholder: 'Default',
    description: 'Caps texture streaming memory in MB (minimum 512, e.g. 4096 for 4 GB). Leave blank for best quality.',
  },
  cardBudget: {
    key: 'cardBudget', label: 'VRAM limit', control: 'integer', min: 512, unit: 'MB', placeholder: 'Default',
    description: 'VRAM budget cap in MB (minimum 512, e.g. 8192 for 8 GB). Leave blank for Default.',
  },
  dstorageCacheGb: {
    key: 'dstorageCacheGb', label: 'DirectStorage Cache Cap', control: 'integer', min: 0, unit: 'GB', placeholder: '16',
    description: 'Maximum decoded data kept in the DirectStorage disk cache.',
  },
  perfOverlay: {
    key: 'perfOverlay', label: 'Performance overlay', control: 'toggle',
    description: 'Show the performance overlay when the game starts.',
  },
  useMfgUnlocker: {
    key: 'useMfgUnlocker', label: 'Frame generation unlocker', control: 'toggle',
    description: 'Enables DLSS Frame Generation on RTX 20/30 when DLSS INT8 is off and unlocks 3×/4× Multi Frame Generation on RTX 40. RTX 40 at 2× and all RTX 50 modes work without it.',
  },
  rainFix: {
    key: 'rainFix', label: 'Rain Fix', control: 'toggle',
    description: 'Restores missing rain in free roam without changing mission weather.',
  },
}

export const settingsTabs: { id: SettingsTab; label: string }[] = [
  { id: 'graphics', label: 'Graphics' },
  { id: 'upscaling', label: 'Upscaling & Frame Gen' },
  { id: 'keybinds', label: 'Keybinds' },
  { id: 'game', label: 'Game & Paths' },
  { id: 'advanced', label: 'Advanced' },
]

export interface KeybindActionMeta {
  key: string
  label: string
  pad: string
  description: string
}

export interface KeybindGroupMeta {
  title: string
  collapsible?: boolean
  actions: KeybindActionMeta[]
}

export const sprintModeOptions: SegmentedOption[] = [
  { value: 'tap', label: 'Tap A' },
  { value: 'holda', label: 'Hold A' },
  { value: 'click', label: 'Click LS' },
  { value: 'hold', label: 'Hold LS' },
]

export const promptStyleOptions: SegmentedOption[] = [
  { value: 'auto', label: 'Auto (PC)' },
  { value: 'keys', label: 'PC Keys' },
  { value: 'xbox', label: 'Xbox' },
  { value: 'playstation', label: 'PlayStation' },
]

export const autoCenterOptions: SegmentedOption[] = [
  { value: 'auto', label: 'Auto (1.5s)' },
  { value: 'off', label: 'Off' },
  { value: 'on', label: 'Stock' },
]

export const keybindGroups: KeybindGroupMeta[] = [
  {
    title: 'Native PC Actions',
    actions: [
      { key: 'Headlights', label: 'Headlights', pad: 'Native', description: 'Toggles vehicle headlights without ducking (H by default).' },
      { key: 'QuickThrow', label: 'Quick Throw / Detonate', pad: 'Native', description: 'Throws equipped throwable while aiming and detonates explosives (G by default).' },
      { key: 'SwitchShoulder', label: 'Swap Camera Shoulder', pad: 'Native', description: 'Swaps left/right aiming shoulder without jumping (X by default).' },
      { key: 'Dive', label: 'Dive Underwater', pad: 'Native', description: 'Dives underwater while swimming (Ctrl by default).' },
      { key: 'VehicleAim', label: 'Drive-By Aim', pad: 'Native', description: 'Aims from cars and boats without braking or opening the Weapon Wheel (RMB by default).' },
      { key: 'Focus', label: 'Focus / Special Ability', pad: 'LS+RS', description: 'Single-button Focus / Special trigger (CapsLock or Mouse4 by default).' },
    ],
  },
  {
    title: 'Vehicles & Aircraft',
    actions: [
      { key: 'Horn', label: 'Horn', pad: 'LS', description: 'Sound the horn while driving.' },
      { key: 'Handbrake', label: 'Handbrake', pad: 'Car A', description: 'Car handbrake while driving; Space stays Jump on foot and boats.' },
      { key: 'AircraftYawLeft', label: 'Aircraft Yaw Left', pad: 'Air X', description: 'Rudder yaw left while flying planes, helicopters, or blimps (Q by default).' },
      { key: 'AircraftYawRight', label: 'Aircraft Yaw Right', pad: 'Air B', description: 'Rudder yaw right while flying planes, helicopters, or blimps (E by default).' },
      { key: 'AircraftRollLeft', label: 'Aircraft Roll Left', pad: 'LS Left', description: 'Pilot-only bank left. Bind both roll directions to replace the shared movement axis in flight.' },
      { key: 'AircraftRollRight', label: 'Aircraft Roll Right', pad: 'LS Right', description: 'Pilot-only bank right. Unbound keeps the shared movement axis; walking and driving never change.' },
      { key: 'AircraftFire', label: 'Aircraft Fire Override', pad: 'Air RB', description: 'Pilot-only weapon fire (RB), independent of yaw keys. None keeps the original fire mapping.' },
      { key: 'AircraftPitchForward', label: 'Aircraft Pitch Forward', pad: 'LS Up', description: 'Lower the nose. Bind both pitch directions to use forward/back for throttle.' },
      { key: 'AircraftPitchBack', label: 'Aircraft Pitch Back', pad: 'LS Down', description: 'Raise the nose. Clear either pitch direction to restore forward/back for pitch.' },
      { key: 'AircraftGear', label: 'Aircraft Landing Gear', pad: 'LS', description: 'Toggle landing gear while piloting. This key takes priority over Quick Throw.' },
    ],
  },
  {
    title: 'Movement & Sprint',
    actions: [
      { key: 'MoveUp', label: 'Move Forward / Accelerate', pad: 'LS Up', description: 'Walk, run, or accelerate vehicles forward.' },
      { key: 'MoveDown', label: 'Move Backward / Brake', pad: 'LS Down', description: 'Walk backward or brake/reverse vehicles.' },
      { key: 'MoveLeft', label: 'Move Left / Steer Left', pad: 'LS Left', description: 'Strafe or steer left.' },
      { key: 'MoveRight', label: 'Move Right / Steer Right', pad: 'LS Right', description: 'Strafe or steer right.' },
      { key: 'Sprint', label: 'Auto-Sprint Key (Optional)', pad: 'Sprint', description: 'Extra key for automatic sprinting.' },
    ],
  },
  {
    title: 'Combat & Actions',
    actions: [
      { key: 'RT', label: 'Fire / Attack', pad: 'RT', description: 'Fire or increase throttle. Hold O for 50% in detected trigger minigames. Elsewhere (including single-axis throttle or missed prompts), also hold RightStickMouse (default Alt). With O held, use top-row 9/0 for less/more pressure. Release digits to maintain pressure, O to reset. Bound keys keep their actions.' },
      { key: 'LT', label: 'Aim / Brake', pad: 'LT', description: 'Aim or brake. Hold U for 50% in detected trigger minigames. Elsewhere (including single-axis throttle or missed prompts), also hold RightStickMouse (default Alt). With U held, use top-row 7/8 for less/more pressure. Release digits to maintain pressure, U to reset. Bound keys keep their actions.' },
      { key: 'A', label: 'Run / Sprint / Confirm', pad: 'A', description: 'Shift sprints. Enter confirms menus.' },
      { key: 'B', label: 'Reload / Cancel / Melee', pad: 'B', description: 'Reload weapon, melee, or go back in menus.' },
      { key: 'X', label: 'Jump / Climb / Boat Jump', pad: 'X', description: 'Jump, climb, boat jump, or Cinematic Auto Drive.' },
      { key: 'Y', label: 'Enter / Exit Vehicle', pad: 'Y', description: 'Enter, hijack, or exit vehicles.' },
      { key: 'LB', label: 'Weapon Wheel', pad: 'LB', description: 'Hold Tab for Weapon Wheel (mouse selects; scroll cycles items).' },
      { key: 'RB', label: 'Cover / Car Fire', pad: 'RB', description: 'Take cover on foot or fire from vehicles.' },
      { key: 'LS', label: 'Crouch / Gear', pad: 'LS', description: 'Ctrl and Shift only lean while driving.' },
      { key: 'RS', label: 'Look Behind', pad: 'RS', description: 'Look behind on foot and in vehicles (C or Middle Click).' },
    ],
  },
  {
    title: 'Menus & D-Pad',
    actions: [
      { key: 'Menu', label: 'Pause Menu', pad: 'Menu', description: 'Opens the game pause menu and map.' },
      { key: 'View', label: 'Change Camera', pad: 'View', description: 'Cycles camera distance and first-person view.' },
      { key: 'DpadUp', label: 'D-Pad Up / Phone', pad: 'D-Up', description: 'Opens phone / navigates up.' },
      { key: 'DpadDown', label: 'D-Pad Down', pad: 'D-Down', description: 'Character wheel / radar zoom.' },
      { key: 'DpadLeft', label: 'D-Pad Left', pad: 'D-Left', description: 'Left contextual action / radio.' },
      { key: 'DpadRight', label: 'Interact / D-Pad Right', pad: 'D-Right', description: 'Context interact, partner menu, and headlights fallback (E or Right).' },
    ],
  },
  {
    title: 'Minigame Right-Stick Controls',
    collapsible: true,
    actions: [
      { key: 'RightStickMouse', label: 'Hold for Mouse Right-Stick', pad: '360° RS', description: 'Hold Alt to steer the 360° Right Stick with mouse during hotwiring, lockpicking, or fishing (auto-activates in detected minigames).' },
      { key: 'LookUp', label: 'Right Stick Up', pad: 'RS Up', description: 'Keyboard Right Stick up fallback (I by default).' },
      { key: 'LookDown', label: 'Right Stick Down', pad: 'RS Down', description: 'Keyboard Right Stick down fallback (K by default).' },
      { key: 'LookLeft', label: 'Right Stick Left', pad: 'RS Left', description: 'Keyboard Right Stick left fallback (J by default).' },
      { key: 'LookRight', label: 'Right Stick Right', pad: 'RS Right', description: 'Keyboard Right Stick right fallback (L by default).' },
    ],
  },
]

export interface UnifiedBindActionMeta {
  id: string
  pad: string
}

export interface UnifiedBindGroupMeta {
  title: string
  collapsible?: boolean
  actions: UnifiedBindActionMeta[]
}

/** The unified profile's semantic actions, grouped in the same card/section style as the
 *  VODKA keybind editor. Labels and hints come from the unified profile rows themselves. */
export const unifiedBindGroups: UnifiedBindGroupMeta[] = [
  {
    title: '移动与载具',
    actions: [
      { id: 'Movement.move_forward', pad: 'LS ↑' },
      { id: 'Movement.move_backward', pad: 'LS ↓' },
      { id: 'Movement.move_left', pad: 'LS ←' },
      { id: 'Movement.move_right', pad: 'LS →' },
      { id: 'Movement.sprint', pad: 'L3' },
      { id: 'Movement.jump', pad: 'A' },
      { id: 'Vehicle.accelerate', pad: 'RT' },
      { id: 'Vehicle.brake', pad: 'LT' },
      { id: 'Vehicle.steer_left', pad: 'LS ←' },
      { id: 'Vehicle.steer_right', pad: 'LS →' },
      { id: 'Vehicle.handbrake', pad: 'A' },
      { id: 'Vehicle.lean_forward', pad: 'Shift' },
      { id: 'Vehicle.lean_backward', pad: 'Ctrl' },
      { id: 'VehicleExtra.horn', pad: 'LS' },
      { id: 'VehicleExtra.radio', pad: 'D-左' },
      { id: 'VehicleExtra.headlights', pad: 'B' },
    ],
  },
  {
    title: '鼠标与战斗',
    actions: [
      { id: 'Mouse.aim', pad: 'LT' },
      { id: 'Mouse.shoot', pad: 'RT' },
      { id: 'Actions.melee', pad: 'X' },
      { id: 'Actions.reload', pad: 'B' },
      { id: 'Actions.cancel', pad: 'B' },
      { id: 'Actions.confirm', pad: 'A' },
      { id: 'Actions.enter_vehicle', pad: 'Y' },
      { id: 'Actions.interact', pad: 'D-右' },
      { id: 'Actions.cover', pad: 'RB' },
      { id: 'Actions.weapon_wheel', pad: 'LB' },
      { id: 'Actions.look_behind', pad: 'RS' },
      { id: 'Actions.focus', pad: 'LS+RS' },
      { id: 'Actions.crouch', pad: 'B' },
      { id: 'Actions.walk', pad: '慢走' },
      { id: 'Actions.partial_trigger', pad: 'LT/RT' },
    ],
  },
  {
    title: '菜单与十字键',
    actions: [
      { id: 'Actions.pause', pad: 'P' },
      { id: 'Actions.map', pad: 'M' },
      { id: 'Actions.view', pad: 'View' },
      { id: 'Actions.menu', pad: 'Menu' },
      { id: 'Actions.dpad_up', pad: 'D-上' },
      { id: 'Actions.dpad_down', pad: 'D-下' },
      { id: 'Actions.dpad_left', pad: 'D-左' },
      { id: 'Actions.dpad_right', pad: 'D-右' },
    ],
  },
  {
    title: '扩展动作',
    actions: [
      { id: 'Extras.quick_throw', pad: '原生' },
      { id: 'Extras.switch_shoulder', pad: '原生' },
      { id: 'Extras.dive', pad: '原生' },
      { id: 'Extras.vehicle_aim', pad: '原生' },
    ],
  },
  {
    title: '飞行器',
    actions: [
      { id: 'Aircraft.throttle_up', pad: 'RT' },
      { id: 'Aircraft.throttle_down', pad: 'LT' },
      { id: 'Aircraft.yaw_left', pad: 'X' },
      { id: 'Aircraft.yaw_right', pad: 'B' },
      { id: 'Aircraft.pitch_up', pad: 'LS ↓' },
      { id: 'Aircraft.pitch_down', pad: 'LS ↑' },
      { id: 'Aircraft.roll_left', pad: 'LS ←' },
      { id: 'Aircraft.roll_right', pad: 'LS →' },
      { id: 'Aircraft.fire', pad: 'RB' },
      { id: 'Aircraft.gear', pad: 'LS' },
    ],
  },
  {
    title: '视角与摇杆',
    collapsible: true,
    actions: [
      { id: 'Actions.right_stick_mouse', pad: 'RS' },
      { id: 'Actions.left_stick_drag', pad: '拖动' },
      { id: 'Actions.right_stick_drag', pad: '拖动' },
      { id: 'Actions.look_up', pad: 'RS ↑' },
      { id: 'Actions.look_down', pad: 'RS ↓' },
      { id: 'Actions.look_left', pad: 'RS ←' },
      { id: 'Actions.look_right', pad: 'RS →' },
    ],
  },
]

/** Player-facing primary Graphics tab fields (in clean player priority order). */
export const graphicsTabFields: string[] = [
  'console',
  'display_mode',
  'hdr',
  'hdr_peak_brightness',
  'hdr_black_level',
  'hdr_brightness',
  'hdr_paper_white',
  'aspectRatio',
  'resolution',
  'ultrawide',
  'noLetterbox',
  'allowTearing',
  'vsync',
  'frame_rate',
  'frame_pacing',
  'texture_detail',
  'texture_sharpness',
  'anisotropic_filtering',
  'full_reflections',
  'gamma',
  'first_person',
  'first_person_fov',
  'perfOverlay',
  'panel_scale',
  'panel_key',
  'panel_position',
  'menu_scale',
  'overlay_opacity',
  'perf_alerts',
  'left_stick_sensitivity',
  'left_stick_curve',
  'right_stick_sensitivity',
  'right_stick_curve',
  'hidePipelineBanner',
]

/** DualSense options shown on the Controls page. */
export const dualsenseFields: string[] = ['dsInput', 'dsTriggers', 'dsTriggerStrength', 'dsLightbar', 'dsHaptics']

/** Per-stick response settings from VODKA v0.7.7+ (applied live). */
export const stickFields: string[] = [
  'left_stick_sensitivity',
  'left_stick_curve',
  'right_stick_sensitivity',
  'right_stick_curve',
]

/** Post-processing & screen effect toggles shown under Graphics. */
export const postfxFields: string[] = [
  'motion_blur',
  'depth_of_field',
  'color_filter',
  'vignette',
  'aim_vignette',
  'dark_edges',
  'heat_haze',
]

/** World detail & population: lower to cut CPU load in the city (applied live). */
export const worldFields: string[] = ['draw_scale', 'crowd_density', 'traffic_density']

export const neuralTuningFields = [
  'neural_rendering_passes', 'neural_rendering_style', 'neural_rendering_strength',
  'neural_rendering_detail', 'neural_rendering_local_tone', 'neural_rendering_skin_detail',
  'neural_rendering_auto_mask', 'neural_rendering_preset',
]

export const vodka090Fields = new Set([
  'aspectRatio', 'noLetterbox', 'frame_pacing', 'panel_key', 'texture_sharpness',
  'anisotropic_filtering', 'full_reflections', 'color_filter', ...neuralTuningFields,
])

/** Dedicated Upscaling & Frame Gen tab fields. */
export const upscalingTabFields: string[] = [
  'upscaler',
  'upscaler_mode',
  'dlssPreset',
  'ray_reconstruction',
  'neural_rendering',
  'neural_rendering_scale',
  ...neuralTuningFields,
  'dlssInt8',
  'upscaler_sharpening',
  'upscaler_sharpener',
  'frame_generation',
  'frame_generator',
  'useMfgUnlocker',
  'reflex',
  'frame_warp',
  'frame_warp_reach',
]

/** Game & everyday paths tab (launch preference + core user directories). */
export const gameTabLaunchFields: string[] = ['gameLanguage', 'autoRuntimes', 'autoMinimize', 'skipIntro', 'weatherFix', 'rainFix', 'rain_fix']
export const gameTabPathKeys: (keyof Paths)[] = ['gameDir', 'larpExe', 'dataDir', 'cacheDir', 'bindings']

/** Advanced tuning fields moved cleanly out of everyday tabs. */
export const advancedEngineFields: string[] = [
  'asyncCompute',
  'prepareMode',
  'lazyPipelines',
  'gpuCrashDiagnostics',
  'subrenderWorkers',
  'mipBias',
  'streamBudget',
  'cardBudget',
  'keptMipsMb',
  'dstorageCacheGb',
  'scaling_mode',
  'taa',
  'motion_blur_limit',
  'motion_blur_scale',
  'sync_interval',
]

export const advancedOverrideFields: string[] = ['mfgUnlocker', 'ultimateEdition', 'viceCityPack']

/** Friendly player-facing description overrides for common settings.ini fields. */
export const friendlyDescriptions: Record<string, string> = {
  hdr_peak_brightness: 'HDR 最高亮度（nit），按显示器峰值亮度设置；游戏默认 1000。',
  hdr_black_level: 'HDR 黑位：越低黑色越深（0–100，游戏默认 50）。',
  hdr_brightness: 'HDR 整体亮度（0–100，游戏默认 50），高光仍受最高亮度限制。',
  hdr_paper_white: 'HDR 下 HUD、游戏菜单和 F9/F10 悬浮界面的白点亮度（nit，默认 150）。',
  frame_pacing: 'Keeps frames evenly spaced when the game runs below the frame rate limit. May add a little input delay.',
  neural_rendering_passes: 'Stacks multiple DLSS 5 passes per frame. 2× and 3× deepen the look but cost more GPU time and VRAM (capped at 1× on 8 GB GPUs).',
  neural_rendering_style: 'Natural preserves original exposure and colours. Standard and Cinematic add stronger contrast.',
  neural_rendering_strength: 'Blends the neural result with the original picture in linear light.',
  neural_rendering_detail: 'Controls fine surface micro-contrast without lowering resolution.',
  neural_rendering_local_tone: 'Adjusts local contrast and tone mapping applied by DLSS 5.',
  neural_rendering_skin_detail: 'Controls character skin detail independently of world micro-contrast.',
  neural_rendering_auto_mask: 'Automatically masks characters and foreground elements.',
  neural_rendering_preset: 'Preset B is lighter and faster than Preset A.',
  texture_sharpness: 'Sharp keeps fine detail when upscaling. Choose Soft if metal grating or fabric shimmers. Off looks blurrier.',
  anisotropic_filtering: 'Keeps roads, floors and walls sharp when seen at a low angle. Off uses the game’s own, lower levels. After a change, the next start prepares some shaders again.',
  full_reflections: 'Reflections in water and glass look sharper. Costs some FPS.',
  color_filter: 'Reduces the yellow cast in the picture. 0% leaves it unchanged; 100% gives the strongest correction.',
  panel_key: 'Cycle the performance overlay between Off, Simple and Full. Choose Off to disable the shortcut.',
  panel_position: 'F9 性能面板所在屏幕角落（默认左上角）。',
  menu_scale: 'F10 设置菜单及文字大小（75%–115%，保持居中）。',
  overlay_opacity: 'F9/F10 和提示面板的背景不透明度（40%–100%，默认 80%）；文字始终保持不透明。',
  perf_alerts: '性能提醒：Auto 只在显存/内存/着色器编译影响帧率时提醒；Always 始终显示帧率限制来源；Off 关闭。F11 可隐藏提醒。',
  left_stick_sensitivity: '左摇杆灵敏度：低于 100% 会降低移动与转向幅度。',
  left_stick_curve: '左摇杆曲线：Quadratic 让小幅度操作更柔和，不影响推到最大。',
  right_stick_sensitivity: '右摇杆灵敏度：低于 100% 时推满也会降低镜头转动速度。',
  right_stick_curve: '右摇杆曲线：Quadratic 让小幅转动更柔和。',
  rain_fix: 'Auto follows the launcher toggle. On or Off overrides it and is saved by F10.',
  display_mode: 'Borderless fills the whole monitor with Direct Flip and instant Alt+Tab (default). Windowed uses a standard movable frame. Alt+Enter toggles anytime.',
  hdr: 'HDR10 output (BT.2020 PQ). Requires Windows HDR enabled on an HDR display; falls back cleanly to SDR otherwise (applies on next launch).',
  resolution: 'Output display resolution. 16:10 sizes (2560×1600, 1920×1200, ...) turn on the bundled any-resolution patches (VI-Ultrawide) automatically; uw-options.ini is not used with them.',
  frame_rate: 'Target frame-rate cap. Leave Auto or pick 60 for smooth pacing.',
  upscaler: 'Render at a lower internal resolution and reconstruct cleanly with DLSS, FSR, or XeSS.',
  upscaler_mode: '原生 / DLAA 按输出分辨率渲染。VODKA v0.6.2 起，Series S 可在支持的 NVIDIA 显卡和分辨率下试用，显存不足时回退到质量模式。',
  ray_reconstruction: 'Replaces built-in spatial RT denoisers with NVIDIA DLSS Ray Reconstruction (Preset F). Requires nvngx_dlssd.dll in Runtimes.',
  neural_rendering: 'Experimental DLSS 5 lighting and detail, off by default. Requires native Windows, a current driver and an active upscaler. Get Runtimes under System. RTX 50 uses NVIDIA-signed dlss/nvngx_dlssnr.dll. RTX 20/30/40 uses unsigned openNR dlss-nr-compat/nvngx_dlssnr.dll, verified by SHA-256. Reduces FPS and uses more VRAM.',
  neural_rendering_scale: 'At 25%, the model processes fewer pixels, but lighting and fine detail may look softer. Display resolution stays the same.',
  frame_warp: 'Experimental. Adjusts the camera just before display without moving the HUD. Requires an NVIDIA RTX GPU, nvngx_latewarp.dll (install via Get Runtimes under System) and an active upscaler. Works without Frame Generation or with DLSS Frame Generation. FSR and XeSS Frame Generation are unsupported. Off by default.',
  frame_warp_reach: 'Limits how far Frame Warp can rotate each frame. The default of 1.9° matches the NGX single-pass gather kernel. Higher values may cause artifacts at the edges of the screen.',
  upscaler_sharpening: 'Post-upscale sharpening strength (HDR-safe AMD RCAS/CAS for DLSS, built-in RCAS for FSR).',
  upscaler_sharpener: '锐化滤镜：RCAS（默认，抗振铃并抑制 RT 噪点）、CAS 或 NVIDIA NIS；CAS 仅 DLSS，NIS 支持 DLSS 与 FSR。',
  frame_generation: 'Inserts generated frames between rendered frames for smoother motion (FSR is 2×; XeSS is 2× on NVIDIA/AMD and up to 4× on Intel Arc).',
  frame_generator: 'DLSS uses NVIDIA Streamline (2×–4×); FSR works on any GPU (2×); XeSS runs at 2× on NVIDIA/AMD and 2×–4× on Intel Arc.',
  reflex: 'Reduces input latency, especially helpful with DLSS Frame Generation.',
  texture_detail: 'Lowering texture detail saves VRAM on 8 GB GPUs.',
  motion_blur: 'Camera and object motion blur.',
  depth_of_field: 'Experimental. Off keeps distant scenes and backgrounds sharp (applies on next launch).',
  vignette: 'Experimental. Off removes corner darkening; uses translated composite shader on next launch.',
  aim_vignette: 'Experimental (build 1.0.2.1). Off removes extra dark vignette when aiming or driving fast.',
  dark_edges: 'Experimental (partial). Off removes dark top/bottom/side screen gradients; re-enable if blocky artifacts appear.',
  heat_haze: 'Experimental. Off skips heat shimmer distortion in early composite & scattering while keeping sky/atmosphere intact.',
  draw_scale: 'How far objects and grass are drawn. Below 100% cuts CPU draw calls in the city; changes apply live.',
  crowd_density: 'How many pedestrians spawn. Lower cuts CPU AI and draw load; changes apply live.',
  traffic_density: 'How many road and parked vehicles spawn. Lower cuts CPU simulation and draw load; changes apply live.',
  gamma: 'Display brightness curve. Auto matches the console default (2.40).',
  panel_scale: 'F9 性能面板及文字缩放比例。',
}

export interface SegmentedOption {
  value: string
  label: string
  matches?: string[]
  disabled?: boolean
  title?: string
}

// These two settings already present "default" and "off" as one position.
// Keep their distinct write values. Other off/on definitions also expose Auto.
export const titleSwitchOff: Partial<Record<string, string>> = {
  hdr: 'default',
  first_person: 'off',
  ray_reconstruction: 'off',
  full_reflections: 'off',
  neural_rendering: 'off',
  frame_warp: 'off',
}

export const automaticSwitchOptions: SegmentedOption[] = [
  { value: 'default', label: 'Auto' },
  { value: 'off', label: 'Off' },
  { value: 'on', label: 'On' },
]

const stickCurveOptions: SegmentedOption[] = [
  { value: 'default', label: 'Linear', matches: ['default', 'linear'] },
  { value: 'quadratic', label: 'Quadratic' },
]

export const segmentedTitleControls: Record<string, SegmentedOption[]> = {
  left_stick_curve: stickCurveOptions,
  right_stick_curve: stickCurveOptions,
  display_mode: [
    { value: 'default', label: 'Borderless', matches: ['default', 'borderless'] },
    { value: 'windowed', label: 'Windowed' },
  ],
  frame_rate: [
    { value: 'default', label: 'Auto' },
    { value: '20', label: '20' },
    { value: '30', label: '30' },
    { value: '40', label: '40' },
    { value: '60', label: '60' },
    { value: '120', label: '120' },
  ],
  perf_alerts: [
    { value: 'auto', label: 'Auto', matches: ['default', 'auto'] },
    { value: 'always', label: 'Always' },
    { value: 'off', label: 'Off' },
  ],
  upscaler: [
    { value: 'default', label: 'Auto' },
    { value: 'off', label: 'Off' },
    { value: 'dlss', label: 'DLSS' },
    { value: 'fsr', label: 'FSR' },
    { value: 'xess', label: 'XeSS' },
  ],
  upscaler_sharpener: [
    { value: 'default', label: 'RCAS', matches: ['default', 'rcas'] },
    { value: 'cas', label: 'CAS' },
    { value: 'nis', label: 'NIS' },
  ],
  frame_generation: [
    { value: 'default', label: 'Off', matches: ['default', 'off'] },
    { value: '2x', label: '2×' },
    { value: '3x', label: '3×' },
    { value: '4x', label: '4×' },
  ],
  neural_rendering_scale: [
    { value: 'default', label: '100%', matches: ['default', '100%'] },
    { value: '75%', label: '75%' },
    { value: '50%', label: '50%' },
    { value: '25%', label: '25%' },
  ],
  neural_rendering_passes: [
    { value: 'default', label: '1×', matches: ['default', '1x'] },
    { value: '2x', label: '2×' },
    { value: '3x', label: '3×' },
  ],
  neural_rendering_style: [
    { value: 'default', label: 'Natural', matches: ['default', 'natural'] },
    { value: 'standard', label: 'Standard' },
    { value: 'cinematic', label: 'Cinematic' },
  ],
  neural_rendering_strength: [
    { value: 'default', label: '100%', matches: ['default', '100%'] },
    { value: '80%', label: '80%' },
    { value: '60%', label: '60%' },
    { value: '40%', label: '40%' },
    { value: '20%', label: '20%' },
  ],
  neural_rendering_detail: [
    { value: 'default', label: '100%', matches: ['default', '100%'] },
    { value: '75%', label: '75%' },
    { value: '50%', label: '50%' },
    { value: '25%', label: '25%' },
    { value: '0%', label: '0%' },
  ],
  neural_rendering_local_tone: [
    { value: 'default', label: '0%', matches: ['default', '0%'] },
    { value: '25%', label: '25%' },
    { value: '50%', label: '50%' },
    { value: '75%', label: '75%' },
    { value: '100%', label: '100%' },
  ],
  neural_rendering_skin_detail: [
    { value: 'default', label: 'Auto', matches: ['default', 'auto'] },
    { value: '0%', label: '0%' },
    { value: '25%', label: '25%' },
    { value: '50%', label: '50%' },
    { value: '75%', label: '75%' },
    { value: '100%', label: '100%' },
  ],
  neural_rendering_auto_mask: [
    { value: 'default', label: 'On', matches: ['default', 'on'] },
    { value: 'off', label: 'Off' },
  ],
  neural_rendering_preset: [
    { value: 'default', label: 'Auto', matches: ['default', 'auto'] },
    { value: 'A', label: 'A' },
    { value: 'B', label: 'B' },
  ],
  frame_generator: [
    { value: 'default', label: 'Auto' },
    { value: 'dlss', label: 'DLSS' },
    { value: 'fsr', label: 'FSR' },
    { value: 'xess', label: 'XeSS' },
  ],
  reflex: [
    { value: 'default', label: 'Auto' },
    { value: 'off', label: 'Off' },
    { value: 'on', label: 'On' },
    { value: 'boost', label: 'Boost' },
  ],
  texture_detail: [
    { value: 'default', label: 'Full', matches: ['default', 'full'] },
    { value: '1 level down', label: '−1 Level' },
    { value: '2 levels down', label: '−2 Levels' },
  ],
  texture_sharpness: [
    { value: 'default', label: 'Sharp', matches: ['default', 'sharp'] },
    { value: 'soft', label: 'Soft' },
    { value: 'off', label: 'Off' },
  ],
  anisotropic_filtering: [
    { value: 'default', label: 'On', matches: ['default', 'on'] },
    { value: 'off', label: 'Off' },
  ],
  taa: [
    { value: 'default', label: 'Auto' },
    { value: '0', label: 'Off (0)' },
    { value: '1', label: '1' },
    { value: '2', label: '2' },
  ],
  motion_blur: automaticSwitchOptions,
}

// VODKA v0.8.0 added the 120 FPS cap. Keep it out of older runtimes' options.
export function frameRateOptions(supports120: boolean): SegmentedOption[] {
  return segmentedTitleControls.frame_rate.filter(option => supports120 || option.value !== '120')
}

export function isBinarySwitchDef(def: Definition): boolean {
  return def.choices.length === 2 && def.choices[0] === 'off' && def.choices[1] === 'on'
}

export function advancedGroup({ key }: Definition): string {
  if (key.includes('shadow') || key.startsWith('rt_') || key === 'bvh_quality') return 'Shadows & Ray Tracing'
  if (
    /(lighting|illumination|transmission|subsurface|volumetrics|lens_flares|timecycle)/.test(key) &&
    !key.startsWith('water_')
  ) {
    return 'Lighting & Global Illumination'
  }
  if (/(water|mirror|reflection|ssro)/.test(key)) return 'Water & Reflections'
  if (key.startsWith('vehicle_') || key.startsWith('ped_')) return 'World, Vehicles & Peds'
  if (/(lod|texture|tex_|mip|cull|imposter)/.test(key) && !key.startsWith('weapon_')) return 'LOD & Streaming'
  return 'World, Vehicles & Peds'
}

export const advancedGroups = [
  'Shadows & Ray Tracing',
  'Lighting & Global Illumination',
  'Water & Reflections',
  'LOD & Streaming',
  'World, Vehicles & Peds',
]

export const runtimeHighlights: Record<string, string> = {
  agility: 'Core D3D12',
  sdl: 'Window & Input',
  dlss: 'RTX Upscaling',
  'dlss-rr': 'RTX Ray Reconstruction',
  'dlss-latewarp': 'RTX Reflex 2 Frame Warp',
  'dlss-int8': 'RTX 20/30 INT8 Acceleration',
  fsr: 'Universal FSR',
  xess: 'Intel XeSS SR + FG',
  streamline: 'DLSS Frame Gen + Reflex',
  mfg: 'RTX 20/30/40 DLSS FG Unlocker',
}

/* Crisp 1.5px stroke monochrome SVG icons (100% inline, CSP 'self' compliant) */
export const icons = {
  multiplayer: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6.1" cy="5.2" r="2.25"/><path d="M1.9 13v-.9a4.2 4.2 0 0 1 8.4 0v.9M10.5 3.2a2.2 2.2 0 0 1 0 4.2m1.2 1.7a3.7 3.7 0 0 1 2.4 3.5v.4"/></svg>`,
  mods: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5.5h2.2a1.4 1.4 0 1 1 2.6 0H10v2.3a1.4 1.4 0 1 1 0 2.6V13H3V5.5Z"/></svg>`,
  setup: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.8 13.2 4v3.6c0 3.1-2.2 5.6-5.2 6.6-3-1-5.2-3.5-5.2-6.6V4L8 1.8Z"/><path d="m5.6 8 1.7 1.7 3.2-3.4"/></svg>`,
  brand: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M7.5 7.5 12 16.5l4.5-9" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  play: `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4.2 2.8a.6.6 0 0 1 .9-.52l8.1 4.8a.6.6 0 0 1 0 1.04l-8.1 4.8a.6.6 0 0 1-.9-.52V2.8Z"/></svg>`,
  stop: `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="3.5" y="3.5" width="9" height="9" rx="1.2"/></svg>`,
  shaders: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.2 13.5 5.4v5.2L8 13.8 2.5 10.6V5.4L8 2.2Z"/><path d="M2.5 5.4 8 8.6l5.5-3.2M8 8.6v5.2"/></svg>`,
  settings: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M2.5 4.2h11M2.5 8h11M2.5 11.8h11"/><circle cx="5.5" cy="4.2" r="1.5" fill="var(--bg-elevated)"/><circle cx="10.5" cy="8" r="1.5" fill="var(--bg-elevated)"/><circle cx="6.8" cy="11.8" r="1.5" fill="var(--bg-elevated)"/></svg>`,
  runtimes: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2 13.5 5 8 8 2.5 5 8 2Z"/><path d="M2.5 8 8 11l5.5-3"/><path d="M2.5 11 8 14l5.5-3"/></svg>`,
  console: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="1.8"/><path d="M4.8 6.4 7 8.4l-2.2 2M8.4 10.4h2.8"/></svg>`,
  palette: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><circle cx="8" cy="8" r="5.8"/><path d="M8 2.2a5.8 5.8 0 0 1 0 11.6V2.2Z" fill="currentColor"/></svg>`,
  search: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><circle cx="7.2" cy="7.2" r="4.5"/><path d="m10.8 10.8 2.8 2.8"/></svg>`,
  revert: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5.5H10a3.5 3.5 0 1 1 0 7H6.5"/><path d="M6.2 3.2 3.8 5.5l2.4 2.3"/></svg>`,
  folder: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 4.2A1.2 1.2 0 0 1 3.2 3h3l1.3 1.5h5.3A1.2 1.2 0 0 1 14 5.7v6.1a1.2 1.2 0 0 1-1.2 1.2H3.2A1.2 1.2 0 0 1 2 11.8V4.2Z"/></svg>`,
  copy: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.2"/><path d="M10.5 5.5V3.7A1.2 1.2 0 0 0 9.3 2.5H3.7a1.2 1.2 0 0 0-1.2 1.2v5.6a1.2 1.2 0 0 0 1.2 1.2h1.8"/></svg>`,
  check: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3.5 8.4 3 3 6-6.4"/></svg>`,
  shieldCheck: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2 13 4v4c0 3.1-2.1 5.1-5 6-2.9-.9-5-2.9-5-6V4l5-2Z"/><path d="m5.8 8.1 1.5 1.5 3.1-3.3"/></svg>`,
  chevron: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4.5 6.2 3.5 3.6 3.5-3.6"/></svg>`,
  close: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="m4.2 4.2 7.6 7.6M11.8 4.2l-7.6 7.6"/></svg>`,
  spark: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.2v11.6M2.2 8h11.6M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6"/></svg>`,
  refresh: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.3-3.4L13 6"/><path d="M13 2.8V6H9.8"/></svg>`,
  download: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.5v7.8M5 7.5 8 10.6l3-3.1M3 13h10"/></svg>`,
  upload: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 10.5V2.7M5 5.6 8 2.5l3 3.1M3 13h10"/></svg>`,
  info: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="5.8"/><path d="M8 7.3v3.5"/><circle cx="8" cy="5.1" r=".6" fill="currentColor" stroke="none"/></svg>`,
  arrowRight: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8h9M8.8 4.2 12.5 8l-3.7 3.8"/></svg>`,
  chat: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.8 3.6A1.4 1.4 0 0 1 3.2 2.2h6.2a1.4 1.4 0 0 1 1.4 1.4v3.8a1.4 1.4 0 0 1-1.4 1.4H5.6L3.2 10.6V8.8A1.4 1.4 0 0 1 1.8 7.4V3.6Z"/><path d="M12.6 5.6h.2a1.4 1.4 0 0 1 1.4 1.4v3.6a1.4 1.4 0 0 1-1.4 1.4v1.8l-2.4-1.8H7.8a1.4 1.4 0 0 1-1.3-.9"/></svg>`,
  kofi: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.2 4.4h9v5.2a3 3 0 0 1-3 3h-3a3 3 0 0 1-3-3V4.4Z"/><path d="M11.2 5.6h.9a1.9 1.9 0 0 1 0 3.8h-1"/><path d="M6.7 10.2S4.6 9 4.6 7.6a1.05 1.05 0 0 1 2.1-.4 1.05 1.05 0 0 1 2.1.4c0 1.4-2.1 2.6-2.1 2.6Z" fill="currentColor" stroke="none"/></svg>`,
  winMin: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M3.5 8.5h9"/></svg>`,
  winMax: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" aria-hidden="true"><rect x="3.5" y="3.5" width="9" height="9" rx="1"/></svg>`,
  winRestore: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" aria-hidden="true"><rect x="3.2" y="5" width="7.8" height="7.8" rx="1"/><path d="M5.5 5V3.8a1 1 0 0 1 1-1h5.8a1 1 0 0 1 1 1v5.8a1 1 0 0 1-1 1H11"/></svg>`,
  winClose: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>`,
}

// Mirror the title presets. Runtime eligibility also requires working DLSS and
// verified memory budgets for the output that the game actually creates.
const seriesSNative = new Set(['1280x720', '1280x800', '1664x936', '1680x1050', '1920x1080', '1920x1200', '2560x1440'])

type Display = Pick<Hardware, 'displayWidth' | 'displayHeight'>

export const aspectRatios = ['16:9', '16:10', '21:9', '32:9', '3:2', '4:3'] as const
type Aspect = typeof aspectRatios[number]

// Match settings::aspect_group, including rounded and ultrawide display modes.
export function aspectGroup(width?: number | null, height?: number | null): Aspect | undefined {
  if (!width || !height) return
  return aspectRatios.find(ratio => {
    const [x, y] = ratio.split(':').map(Number)
    const a = width * y, b = height * x
    return Math.max(a, b) * 100 <= Math.min(a, b) * 103
  })
}

export function resolutionAspect(size: string): Aspect | undefined {
  const [w, h] = size.split('x').map(Number)
  return aspectGroup(w, h)
}

export function displayAspect(display?: Display): Aspect | undefined {
  return aspectGroup(display?.displayWidth, display?.displayHeight)
}

export function resolutionGroups(sizes: readonly string[], display?: Display) {
  const first = displayAspect(display)
  const order = first ? [first, ...aspectRatios.filter(a => a !== first)] : aspectRatios
  return order.map(aspect => ({ aspect, sizes: sizes.filter(size => resolutionAspect(size) === aspect) }))
    .filter(group => group.sizes.length)
}

// Only the output size is saved. Keep an explicit choice until its group changes.
export function resolutionForAspect(aspect: string, launch: LaunchOptions, sizes: readonly string[], display?: Display): string {
  if (aspect === 'default') return 'default'
  if (resolutionAspect(launch.resolution) === aspect) return launch.resolution
  const output = outputSize(launch.console, launch.resolution, display, launch.ultrawide)
  const height = Number(output.split('x')[1])
  const group = sizes.filter(size => resolutionAspect(size) === aspect)
  return group.find(size => {
    const [w, h] = size.split('x').map(Number)
    return h <= height && w <= (display?.displayWidth || Infinity) && h <= (display?.displayHeight || Infinity)
  }) ?? group.at(-1) ?? launch.resolution
}

// Older runtimes expose these output sizes. New modes are manual-only.
export const resolutionChoices = [
  '3840x2400', '3840x2160', '3440x1440', '2560x1600', '2560x1440', '1920x1200',
  '1920x1080', '1680x1050', '1664x936', '1280x800', '1280x720',
]

// Same result as hardware::auto_output: Ultrawide fills the display at its own
// size, otherwise choices are ranked in descending pixel count.
export function outputSize(profile: string, resolution: string, display?: Display, ultrawide = false): string {
  if (resolution !== 'default') return resolution
  const { displayWidth: width, displayHeight: height } = display ?? {}
  const x = profile === 'series-x'
  if (width == null || height == null) return x ? '3840x2160' : '1920x1080'
  if (ultrawide && width >= 640 && width <= 7680 && height >= 360 && height <= 4320) return `${width}x${height}`
  const cap = x ? 3840 * 2400 : 2560 * 1440
  let largest: string | undefined
  for (const size of resolutionChoices) {
    const [w, h] = size.split('x').map(Number)
    if (w > width || h > height || w * h > cap) continue
    if (w * height === h * width) return size
    largest ??= size
  }
  return largest ?? '1280x720'
}

export function allowsNative(
  profile: string,
  resolution: string,
  upscaler: string,
  nvidia: boolean,
  display?: Display,
  ultrawide = false,
): boolean {
  if (profile !== 'series-s') return true
  return nvidia && (upscaler === 'dlss' || upscaler === 'default')
    && seriesSNative.has(outputSize(profile, resolution, display, ultrawide))
}

const renderScales = new Map([
  ['native', 1], ['ultra quality', 0.77], ['quality', 2 / 3],
  ['balanced', 0.58], ['performance', 0.5], ['ultra performance', 1 / 3],
])

export function defaultUpscalerMode(profile: string): string {
  return profile === 'series-s' ? 'quality' : 'performance'
}

// Preview the requested size. F9 reports the actual dispatch after any backend fallback.
export function renderDimensions(
  profile: string,
  resolution: string,
  mode: string,
  upscaler: string,
  nvidia: boolean,
  alignDlss = true,
  display?: Display,
  ultrawide = false,
): string {
  const output = outputSize(profile, resolution, display, ultrawide)
  const backend = upscaler === 'default' ? (nvidia ? 'dlss' : 'fsr') : upscaler
  const effective = mode === 'default' || mode === 'auto' ? defaultUpscalerMode(profile)
    : mode === 'native' && !allowsNative(profile, resolution, upscaler, nvidia, display, ultrawide) ? 'quality' : mode
  const scale = renderScales.get(effective)
  if (!scale || !/^\d+x\d+$/.test(output) || !['dlss', 'fsr', 'xess'].includes(backend)) return ''
  const unit = backend === 'dlss' && (scale === 1 || !alignDlss) ? 1 : 16
  return output.split('x').map(Number).map(side =>
    Math.max(1, Math.min(Math.floor(side / unit), Math.round(side * Math.fround(scale) / unit))) * unit
  ).join('×')
}

export const hdrSliderFields: string[] = ['hdr_peak_brightness', 'hdr_black_level', 'hdr_brightness', 'hdr_paper_white']

// Use the backend's discrete choices. Population steps are intentionally uneven.
export const percentageKeys = new Set([
  'draw_scale', 'crowd_density', 'traffic_density', 'panel_scale', 'left_stick_sensitivity', 'right_stick_sensitivity', 'color_filter',
])

export function percentageSlider(choices: string[], value: string, fallback = '100%') {
  const isDefault = value === 'default'
  const index = Math.max(0, choices.indexOf(isDefault ? fallback : value))
  const max = Math.max(0, choices.length - 1)
  return { index, min: 0, max, isDefault, text: choices[index] ?? fallback, pct: max ? 100 * index / max : 0 }
}

// Position zero restores the game camera (or the game's own HDR value). Every
// other position selects one choice from the runtime's settings table,
// including the lowest.
export function fovSlider(
  choices: string[],
  value: string,
  defaultLabel: string,
  format = (choice: string) => `${choice}°`,
) {
  const index = choices.indexOf(value) + 1
  const max = choices.length
  return {
    index, min: 0, max, isDefault: index === 0,
    text: index ? format(choices[index - 1]) : defaultLabel,
    pct: max ? 100 * index / max : 0,
  }
}

export function fovSetting(choices: string[], position: number): string {
  return choices[position - 1] ?? 'default'
}
