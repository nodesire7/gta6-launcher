import { invoke } from '@tauri-apps/api/core'
import { confirmAction } from './confirm'
import { setNotice } from './feedback'
import { state } from './state'
import { esc } from './ui'

interface Offer { tag: string; notes: string }
let checking = false

// The upstream release menu updates the engine. This separate check only
// accepts verified Chinese launcher releases from the configured repository.
async function checkLauncher(manual: boolean): Promise<void> {
  if (checking || state.updateInstalling) return
  checking = true
  if (manual) setNotice('正在检查中文启动器更新…')
  let installing = false
  try {
    const { tag, notes } = await invoke<Offer>('gbt_check_update')
    if (!tag) {
      if (manual) setNotice('中文启动器已是最新版本')
      return
    }
    if (state.gbtBusy || state.updateInstalling || document.querySelector('dialog[open]')) {
      setNotice(`发现中文启动器 ${tag}，可在线路页检查更新。`)
      return
    }
    const body = '<p>只更新中文启动器，保留已安装的线路和配置。</p>' +
      (notes ? `<p style="white-space:pre-wrap">${esc(notes.slice(0, 2000))}</p>` : '')
    if (!await confirmAction(`中文启动器 ${tag}`, body, '更新并重启', '稍后')) {
      if (manual) setNotice()
      return
    }
    installing = true
    setNotice('正在下载并校验中文启动器…')
    await invoke('gbt_install_update', { tag })
  } catch (error) {
    if (manual || installing) setNotice(String(error), true)
  } finally {
    checking = false
  }
}

export function setupSelfUpdate(): void {
  document.addEventListener('click', event => {
    if ((event.target as Element)?.closest('[data-gbt-self-update]')) void checkLauncher(true)
  })
  window.setTimeout(() => void checkLauncher(false), 6000)
}
