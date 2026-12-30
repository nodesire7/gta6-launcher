export interface LauncherTrack {
  id: string
  name: string
  repo?: string
  root: string | null
  version: string
  installed: boolean
  recommended: boolean
  secondaryRecommended: boolean
}

export interface NativeVariant {
  id: string
  label?: string
  root?: string
  source?: string
  version?: string
  latest?: string
  description?: string
  mods?: string
  space?: string
  data?: string
  installed: boolean
  canInstall?: boolean
  canOpen?: boolean
  canFolder?: boolean
  canOpenData?: boolean
}
export interface NativeRoute extends NativeVariant {
  name: string
  variants?: NativeVariant[]
}

export interface TrackState {
  nativeRoutes?: NativeRoute[]
  track: string
  gpuVendor: string
  tracks: LauncherTrack[]
  game: string | null
  save: string | null
  saveAvailable: boolean
  installDir: string
  console: string
  delusion?: {root: string; installed: boolean; built: boolean; version: string}
}

export function activeTrack(data?: TrackState | null): LauncherTrack | undefined {
  return data?.tracks.find(track => track.id === data.track)
}

export function displayVersion(track: LauncherTrack): string {
  return track.installed ? track.version || '已安装' : '未安装'
}

export function trackOrder(data: TrackState): LauncherTrack[] {
  const rank = (track: LauncherTrack) => {
    if (track.id === data.track) return 0
    if (track.recommended) return 1
    if (track.secondaryRecommended) return 2
    return track.installed ? 3 : 4
  }
  return [...data.tracks].sort((a, b) => rank(a) - rank(b))
}

export type NetworkMode = 'system' | 'fastgithub' | 'auto' | 'direct' | 'custom'
export type NetworkSettings = { mode: NetworkMode; url: string; hasCredentials: boolean }
export function networkRequest(saved: NetworkSettings, mode: NetworkMode, input: string) {
  const url = mode === 'custom' ? input.trim() : ''
  // The bridge returns only the endpoint. Never copy stored credentials to a different destination.
  const keepCredentials = mode === 'custom' && saved.hasCredentials && saved.url === url
  if (mode === 'custom' && !/^(?:http|socks(?:4a?|5h?)?):\/\/\S+$/i.test(url)) {
    throw new Error('请填写完整的 HTTP 或 SOCKS 代理地址。')
  }
  return { mode, url, keepCredentials }
}
