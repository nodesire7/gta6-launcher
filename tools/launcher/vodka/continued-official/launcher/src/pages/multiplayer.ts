// Multiplayer with FasterMP: the player's name and the server, chosen before
// the game starts. The mod's own window (F8) has the rest.
import { invoke } from '@tauri-apps/api/core'
import { icons } from '../controls'
import { flashSaved, setNotice } from '../feedback'
import { t } from '../i18n'
import { saveConfig } from '../persistence'
import { el, isBusyProcess, profileEditBlocked, tx } from '../render'
import { state } from '../state'
import { esc } from '../ui'
import { type Page, views } from '../views'
import { installFasterMp } from './fastermp'
import './multiplayer.css'

export type Server = {
  name: string; description: string; tags: string[]; players: number; maxPlayers: number
  join: string; fingerprint: string; mode: 'free' | 'story' | 'any'
}

/** One server can be listed once for each mode. */
const idOf = (server: Server) => `${server.mode} ${server.join}`

/** More rows than anyone reads. The search finds the others. */
const MOST_ROWS = 60

let servers: Server[] | undefined
let loading = false
let failed = false
let query = ''
/** The chosen entry's id, or '' to choose in the game. */
let chosen = ''
let name = ''
let nameRead = false
/** Taken by the next start of the game. */
let joining: Server | undefined

/** As `name_fits` in fastermp.rs. */
export function nameFits(value: string): boolean {
  return /^[A-Za-z0-9](?:[A-Za-z0-9_-]| (?! )){1,14}[A-Za-z0-9]$/.test(value) && !/^(player|unnamed)$/i.test(value)
}

export function foundServers(list: Server[], text: string): Server[] {
  const words = text.toLocaleLowerCase().split(/\s+/).filter(Boolean)
  return list.filter(server => {
    const all = [server.name, server.description, ...server.tags].join(' ').toLocaleLowerCase()
    return words.every(word => all.includes(word))
  })
}

function serverRow(server: Server | undefined): string {
  const id = server ? idOf(server) : ''
  const tags = server?.tags.filter(tag => !tag.startsWith('build-')) ?? []
  return `<label class="mp-server"${server ? ` title="${esc(server.description)}"` : ''}>
    <input type="radio" name="mp-server" value="${esc(id)}"${id === chosen ? ' checked' : ''}>
    <span class="mp-server-name"><bdi>${server ? esc(server.name) : tx('Choose in the game with F8')}</bdi>
      ${tags.length ? `<small><bdi>${esc(tags.join(' · '))}</bdi></small>` : ''}</span>
    ${server ? `<span class="mp-players" title="${tx('Players')}">${server.players}/${server.maxPlayers}</span>` : ''}
  </label>`
}

function rows(): string {
  if (loading) return `<p class="mp-note" role="status">${tx('Loading servers…')}</p>`
  if (failed) return `<p class="mp-note" role="alert">${tx('The server list could not be loaded.')}</p>`
  const found = foundServers(servers ?? [], query)
  // The chosen one stays in sight while the player searches.
  const own = servers?.find(server => idOf(server) === chosen)
  const shown = [...(own ? [own] : []), ...found.filter(server => server !== own).slice(0, MOST_ROWS)]
  return serverRow(undefined) + shown.map(serverRow).join('') + (found.length ? '' : `<p class="mp-note">${tx('No server matches.')}</p>`)
}

function modsOff(): boolean {
  return state.config.launch.disableNativeMods || !!state.mods?.noMods
}

function playBlocked(): boolean {
  return !state.mods?.fasterMp?.installed || modsOff() || !nameFits(name) || isBusyProcess() || !state.ready
}

function render(): string {
  const mod = state.mods?.fasterMp
  const intro = `<p>${tx('Play online with FasterMP, a mod by other authors. Servers are run by players, so join only those you trust.')}</p>`
  if (!state.mods) return intro
  if (!mod) return `${intro}<p class="mp-note">${tx('FasterMP is available on Windows only.')}</p>`
  if (!mod.installed) {
    return `<div class="mp-page">${intro}
      <section class="card mp-install">
        <button type="button" class="btn primary" id="mp-install" ${mod.changing || profileEditBlocked() ? 'disabled' : ''}>${icons.download}${tx(mod.changing ? 'Downloading…' : 'Install FasterMP')}</button>
        <p class="setting-desc">${tx('Optional download from fastermp.app (48 MB).')}</p>
      </section></div>`
  }
  const bad = !!name && !nameFits(name)
  return `<div class="mp-page">${intro}
    ${modsOff() ? `<section class="card">
      <p>${tx('Mods are off')}</p>
      ${state.mods.noMods ? '' : `<button type="button" class="btn sm" id="mp-mods-on">${tx('Turn on mods')}</button>`}
    </section>` : ''}
    <section class="card">
      <h2 class="card-title"><label for="mp-name">${tx('Your name')}</label></h2>
      <input class="input" id="mp-name" maxlength="16" autocomplete="off" spellcheck="false" dir="ltr" value="${esc(name)}" aria-describedby="mp-name-help" aria-invalid="${bad}">
      <p class="setting-desc" id="mp-name-help">${tx('Other players see it. 3 to 16 English letters or digits; spaces, _ and - are allowed inside.')}</p>
    </section>
    <section class="card">
      <div class="card-head"><h2 class="card-title">${tx('Server')}</h2>
        <button type="button" class="btn sm" id="mp-refresh" ${loading ? 'disabled' : ''}>${icons.refresh}${tx('Refresh')}</button></div>
      <input class="input" type="search" id="mp-search" value="${esc(query)}" placeholder="${tx('Search servers')}" aria-label="${tx('Search servers')}">
      <div class="mp-servers" id="mp-servers" role="radiogroup" aria-label="${tx('Server')}">${rows()}</div>
    </section>
    <section class="card mp-start">
      <button type="button" class="btn primary" id="mp-play" data-action="play-online" ${playBlocked() ? 'disabled' : ''}>${icons.play}${tx('Play online')}</button>
      <p class="setting-desc">${tx('The game joins the server once the world has loaded. The server may ask you to accept a download first. FasterMP loads only when you start the game here.')}</p>
    </section>
  </div>`
}

function drawRows(): void {
  const list = el('mp-servers')
  if (list) list.innerHTML = rows()
}

async function refreshServers(): Promise<void> {
  if (loading) return
  loading = true
  failed = false
  views.renderPane('Multiplayer')
  try {
    servers = await invoke<Server[]>('multiplayer_servers')
    if (!servers.some(server => idOf(server) === chosen)) chosen = ''
  } catch {
    failed = true
  } finally {
    loading = false
    views.renderPane('Multiplayer')
  }
}

/** When the page is opened. Nothing asks the server list before the mod is there. */
export async function openMultiplayer(): Promise<void> {
  await views.refreshMods()
  if (!nameRead) {
    name = await invoke<string | null>('multiplayer_name').catch(() => null) ?? ''
    nameRead = true
    views.renderPane('Multiplayer')
  }
  if (state.mods?.fasterMp?.installed && !servers && !failed) await refreshServers()
}

/** The server for the start by Play online that begins now. One without a server takes an earlier choice back. */
export async function handOverServer(): Promise<void> {
  const server = joining
  joining = undefined
  if (server) await invoke('join_at_start', { server: { join: server.join, fingerprint: server.fingerprint, mode: server.mode } })
  // Not worth a refused start: the mod drops an old choice by itself after 15 minutes.
  else await invoke('join_at_start', { server: null }).catch(() => undefined)
}

export async function playOnline(play: () => Promise<void>): Promise<void> {
  if (playBlocked()) return
  if (!state.mods?.fasterMp?.enabled) {
    await installFasterMp()
    if (!state.mods?.fasterMp?.enabled) return
  }
  try {
    await invoke('set_multiplayer_name', { name })
  } catch (error) {
    return setNotice(error, true)
  }
  joining = servers?.find(server => idOf(server) === chosen)
  try { await play() } finally { joining = undefined }
}

function wire(): void {
  const on = <T extends HTMLElement>(id: string, event: 'onclick' | 'oninput' | 'onchange', run: (node: T) => void) => {
    const node = el<T>(id)
    if (node) node[event] = () => run(node)
  }
  on('mp-install', 'onclick', () => { void installFasterMp().then(openMultiplayer) })
  on('mp-refresh', 'onclick', () => { void refreshServers() })
  on<HTMLInputElement>('mp-search', 'oninput', node => { query = node.value; drawRows() })
  on<HTMLInputElement>('mp-name', 'oninput', node => {
    name = node.value.trim()
    node.setAttribute('aria-invalid', String(!!name && !nameFits(name)))
    el<HTMLButtonElement>('mp-play')!.disabled = playBlocked()
  })
  on<HTMLInputElement>('mp-name', 'onchange', () => {
    if (nameFits(name)) void invoke('set_multiplayer_name', { name }).then(() => flashSaved(t('Saved')), error => setNotice(error, true))
  })
  on('mp-servers', 'onchange', node => { chosen = node.querySelector<HTMLInputElement>('input:checked')?.value ?? '' })
  on('mp-mods-on', 'onclick', () => {
    state.config.launch.disableNativeMods = false
    void saveConfig(t('Native mods')).then(() => views.refreshMods(), error => setNotice(error, true))
  })
}

export const multiplayerPage: Page = { render, restoreFocus: true, mounted: wire }
