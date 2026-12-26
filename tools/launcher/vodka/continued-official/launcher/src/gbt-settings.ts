import { invoke } from '@tauri-apps/api/core'
import { activeTrack } from './gbt-model'
import { setNotice } from './feedback'
import { t } from './i18n'
import { formatChoiceLabel } from './render'
import { state } from './state'
import type { Definition, Values } from './types'
import { esc } from './ui'
import { views, type Page } from './views'

type TrackDefinition = Omit<Definition, 'inProfiles'>
type Snapshot = { definitions: TrackDefinition[]; values: Values }
let snapshot: Snapshot | undefined
let loadError = ''
let filter = ''

function row(def: TrackDefinition, values: Values): string {
  const value = values[def.key] ?? 'default'
  const options = new Set(['default', ...def.choices, value])
  const label = t(def.label)
  return `<label class="gbt-row" data-gbt-filter="${esc([def.key, def.label, label].join(' ').toLowerCase())}">
    <span><strong>${esc(label)}</strong>
      <span class="gbt-description">${esc(t(def.description))}</span></span>
    <select class="gbt-control" data-gbt-setting="${esc(def.key)}" aria-label="${esc(label)}">
      ${[...options].map(option => {
        const text = option === 'default'
          ? def.defaultDetail ? `默认（${formatChoiceLabel(def.defaultDetail)}）` : '默认'
          : formatChoiceLabel(option)
        return `<option value="${esc(option)}"${value === option ? ' selected' : ''}>${esc(text)}</option>`
      }).join('')}
    </select>
  </label>`
}

async function request(changes?: Values): Promise<Snapshot> {
  const track = state.boot.tracks!.track
  return invoke<Snapshot>('gbt_track_settings', { track, dataDir: state.config.paths.dataDir, changes })
}

export async function refreshTrackSettings(report = false): Promise<void> {
  const track = activeTrack(state.boot?.tracks)
  if (!state.foreignTrack || !track?.installed || state.gbtBusy || !state.config.paths.dataDir || track.id === 'victory') return
  if (snapshot && !report && state.tab !== 'Settings') return
  const revision = ++state.settingsRequest
  try {
    const next = await request()
    if (revision !== state.settingsRequest) return
    const recovered = !!loadError
    loadError = ''
    if (recovered || report || !snapshot || JSON.stringify(next.values) !== JSON.stringify(snapshot.values)) {
      snapshot = next
      views.renderPane('Settings')
    }
  } catch (error) {
    if (revision !== state.settingsRequest || loadError === String(error)) return
    loadError = String(error)
    views.renderPane('Settings')
  }
}

async function change(field: HTMLSelectElement): Promise<void> {
  const key = field.dataset.gbtSetting
  if (!key || !snapshot) return
  const prior = snapshot.values[key] ?? 'default'
  if (state.gbtBusy || state.process?.active || state.starting || state.updateInstalling) {
    field.value = prior
    return
  }
  ++state.settingsRequest
  state.gbtBusy = true
  views.updateChrome()
  try {
    snapshot = await request({ [key]: field.value })
    for (const other of document.querySelectorAll<HTMLSelectElement>('[data-gbt-setting]')) {
      other.value = snapshot.values[other.dataset.gbtSetting!] ?? 'default'
    }
    setNotice('已保存到当前线路。')
  } catch (error) {
    field.value = prior
    setNotice(error, true)
  } finally {
    state.gbtBusy = false
    views.updateChrome()
  }
}

export function trackSettingsPage(launcherOptions: () => string): Page {
  return {
    render() {
      const track = activeTrack(state.boot.tracks)!
      const hint = !track.installed ? '请先安装此线路。' : track.id === 'victory'
        ? 'VIctory Bogdy 使用自己的配置文件与启动脚本。'
        : !state.config.paths.dataDir ? '请先选择存档目录。' : loadError || (!snapshot
          ? '正在读取设置…' : snapshot.definitions.length ? '选项按线路独立保存。' : '此线路暂无可编辑设置。')
      return `<div class="gbt-settings gbt-section">
        <div class="page-head">
          <div><h1>${esc(track.name)}</h1><p role="status">${esc(hint)}</p></div>
          <div class="gbt-inline">
            ${snapshot ? `<input id="gbt-search" class="gbt-control" type="search" placeholder="搜索选项" aria-label="搜索选项"
              autocomplete="off" value="${esc(filter)}">` : ''}
            <button type="button" class="btn sm" data-tab="Tracks">线路与目录</button>
            ${track.id !== 'victory' && track.installed ? '<button class="btn sm" data-action="reload-settings">重新读取</button>' : ''}
          </div>
        </div>
        ${launcherOptions()}
        <fieldset id="gbt-options">
          ${snapshot?.definitions.map(def => row(def, snapshot!.values)).join('') ?? ''}
        </fieldset>
      </div>`
    },
    mounted() {
      const options = document.getElementById('gbt-options') as HTMLFieldSetElement
      const input = document.getElementById('gbt-search') as HTMLInputElement | null
      if (!input) return
      const apply = () => {
        filter = input.value
        const query = filter.trim().toLowerCase()
        for (const item of options.querySelectorAll<HTMLElement>('[data-gbt-filter]')) {
          item.hidden = !item.dataset.gbtFilter!.includes(query)
        }
      }
      input.oninput = apply
      apply()
      options.onchange = event => { if (event.target instanceof HTMLSelectElement) void change(event.target) }
    },
    update() {
      const options = document.getElementById('gbt-options') as HTMLFieldSetElement | null
      if (options) options.disabled = state.gbtBusy || state.starting || !!state.process?.active || !!loadError
    },
  }
}
