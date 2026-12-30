// FasterMP, a multiplayer mod by other authors. Nothing is downloaded until
// the player agrees. The game loads it only when Play online starts it. src-tauri/src/mods/fastermp.rs checks it.
import { invoke } from '@tauri-apps/api/core'
import { confirmAction } from '../confirm'
import { flashSaved, setNotice } from '../feedback'
import { t } from '../i18n'
import { profileEditBlocked, tx } from '../render'
import { state } from '../state'
import { views } from '../views'

let changing = false

const question = () => `<p>${tx('FasterMP adds multiplayer. It is a mod by other authors and not part of Vodka Continued. The launcher downloads it from fastermp.app (48 MB) and checks that its authors signed it.')}</p>
  <p>${tx('Servers you check or join see your internet address, and can change your game while you play on them. FasterMP updates itself and sends crash reports to the servers you join. To stop those, enter reports off in its own console in the game.')}</p>`

/** Downloads it, or takes back the files a mod profile parked. */
export async function installFasterMp(): Promise<void> {
  const now = state.mods?.fasterMp
  if (!now || changing) return
  if (profileEditBlocked()) {
    setNotice(t('Stop the current operation before changing mods.'), true)
    return views.renderPane('Multiplayer', 'Mods')
  }
  if (now.enabled) return
  if (!now.installed && (!await confirmAction(t('Download FasterMP?'), question(), t('Download')) || profileEditBlocked())) {
    return views.renderPane('Multiplayer', 'Mods')
  }
  changing = true
  state.modsBusy = true
  // Shown until the folder is read again.
  state.mods!.fasterMp = { ...now, changing: true }
  views.renderPane('Multiplayer', 'Mods')
  try {
    await invoke('install_faster_mp', { config: state.config })
    flashSaved(t('Saved'))
  } catch (error) {
    setNotice(error, true)
  } finally {
    changing = false
    state.modsBusy = false
    if (state.mods) state.mods.fasterMp = now
    state.runtimeAuto?.settled()
    await views.refreshMods()
  }
}
