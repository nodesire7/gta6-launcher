import { invoke } from '@tauri-apps/api/core'
import { confirmAction } from './confirm'
import { setNotice } from './feedback'
import { state } from './state'
import { esc } from './ui'

interface Offer { tag: string; notes: string }
type Check = { manual: boolean; installing: boolean }
let active: Check | undefined

// Ignore a result still in flight through the old proxy. The next manual
// check must use the newly saved settings, even if the old request stalls.
export function resetUpdateCheck(): void {
  if (!active?.installing) active = undefined
}

// The upstream release menu updates the engine. This separate check only
// accepts verified Chinese launcher releases from the configured repository.
async function checkLauncher(manual: boolean): Promise<void> {
  if (active?.installing || state.updateInstalling) return
  if (manual) setNotice('正在检查中文启动器更新…')
  if (active) {
    active.manual ||= manual
    return
  }
  const check: Check = { manual, installing: false }
  active = check
  try {
    const { tag, notes } = await invoke<Offer>('gbt_check_update')
    if (active !== check) return
    if (!tag) {
      if (check.manual) setNotice('中文启动器已是最新版本')
      return
    }
    if (state.gbtBusy || state.updateInstalling || document.querySelector('dialog[open]')) {
      setNotice(`发现中文启动器 ${tag}，可在线路页检查更新。`)
      return
    }
    const body = '<p>只更新中文启动器，保留已安装的线路和配置。</p>' +
      (notes ? `<p style="white-space:pre-wrap">${esc(notes.slice(0, 2000))}</p>` : '')
    if (!await confirmAction(`中文启动器 ${tag}`, body, '更新并重启', '稍后')) {
      if (check.manual) setNotice()
      return
    }
    if (active !== check) return
    check.installing = true
    setNotice('正在下载并校验中文启动器…')
    await invoke('gbt_install_update', { tag })
  } catch (error) {
    if (active === check && (check.manual || check.installing)) setNotice(String(error), true)
  } finally {
    if (active === check) active = undefined
  }
}

export function setupSelfUpdate(): void {
  document.addEventListener('click', event => {
    if ((event.target as Element)?.closest('[data-gbt-self-update]')) void checkLauncher(true)
  })
  window.setTimeout(() => void checkLauncher(false), 6000)
}
