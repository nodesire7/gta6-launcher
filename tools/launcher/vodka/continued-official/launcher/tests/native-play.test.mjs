import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { preparesShaders } from '../src/shaderStats.ts'
import { nativeBlocked, pathsReady, pathFields } from '../src/controls.ts'
import { launcherScript, statements } from './launcher-source.mjs'

const functions = ['actionbar', 'activityText', 'isBusyProcess', 'profileEditBlocked', 'launchNative',
  'runAction', 'stopProcess', 'handleProcessStatus', 'showNativeFailure', 'refreshNativeMenuKey', 'updateActionbar', 'refreshReady', 'playHeading', 'isPlaying', 'getTopbarSubtitle', 'updateHomeFacts']
const script = launcherScript(statements.filter(node => functions.includes(node.name?.text))
  .map(node => node.getText().replace(/^export /, '')).join('\n'))

function fixture() {
  const controls = {}
  const s = {
    boot: { nativePlay: true }, config: { activeProfile: '<Test>', paths: { gameDir: 'Game' } },
    ready: false, pathStates: { gameDir: { state: 'ok' } }, updateRevision: 1,
    updateChrome() {}, renderPane() {}, updateMenu: () => '', updateTopbarLiveChip() {}, mirrorHome() {},
    icons: {}, firstRunReady: () => false, firstRunPlayHint: () => '', shadersReady: () => false,
    playWhenDone: () => false, setPlayWhenDone() {}, focusAfterStart: false,
    el: key => controls[key] ??= { classList: { toggle() {} }, hidePopover() {} },
    nativeBlocked, pathFields, pathsReady, preparesShaders, lastFacts: new WeakMap(),
    t: (text, key) => text.replace('{0}', key), tx: text => text, esc: text => text.replaceAll('<', '&lt;'),
    commands: [], notices: [], prompts: [],
    async confirmAction(...args) { s.prompts.push(args); return true },
    async flushPendingWrites() { s.commands.push('flush') },
    async invoke(command, args) {
      if (command === 'native_menu_key') return s.liveKey
      s.commands.push(command)
      s.args = args
    },
    setNotice(...args) { s.notices.push(args) },
  }
  vm.runInNewContext(script, s)
  return s
}

test('optional menu only with native package, regular Play stays separate', () => {
  const s = fixture()
  assert.match(s.actionbar(), /data-action="native-play"/)
  assert.match(s.actionbar(), /data-process="play"/)
  s.updateActionbar()
  assert.equal(s.el('native-play').disabled, false)
  assert.equal(s.el('topbar-launch').disabled, true)
  delete s.boot.nativePlay
  assert.match(s.actionbar(), /id="native-play" hidden disabled/)
  s.updateActionbar()
  assert.equal(s.el('native-play').hidden, true)
  assert.equal(s.el('native-play').disabled, true)
})

test('hosted repair restores separate play in the same launcher only when its own files are complete', async () => {
  for (const kind of ['shaders', 'play']) {
    for (const installed of [false, true]) {
      const s = fixture()
      s.boot.nativePlay = false
      s.config.launch = { renderer: 'native' }
      s.process = { kind, active: true }
      s.telemetry = {}
      s.shaderStats = {}
      s.finishPreparation = () => false
      s.showProcessResult = s.refreshSaveSources = s.refreshSettings = s.refreshBindings = s.reportCrash = () => {}
      s.updateChrome = s.updateActionbar
      s.invoke = async command => {
        s.commands.push(command)
        return installed
      }
      s.handleProcessStatus({ kind, active: false })
      await new Promise(resolve => setImmediate(resolve))
      assert.deepEqual(s.commands, ['native_play_available'])
      assert.equal(s.boot.nativePlay, installed)
      assert.equal(s.el('native-play').hidden, !installed)
      assert.equal(s.el('native-play').disabled, !installed)
    }
  }
})

test('native play requires consent and flushes the active profile without requiring a regular core', async () => {
  const s = fixture()
  await s.runAction('native-play')
  assert.equal(s.prompts.length, 1)
  assert.match(s.prompts[0][1], /&lt;Test>.*saves are separate/)
  assert.deepEqual(s.commands, ['flush', 'play_native'])
  assert.equal(s.args.config, s.config)
  assert.equal(s.starting, false)
  const cancel = fixture()
  cancel.confirmAction = async () => false
  await cancel.launchNative()
  assert.deepEqual(cancel.commands, [])
})

test('only a confirmed, saved keyboard file can be shared with the separate native game', async () => {
  const setup = () => {
    const s = fixture()
    s.bindingsState = { enabled: true }
    s.bindingsSource = { path: 'Controls.ini', digest: 'saved' }
    return s
  }
  const off = setup()
  await off.launchNative()
  assert.equal(off.prompts[0][4].checked, false)
  assert.match(off.prompts[0][4].label, /In-game edits/)
  assert.equal(off.args.sharedBindings, undefined)
  for (const overrides of [{ bindingsError: 'bad' }, { bindingsSource: { digest: null } },
    { bindingsState: { enabled: false } }, { bindingsLoading: true }]) {
    const s = Object.assign(setup(), overrides)
    await s.launchNative()
    assert.equal(s.prompts[0][4], undefined)
    assert.equal(s.args.sharedBindings, undefined)
  }
  const s = setup()
  s.confirmAction = async (...args) => { args[4].checked = true; return true }
  await s.launchNative()
  assert.equal(s.args.sharedBindings.path, 'Controls.ini')
  assert.equal(s.args.sharedBindings.digest, 'saved')
  const pending = setup()
  pending.bindingsSource = { path: 'initial.ini', digest: null }
  pending.bindingsSaveTimer = 1
  pending.flushPendingWrites = async () => { pending.bindingsSource = { path: 'fallback.ini', digest: 'created' } }
  pending.confirmAction = s.confirmAction
  await pending.launchNative()
  assert.equal(pending.args.sharedBindings.path, 'fallback.ini')
  const stale = setup()
  stale.confirmAction = s.confirmAction
  stale.flushPendingWrites = async () => { stale.bindingsSource.digest = 'other' }
  await stale.launchNative()
  assert.equal(stale.commands.includes('play_native'), false)
  assert.match(stale.notices.at(-1)[0], /Reload/)
})

test('the separate native action follows the renderer gate even after confirmation', async () => {
  for (const [arch, os, reason] of [
    ['rdna2', '10.0.26100', 'Radeon'],
    ['rdna3', '10.0.26100', 'Radeon'],
    ['ada', '10.0.19044', '22H2'],
  ]) {
    const s = fixture()
    s.hardware = { arch, os }
    s.updateActionbar()
    assert.equal(s.el('native-play').disabled, true)
    assert.ok(s.el('native-play').title.includes(reason))
    await s.launchNative()
    assert.deepEqual(s.commands, [])
    s.hardware = { arch: 'ada', os: '10.0.26100' }
    s.updateActionbar()
    assert.equal(s.el('native-play').disabled, false)
    assert.equal(s.el('native-play').title, '')
    s.confirmAction = async () => {
      s.hardware = { arch, os }
      return true
    }
    await s.launchNative()
    assert.deepEqual(s.commands, [])
  }
})

test('native button and action reject busy, unconfigured and unsupported states', async () => {
  for (const invalid of [
    { boot: {} }, { boot: { nativePlay: true, platform: { importPath: 'pending' } } },
    { starting: true }, { benchmarkActive: true }, { process: { active: true } },
    { runtimeAuto: { active: true } }, { modsBusy: true }, { runtimeBusy: true },
    { editingProfile: true }, { setupBusy: true }, { updateInstalling: true },
    { firstRunPending: true, boot: { firstRun: true, nativePlay: true } }, { pathStates: { gameDir: { state: 'error' } } },
  ]) {
    const s = Object.assign(fixture(), invalid)
    s.updateActionbar()
    assert.equal(s.el('native-play').disabled, true)
    await s.launchNative()
    assert.equal(s.prompts.length, 0)
    assert.deepEqual(s.commands, [])
  }
})

test('profile, game, update and save changes during confirmation or flush cancel dispatch', async () => {
  for (const change of [
    s => { s.config.activeProfile = 'Other' }, s => { s.config.paths.gameDir = 'Other' },
    s => { s.updateRevision++ }, s => { s.process = { active: true } },
    s => { s.runtimeBusy = true }, s => { s.pathStates.gameDir.state = 'checking' },
  ]) {
    for (const phase of ['confirmAction', 'flushPendingWrites']) {
      const s = fixture()
      s[phase] = async () => { change(s); return true }
      await s.launchNative()
      assert.deepEqual(s.commands, [])
    }
  }
  const s = fixture()
  s.flushPendingWrites = async () => { throw new Error('disk full') }
  await s.launchNative()
  assert.deepEqual(s.commands, [])
  assert.match(s.notices[0][0].message, /disk full/)
  assert.equal(s.starting, false)
})

test('hosted play waits for the game before showing elapsed playtime', () => {
  for (const prepare of [false, true]) {
    const s = fixture()
    let tick = 5
    s.formatDuration = () => '00:01'
    s.resetLiveMetrics = () => { s.telemetry = { startedAt: tick++ } }
    s.ShaderStats = class {}
    s.reportCrash = () => {}
    const waiting = { active: true, kind: 'play', waitingForGame: true }
    s.handleProcessStatus({ ...waiting, message: 'Starting Play' })
    assert.equal(s.activityText(), 'Starting…')
    assert.equal(s.playHeading()[0], 'Starting…')
    assert.equal(s.telemetry.startedAt, null)
    s.handleProcessStatus({ ...waiting, message: 'Downloading the native renderer…' })
    assert.equal(s.telemetry.startedAt, null)
    if (prepare) {
      s.handleProcessStatus({ ...waiting, preparing: true, message: 'Preparing shaders' })
      assert.equal(s.activityText(), 'Preparing shaders')
      assert.ok(s.telemetry.startedAt)
    }
    const next = tick
    s.handleProcessStatus({ active: true, kind: 'play', message: 'Game running' })
    assert.equal(s.telemetry.startedAt, next)
    assert.equal(s.playHeading()[0], 'Playing')
    s.handleProcessStatus({ active: true, kind: 'play', message: 'PROGRESS 2/5' })
    assert.equal(s.telemetry.startedAt, next)
  }
})

test('native startup stays stoppable without claiming the game is running', async () => {
  const s = fixture()
  s.handleProcessStatus({ native: true, active: true, kind: 'play', waitingForGame: true })
  assert.equal(s.activityText(), 'Starting…')
  assert.equal(s.playHeading()[0], 'Starting…')
  assert.equal(s.playHeading()[1], '')
  await s.runAction('topbar-launch')
  assert.deepEqual(s.commands, ['stop_process'])
  assert.equal(s.activityText(), 'Stopping…')
})

test('concurrent confirmations start only once and native Stop uses the reserved runner', async () => {
  const s = fixture()
  await Promise.all([s.launchNative(), s.launchNative()])
  s.handleProcessStatus({ native: true, active: true, kind: 'play', waitingForGame: true })
  s.handleProcessStatus({ native: true, active: true, kind: 'play' })
  assert.equal(s.activityText(), 'Native game running')
  await s.runAction('topbar-launch')
  assert.deepEqual(s.commands, ['flush', 'play_native', 'stop_process'])
  assert.equal(s.stopping, true)
  s.handleProcessStatus({ native: true, active: false, kind: 'play' })
  assert.equal(s.stopping, false)
  assert.deepEqual(s.notices, [[]])
})

test('native failures identify the next step without exposing helper output', () => {
  for (const [message, expected] of [
    ['resolution', /1920x1080/], ['prepare', /Run native preparation/],
    ['graphics', /graphics driver/], ['rx6000', /RX 6000/], ['game', /No log was identified/],
    ['partial', /incomplete/], ['partial:../private.log', /game folder and native package/],
    ['private', /game folder and native package/], ['', /game folder and native package/],
    ['log:../private.log', /game folder and native package/],
    ['log:play-123.log\nprivate', /game folder and native package/],
    ['log:play-123.log.exe', /game folder and native package/],
  ]) {
    const s = fixture()
    s.handleProcessStatus({ native: true, active: true, kind: 'play' })
    s.handleProcessStatus({ native: true, active: false, kind: 'play', failed: true, message })
    assert.match(s.notices[0][0], expected)
    assert.doesNotMatch(s.notices[0][0], /private|play-123/)
    assert.equal(s.notices[0][1], true)
    assert.equal(s.notices[0][2], undefined)
  }
})

test('partial output preserves the warning and the verified log action', () => {
  const s = fixture()
  s.handleProcessStatus({ native: true, active: false, kind: 'play', failed: true, message: 'partial:play-42.log' })
  const [text, error, actions] = s.notices[0]
  assert.ok(error && text.includes('play-42.log') && text.includes('incomplete'))
  assert.doesNotMatch(text, /play failed|game exited/)
  assert.equal(actions[0].action, 'open-native-logs')
})

test('only a failed native session with a current log offers its own folder', async () => {
  for (const name of ['play-42.log', 'play-42-987654321.log']) {
    const s = fixture()
    const event = { native: true, active: false, kind: 'play', message: 'log:' + name }
    s.handleProcessStatus(event)
    assert.equal(s.notices.length, 0)
    s.handleProcessStatus({ ...event, failed: true })
    const [text, error, actions] = s.notices[0]
    assert.ok(error && text.includes(name) && text.includes('private'))
    assert.equal(actions[0].action, 'open-native-logs')
    s.invoke = async command => { s.commands.push(command); return true }
    await s.runAction(actions[0].action)
    assert.deepEqual(s.commands, ['open_native_logs'])
    assert.equal(s.notices.length, 1)
    s.invoke = async () => { throw new Error('private path') }
    await s.runAction(actions[0].action)
    assert.match(s.notices.at(-1)[0], /%LOCALAPPDATA%/)
    assert.doesNotMatch(s.notices.at(-1)[0], /private path/)
  }
})

test('native action, confirmation, activity and errors have translations in every locale', () => {
  const dir = new URL('../src/locales/', import.meta.url)
  const keys = [...script.matchAll(/\btx?\(['"](Use saved desktop |Play native |Native game |Requires a prepared |Unsupported native |Native play failed\. |Native play log |Native play is |Run native preparation |Native graphics setup |The native game |Could not open the native )([^'"]*)['"]/g)]
  assert.equal(new Set(keys.map(match => match[1] + match[2])).size, 14)
  for (const file of readdirSync(dir).filter(f => f.endsWith('.ts'))) {
    const content = readFileSync(new URL(file, dir), 'utf8')
    for (const [, prefix, suffix] of keys) assert.ok(content.includes(JSON.stringify(prefix + suffix) + ': '), file)
  }
})

test('saved setup with a missing regular core can still run a prepared native package', async () => {
  const s = fixture()
  const invoke = s.invoke
  s.invoke = async (name, { key }) => {
    if (key === 'larpExe') throw new Error('missing core')
  }
  await s.refreshReady()
  assert.equal(s.firstRunPending, true)
  assert.equal(s.ready, false)
  s.updateActionbar()
  assert.equal(s.el('native-play').disabled, false)
  s.invoke = invoke
  await s.launchNative()
  assert.deepEqual(s.commands, ['flush', 'play_native'])
})

test('a delayed game path check must settle before confirming the saved game', async () => {
  for (const ok of [true, false]) {
    const s = fixture()
    let finish
    const pending = new Promise(resolve => { finish = resolve })
    s.pendingPaths = new Set([pending])
    const start = s.launchNative()
    await Promise.resolve()
    assert.equal(s.prompts.length, 0)
    if (ok) s.config.paths.gameDir = 'Changed'
    s.pendingPaths.clear()
    finish(ok)
    await start
    assert.deepEqual(s.commands, [])
  }
})

test('native shows only the key confirmed by this run, including fallback', async () => {
  const s = fixture()
  s.values = { menu_key: 'f1' }
  s.process = { active: true, kind: 'play', native: true }
  assert.equal(s.playHeading()[1], '')
  for (const key of ['F10', 'F1', 'F2', 'F3', 'F4', null, 'F9', 'private', 'F10']) {
    s.liveKey = key
    await s.refreshNativeMenuKey()
    assert.equal(s.playHeading()[1], ['F1', 'F2', 'F3', 'F4', 'F10'].includes(key)
      ? `${key} opens the settings in the game` : '')
  }
  assert.equal(s.getTopbarSubtitle(), s.playHeading()[1])
  s.updateHomeFacts()
  assert.equal(s.el('home-hint').textContent, s.playHeading()[1])
  s.process.native = false
  assert.match(s.getTopbarSubtitle(), /Press F1 in game/)
  assert.match(s.playHeading()[1], /Press F1 in game/)
})

test('a late native hint cannot overwrite the next play session', async () => {
  const s = fixture()
  let finish
  let calls = 0
  s.invoke = () => {
    calls++
    return new Promise(resolve => { finish = resolve })
  }
  s.process = { active: true, kind: 'play', native: true }
  const first = s.refreshNativeMenuKey()
  await s.refreshNativeMenuKey()
  assert.equal(calls, 1)
  s.process = { active: true, kind: 'play', native: true, nativeMenuKey: 'F3' }
  finish('F1')
  await first
  assert.equal(s.playHeading()[1], 'F3 opens the settings in the game')
  s.invoke = async () => { throw new Error('unavailable') }
  await s.refreshNativeMenuKey()
  assert.equal(s.playHeading()[1], '')
})
