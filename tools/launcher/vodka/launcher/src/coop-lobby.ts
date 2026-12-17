import { icons } from './controls'
import './coop-lobby.css'

type Member = { name: string; isHost: boolean }
type InviteScope = 'local' | 'publicCandidate' | 'none'
type Room = {
  id: string
  name: string
  host: string
  count: number
  capacity: number
  members: Member[]
  latencyMs: number | null
  version: string
}
type JoinedRoom = Room & {
  isHost: boolean
  gameReady: boolean
  invite: string | null
  hostAddress: string | null
  gameAddress?: string | null
  networkNotice?: string
  inviteScope?: InviteScope
}
export type LobbyState = {
  enabled: boolean
  lanListening?: boolean
  notice?: string
  knownCount?: number
  port?: number
  rooms: Room[]
  room: JoinedRoom | null
}
type LobbyRequest = <T = LobbyState>(action: string, args: Record<string, unknown>) => Promise<T>
type Directory = 'lan' | 'steam-rooms' | 'steam-friends'
type SteamRoom = {
  id: string; name: string; host: string; hostId: string; count: number; capacity: number; version: string
}
type SteamState = {
  available: boolean; refreshing: boolean; lastError?: string
  rooms: SteamRoom[]
  friends: { id: string; name: string; status: string; online: boolean; roomId?: string; joinable: boolean }[]
  room: (SteamRoom & {
    isHost: boolean; members: (Member & { isSelf: boolean; latencyMs?: number | null; isDirect?: boolean; gameConnected?: boolean })[]
    gameReady?: boolean; transportStatus?: string; latencyMs?: number | null
    gameConnected?: boolean
  }) | null
}

function node<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') {
  const el = document.createElement(tag)
  el.className = cls
  el.textContent = text
  return el
}

function latency(room: Room) {
  return room.latencyMs == null ? '延迟待测' : `${room.latencyMs} ms`
}

function readNickname() {
  try { return localStorage.getItem('gbt-lobby-nickname') || '' }
  catch { return '' }
}

// Keep the forms mounted while room and latency updates arrive, including during IME composition.
export class LobbyView {
  private readonly root = node('div', 'coop-lobby')
  private timer?: number
  private revision = 0
  private reading = false
  private busy = false
  private pendingEnabled?: boolean
  private state?: LobbyState
  private listed = new Map<string, HTMLElement>()
  private inspectTimer?: number
  private inspectRevision = 0
  private inspectedInvite = ''
  private dialogMode: 'host' | 'join' = 'host'
  private directory: Directory = 'steam-rooms'
  private lanOpenRequested = false
  private steam?: SteamState
  private steamPending = false
  private steamReadError = ''
  private steamRevision = 0
  private steamListSignature = ''
  private lastSteamQuery = 0

  constructor(private readonly request: LobbyRequest) {
    this.root.innerHTML = `
      <section class="coop-bar">
        <div class="coop-switch-group"><label class="switch"><input id="coop-enabled" type="checkbox" role="switch" aria-label="启用联机模式" disabled><span class="switch-track"></span></label>
          <span id="coop-switch-state" class="setting-desc">正在读取状态…</span></div>
        <button type="button" id="coop-lan-component" class="btn sm" data-action="gbt-tool-coop" hidden>管理 Menyoo 组件</button>
      </section>
      <div id="coop-feedback" class="coop-feedback" role="status" hidden></div>
      <button type="button" id="coop-retry" class="btn sm" hidden>重新读取状态</button>
      <p id="coop-notice" class="setting-desc coop-note" role="status" hidden></p>
      <div id="coop-directories" class="coop-directories" role="group" aria-label="选择房间或好友列表">
        <button type="button" class="btn sm" data-directory="steam-rooms" aria-pressed="true">Steam 公开房间</button>
        <button type="button" class="btn sm" data-directory="steam-friends" aria-pressed="false">Steam 好友</button>
        <button type="button" class="btn sm" data-directory="lan" aria-pressed="false">Menyoo 局域网</button>
      </div>
      <p id="coop-other-room" class="setting-desc coop-note" hidden></p>
      <section id="coop-live" class="coop-live" hidden>
        <section id="coop-current" class="coop-current" aria-label="当前房间" hidden>
          <div class="coop-row"><div class="coop-info"><p class="section-label">当前房间</p>
            <h2 class="card-title" id="coop-current-name" translate="no"></h2>
            <p class="setting-desc" id="coop-current-meta"></p>
          </div><button type="button" class="btn sm" id="coop-leave">离开房间</button></div>
          <ul id="coop-members" class="coop-members" aria-label="房间成员" translate="no"></ul>
          <div id="coop-game-status" class="coop-game-status" role="status"><span class="dot hollow" aria-hidden="true"></span><span></span></div>
          <p id="coop-game-hint" class="setting-desc"></p>
          <div id="coop-game" hidden><label class="coop-label" for="coop-game-value">游戏直连地址</label>
            <div class="coop-inline"><input id="coop-game-value" class="gbt-field" type="text" readonly spellcheck="false">
            <button type="button" id="coop-copy-game" class="btn sm">${icons.copy}复制地址</button></div></div>
          <div id="coop-share" hidden><label id="coop-share-label" class="coop-label" for="coop-share-value">分享房间邀请</label>
            <div id="coop-share-actions" class="coop-inline"><input id="coop-share-value" class="gbt-field" type="text" readonly spellcheck="false">
            <button type="button" id="coop-copy" class="btn sm">${icons.copy}复制邀请</button></div>
            <p id="coop-share-help" class="setting-desc"></p></div>
          <p id="coop-network-notice" class="setting-desc" role="status" hidden></p>
          <details id="coop-connect" hidden><summary>大厅直连地址</summary>
            <div class="coop-inline"><input id="coop-connect-value" class="gbt-field" readonly spellcheck="false" aria-label="大厅直连地址">
            <button type="button" id="coop-copy-connect" class="btn sm">${icons.copy}复制地址</button></div></details>
        </section>
        <section id="coop-entry" class="coop-toolbar" aria-label="房间操作">
          <label class="coop-nick" for="coop-nickname">我的昵称
            <input id="coop-nickname" class="gbt-field" required maxlength="24" placeholder="输入昵称" autocomplete="nickname"></label>
          <div class="coop-actions">
            <button type="button" id="coop-open-join" class="btn sm">通过邀请加入</button>
            <button type="button" id="coop-open-host" class="btn sm primary">创建房间</button>
          </div>
        </section>
        <section class="coop-browser" aria-labelledby="coop-public-title">
          <div class="coop-row"><h2 id="coop-public-title" class="card-title">公开房间</h2>
            <button type="button" id="coop-refresh" class="btn sm">${icons.refresh}刷新列表</button></div>
          <div id="coop-rooms"></div>
          <p id="coop-empty" class="setting-desc coop-empty">暂未发现公开房间。可粘贴好友分享的邀请。</p>
        </section>
      </section>
      <section id="coop-steam" class="coop-live" aria-label="GBT 联机">
        <section id="coop-steam-current" class="coop-current" aria-label="当前 Steam 房间" hidden>
          <div class="coop-row"><div class="coop-info"><p class="section-label">当前 GBT 房间 · 公开测试</p>
            <h2 class="card-title" id="coop-steam-current-name" translate="no"></h2>
            <p class="setting-desc" id="coop-steam-current-meta"></p></div>
            <button type="button" class="btn sm" id="coop-steam-leave">离开房间</button></div>
          <ul id="coop-steam-members" class="coop-members" aria-label="Steam 房间成员" translate="no"></ul>
          <div id="coop-steam-game-status" class="coop-game-status" role="status"><span class="dot hollow" aria-hidden="true"></span><span></span></div>
          <p id="coop-steam-transport" class="coop-game-status" role="status"></p>
          <p id="coop-steam-game-hint" class="setting-desc"></p>
          <details class="coop-address"><summary>同车与战斗测试说明</summary>
            <p class="setting-desc">驾驶员上车后，队友可用游戏的上车键坐入空位。玩家可以互相射击。房主瞄准普通 NPC 后，队友可共同攻击，同一时间最多同步 8 名。</p>
            <p class="setting-desc">当前测试版中，各玩家的原版剧情目标、检查点、失败和重试仍由各自游戏管理。</p>
          </details>
        </section>
        <section class="coop-browser" aria-labelledby="coop-steam-title">
          <div class="coop-row"><div class="coop-info"><h2 id="coop-steam-title" class="card-title">Steam 公开房间</h2>
            <p class="setting-desc" id="coop-steam-description"></p></div>
            <div class="coop-actions">
              <button type="button" id="coop-steam-refresh" class="btn sm">${icons.refresh}刷新</button>
              <button type="button" id="coop-steam-host" class="btn sm primary">创建房间</button>
            </div></div>
          <p id="coop-steam-error" class="coop-feedback error" role="status" hidden></p>
          <div id="coop-steam-list"></div>
          <p id="coop-steam-empty" class="setting-desc coop-empty" role="status"></p>
        </section>
      </section>
      <dialog id="coop-dialog" class="gbt-sheet coop-dialog" aria-labelledby="coop-dialog-title">
        <header class="coop-dialog-head"><h2 id="coop-dialog-title" class="card-title"></h2>
          <button id="coop-close" type="button" class="btn sm icon-only" aria-label="关闭">${icons.close}</button></header>
        <div class="coop-dialog-body">
          <label id="coop-dialog-nick-label" class="coop-label" for="coop-dialog-nick">我的昵称<input id="coop-dialog-nick" class="gbt-field" required maxlength="24" placeholder="输入昵称" autocomplete="nickname"></label>
          <form id="coop-join-form">
            <label class="coop-label" for="coop-invite">好友的房间邀请</label>
            <input id="coop-invite" class="gbt-field" required maxlength="2048" aria-describedby="coop-invite-hint" placeholder="粘贴房主分享的完整邀请" autocomplete="off" spellcheck="false">
            <p id="coop-invite-hint" class="setting-desc" role="status"></p>
          </form>
            <form id="coop-host-form" class="coop-host">
              <div class="coop-host-fields">
                <label class="coop-label">房间名称<input id="coop-name" class="gbt-field" required maxlength="48" placeholder="给房间起个名字"></label>
                <label class="coop-label">人数上限<input id="coop-capacity" class="gbt-field" type="number" min="2" max="16" value="8" required></label>
              </div>
              <label class="coop-check"><input id="coop-public" type="checkbox" checked><span id="coop-public-label">向其他已连接的玩家公开此房间</span></label>
              <p id="coop-steam-visibility" class="setting-desc" hidden>取消勾选后，仅 Steam 好友可见。</p>
              <details class="coop-address"><summary>直连地址与端口</summary>
                <label class="coop-check"><input id="coop-map-ports" type="checkbox">向路由器申请临时端口（UPnP）</label>
                <label class="coop-label" for="coop-address">好友能访问的公网或虚拟局域网 IP</label>
                <input id="coop-address" class="gbt-field" placeholder="留空使用自动识别的局域网地址" autocomplete="off" spellcheck="false">
                <p class="setting-desc"><span id="coop-port"></span>公网直连可用已映射的 IPv4 或可达的全球 IPv6。使用已有虚拟局域网时，双方先加入同一网络。IPv6 带端口时使用 [地址]:端口。</p>
                <div id="coop-manual-port" hidden><label class="coop-label" for="coop-manual-game-port">映射后的游戏 UDP 端口</label>
                  <input id="coop-manual-game-port" class="gbt-field" type="number" min="1" max="65535" step="1" placeholder="留空使用 Menyoo 的游戏端口"></div>
              </details>
            </form>
          <p id="coop-dialog-feedback" class="coop-feedback" role="status" hidden></p>
        </div>
        <footer class="coop-dialog-foot"><button type="button" class="btn sm" id="coop-cancel">取消</button>
          <button type="submit" id="coop-submit" class="btn sm primary"></button></footer>
      </dialog>`

    this.input('nickname').value = readNickname()
    for (const button of this.get('directories').querySelectorAll<HTMLButtonElement>('[data-directory]')) {
      button.onclick = () => this.selectDirectory(button.dataset.directory as Directory)
    }
    this.get('steam-refresh').onclick = () => void this.readSteam(true)
    this.get('steam-host').onclick = () => this.openDialog('host')
    this.get('steam-leave').onclick = () => void this.actSteam('steam-leave', {}, '正在离开 Steam 房间…')
    this.get('open-host').onclick = () => this.openDialog('host')
    this.get('open-join').onclick = () => this.openDialog('join')
    const dialog = this.get<HTMLDialogElement>('dialog')
    this.get('close').onclick = this.get('cancel').onclick = () => { if (!this.busy) dialog.close() }
    dialog.oncancel = event => { if (this.busy) event.preventDefault() }
    dialog.onclose = () => {
      this.get('dialog-feedback').hidden = true
      this.inspectRevision++
      window.clearTimeout(this.inspectTimer)
    }
    this.input('dialog-nick').addEventListener('input', () => {
      this.input('nickname').value = this.input('dialog-nick').value
    })
    this.input('enabled').onchange = () => {
      const enabled = this.input('enabled').checked
      const args = enabled ? { directory: this.directory === 'lan' ? 'lan' : 'steam' } : {}
      void this.act(enabled ? 'enable' : 'disable', args, enabled ? '正在开启联机…' : '正在关闭联机…')
    }
    this.get('retry').onclick = this.get('refresh').onclick = () => void this.refresh(true)
    this.get('leave').onclick = () => void this.act('leave', {}, '正在离开房间…')
    this.input('map-ports').onchange = this.input('address').oninput = () => this.updateManualAddress()
    this.input('invite').addEventListener('input', () => this.inspectInvite())
    this.get('copy').onclick = () => void this.copy('share-value', '房间邀请')
    this.get('copy-game').onclick = () => void this.copy('game-value', '游戏直连地址')
    this.get('copy-connect').onclick = () => void this.copy('connect-value', '大厅直连地址')
    this.get<HTMLFormElement>('host-form').onsubmit = e => {
      e.preventDefault()
      const name = this.input('name').value.trim()
      if (!this.textRequired('name', name)) return
      if (this.directory !== 'lan') {
        void this.actSteam('steam-host', {
          name, capacity: this.input('capacity').valueAsNumber, public: this.input('public').checked,
        }, '正在创建 GBT 联机房间…')
        return
      }
      const nickname = this.nickname()
      if (!nickname) return
      const externalGame = this.input('manual-game-port')
      void this.act('host', {
        nickname, name, capacity: this.input('capacity').valueAsNumber,
        public: this.input('public').checked,
        mapPorts: this.input('map-ports').checked,
        advertiseAddress: this.input('map-ports').checked ? '' : this.input('address').value.trim(),
        ...(!externalGame.disabled && externalGame.value ? {manualGamePort: externalGame.valueAsNumber} : {}),
      }, '正在检查 Menyoo 版本并创建房间…')
    }
    this.get<HTMLFormElement>('join-form').onsubmit = e => {
      e.preventDefault()
      const invite = this.input('invite').value.trim()
      if (this.textRequired('invite', invite) && this.inspectedInvite === invite) this.join({ invite })
    }
  }

  private get<T extends HTMLElement = HTMLElement>(id: string) {
    return this.root.querySelector<T>('#coop-' + id)!
  }

  private input(id: string) { return this.get<HTMLInputElement>(id) }

  private updateManualAddress() {
    const automatic = this.input('map-ports').checked
    this.input('address').disabled = automatic
    const manual = !automatic && !!this.input('address').value.trim()
    this.get('manual-port').hidden = !manual
    this.input('manual-game-port').disabled = !manual
  }

  private updateSubmit() {
    this.get<HTMLButtonElement>('submit').disabled = this.busy || (this.directory === 'lan' && this.state?.lanListening === false)
      || (this.dialogMode === 'join' && !this.inspectedInvite)
  }

  private inspectInvite() {
    window.clearTimeout(this.inspectTimer)
    const revision = ++this.inspectRevision
    const value = this.input('invite').value.trim()
    this.inspectedInvite = ''
    this.updateSubmit()
    const hint = this.get('invite-hint')
    this.get('dialog-feedback').hidden = true
    hint.textContent = value ? '正在识别邀请中的地址…' : ''
    if (!value) return
    this.inspectTimer = window.setTimeout(async () => {
      try {
        const result = await this.request<{ inviteScope: InviteScope }>('inspect-invite', { invite: value })
        if (revision !== this.inspectRevision) return
        if (result.inviteScope === 'local') {
          hint.textContent = '此邀请仅含内网地址。请确认你与房主在同一局域网或已加入同一虚拟网络，然后点击加入。'
          this.inspectedInvite = value
        } else if (result.inviteScope === 'publicCandidate') {
          hint.textContent = '此邀请含公网直连候选地址。加入时将尝试联系房主，公网可达性尚未验证。'
          this.inspectedInvite = value
        } else {
          hint.textContent = '邀请中没有可连接的地址，请让房主重新生成邀请。'
        }
      } catch (error) {
        if (revision !== this.inspectRevision) return
        hint.textContent = String(error)
      }
      this.updateSubmit()
    }, 180)
  }

  private openDialog(mode: 'host' | 'join') {
    const steam = this.directory !== 'lan'
    if (this.busy || !this.state?.enabled || (!steam && this.state.lanListening === false) || this.state.room || this.steam?.room ||
      (steam && !this.steam?.available)) return
    const hosting = mode === 'host'
    const title = steam ? '创建 GBT 房间' : hosting ? '创建房间' : '通过邀请加入'
    const dialog = this.get<HTMLDialogElement>('dialog')
    this.dialogMode = mode
    this.get('dialog-title').textContent = title
    this.get('dialog-feedback').hidden = true
    this.get('host-form').hidden = !hosting
    this.get('join-form').hidden = hosting
    this.get('dialog-nick-label').hidden = steam
    this.get('host-form').querySelector<HTMLElement>('.coop-address')!.hidden = steam
    this.get('public-label').textContent = steam ? '在 Steam 公开房间中显示' : '向其他已连接的玩家公开此房间'
    this.get('steam-visibility').hidden = !steam
    const capacity = this.input('capacity')
    const modeKey = steam ? 'steam' : 'lan'
    if (capacity.dataset.mode !== modeKey) {
      if (capacity.dataset.mode) capacity.dataset[capacity.dataset.mode] = capacity.value
      capacity.value = capacity.dataset[modeKey] || (steam ? '16' : '8')
      capacity.dataset.mode = modeKey
    }
    const submit = this.get<HTMLButtonElement>('submit')
    submit.setAttribute('form', 'coop-' + mode + '-form')
    submit.textContent = hosting ? '创建房间' : '加入房间'
    this.input('dialog-nick').value = this.input('nickname').value
    this.input('dialog-nick').setCustomValidity('')
    if (hosting) { this.updateManualAddress(); this.updateSubmit() }
    else this.inspectInvite()
    if (steam) this.input('manual-game-port').disabled = true
    dialog.showModal()
    this.input(!steam && !this.input('nickname').value.trim() ? 'dialog-nick' : hosting ? 'name' : 'invite').focus()
  }

  private textRequired(id: string, value: string) {
    const input = this.input(id)
    input.setCustomValidity(value ? '' : '请填写此项。')
    input.oninput = () => input.setCustomValidity('')
    if (!input.reportValidity()) { input.focus(); return false }
    return true
  }

  private nickname() {
    const id = this.get<HTMLDialogElement>('dialog').open ? 'dialog-nick' : 'nickname'
    const value = this.input(id).value.trim()
    return this.textRequired(id, value) ? value : ''
  }

  private join(target: { invite: string } | { roomId: string }) {
    if (this.state?.lanListening === false) return
    const nickname = this.nickname()
    if (nickname) void this.act('join', { ...target, nickname }, '正在检查 Menyoo 版本并连接房主…')
  }

  private message(message = '', error = false) {
    const inForm = this.get<HTMLDialogElement>('dialog').open
    const slot = this.get(inForm ? 'dialog-feedback' : 'feedback')
    slot.textContent = message
    slot.classList.toggle('error', error)
    slot.hidden = !message
    if (message && error && inForm) slot.scrollIntoView({ block: 'nearest' })
  }

  private async copy(id: string, label: string) {
    const input = this.input(id)
    try {
      await navigator.clipboard.writeText(input.value)
      this.message('已复制' + label + '。')
    } catch {
      input.focus()
      input.select()
      this.message('已选中' + label + '，按 Ctrl+C 复制。')
    }
  }

  mount(pane: HTMLElement) {
    if (this.root.parentNode === pane) return
    pane.replaceChildren(this.root)
    this.paint()
    void this.refresh()
    this.timer = window.setInterval(() => {
      if (!document.hidden && this.state?.enabled) {
        void this.refresh()
        if (this.directory !== 'lan' && !this.steamReadError) void this.readSteam()
      }
    }, 1800)
  }

  unmount() {
    window.clearInterval(this.timer)
    this.timer = undefined
    const dialog = this.get<HTMLDialogElement>('dialog')
    if (dialog.open) dialog.close()
  }

  private async refresh(manual = false) {
    if (manual && this.directory === 'lan') this.lanOpenRequested = true
    if (this.reading || this.busy) return
    this.reading = true
    const revision = this.revision
    try {
      const result = await this.request('status', {})
      if (revision !== this.revision) return
      this.state = result
      if (this.directory !== 'lan' && result.enabled && !this.steam && !this.steamReadError) void this.readSteam(true)
      this.get('retry').hidden = true
      if (manual) this.message()
      this.paint()
      this.openRequestedLan()
    } catch (error) {
      if (revision !== this.revision) return
      this.get('retry').hidden = false
      this.message(String(error), true)
    } finally { this.reading = false }
  }

  private selectDirectory(directory: Directory) {
    if (this.busy || directory === this.directory) return
    const fromLan = this.directory === 'lan'
    this.directory = directory
    this.lanOpenRequested = directory === 'lan'
    this.message()
    this.paint()
    this.openRequestedLan()
    if (directory !== 'lan' && this.state?.enabled) void this.readSteam(fromLan)
  }

  private openRequestedLan() {
    if (!this.lanOpenRequested || !this.state || this.busy) return
    this.lanOpenRequested = false
    if (this.state.enabled && this.state.lanListening === false) {
      void this.act('lan-open', {}, '正在启动局域网发现…')
    }
  }

  private async readSteam(force = false) {
    if (this.steamPending || this.busy || !this.state?.enabled || this.directory === 'lan') return
    this.steamPending = true
    const query = force || (this.directory === 'steam-rooms' && Date.now() - this.lastSteamQuery >= 30_000)
    if (query) this.lastSteamQuery = Date.now()
    const revision = this.steamRevision
    this.steamReadError = ''
    this.paintSteam()
    try {
      const result = await this.request<SteamState>(query ? 'steam-refresh' : 'steam-state', {})
      if (revision === this.steamRevision) this.steam = result
    } catch (error) {
      if (revision === this.steamRevision) this.steamReadError = String(error)
    } finally {
      this.steamPending = false
      this.paint()
    }
  }

  private async actSteam(action: string, args: Record<string, unknown>, pending: string) {
    if (this.busy) return
    this.busy = true
    this.steamRevision++
    this.revision++
    this.steamReadError = ''
    this.paint()
    this.message(pending)
    try {
      this.steam = await this.request<SteamState>(action, args)
      const dialog = this.get<HTMLDialogElement>('dialog')
      if (dialog.open) dialog.close()
      this.message()
    } catch (error) { this.message(String(error), true) }
    finally {
      this.busy = false
      this.paint()
      void this.readSteam()
    }
  }

  private paintSteam() {
    if (this.directory === 'lan') return
    const data = this.steam
    const enabled = !!this.state?.enabled
    const joined = data?.room
    const usable = enabled && !!data?.available && !this.steamReadError
    const friendsTab = this.directory === 'steam-friends'
    this.get('steam-title').textContent = friendsTab ? 'Steam 好友' : 'Steam 公开房间'
    this.get('steam-description').textContent = friendsTab
      ? '好友进入 GBT 房间后，可从这里加入。'
      : '每间房支持 2–16 人，含房主。每位来宾通过 Steam 直连房主，由房主分发角色数据。'
    this.get<HTMLButtonElement>('steam-refresh').disabled = !enabled || this.busy || this.steamPending || !!data?.refreshing && !this.steamReadError
    this.get<HTMLButtonElement>('steam-host').disabled = !usable || this.busy || !!this.state?.room
    this.get('steam-host').hidden = !!joined
    this.get<HTMLButtonElement>('steam-leave').disabled = this.busy
    const error = enabled ? this.steamReadError || data?.lastError || (data && !data.available ? 'Steam 未连接。请登录 Steam 客户端后刷新。' : '') : ''
    this.get('steam-error').textContent = error
    this.get('steam-error').hidden = !error
    this.get('steam-current').hidden = !enabled || !joined
    if (joined && enabled) {
      this.get('steam-current-name').textContent = joined.name
      this.get('steam-current-meta').textContent = [
        `${joined.count}/${joined.capacity} 人`, joined.isHost ? '我是房主' : '房主 ' + joined.host,
        joined.version && '联机版本 ' + joined.version,
        joined.latencyMs == null ? '' : `${joined.latencyMs} ms`,
      ].filter(Boolean).join(' · ')
      const members = this.get('steam-members')
      const names = joined.members.map(m => {
        const meta = [m.isHost ? '房主' : '', m.isSelf ? '我' : m.gameConnected ? '角色已同步' : m.isDirect ? 'Steam 已直连' : '',
          m.latencyMs == null ? '' : `${m.latencyMs} ms`].filter(Boolean)
        return m.name + (meta.length ? '（' + meta.join(' · ') + '）' : '')
      })
      if (members.children.length !== names.length || names.some((name, i) => name !== members.children[i].textContent)) {
        members.replaceChildren(...names.map(name => node('li', 'coop-member', name)))
      }
      this.get('steam-transport').textContent = joined.transportStatus || ''
      this.get('steam-transport').hidden = !joined.transportStatus
      const gameStatus = this.get('steam-game-status')
      const teammates = joined.members.filter(m => !m.isSelf)
      const synced = teammates.filter(m => m.gameConnected).length
      gameStatus.firstElementChild!.className = joined.gameReady || synced ? 'dot ok' : 'dot hollow'
      const readyText = synced ? `已与 ${synced}/${teammates.length} 名队友完成双向角色同步`
        : joined.gameReady ? '房主游戏组件已启动，等待双向角色同步' : '等待房主启动游戏'
      if (gameStatus.lastElementChild!.textContent !== readyText) gameStatus.lastElementChild!.textContent = readyText
      const hint = this.get('steam-game-hint')
      hint.hidden = synced > 0 || joined.isHost && !!joined.gameReady
      hint.textContent = joined.isHost
        ? '点击「开始游戏」，GBT 联机组件会自动托管。'
        : '可以先点击「开始游戏」。房主启动游戏且 Steam 直连后，GBT 联机组件会自动加入。'
    }
    const rooms = data?.rooms ?? []
    const friends = data?.friends ?? []
    const list = this.get('steam-list')
    const empty = this.get('steam-empty')
    list.hidden = !usable
    empty.hidden = !!error || usable && (friendsTab ? friends.length : rooms.length) > 0
    empty.textContent = !enabled ? '开启联机后可从 Steam 读取列表。'
      : !data || data.refreshing ? '正在向 Steam 读取列表…'
      : friendsTab ? 'Steam 暂未返回好友。' : '暂未发现 GBT 公开房间。'
    if (!usable) return
    const occupied = !!joined || !!this.state?.room
    const signature = JSON.stringify([this.directory, friendsTab ? friends : rooms, joined?.id, occupied, this.busy])
    if (signature === this.steamListSignature) return
    this.steamListSignature = signature
    const row = (name: string, meta: string, id: string | null, label: string) => {
      const item = node('article', 'coop-list-row coop-row')
      const info = node('div', 'coop-info')
      const heading = node('h3', 'runtime-title', name)
      heading.translate = false
      info.append(heading, node('p', 'setting-desc', meta))
      item.append(info)
      if (label) {
        const button = node('button', 'btn sm', label)
        button.type = 'button'
        button.disabled = !id || occupied || this.busy
        if (id) button.onclick = () => void this.actSteam('steam-join', { id }, '正在加入 GBT 联机房间…')
        item.append(button)
      }
      return item
    }
    if (friendsTab) {
      const ordered = [...friends].sort((a, b) => Number(b.joinable) - Number(a.joinable)
        || Number(b.online) - Number(a.online) || a.name.localeCompare(b.name, 'zh-CN'))
      list.replaceChildren(...ordered.map(friend => {
        const joinable = friend.joinable && !!friend.roomId
        const current = !!joined && friend.roomId === joined.id
        const presence = friend.status || (friend.online ? '在线' : '离线')
        return row(friend.name, presence, joinable ? friend.roomId! : null, current ? '同一房间' : joinable ? '加入房间' : '')
      }))
    } else {
      list.replaceChildren(...rooms.map(room => {
        const full = room.capacity > 0 && room.count >= room.capacity
        const current = room.id === joined?.id
        const meta = [`房主 ${room.host}`, `${room.count}/${room.capacity} 人`, room.version && '联机版本 ' + room.version].filter(Boolean).join(' · ')
        return row(room.name, meta, full || current ? null : room.id, current ? '已加入' : full ? '已满员' : '加入')
      }))
    }
  }

  private async act(action: string, args: Record<string, unknown>, pending: string) {
    if (this.busy) return
    this.busy = true
    if (action === 'enable' || action === 'disable') this.pendingEnabled = action === 'enable'
    this.revision++
    this.paint()
    this.message(pending)
    try {
      this.state = await this.request(action, args)
      if (action === 'disable') {
        this.steamRevision++
        this.steam = undefined
        this.steamReadError = ''
      }
      if (typeof args.nickname === 'string') {
        try { localStorage.setItem('gbt-lobby-nickname', args.nickname) } catch { /* Optional nickname history. */ }
      }
      if (action === 'join') this.input('invite').value = ''
      const dialog = this.get<HTMLDialogElement>('dialog')
      if (dialog.open) dialog.close()
      this.message()
    } catch (error) { this.message(String(error), true) }
    finally {
      this.busy = false
      this.pendingEnabled = undefined
      this.paint()
      void this.refresh()
    }
  }

  private paint() {
    const state = this.state
    const toggle = this.input('enabled')
    toggle.disabled = this.busy || !state
    toggle.checked = this.pendingEnabled ?? !!state?.enabled
    this.get('switch-state').textContent = !state ? '正在读取状态…'
      : state.enabled ? '联机已开启' + (this.directory !== 'lan' ? ' · GBT 多人联机'
        : state.lanListening === false ? ' · 局域网尚未监听'
        : state.knownCount ? ` · 已记住 ${state.knownCount} 个节点` : ' · 局域网自动发现') : '联机已关闭'
    this.get('port').textContent = state?.port ? `本机大厅端口为 UDP ${state.port}。` : ''
    const notice = this.get('notice')
    notice.textContent = state?.notice || ''
    notice.hidden = !notice.textContent || this.directory !== 'lan'
    this.get('live').hidden = this.directory !== 'lan'
    this.get('lan-component').hidden = this.directory !== 'lan'
    this.get('steam').hidden = this.directory === 'lan'
    const otherRoom = this.directory === 'lan' ? this.steam?.room : state?.room
    const other = this.get('other-room')
    other.hidden = !otherRoom
    if (otherRoom) other.textContent = this.directory === 'lan'
      ? '你已在 Steam 房间中。切换到 Steam 查看或离开房间。' : '你已在局域网房间中。离开该房间后即可加入 Steam 房间。'
    for (const button of this.get('directories').querySelectorAll<HTMLButtonElement>('button')) {
      button.disabled = this.busy
      button.setAttribute('aria-pressed', String(button.dataset.directory === this.directory))
    }
    this.paintSteam()
    this.get('live').inert = this.busy
    this.get('entry').hidden = !!state?.room
    for (const id of ['open-host', 'open-join', 'refresh']) {
      this.get<HTMLButtonElement>(id).disabled = !state?.enabled || this.busy ||
        (id !== 'refresh' && (!!this.steam?.room || state.lanListening === false))
    }
    for (const id of ['close', 'cancel']) this.get<HTMLButtonElement>(id).disabled = this.busy
    this.updateSubmit()
    this.get('dialog').querySelector<HTMLElement>('.coop-dialog-body')!.inert = this.busy
    this.get('current').hidden = !state?.room
    this.get('empty').textContent = state?.enabled
      ? state.lanListening === false ? '局域网发现尚未启动。可点击「刷新列表」重试。' : '暂未发现公开房间。可粘贴好友分享的邀请。'
      : '开启联机后可发现局域网房间，或通过好友邀请加入。'
    if (state?.room) this.paintCurrent(state.room)
    if (state) this.paintRooms(state)
  }

  private paintCurrent(room: JoinedRoom) {
    this.get('current-name').textContent = room.name
    this.get('current-meta').textContent = [
      `${room.count}/${room.capacity} 人`, room.isHost ? '我是房主' : '房主 ' + room.host,
      room.isHost ? '' : latency(room), room.version ? 'Menyoo ' + room.version : '',
    ].filter(Boolean).join(' · ')
    const members = this.get('members')
    const signature = JSON.stringify(room.members)
    if (members.dataset.members !== signature) {
      members.dataset.members = signature
      members.replaceChildren(...room.members.map(member => {
        const item = node('li', 'coop-member')
        item.append(node('span', '', member.name))
        if (member.isHost) item.append(node('small', '', '房主'))
        return item
      }))
    }
    this.get('share').hidden = !room.isHost
    const hasInvite = !!room.invite && room.inviteScope !== 'none'
    this.get('share-actions').hidden = !hasInvite
    const label = this.get('share-label')
    const help = this.get('share-help')
    if (!hasInvite) {
      label.textContent = '暂无可分享的房间邀请'
      help.textContent = '目前没有可连接的地址。请连接局域网或虚拟局域网，或在建房时填写可达的公网地址。'
    } else if (room.inviteScope === 'publicCandidate') {
      label.textContent = '含公网直连候选的邀请'
      help.textContent = '公网可达性尚未验证。好友加入时会尝试连接房主。'
    } else if (room.inviteScope === 'local') {
      label.textContent = '局域网／同一虚拟网邀请'
      help.textContent = '好友需与你在同一局域网或虚拟网络。要跨公网直连，可重新建房并设置路由器端口映射或可达的全球 IPv6。'
    } else {
      label.textContent = '房间邀请（连接范围待确认）'
      help.textContent = '若仅有内网地址，好友需与你在同一局域网或同一虚拟网络。'
    }
    if (this.input('share-value').value !== room.invite) this.input('share-value').value = room.invite || ''
    const networkNotice = this.get('network-notice')
    if (networkNotice.textContent !== (room.networkNotice || '')) networkNotice.textContent = room.networkNotice || ''
    networkNotice.hidden = !room.networkNotice
    this.get('connect').hidden = !room.hostAddress
    if (this.input('connect-value').value !== room.hostAddress) this.input('connect-value').value = room.hostAddress || ''
    const gameStatus = this.get('game-status')
    gameStatus.firstElementChild!.className = room.gameReady ? 'dot ok' : 'dot hollow'
    const text = room.gameReady ? '房主已开启游戏会话' : '等待房主开启游戏会话'
    if (gameStatus.lastElementChild!.textContent !== text) gameStatus.lastElementChild!.textContent = text
    this.get('game-hint').textContent = room.isHost
      ? room.gameReady ? '好友可以使用下方的游戏直连地址加入。' : '点右下角「开始游戏」，在 Menyoo 的联机菜单（Online）中选择直接托管局域网会话。'
      : '点右下角「开始游戏」。房主开启会话后，在 Menyoo 的联机菜单（Online）选择「使用邀请码加入」（Join by Code），并粘贴房主的游戏直连地址。'
    this.get('game').hidden = !room.gameAddress
    if (this.input('game-value').value !== room.gameAddress) this.input('game-value').value = room.gameAddress || ''
  }

  private paintRooms(state: LobbyState) {
    const container = this.get('rooms')
    const ids = new Set(state.rooms.map(room => room.id))
    for (const [id, el] of this.listed) {
      if (!ids.has(id)) { el.remove(); this.listed.delete(id) }
    }
    this.get('empty').hidden = ids.size > 0
    for (const room of state.rooms) {
      let el = this.listed.get(room.id)
      if (!el) {
        el = node('article', 'coop-list-row')
        el.innerHTML = `<div class="coop-row"><div class="coop-info"><h3 class="runtime-title" translate="no"></h3>
          <p class="setting-desc"></p></div><button type="button" class="btn sm">加入</button></div>
          <details><summary>成员列表</summary><p class="setting-desc" translate="no"></p></details>`
        const id = room.id
        el.querySelector('button')!.onclick = () => this.join({ roomId: id })
        this.listed.set(id, el)
        container.append(el)
      }
      el.querySelector('h3')!.textContent = room.name
      const current = room.id === state.room?.id
      const rtt = current && state.room?.isHost ? '本机' : latency(room)
      el.querySelector('p')!.textContent = `房主 ${room.host} · ${room.count}/${room.capacity} 人 · ${rtt}`
      const join = el.querySelector('button')!
      join.disabled = this.busy || state.lanListening === false || !!state.room || !!this.steam?.room || room.count >= room.capacity
      join.textContent = current ? '已加入' : room.count >= room.capacity ? '已满员' : '加入'
      el.querySelector('details p')!.textContent = room.members.length
        ? room.members.map(m => m.name + (m.isHost ? '（房主）' : '')).join('、') : '尚未收到成员信息。'
    }
  }
}
