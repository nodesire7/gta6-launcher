import { bridge, button, choose, workspace } from './gbt-bridge'
import { activeTrack, type LauncherTrack } from './gbt-model'
import { state } from './state'
import { esc } from './ui'
import { views, type Page } from './views'

const groups = [
  {
    name: '游戏修改器',
    tools: [
      ['menyoo', 'Menyoo DX12 修改器', '管理 Menyoo、车库插件和独立版 WorldSmith。'],
      ['trainer', 'WorldSmith 修改器', '安装或更新到所有已安装的兼容线路。'],
      ['kerosene', 'Kerosene 剧情修改器', '需要 ViceHook。按 F4 打开，VIctory 使用 F7。'],
      ['gta6master', 'GTA6Master-Vodka 剧情修改器', '仅支持 VODKA 原版和 VODKA RDNA，按 Insert 或 Home 打开。'],
    ],
  },
  {
    name: '配套工具',
    tools: [
      ['coop', 'Menyoo 联机组件', '可选择仅修改器、仅联机或同时安装两者。'],
      ['trainer-hotfix', 'WorldSmith 数据修复', '修复车辆与模型列表，可随时撤销。'],
    ],
  },
  {
    name: '脚本加载器与其他扩展',
    tools: [
      ['vise', 'VISE', '自带修改器菜单，可加载 Luau 或 ASI 脚本插件。'],
      ['vicehook', 'ViceHook', '支持 ASI 和 Lua，按 F4 打开自带的 ViceMenu 修改器。'],
      ['modmee', 'Modmee 角色外观编辑器', '需要 VISE，按 F5 打开。'],
      ['leonida', 'Leonida Map Tracker', '在地图中显示已收集与待收集的物品。需要 VISE。'],
      ['nativequit', 'NativeQuit', '在暂停菜单中增加退出与存档确认窗口。需要 VISE。'],
      ['x3gps', 'x3GPS', '调整小地图缩放、道路箭头与导航路线，按 Home 打开。'],
    ],
  },
]

type NativeResult = { message: string; mode?: string; actions?: string[] }
type TrainerInfo = { message: string; enabled: boolean; installed: boolean; canToggle: boolean }
type CoopInfo = { external: boolean; enabled: boolean; mode: string | null; tag: string }
let statuses: Record<string, string> | undefined

export async function refreshExtensions(track: LauncherTrack): Promise<void> {
  statuses = await bridge('trainer-status', track.id)
  views.renderPane('Extensions')
}

export const extensionsPage: Page = {
  render() {
    const track = activeTrack(state.boot.tracks)
    if (!track) return ''
    return `<div class="page-main gbt-section"${statuses ? '' : ' id="gbt-unchecked"'}>
      <div class="page-head">
        <div><h1>${esc(track.name)}</h1><p>切换线路可查看对应的修改器与扩展。安装前请退出游戏。</p></div>
        <div class="gbt-inline">
          <button class="btn sm" data-tab="Tracks">选择线路</button>
          ${track.installed ? button('trainer-status', '刷新状态') : ''}
        </div>
      </div>
      ${groups.map(({ name, tools }) => `<section class="gbt-tool-group">
        <h2>${name}</h2>
        ${tools.map(([id, title, detail]) => {
          const available = track.installed && statuses && Object.hasOwn(statuses, id)
          return `<article class="gbt-row" data-tool="${id}">
            <div><h3>${title}</h3><p>${detail}</p></div>
            <div class="gbt-inline">
              <span>${esc(!track.installed ? '请先安装线路' : statuses?.[id] ?? (statuses ? '当前线路不支持' : '等待检查'))}</span>
              <button class="btn sm" data-gbt="tool" data-tool-id="${id}" aria-label="管理 ${title}"
                ${available ? '' : 'disabled'}>管理</button>
            </div>
          </article>`
        }).join('')}
      </section>`).join('')}
    </div>`
  },
}

export async function manageExtension(track: LauncherTrack, id: string): Promise<string | undefined> {
  const title = groups.flatMap(group => group.tools).find(([key]) => id === key)?.[1]
  if (!title || !track.installed) return
  const request = <T>(op: string, value = '', key = '') => workspace<T>(track.id, op, value, key)
  if (id === 'menyoo') {
    const data = await request<NativeResult>('menyoo')
    const labels: Record<string, string> = {
      install: '安装或更新', off: '停用', on: '启用', 'park-world': '暂停独立 WorldSmith',
      'restore-world': '恢复独立 WorldSmith', 'garage-sync': '同步车库插件',
    }
    const action = await choose(title, data.message,
      [...(data.actions || []), 'garage-sync'].filter(key => Object.hasOwn(labels, key)).map(key => [key, labels[key]]))
    if (action) return (await request<NativeResult>('menyoo-change', action)).message
  } else if (id === 'coop') {
    const data = await request<CoopInfo>('coop')
    const modes: [string, string][] = [['both', '修改器和联机'], ['online', '仅联机'], ['trainer', '仅修改器']]
    const current = modes.find(([mode]) => mode === data.mode)?.[1]
    const action = await choose(title, data.external
      ? '请用原安装器 Install-Menyoo.cmd 选择 Online 或 Both 模式。'
      : `当前为${data.enabled ? '已启用' : '未启用'} ${current || ''} ${data.tag || ''}\n选择模式后将安装并启用最新正式版。`,
      data.external ? [] : modes)
    if (action) {
      await request('coop-apply', action)
      return '已启用 Menyoo。'
    }
  } else if (id === 'trainer') {
    const version = await request<string>('trainer-info')
    if (await choose(title, `${version || '未安装'}\n将部署到已安装的兼容线路。`, [['install', '安装或更新']])) {
      return request('trainer-install')
    }
  } else if (id === 'trainer-hotfix') {
    const data = await request<NativeResult>('hotfix')
    const apply = data.mode === 'hotfix'
    const action = await choose(title, data.message, apply || data.mode === 'hotfix-undo'
      ? [[apply ? 'hotfix-install' : 'hotfix-remove', apply ? '安装修复' : '撤销修复']] : [])
    if (action) return (await request<NativeResult>(action)).message
  } else {
    const data = await request<TrainerInfo>('extra-trainer-info', id)
    const actions: [string, string][] = [['install', data.installed ? '更新' : '安装']]
    if (data.canToggle) actions.push(data.enabled ? ['off', '停用'] : ['on', '启用'])
    const action = await choose(title, data.message, actions)
    if (action === 'install') return request('extra-trainer-install', id)
    if (action === 'on' || action === 'off') return request('extra-trainer-toggle', id, action)
  }
}
