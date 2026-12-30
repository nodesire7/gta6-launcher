import { bridge, button, workspace } from './gbt-bridge'
import type { NativeRoute, NativeVariant, TrackState } from './gbt-model'
import { confirmAction } from './confirm'
import { setNotice } from './feedback'
import { state } from './state'
import { esc } from './ui'
import { views } from './views'

let route = ''
let edition = ''

export function groups(data: TrackState): string {
  const items = data.nativeRoutes ?? []
  if (!items.length) return ''
  return `<div class="gbt-groups" role="group" aria-label="线路类型">
      <button class="btn sm" data-gbt="routes-shared" aria-pressed="${!route}">常规线路 · ${data.tracks.length}</button>
      <button class="btn sm" data-gbt="routes-native" aria-pressed="${!!route}">独立线路 · ${items.length}</button>
    </div>`
}

function selected(items: NativeRoute[]) {
  const item = items.find(r => r.id === route) ?? items[0]
  const variant = item.variants?.find(v => v.id === edition) ?? item.variants?.[0]
  return { item, variant, details: variant ?? item }
}

function meta(label: string, value?: string): string {
  return value ? `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>` : ''
}

function choices(variants: NativeVariant[], chosen: string): string {
  return `<div class="gbt-inline gbt-editions" role="group" aria-label="发行版本">${variants.map(v =>
    `<button class="btn sm" data-gbt="routes-edition" data-key="${esc(v.id)}" aria-pressed="${v.id === chosen}">${esc(v.label)}</button>`
  ).join('')}</div>`
}

export function nativePage(data: TrackState): string {
  const items = data.nativeRoutes ?? []
  if (!items.length || !route) return ''
  const { item, variant, details: d } = selected(items)
  const activeName = data.tracks.find(t => t.id === data.track)?.name ?? ''
  const version = d.installed ? d.version || '版本待校验' : d.latest || ''
  const buttons = [
    d.canInstall ? button('native-install', '独立安装', '', true) : '',
    d.canOpen ? button('native-open', item.id === 'darner' ? '启动 Darner' : '打开启动器', '', true) : '',
    d.canOpenData ? button('native-data', '数据目录') : '',
    d.installed || d.canFolder ? button('native-folder', '安装目录') : '',
    d.installed ? button('native-verify', '校验文件') : '',
    d.latest ? button('native-check', '检查新版') : '',
    d.source || item.source ? button('native-source', '发行页 ↗') : '',
  ].join('')
  return `<div class="gbt-section">
    <div class="page-head">
      <div><h1>独立线路</h1><p>在此安装和启动独立项目。底栏「开始游戏」仍启动 ${esc(activeName)}。</p></div>
      <div class="gbt-inline">${button('native-rescan', '重新扫描')}${button('network', '线路统一代理', '', true)}</div>
    </div>
    ${groups(data)}
    <div class="gbt-native-layout">
      <div class="gbt-native-list" role="group" aria-label="独立项目">
      ${items.map(r => {
        const versionInfo = r.id === item.id ? d : r
        return `<button class="gbt-native-entry" data-gbt="routes-project" data-key="${esc(r.id)}" aria-pressed="${r.id === item.id}">
          <strong>${esc(r.name)}</strong><span>${versionInfo.installed ? '已安装' : '未安装'}${versionInfo.version || versionInfo.latest ? ' · ' + esc(versionInfo.version || versionInfo.latest) : ''}</span></button>`
      }).join('')}
      </div>
      <section class="gbt-native-panel" aria-label="${esc(item.name)}">
        <div class="gbt-native-heading"><h2>${esc(item.name)}</h2><span>${esc(version)}</span><div class="gbt-inline">${buttons}</div></div>
        ${item.variants && variant ? choices(item.variants, variant.id) : ''}
        <p>${esc(d.description || item.description || '')}</p>
        <dl class="gbt-native-info">
          ${meta('磁盘空间', d.space)}${meta('数据', d.data)}${meta('模组', d.mods)}
          ${meta('安装位置', d.root || item.root)}
        </dl>
      </section>
    </div>
  </div>`
}

export function switchGroup(action: string, key: string, data: TrackState): void {
  const items = data.nativeRoutes ?? []
  if (action === 'routes-shared') route = ''
  if (!items.length) return
  if (action === 'routes-native') route = route || items[0].id
  if (action === 'routes-project' && items.some(r => r.id === key)) {
    route = key
    edition = ''
  }
  if (action === 'routes-edition') edition = key
  views.renderPane('Tracks')
}

export async function nativeOperation(action: string, data: TrackState): Promise<void> {
  if (!route || !data.nativeRoutes?.length) return
  const { item, variant, details: d } = selected(data.nativeRoutes)
  let message = ''
  if (action === 'native-install') {
    const title = [item.name, variant?.label, d.latest].filter(Boolean).join(' · ')
    if (!d.canInstall || !await confirmAction('独立安装 ' + title,
      `<p>${esc(d.description || '')}</p><p>${esc(d.space || '')}</p>
       <p>安装位置</p><p class="gbt-detail">${esc(d.root || item.root || '')}</p>
       <p>下载完成后会校验文件。不会自动启动或转换游戏数据。</p>`, '下载安装')) return
    setNotice('正在下载并校验 ' + item.name + '…')
  }
  if (action === 'native-open') {
    if (!d.canOpen) return
    if (item.id === 'darner' && !await confirmAction('启动 Darner',
        `<p>${esc(d.description || '')}</p><p>使用当前游戏目录，首次启动请在独立窗口完成准备。</p>`, '启动')) return
  }
  if (action === 'native-check') setNotice('正在核对 ' + item.name + ' 的上游发行包…')
  if (action !== 'native-rescan') message = await workspace<string>(item.id, action, variant?.id ?? '')
  if (action === 'native-install' || action === 'native-rescan') {
    const fresh = await bridge<TrackState>('state')
    state.boot.tracks!.nativeRoutes = fresh.nativeRoutes
    views.renderPane('Tracks')
  }
  setNotice(message || undefined)
}
