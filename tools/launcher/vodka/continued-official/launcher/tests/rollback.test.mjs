import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { Script } from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import { launcherScript, statements } from './launcher-source.mjs'

// Run the actual event handlers without booting Tauri, making network calls,
// opening native dialogs, or starting a process. Replace only their host APIs.
const names = ['updateMenu', 'changeUpdateChannel', 'readUpdateChannel', 'activeChannelLabel', 'matchesChannel',
  'releaseLabel', 'releaseBadge', 'drawUpdateUi', 'showCheckResult', 'releaseSummary', 'showUpdate', 'dismissUpdate', 'guardRepeat', 'updateBusy', 'showPreviousVersions', 'installUpdate', 'isBusyProcess', 'checkForUpdates', 'updateLocksClose',
  'setUpdateEditingLocked', 'pickPath', 'changePath', 'savePath', 'flushPendingWrites', 'saveConfig', 'reportSaveFailure']
const handlers = statements.filter(node => ts.isFunctionDeclaration(node) && names.includes(node.name?.text))
assert.equal(handlers.length, names.length)
const globals = statements.filter(node => ts.isVariableStatement(node) && node.getSourceFile().fileName === 'updates.ts')
const script = new Script(launcherScript([...globals, ...handlers].map(node => node.getText()).join('\n') +
  '\nupdateChannel = initialChannel'), { filename: 'launcher:updater' })
const stable = { channel: 'stable', prerelease: false }
const beta = { channel: 'beta', prerelease: true, latestVersion: '1.1.4-beta.2', updateAvailable: true, notes: 'Preview' }
const releases = [{ ...stable, latestVersion: '0.6.2', assetSize: 123 }, { ...stable, latestVersion: '0.5.5' }]
const core = 'F:\\fixture\\vodka-continued.exe'

function fixture(renderMenu = false, initialChannel = 'stable') {
  const requests = [], notices = []
  const regions = Array.from({ length: 5 }, () => ({ inert: false }))
  const state = {
    initialChannel, closeDropdown() {}, syncDropdowns() {}, dropdownTarget: field => field,
    modsBusy: false, setupBusy: null, updateRevision: 0, capturingBind: null, regions,
    pathFields: [], cacheEdit: undefined, el: () => null, esc: String, continuedNotes: String, backendText: String,
    backendDownloadText: () => undefined,
    starting: false, process: undefined, runtimeBusy: false, updateInstalling: false, updateChecking: false,
    config: { paths: { larpExe: core } }, notices, requests, icons: { chevron: '' },
    t: (text, arg) => text.replace('{0}', arg), tx: (text, arg) => text.replace('{0}', arg), formatBytes: String,
    setNotice: error => notices.push(String(error)),
    updateChrome() {}, refreshDisplays() {}, menuOpener: (_, usual) => state.el(usual), boot: {}, updateInfo: null, colorSaveTimer: undefined, bindingsSaveTimer: undefined,
    settingFlushTimer: undefined, configQueue: Promise.resolve(), settingsQueue: Promise.resolve(),
    bindingsQueue: Promise.resolve(), lastSaveFailure: null, flushSettingWrites() {},
    structuredClone, savingCount: 0, updateSyncPill() {},
    invoke(command, args) {
      const request = Promise.withResolvers()
      requests.push({ command, args, ...request })
      return request.promise
    },
    app: { append(dialog) { state.dialog = dialog } },
    Option: class { constructor(text, value) { this.text = text; this.value = value } },
    document: {
      querySelector: key => key === '#app' ? state.app : state.dialog,
      querySelectorAll: () => regions,
      createElement(tag) {
        assert.equal(tag, 'dialog')
        const button = () => ({
          click(detail = 1) { if (!this.disabled && !this.hidden) this.onclick({ detail }) },
          focus() { state.focus = this },
        })
        const fields = {
          h2: {}, '[role="status"]': {},
          select: {
            parentElement: { hidden: true }, options: [], value: '',
            add(option) { this.options.push(option) },
            choose(value) { this.value = value; this.onchange() },
            focus() { state.focus = this },
          },
        }
        const cancel = button(), next = { ...button(), hidden: true, disabled: true }
        return {
          cancel, next, picker: fields.select, title: fields.h2, status: fields['[role="status"]'],
          setAttribute() {}, querySelector: key => fields[key], querySelectorAll: () => [cancel, next],
          showModal() { this.open = true }, close() { this.open = false; this.onclose() },
          remove() { state.dialog = null },
        }
      },
    },
  }
  script.runInNewContext(state)
  if (!renderMenu) state.drawUpdateUi = () => {}
  return state
}

async function open(state, list = releases) {
  const ready = state.showPreviousVersions()
  const request = state.requests.at(-1)
  assert.equal(request.command, 'previous_releases')
  request.resolve(list)
  await ready
  return state.dialog
}

test('closing before a deferred reply leaves a fresh picker untouched', async () => {
  const s = fixture()
  const late = s.showPreviousVersions()
  const old = s.dialog
  await s.showPreviousVersions()
  assert.equal(s.requests.length, 1)
  old.cancel.click()
  const fresh = await open(s)
  s.requests[0].resolve([{ latestVersion: '0.4.15' }])
  await late
  assert.equal(old.picker.options.length, 0)
  assert.equal(s.dialog, fresh)
  assert.deepEqual(fresh.picker.options.map(o => o.value), ['', '0.6.2', '0.5.5'])
  assert.equal(fresh.next.disabled, true)
  fresh.picker.choose('0.5.5')
  fresh.next.click()
  fresh.cancel.click()
  fresh.next.click()
  await tick()
  assert.equal(s.requests.length, 2)
  const again = await open(s)
  assert.equal(again.picker.value, '')
  assert.equal(again.next.disabled, true)
})

test('approval pins the selected tag across a concurrent latest check and waits for save completion', async () => {
  const s = fixture(), save = Promise.withResolvers()
  s.flushPendingWrites = () => save.promise
  const latest = s.checkForUpdates(false)
  const dialog = await open(s)
  dialog.picker.choose('0.4.0')
  dialog.next.click()
  assert.equal(dialog.picker.parentElement.hidden, false)
  dialog.picker.choose('0.5.5')
  dialog.next.click()
  assert.match(dialog.title.innerHTML, /v0\.5\.5.*class="badge">Stable/)
  assert.equal(s.focus, dialog.cancel)
  dialog.next.click(2) // second half of double click is not confirmation
  assert.equal(dialog.open, true)
  s.requests[0].resolve({ ...stable, updateAvailable: true, latestVersion: '0.7.0' })
  await latest
  dialog.picker.value = '0.6.2'
  for (const [key, repeat, suppressed] of [['Enter', true, true], [' ', true, true], ['Enter', false, false], ['Escape', true, false]]) {
    let prevented = false
    dialog.onkeydown({ key, repeat, preventDefault() { prevented = true } })
    assert.equal(prevented, suppressed)
  }
  dialog.next.click(0) // keyboard approval
  assert.equal(s.updateInstalling, true)
  await s.installUpdate()
  await s.showPreviousVersions()
  assert.equal(s.requests.length, 2)
  save.resolve()
  await tick()
  assert.equal(s.requests.length, 3)
  const request = s.requests[2]
  assert.equal(request.command, 'install_update')
  assert.equal(request.args.version, 'v0.5.5')
  assert.deepEqual(structuredClone(request.args.approval), { channel: 'stable', version: '0.5.5' })
  assert.equal(request.args.larpExe, core)
  assert.equal(s.updateInfo.latestVersion, '0.7.0')
  request.reject('fixture install failed')
  await tick()
  assert.equal(s.updateInstalling, false)
  assert.equal(s.updateProgress, undefined)
  assert.deepEqual(s.notices, ['fixture install failed'])
  const forward = s.installUpdate()
  await tick()
  assert.equal(s.requests[3].args.version, null)
  assert.deepEqual(structuredClone(s.requests[3].args.approval), { channel: 'stable', version: '0.7.0' })
  s.requests[3].resolve({})
  await forward
})

test('busy or unsaved state stops a previously opened rollback', async () => {
  for (const block of [{ starting: true }, { process: { active: true } }, { runtimeBusy: true },
    { async flushPendingWrites() { throw new Error('fixture save failure') } }]) {
    const s = fixture(), dialog = await open(s)
    dialog.picker.choose('0.6.2')
    dialog.next.click()
    Object.assign(s, block)
    dialog.next.click()
    await tick()
    assert.equal(s.requests.length, 1)
    assert.equal(s.notices.length, 1)
    assert.equal(s.updateInstalling, false)
  }
})

test('failed and empty histories never expose an install action and can be retried', async () => {
  const s = fixture()
  const failed = s.showPreviousVersions()
  s.requests[0].reject('offline')
  await failed
  assert.match(s.dialog.status.textContent, /Could not load/)
  assert.equal(s.dialog.next.hidden, true)
  s.dialog.cancel.click()
  const diagnosed = s.showPreviousVersions()
  const error = 'Could not download release metadata. HTTP error 503.'
  s.backendDownloadText = source => {
    assert.equal(source, error)
    return 'Localized release download error'
  }
  s.requests.at(-1).reject(error)
  await diagnosed
  assert.equal(s.dialog.status.textContent, 'Localized release download error')
  assert.equal(s.dialog.next.hidden, true)
  s.dialog.cancel.click()
  const empty = await open(s, [])
  assert.match(empty.status.textContent, /No older versions/)
  assert.equal(empty.next.hidden, true)
  empty.cancel.click()
  assert.equal((await open(s)).next.hidden, false)
})

test('user close stays available until files are being installed and returns on failure', () => {
  const s = fixture()
  s.updateInstalling = true
  for (const stage of ['checking', 'downloading', 'verifying', 'installing', 'restarting']) {
    s.updateProgress = { stage }
    assert.equal(s.updateLocksClose(), stage === 'installing' || stage === 'restarting')
  }
  s.updateInstalling = false
  assert.equal(s.updateLocksClose(), false)
})

test('a failed runner save cannot redirect a later update or unrelated write', async () => {
  const s = fixture()
  const other = 'F:/other/vodka-continued.exe'
  const editing = s.changePath('larpExe', other)
  s.requests[0].resolve()
  await tick()
  assert.equal(s.requests[1].command, 'save_config')
  assert.equal(s.requests[1].args.config.paths.larpExe, other)
  assert.equal(s.config.paths.larpExe, core)
  const unrelated = s.saveConfig()
  s.requests[1].reject('fixture write failure')
  assert.equal(await editing, false)
  await tick()
  assert.equal(s.requests[2].args.config.paths.larpExe, core)
  s.requests[2].resolve()
  await unrelated
  s.updateInfo = { ...stable, latestVersion: '1.1.3', updateAvailable: true }
  const update = s.installUpdate()
  await tick()
  assert.equal(s.requests[3].command, 'install_update')
  assert.equal(s.requests[3].args.larpExe, core)
  s.requests[3].resolve({})
  await update
})

test('rollback drains nested writes and ignores late path validation and stale picker replies', async () => {
  const s = fixture(), picker = Promise.withResolvers(), pendingConfig = Promise.withResolvers()
  s.open = () => picker.promise
  const choosing = s.pickPath('larpExe')
  const validating = s.changePath('larpExe', 'F:/other/vodka-continued.exe')
  assert.equal(s.requests[0].command, 'check_path')
  const bindings = Promise.withResolvers()
  s.bindingsQueue = bindings.promise.then(() => { s.configQueue = pendingConfig.promise })
  const install = s.installUpdate('v0.5.5')
  assert.ok(s.regions.every(region => region.inert))
  bindings.resolve()
  await tick()
  assert.equal(s.requests.length, 1)
  pendingConfig.resolve()
  await tick()
  assert.equal(s.requests[1].command, 'install_update')
  assert.equal(s.requests[1].args.larpExe, core)
  await s.changePath('larpExe', 'F:/changed/vodka-continued.exe')
  s.requests[0].resolve()
  await validating
  assert.equal(s.config.paths.larpExe, core)
  s.requests[1].reject('download failed')
  await install
  assert.ok(s.regions.every(region => !region.inert))
  picker.resolve('F:/stale/vodka-continued.exe')
  await choosing
  assert.equal(s.requests.length, 2)
  assert.equal(s.config.paths.larpExe, core)
})

test('forward review guards double clicks, held keys, concurrent work and repeated approval', async () => {
  const s = fixture()
  s.updateInfo = { latestVersion: '0.7.2', updateAvailable: true, notes: '## Changes\n- Fix a display issue' }
  assert.equal(s.releaseSummary(s.updateInfo), 'Fix a display issue')
  for (const lock of ['starting', 'runtimeBusy', 'modsBusy', 'setupBusy', 'updateInstalling', 'updateChecking']) {
    s[lock] = true
    s.showUpdate()
    assert.equal(s.dialog, undefined, lock)
    s[lock] = false
  }
  s.showUpdate()
  const dialog = s.dialog
  assert.match(dialog.innerHTML, /Fix a display issue/)
  assert.match(dialog.innerHTML, /settings, saves and shader cache are kept/)
  assert.match(dialog.innerHTML, /will verify the download against the SHA-256 checksum/)
  assert.doesNotMatch(dialog.innerHTML, /Verified with SHA-256/)
  let repeats = 0
  for (const key of ['Enter', ' ', 'Escape']) dialog.onkeydown({ key, repeat: true, preventDefault() { repeats++ } })
  assert.equal(repeats, 2)
  dialog.next.onclick({ detail: 2 })
  assert.equal(dialog.open, true)
  s.runtimeBusy = true
  dialog.next.onclick({ detail: 1 })
  assert.equal(s.requests.length, 0)
  s.runtimeBusy = false
  s.showUpdate()
  const next = s.dialog.next
  next.onclick({ detail: 0 })
  next.onclick({ detail: 0 })
  await tick()
  assert.equal(s.requests.length, 1)
  assert.equal(s.requests[0].command, 'install_update')
  assert.equal(s.requests[0].args.version, null)
  s.requests[0].resolve({})
})

test('manual checking keeps the trigger focusable, ignores duplicates and shows both versions', async () => {
  const s = fixture(true)
  const button = () => ({ classList: { toggle() {} }, setAttribute(key, value) { this[key] = value } })
  const rail = button(), check = button()
  const elements = { 'menu-check': check, 'rail-update-btn': rail, 'update-result': button(), 'update-menu': { matches: () => true } }
  s.boot = { appVersion: '0.7.1' }
  s.icons.download = '<svg/>'
  s.el = id => elements[id]
  for (const error of [false, true]) {
    const before = s.requests.length
    const pending = s.checkForUpdates(true)
    assert.equal(check['aria-disabled'], 'true')
    assert.ok(!check.disabled)
    await s.checkForUpdates(true)
    assert.equal(s.requests.length, before + 1)
    if (error) s.requests.at(-1).reject('offline')
    else s.requests.at(-1).resolve({ ...stable, updateAvailable: true, latestVersion: '0.7.2' })
    await pending
    assert.equal(check['aria-disabled'], 'false')
    assert.ok(!check.disabled)
    assert.match(rail['aria-label'], /0\.7\.1.*0\.7\.2/)
    assert.match(rail.innerHTML, /rail-update-ver.*0\.7\.1.*rail-update-label.*0\.7\.2/)
  }
})

test('Later survives reload only for that release and manual checks always give feedback', async () => {
  const saved = new Map()
  const storage = { getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value) }
  const first = fixture()
  first.localStorage = storage
  first.updateInfo = { latestVersion: '0.7.2' }
  first.dismissUpdate()
  const s = fixture()
  s.localStorage = storage
  const result = { classList: { toggle() {} } }
  s.el = id => id === 'update-result' ? result : { matches: () => true }
  const automatic = s.checkForUpdates(false)
  s.requests.at(-1).resolve({ ...stable, updateAvailable: true, latestVersion: '0.7.2' })
  await automatic
  assert.equal(s.dismissedVersion, '0.7.2')
  const retry = s.checkForUpdates(true)
  s.requests.at(-1).resolve({ ...stable, updateAvailable: true, latestVersion: '0.7.3' })
  await retry
  assert.notEqual(s.dismissedVersion, s.updateInfo.latestVersion)
  assert.match(result.textContent, /0\.7\.3/)
  const latest = s.checkForUpdates(true)
  s.requests.at(-1).resolve({ ...stable, updateAvailable: false })
  await latest
  assert.equal(result.textContent, "You're up to date")
  const offline = s.checkForUpdates(true)
  s.requests.at(-1).reject('offline')
  await offline
  assert.equal(result.textContent, 'offline')
})

function menuFixture(channel = null) {
  const s = fixture(true, channel)
  const button = () => ({
    mark: {}, style: {}, classList: { toggle() {} }, setAttribute(key, value) { this[key] = value },
    querySelector() { return this.mark },
  })
  const elements = {
    'update-menu': { matches: () => true }, 'update-result': button(), 'menu-check': button(),
    'channel-stable': button(), 'channel-beta': button(), 'menu-versions': button(), 'menu-update': button(),
    'update-banner': { dataset: {}, querySelector: button },
  }
  s.el = id => elements[id]
  s.boot.appVersion = '1.1.3'
  s.ready = true
  s.drawUpdateUi()
  return s
}

test('the persisted channel is read once even when Other versions opens before startup', async () => {
  const s = menuFixture()
  assert.match(s.updateMenu(), /id="update-menu"[^]*role="radiogroup"[^]*channel-stable[^]*channel-beta/)
  const opening = s.showPreviousVersions()
  const checking = s.checkForUpdates(false)
  assert.equal(s.el('channel-stable').disabled, true)
  await s.changeUpdateChannel('beta')
  await s.installUpdate()
  assert.deepEqual(s.requests.map(r => r.command), ['get_update_channel'])
  s.requests[0].resolve('beta')
  await tick()
  assert.equal(s.el('channel-beta')['aria-checked'], 'true')
  assert.equal(s.el('channel-beta').tabIndex, 0)
  assert.equal(s.el('channel-stable').tabIndex, -1)
  assert.equal(s.el('channel-beta').mark.hidden, false)
  assert.equal(s.requests.length, 3)
  s.requests.find(r => r.command === 'check_update').resolve(beta)
  s.requests.find(r => r.command === 'previous_releases').resolve([])
  await Promise.all([opening, checking])
  assert.match(s.dialog.innerHTML, /Updates · <bdi>Beta/)
  assert.equal(s.dialog.status.textContent, 'Not available')
  assert.equal(s.dialog.next.hidden, true)
})

test('switching to Beta clears Later and offers the new update directly while keeping the menu open', async () => {
  const s = menuFixture('stable')
  s.updateInfo = { ...stable, latestVersion: '1.1.3', updateAvailable: true, notes: 'Stable release' }
  s.dismissedVersion = beta.latestVersion
  const removed = []
  s.localStorage = { removeItem: key => removed.push(key), getItem: () => beta.latestVersion }
  let stopped = false
  s.el('channel-beta').onclick({ stopPropagation() { stopped = true } })
  assert.equal(stopped, true)
  assert.equal(s.updateInfo, undefined)
  assert.equal(s.el('channel-stable')['aria-checked'], 'true')
  assert.equal(s.el('channel-beta')['aria-disabled'], 'true')
  assert.equal(s.el('menu-versions').disabled, true)
  assert.equal(s.el('menu-update').hidden, true)
  await s.changeUpdateChannel('beta')
  await s.checkForUpdates(true)
  await s.showPreviousVersions()
  await s.installUpdate()
  assert.deepEqual(s.requests.map(r => r.command), ['set_update_channel'])
  assert.deepEqual(structuredClone(s.requests[0].args), { channel: 'beta' })
  s.requests[0].resolve('beta')
  await tick()
  assert.deepEqual(removed, ['vodka.updateLater'])
  assert.equal(s.requests[1].command, 'check_update')
  s.requests[1].resolve(beta)
  await tick()
  assert.equal(s.dismissedVersion, '')
  assert.equal(s.el('update-banner').hidden, false)
  for (const id of ['menu-update', 'update-banner']) assert.match(s.el(id).innerHTML, /class="badge">Beta/)
  s.showUpdate()
  assert.match(s.dialog.innerHTML, /class="badge">Beta[^]*Updates · <bdi>Beta[^]*Update & Restart/)
  const save = Promise.withResolvers()
  s.flushPendingWrites = () => save.promise
  s.dialog.next.onclick({ detail: 1 })
  s.updateInfo = { ...beta, latestVersion: '1.1.4-beta.3' }
  save.resolve()
  await tick()
  assert.equal(s.requests[2].command, 'install_update')
  assert.equal(s.requests[2].args.version, null)
  assert.deepEqual(structuredClone(s.requests[2].args.approval), { channel: 'beta', version: beta.latestVersion })
  s.requests[2].resolve({})
})

test('the Beta list identifies each release separately and pins the exact selection in both directions', async () => {
  const older = { ...beta, prerelease: false, latestVersion: '1.1.2', updateAvailable: false }
  for (const release of [beta, older]) {
    const s = fixture(false, 'beta')
    const dialog = await open(s, [beta, older])
    assert.match(dialog.innerHTML, /Other versions[^]*Updates · <bdi>Beta[^]*Next/)
    assert.doesNotMatch(dialog.innerHTML, /Roll back|Previous versions/)
    assert.deepEqual(dialog.picker.options.map(o => o.text), ['Choose a version', 'v1.1.4-beta.2 · Beta', 'v1.1.2 · Stable'])
    dialog.picker.choose(release.latestVersion)
    dialog.next.click()
    assert.match(dialog.title.innerHTML, release.prerelease ? /class="badge">Beta/ : /class="badge">Stable/)
    if (release.updateAvailable) assert.doesNotMatch(dialog.status.textContent, /Older versions/)
    dialog.next.click(2)
    assert.equal(s.requests.length, 1)
    dialog.next.click(0)
    await tick()
    assert.equal(s.requests[1].args.version, 'v' + release.latestVersion)
    assert.deepEqual(structuredClone(s.requests[1].args.approval), { channel: 'beta', version: release.latestVersion })
    s.requests[1].resolve({})
  }
})

test('late success and failure cannot overwrite a newer check even after switching back', async () => {
  const s = menuFixture('stable')
  const old = s.checkForUpdates(true)
  const toBeta = s.changeUpdateChannel('beta')
  s.requests[1].resolve('beta')
  await tick()
  const back = s.changeUpdateChannel('stable')
  s.requests[3].resolve('stable')
  await tick()
  s.requests[0].resolve({ ...stable, latestVersion: '1.1.5', updateAvailable: true, notes: 'Stale' })
  await old
  assert.equal(s.updateChecking, true)
  assert.equal(s.updateInfo, undefined)
  s.requests[4].resolve({ ...stable, updateAvailable: false })
  await back
  s.requests[2].reject('stale error')
  await toBeta
  assert.equal(s.el('update-result').textContent, "You're up to date")
  assert.equal(s.updateInfo.channel, 'stable')
  assert.equal(s.updateChecking, false)
})

test('unconfirmed preferences block installs until a successful read and can be retried from Other versions', async () => {
  const s = menuFixture('stable')
  const save = s.changeUpdateChannel('beta')
  s.requests[0].reject('failed write')
  await save
  assert.equal(s.el('update-result').textContent, 'Save failed')
  assert.equal(s.el('channel-stable').disabled, true)
  await s.installUpdate()
  const read = s.checkForUpdates(true)
  assert.equal(s.requests[1].command, 'get_update_channel')
  s.requests[1].reject('failed read')
  await read
  assert.equal(s.el('update-result').textContent, 'Unavailable')
  const opening = s.showPreviousVersions()
  assert.equal(s.requests[2].command, 'get_update_channel')
  s.requests[2].resolve('stable')
  await tick()
  s.requests[3].resolve([beta])
  await opening
  assert.equal(s.dialog.next.hidden, true)
  s.dialog.cancel.click()
  const check = s.checkForUpdates(true)
  assert.equal(s.requests[4].command, 'get_update_channel')
  s.requests[4].resolve('stable')
  await tick()
  s.requests[5].resolve(beta)
  await check
  s.showUpdate()
  assert.equal(s.dialog, null)
  assert.equal(s.el('menu-update').hidden, true)
})

test('switching back to Stable offers an older build only through Other versions', async () => {
  const s = menuFixture('beta')
  s.boot.appVersion = '1.1.4-beta.3'
  const change = s.changeUpdateChannel('stable')
  s.requests[0].resolve('stable')
  await tick()
  const older = { ...stable, currentVersion: s.boot.appVersion, latestVersion: '1.1.3', updateAvailable: false }
  s.requests[1].resolve(older)
  await change
  assert.equal(s.el('update-result').textContent, 'Other versions > Stable v1.1.3')
  assert.equal(s.el('menu-update').hidden, true)
  assert.equal(s.el('update-banner').hidden, true)
  assert.equal(s.el('channel-stable').style.backgroundColor, 'var(--accent)')
  assert.equal(s.el('channel-beta').style.backgroundColor, '')
  const dialog = await open(s, [older])
  assert.match(dialog.innerHTML, /Updates · <bdi>Stable/)
  assert.equal(dialog.picker.options[1].text, 'v1.1.3 · Stable')
  dialog.picker.choose('1.1.3')
  dialog.next.click()
  assert.match(dialog.status.textContent, /Older versions/)
  assert.equal(s.requests.length, 3)
  dialog.next.click()
  await tick()
  assert.equal(s.requests[3].args.version, 'v1.1.3')
  assert.deepEqual(structuredClone(s.requests[3].args.approval), { channel: 'stable', version: '1.1.3' })
  s.requests[3].resolve({})
})

test('a failed check on Beta can retry and offer a Stable release without changing channels', async () => {
  const s = menuFixture('stable')
  const change = s.changeUpdateChannel('beta')
  s.requests[0].resolve('beta')
  await tick()
  s.requests[1].reject('offline')
  await change
  assert.equal(s.el('channel-beta')['aria-checked'], 'true')
  assert.equal(s.el('update-result').textContent, 'offline')
  assert.equal(s.el('menu-update').hidden, true)
  const retry = s.checkForUpdates(true)
  s.requests[2].resolve({ ...beta, prerelease: false, latestVersion: '1.1.4' })
  await retry
  s.showUpdate()
  assert.match(s.dialog.innerHTML, /class="badge">Stable[^]*Updates · <bdi>Beta/)
  assert.match(s.el('update-banner').innerHTML, /class="badge">Stable/)
})

test('channel changes respect busy gates, manual installs, and an open confirmation', async () => {
  const s = fixture()
  for (const key of ['editingProfile', 'modsBusy', 'setupBusy', 'starting', 'runtimeBusy', 'updateInstalling']) {
    s[key] = true
    await s.changeUpdateChannel('beta')
    s[key] = false
  }
  s.boot.platform = { updateMode: 'manual', archive: 'fixture.zip' }
  assert.doesNotMatch(s.updateMenu(), /channel-(?:stable|beta)/)
  await s.changeUpdateChannel('beta')
  s.boot.platform.updateMode = 'automatic'
  await s.changeUpdateChannel('stable')
  assert.equal(s.requests.length, 0)
  const dialog = await open(s)
  dialog.picker.choose('0.6.2')
  dialog.next.click()
  await s.changeUpdateChannel('beta')
  assert.equal(s.requests.length, 1)
})
