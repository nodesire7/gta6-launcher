import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

// Load the production adapter against lightweight Tauri stubs so the suite cannot touch game files.
function module(name, dependencies = {}, globals = {}) {
  const source = readFileSync(new URL(`../src/${name}.ts`, import.meta.url), 'utf8')
  const exports = {}
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  })
  runInNewContext(outputText, { exports, require: specifier => dependencies[specifier] ?? {}, ...globals })
  return exports
}

const model = module('gbt-model')
const ui = module('ui')
const track = (id, installed = true) => ({
  id, name: id, recommended: id === 'nvidia', installed, version: installed ? '1.0.2' : '',
  repo: 'example.invalid/<repo>', root: 'D:\\Game\\<folder>',
})

test('track order keeps selection, installed and hardware recommendation without mutating bootstrap', () => {
  const tracks = [track('amd', false), track('nvidia', false), track('vodka'), track('vodka-continued')]
  const data = { track: 'vodka-continued', tracks }
  assert.equal(model.activeTrack(data), tracks[3])
  assert.deepEqual([...model.trackOrder(data)], [tracks[3], tracks[2], tracks[1], tracks[0]])
  assert.equal(tracks[0].id, 'amd')
  assert.equal(model.displayVersion(tracks[0]), '未安装')
})

test('network modes do not copy credentials between endpoints or retain URLs in direct and system mode', () => {
  const saved = { mode: 'custom', url: 'socks5://127.0.0.1:1080', hasCredentials: true }
  assert.equal(model.networkRequest(saved, 'custom', saved.url).keepCredentials, true)
  assert.equal(model.networkRequest(saved, 'custom', 'socks5://127.0.0.1:2080').keepCredentials, false)
  for (const mode of ['system', 'direct']) {
    const config = model.networkRequest(saved, mode, 'socks5://user:pw@proxy:1080')
    assert.equal(config.url, '')
    assert.equal(config.keepCredentials, false)
  }
  for (const scheme of ['http', 'socks', 'socks4', 'socks4a', 'socks5', 'socks5h']) {
    const url = scheme + '://127.0.0.1:7890'
    assert.equal(model.networkRequest(saved, 'custom', ' ' + url + ' ').url, url)
  }
  for (const url of ['', 'host:port', 'javascript:alert(1)', 'https://mirror.example/']) {
    assert.throws(() => model.networkRequest(saved, 'custom', url))
  }
})

test('workspace requests preserve the track and game directory as separate arguments', async () => {
  const calls = []
  const { workspace } = module('gbt-bridge', {
    '@tauri-apps/api/core': { invoke: (name, args) => calls.push([name, args]) },
    './state': { state: { config: { paths: { gameDir: 'D:\\数据\\Game Files' } } } },
  })
  await workspace('vodka', 'extra-trainer-toggle', 'vise', 'off')
  assert.equal(calls[0][0], 'gbt_action')
  assert.equal(calls[0][1].action, 'workspace')
  assert.equal(calls[0][1].game, 'D:\\数据\\Game Files')
  assert.deepEqual(JSON.parse(calls[0][1].arg), { track: 'vodka', op: 'extra-trainer-toggle', value: 'vise', key: 'off' })
})

test('release checks keep unsupported Chinese installs intact and install only the confirmed VODKA version', async () => {
  let offer
  const calls = []
  const { installTrack } = module('gbt-tracks', {
    './gbt-bridge': {
      workspace: (...args) => { calls.push(args); return offer },
      bridge: () => assert.fail('unexpected fallback to generic installer'), choose: () => {},
    },
    './gbt-model': model, './ui': ui, './confirm': { confirmAction: () => true },
  })
  offer = { tag: 'v0.8', zhSupported: false }
  await installTrack(track('morebetter'))
  assert.deepEqual(calls, [['morebetter', 'offer', 'manual']])
  offer = { tag: 'v0.9.1' }
  await installTrack(track('vodka'))
  assert.deepEqual(calls.at(-1), ['vodka', 'install-vodka', 'v0.9.1'])
})

test('tracks and extensions join the original page registry once, and Continued keeps official settings', () => {
  const state = { boot: {} }
  const pages = { Settings: { page: 'official' } }
  const { registerTracks } = module('gbt', {
    './state': { state }, './controls': { icons: {} }, './gbt-settings': { trackSettingsPage: () => 'other' },
  })
  const primary = ['Play', 'Settings', 'Saves', 'Mods', 'System']
  registerTracks(pages, primary)
  assert.equal(primary.length, 5)
  state.boot.tracks = { track: 'vodka-continued' }
  registerTracks(pages, primary)
  registerTracks(pages, primary)
  assert.deepEqual(primary, ['Play', 'Tracks', 'Settings', 'Saves', 'Mods', 'Extensions', 'System'])
  assert.equal(pages.Settings.page, 'official')
  state.foreignTrack = true
  registerTracks(pages, ['Play', 'Settings', 'Saves', 'Mods', 'System'])
  assert.equal(pages.Settings.page, 'other')
})

test('untrusted track metadata is escaped and Delusion is installed separately', () => {
  const state = { boot: { tracks: { track: 'vodka', tracks: [track('vodka'), track('lowvram', false)],
    delusion: { installed: false } } }, config: { paths: { gameDir: 'D:\\<dir>' } } }
  const { renderTracks } = module('gbt-tracks', {
    './gbt-bridge': module('gbt-bridge', { './ui': ui }), './state': { state },
    './gbt-model': model, './ui': ui, './controls': { icons: {} },
  })
  const html = renderTracks()
  assert.match(html, /data-gbt="delusion-install"/)
  assert.match(html, /data-gbt="zh-repair"/)
  assert.doesNotMatch(html, /<(repo|folder|dir)>/)
})

test('unsupported extensions remain disabled and supported extensions use the selected track', async () => {
  const current = track('vodka')
  const calls = []
  const state = { boot: { tracks: { track: 'vodka', tracks: [current] } } }
  const { refreshExtensions, extensionsPage, manageExtension } = module('gbt-extensions', {
    './gbt-bridge': {
      bridge: () => ({ vise: '已启用' }), button: () => '', choose: () => 'off',
      workspace: (...args) => { calls.push(args); return { enabled: true, canToggle: true } },
    },
    './gbt-model': model, './ui': ui, './state': { state }, './views': { views: { renderPane() {} } },
  })
  await refreshExtensions(current)
  const html = extensionsPage.render()
  assert.match(html, /data-tool-id="vicehook"[^>]+disabled/)
  assert.doesNotMatch(html, /data-tool-id="vise"[^>]+disabled/)
  await manageExtension(current, 'vise')
  assert.deepEqual(calls.at(-1), ['vodka', 'extra-trainer-toggle', 'vise', 'off'])
})

test('damaged network settings are recoverable without overwriting until the user saves', async () => {
  for (const command of ['cancel', 'save']) {
    const requests = []
    const fields = new Map()
    const dialog = {
      setAttribute() {}, remove() {}, showModal() {},
      querySelector(key) {
        if (!fields.has(key)) fields.set(key, { classList: { remove() {}, add() {} }, setAttribute() {} })
        return fields.get(key)
      },
      close(result) { this.returnValue = result; this.onclose() },
    }
    const document = { createElement: () => dialog, body: { append() {} } }
    const network = module('gbt-network', {
      './gbt-model': model,
      '@tauri-apps/api/core': {
        invoke: async (action, data) => {
          requests.push([action, data])
          if (data.operation === 'get') throw new Error('credentials could not be read')
        },
      },
    }, { document })
    const result = network.openNetwork()
    await new Promise(resolve => setImmediate(resolve))
    assert.match(dialog.innerHTML, /role="alert"[^>]*>无法读取/)
    assert.equal(fields.get('#gbt-mode').value, 'system')
    assert.equal(requests.length, 1)
    fields.get('#gbt-mode').value = 'custom'
    fields.get('#gbt-url').value = 'socks5://user:pw@127.0.0.1:1080'
    await fields.get('[data-network="test"]').onclick()
    assert.equal(requests[1][1].operation, 'test')
    await fields.get(`[data-network="${command}"]`).onclick()
    assert.equal(await result, command === 'save')
    assert.equal(fields.get('#gbt-url').value, '')
    assert.equal(requests.filter(([, data]) => data.operation === 'save').length, command === 'save' ? 1 : 0)
  }
})

test('switching waits for settings and cancels background components without interrupting a manual install', async () => {
  for (const manual of [false, true]) {
    const actions = []
    const state = {
      boot: { tracks: { track: 'vodka-continued', tracks: [track('vodka-continued'), track('vodka')] } },
      runtimeBusy: manual,
      runtimeAuto: { active: !manual, stop: async () => actions.push('stop') },
    }
    let listener
    const frame = { addEventListener: (name, fn) => { if (name === 'click') listener = fn } }
    const { setupMultitrack } = module('gbt', {
      './state': { state }, './gbt-model': model, './views': { views: { updateChrome() {} } },
      './feedback': { setNotice() {} }, './render': { isBusyProcess: () => false },
      './gbt-self-update': { setupSelfUpdate() {} },
      '@tauri-apps/api/event': { listen() {} },
      './flush': { flushPendingWrites: async () => actions.push('flush') },
      './gbt-bridge': { bridge: async (action, id) => actions.push(action + ' ' + id) },
    }, { document: { getElementById: () => frame }, window: { location: { reload: () => actions.push('reload') } } })
    await setupMultitrack()
    listener({ target: { closest: () => ({ dataset: { gbt: 'select', track: 'vodka' } }) } })
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(actions, manual ? [] : ['flush', 'stop', 'select vodka', 'reload'])
  }
})
