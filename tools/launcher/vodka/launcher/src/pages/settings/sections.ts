import type { SettingsTab } from '../../types'
import { neuralTuningFields } from '../../controls'

export const categories: { id: SettingsTab; label: string }[] = [
  { id: 'graphics', label: 'Graphics' },
  { id: 'display', label: 'Display' },
  { id: 'controls', label: 'Controls' },
  { id: 'game', label: 'Game' },
  { id: 'launcher', label: 'Launcher' },
  { id: 'advanced', label: 'Advanced' },
]

const neuralRenderingFields = ['neural_rendering', 'neural_rendering_scale', ...neuralTuningFields]

export type Group = [string, string[]]
export const groups: Partial<Record<SettingsTab, Group[]>> = {
  graphics: [
    ['Preset', ['console']],
    ['Image quality', ['upscaler', 'upscaler_mode', 'upscaler_sharpener', 'upscaler_sharpening', 'ray_reconstruction']],
    ['Frame generation', ['frame_generation', 'frame_generator', 'useMfgUnlocker']],
    ['Input delay', ['reflex', 'frame_warp']],
    ['Detail', ['texture_detail', 'texture_sharpness', 'anisotropic_filtering', 'full_reflections', 'draw_scale', 'crowd_density', 'traffic_density']],
    ['Effects', ['motion_blur', 'depth_of_field', 'color_filter', 'vignette', 'aim_vignette', 'dark_edges', 'heat_haze']],
    ['Experimental', neuralRenderingFields],
  ],
  display: [
    ['Screen', ['display_mode', 'aspectRatio', 'resolution', 'ultrawide', 'noLetterbox', 'vsync', 'frame_rate', 'frame_pacing']],
    ['Brightness and HDR', ['gamma', 'hdr', 'hdr_peak_brightness', 'hdr_paper_white', 'hdr_black_level', 'hdr_brightness']],
    ['Overlays', ['perfOverlay', 'panel_scale', 'panel_key', 'panel_position', 'menu_scale', 'overlay_opacity', 'perf_alerts', 'hidePipelineBanner']],
  ],
  controls: [
    ['Controller', ['dsInput', 'dsTriggers', 'dsTriggerStrength', 'dsHaptics', 'dsLightbar', 'left_stick_sensitivity', 'left_stick_curve', 'right_stick_sensitivity', 'right_stick_curve']],
  ],
  game: [
    ['General', ['gameLanguage', 'skipIntro']],
    ['Camera', ['first_person', 'first_person_fov']],
    ['Fixes', ['weatherFix', 'rainFix', 'rain_fix']],
    ['Owned content', ['ultimateEdition', 'viceCityPack']],
  ],
  launcher: [
    ['Behavior', ['autoMinimize', 'autoRuntimes']],
  ],
  advanced: [
    ['Rendering', ['dlssPreset', 'dlssInt8', 'frame_warp_reach', 'scaling_mode', 'taa', 'motion_blur_scale', 'motion_blur_limit']],
    ['Performance', ['asyncCompute', 'subrenderWorkers', 'prepareMode', 'lazyPipelines', 'gpuCrashDiagnostics']],
    ['Memory', ['cardBudget', 'streamBudget', 'keptMipsMb', 'mipBias', 'dstorageCacheGb']],
    ['Presentation', ['allowTearing', 'sync_interval']],
    ['Overrides', ['mfgUnlocker']],
  ],
}
