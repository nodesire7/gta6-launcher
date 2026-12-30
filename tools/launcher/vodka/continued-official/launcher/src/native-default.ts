// Native is the renderer a new installation starts with, on the cards it was
// tried on. Whoever already plays keeps their renderer until they say otherwise.
import { confirmAction } from './confirm'
import { nativeBlocked } from './controls'
import { t } from './i18n'
import { setLaunchOptionValue } from './pages/settings'
import { tx } from './render'
import { state } from './state'

const KEY = 'vodka.nativeAsked'
/** Without storage the answer holds until the launcher closes. */
let asked = false

/** GeForce RTX and Radeon RX 9000. Others can still choose it, except where it is blocked. */
export function nativeSuits(hw?: { arch: string; os: string; gpu?: string | null } | null, customEnv = ''): boolean {
  return ['turing', 'ampere', 'ada', 'blackwell', 'rdna4'].includes(hw?.arch ?? '') && !/gtx/i.test(hw?.gpu ?? '')
    && !nativeBlocked(hw, customEnv)
}

function wasAsked(): boolean {
  try { return localStorage.getItem(KEY) === '1' } catch { return asked }
}

/** Once the graphics card is known. */
export async function applyNativeDefault(): Promise<void> {
  const launch = state.config.launch
  // The native renderer is a Windows program that nobody has run through a Linux runner yet.
  if (state.foreignTrack || state.config.linux || state.boot.platform?.profile === false || !nativeSuits(state.hardware, launch.customEnv)) return
  state.boot.defaultLaunch.renderer = 'native'
  if (state.boot.firstRun) {
    // Saved with the rest at the end of the setup.
    launch.renderer = 'native'
    return
  }
  // Path tracing works in Legacy only.
  if (launch.renderer === 'native' || launch.pathTracing || state.firstRunPending || wasAsked()) return
  const open = document.querySelector<HTMLDialogElement>('dialog[open]')
  if (open) await new Promise(resolve => open.addEventListener('close', resolve, { once: true }))
  if (state.process?.active) return // Asked at the next start.
  const yes = await confirmAction(t('Native is the new default'), `<p>${tx('The native renderer draws straight from the game’s own data. In our 4K test it was at least as fast as Legacy, the renderer you use now, but it needs more video memory. With 8 GB or less, Legacy can be the better choice.')}</p>
    <p>${tx('The first start prepares its shaders again, which takes several minutes. You can switch back at any time under Settings → Graphics → Renderer.')}</p>`,
  t('Use Native'), t('Stay on Legacy'))
  asked = true
  try { localStorage.setItem(KEY, '1') } catch { /* Asked again next time. */ }
  if (yes) setLaunchOptionValue('renderer', 'native')
}
