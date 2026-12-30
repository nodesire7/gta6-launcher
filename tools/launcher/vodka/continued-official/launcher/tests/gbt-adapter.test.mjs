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
  id, name: id, recommended: id === 'vodka-continued', secondaryRecommended: id === 'morebetter',
  installed, version: installed ? '1.0.2' : '',
  repo: 'example.invalid/<repo>', root: 'D:\\Game\\<folder>',
})

test('track order keeps selection, installed and hardware recommendation without mutating bootstrap', () => {
  const tracks = [track('amd', false), track('nvidia', false), track('vodka'), track('vodka-continued')]
  const data = { track: 'vodka-continued', tracks }
  assert.equal(model.activeTrack(data), tracks[3])
  // AMD and Larp have equal rank here. Keep their original relative order.
  assert.deepEqual([...model.trackOrder(data)], [tracks[3], tracks[2], tracks[0], tracks[1]])
  assert.equal(tracks[0].id, 'amd')
  assert.equal(model.displayVersion(tracks[0]), '未安装')
})

test('GPU picks precede unrelated installed tracks without displacing a manual choice', () => {
  const tracks = [track('nvidia'), track('vodka'), track('morebetter', false), track('vodka-continued', false)]
  const data = { track: 'vodka', gpuVendor: 'Nvidia', tracks }
  assert.deepEqual([...model.trackOrder(data)], [tracks[1], tracks[3], tracks[2], tracks[0]])
  assert.deepEqual(tracks.map(item => item.id), ['nvidia', 'vodka', 'morebetter', 'vodka-continued'])
})

test('recommendations and the active track are independently visible on NVIDIA and AMD', () => {
  const data = { track: 'vodka-continued', gpuVendor: 'Nvidia',
    tracks: [track('vodka'), track('morebetter'), track('vodka-continued')] }
  const state = { boot: { tracks: data }, config: { paths: {} } }
  const { renderTracks } = module('gbt-tracks', {
    './gbt-bridge': module('gbt-bridge', { './ui': ui }), './state': { state },
    './gbt-model': model, './ui': ui, './controls': { icons: {} },
  })
  const rows = () => renderTracks().match(/<article [\s\S]*?<\/article>/g)
  const nvidia = rows()
  assert.match(nvidia[0], /data-track-id="vodka-continued"[^>]*aria-current="true"[\s\S]*当前线路[\s\S]*N 卡首选/)
  assert.match(nvidia[1], /data-track-id="morebetter"[\s\S]*N 卡次选/)
  assert.doesNotMatch(nvidia[2], /gbt-recommendation/)
  data.track = 'morebetter'
  assert.match(rows()[0], /当前线路[\s\S]*N 卡次选/)
  data.track = 'vodka-rdna'
  data.gpuVendor = 'Amd'
  data.tracks = [track('amd'), track('vodka-rdna'), { ...track('victory', false), recommended: true }]
  const amd = rows()
  assert.match(amd[0], /data-track-id="vodka-rdna"[^>]*aria-current="true"/)
  assert.match(amd[1], /data-track-id="victory"[\s\S]*A 卡首选/)
  assert.doesNotMatch(renderTracks(), /N 卡|次选/)
})

test('network requests never send credentials to another endpoint or a non-custom mode', () => {
  const saved = { mode: 'custom', url: 'socks5://127.0.0.1:1080', hasCredentials: true }
  assert.equal(model.networkRequest(saved, 'custom', saved.url).keepCredentials, true)
  assert.equal(model.networkRequest(saved, 'custom', 'socks5://127.0.0.1:2080').keepCredentials, false)
  for (const mode of ['system', 'fastgithub', 'auto', 'direct']) {
    const config = model.networkRequest(saved, mode, 'socks5://user:pw@proxy:1080')
    assert.equal(config.mode, mode)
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
  const primary = ['Play', 'Settings', 'Multiplayer', 'Saves', 'Mods', 'System']
  registerTracks(pages, primary)
  assert.equal(primary.length, 6)
  state.boot.tracks = { track: 'vodka-continued' }
  registerTracks(pages, primary)
  registerTracks(pages, primary)
  assert.deepEqual(primary, ['Play', 'Tracks', 'Settings', 'Multiplayer', 'Saves', 'Mods', 'Extensions', 'System'])
  assert.equal(pages.Settings.page, 'official')
  state.foreignTrack = true
  const foreign = ['Play', 'Settings', 'Multiplayer', 'Saves', 'Mods', 'System']
  registerTracks(pages, foreign)
  assert.deepEqual(foreign, ['Play', 'Tracks', 'Settings', 'Saves', 'Mods', 'Extensions', 'System'])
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
  const ids = [...html.matchAll(/data-tool="([^"]+)"/g)].map(match => match[1])
  assert.deepEqual(ids.slice(0, 4), ['menyoo', 'trainer', 'kerosene', 'gta6master'])
  assert.equal(ids.length, 12)
  assert.equal(new Set(ids).size, 12)
  assert.equal((html.split('<h2>配套工具</h2>')[0].match(/修改器<\/h3>/g) || []).length, 4)
  assert.match(html, /data-tool-id="vicehook"[^>]+disabled/)
  assert.doesNotMatch(html, /data-tool-id="vise"[^>]+disabled/)
  await manageExtension(current, 'vise')
  assert.deepEqual(calls.at(-1), ['vodka', 'extra-trainer-toggle', 'vise', 'off'])
})

async function networkDialog(saved) {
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
        if (data.operation === 'get' && !saved) throw new Error('credentials could not be read')
        return data.operation === 'test' ? '连接正常' : saved
      },
    },
  }, { document })
  const result = network.openNetwork()
  await new Promise(resolve => setImmediate(resolve))
  return { dialog, fields, requests, result }
}

test('the shared updater dialog restores FastGithub and automatic mode and masks custom drafts on switch', async () => {
  for (const [mode, note] of [['fastgithub', /FastGithub.*无需安装.*第三方镜像.*其他站点/], ['auto', /优先使用系统代理.*FastGithub.*镜像测速/]]) {
    const { dialog, fields, requests, result } = await networkDialog({ mode, url: '', hasCredentials: false })
    assert.match(dialog.innerHTML, /中文启动器.*所有线路.*更新检查.*更新包下载/)
    assert.deepEqual([...dialog.innerHTML.matchAll(/<option value="([^"]+)"/g)].map(m => m[1]),
      ['system', 'fastgithub', 'auto', 'direct', 'custom'])
    const select = fields.get('#gbt-mode')
    const url = fields.get('#gbt-url')
    assert.equal(select.value, mode)
    assert.match(fields.get('#gbt-mode-note').textContent, note)
    assert.equal(fields.get('#gbt-custom').hidden, true)
    select.value = 'custom'
    select.onchange()
    assert.equal(fields.get('#gbt-custom').hidden, false)
    url.value = 'http://user:pw@127.0.0.1:7890'
    fields.get('[data-network="show"]').onclick()
    assert.equal(url.type, 'text')
    select.value = mode
    select.onchange()
    assert.equal(url.type, 'password')
    assert.equal(fields.get('#gbt-custom').hidden, true)
    await fields.get('[data-network="test"]').onclick()
    assert.equal(fields.get('[role=status]').textContent, '连接正常')
    await fields.get('[data-network="save"]').onclick()
    assert.equal(await result, true)
    assert.equal(url.value, '')
    assert.deepEqual(requests.slice(1).map(([action, data]) => [action, data.operation, { ...data.config }]),
      ['test', 'save'].map(op => ['gbt_network', op, { mode, url: '', keepCredentials: false }]))
  }
})

test('damaged network settings are recoverable without overwriting until the user saves', async () => {
  for (const command of ['cancel', 'save']) {
    const { dialog, fields, requests, result } = await networkDialog()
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
    }, { document: { getElementById: () => frame }, window: { setTimeout() {}, location: { reload: () => actions.push('reload') } } })
    await setupMultitrack()
    listener({ target: { closest: () => ({ dataset: { gbt: 'select', track: 'vodka' } }) } })
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(actions, manual ? [] : ['flush', 'stop', 'select vodka', 'reload'])
  }
})

test('manual update joins the background check and ignores stale results after proxy changes', async () => {
  let click, timer
  const pending = []
  const notices = []
  const checks = module('gbt-self-update', {
    '@tauri-apps/api/core': { invoke: () => new Promise((resolve, reject) => pending.push({ resolve, reject })) },
    './state': { state: {} },
    './feedback': { setNotice: (...args) => notices.push(args) },
  }, {
    document: { addEventListener: (_, callback) => { click = () => callback({ target: { closest: () => true } }) } },
    window: { setTimeout: fn => { timer = fn } },
  })
  checks.setupSelfUpdate()
  timer()
  click()
  assert.equal(pending.length, 1)
  pending[0].reject('代理不可用')
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(notices.at(-1), ['代理不可用', true])
  click()
  checks.resetUpdateCheck()
  click()
  assert.equal(pending.length, 3)
  pending[1].resolve({ tag: '' })
  await new Promise(resolve => setImmediate(resolve))
  assert.match(notices.at(-1)[0], /正在检查/)
  pending[2].resolve({ tag: '' })
  await new Promise(resolve => setImmediate(resolve))
  assert.match(notices.at(-1)[0], /已是最新版本/)
})

test('background translation has separate progress and never blocks or duplicates Play', async () => {
  const current = track('vodka-continued')
  const state = { boot: { tracks: { track: current.id, tracks: [current] } }, gbtBusy: false }
  const host = { classList: { toggle() {} } }
  let finish
  const calls = []
  const { prepareTranslation, translationProgress, checkTranslation } = module('gbt-tracks', {
    './state': { state }, './gbt-model': model,
    './gbt-bridge': { bridge: async () => ({ ready: false }) },
    '@tauri-apps/api/core': { invoke: (action, args) => {
      calls.push([action, args.track])
      return new Promise(resolve => { finish = resolve })
    } },
  }, { document: { getElementById: () => host } })
  const background = prepareTranslation(current)
  await new Promise(resolve => setImmediate(resolve))
  await prepareTranslation(current, true)
  translationProgress('下载 46%')
  await checkTranslation()
  assert.match(host.textContent, /46%/)
  assert.deepEqual(calls, [['gbt_prepare_zh', current.id]])
  assert.equal(state.gbtBusy, false)
  finish('已恢复')
  await background
  assert.equal(host.textContent, '已恢复')
})

function translationRetries() {
  const current = track('vodka-continued')
  const tracks = { track: current.id, tracks: [current, track('vodka')] }
  const host = { classList: { toggle() {} } }
  const timers = new Map()
  const pending = []
  const checks = []
  let sequence = 0
  const window = {
    setTimeout(fn, delay) {
      timers.set(++sequence, { fn, delay })
      return sequence
    },
    clearTimeout(id) { timers.delete(id) },
  }
  const api = module('gbt-tracks', {
    './state': { state: { boot: { tracks }, gbtBusy: false } }, './gbt-model': model,
    './gbt-bridge': { bridge: async action => {
      checks.push(action)
      return { ready: false }
    } },
    '@tauri-apps/api/core': { invoke: (action, { track }) => new Promise((resolve, reject) => {
      pending.push({ action, track, resolve, reject })
    }) },
  }, { document: { getElementById: () => host }, window })
  const settle = () => new Promise(resolve => setImmediate(resolve))
  async function advance(delay) {
    assert.equal(timers.size, 1)
    const [[id, job]] = timers
    assert.equal(job.delay, delay)
    timers.delete(id)
    job.fn()
    await settle()
  }
  async function fail() {
    pending.at(-1).reject('[VODKA_CONTINUED_ZH_PENDING] 中文包尚未发布')
    await settle()
  }
  return { api, current, tracks, pending, checks, timers, host, settle, advance, fail }
}

test('translation retries back off while the package is missing and stop after publication', async () => {
  const { api, current, pending, timers, host, settle, advance, fail } = translationRetries()
  const initial = api.prepareTranslation(current)
  await settle()
  for (const delay of [60_000, 300_000, 900_000, 1_800_000]) {
    const count = pending.length
    await fail()
    await advance(delay)
    assert.equal(pending.length, count + 1)
    assert.equal(pending.at(-1).action, 'gbt_prepare_zh')
    assert.equal(pending.at(-1).track, current.id)
  }
  pending.at(-1).resolve('已恢复中文')
  await initial
  await settle()
  assert.equal(host.textContent, '已恢复中文')
  api.retryTranslation()
  await settle()
  assert.equal(timers.size, 0)
  assert.equal(pending.length, 5)
})

test('changing tracks or versions invalidates a pending translation retry', async () => {
  for (const update of [false, true]) {
    const { api, current, tracks, pending, checks, timers, settle, advance, fail } = translationRetries()
    void api.prepareTranslation(current)
    await settle()
    await fail()
    if (update) tracks.tracks[0] = { ...current, version: '1.1.2' }
    else tracks.track = 'vodka'
    await advance(60_000)
    assert.deepEqual(checks, ['vodka-continued-zh-status'])
    assert.equal(pending.length, 1)
    assert.equal(timers.size, 0)
  }
})

test('a new proxy during a download retries only after failure, then restores backoff', async () => {
  const { api, current, pending, timers, settle, advance, fail } = translationRetries()
  void api.prepareTranslation(current)
  await settle()
  api.retryTranslation()
  await settle()
  assert.equal(timers.size, 0)
  assert.equal(pending.length, 1)
  await fail()
  await advance(0)
  assert.equal(pending.length, 2)
  await fail()
  assert.equal(timers.size, 1)
  assert.equal([...timers.values()][0].delay, 60_000)
})

test('changing proxies retries a failed translation immediately without overlapping attempts', async () => {
  const { api, current, pending, timers, host, settle, fail } = translationRetries()
  void api.prepareTranslation(current)
  await settle()
  await fail()
  assert.equal(timers.size, 1)
  api.retryTranslation()
  api.retryTranslation()
  await settle()
  assert.equal(timers.size, 0)
  assert.equal(pending.length, 2)
  assert.equal(pending[1].track, current.id)
  pending[1].resolve('中文已就绪')
  await settle()
  assert.equal(host.textContent, '中文已就绪')
  assert.equal(timers.size, 0)
})

test('standalone route controls preserve the active renderer and only pass a catalog key', async () => {
  const calls = []
  const data = {
    tracks: [track('vodka-continued')], track: 'vodka-continued',
    nativeRoutes: [{
      id: 'enginehook', name: 'EngineHook', variants: [
        { id: 'nvidia', label: 'NVIDIA', latest: '3.3', root: 'enginehook/nvidia', canInstall: true },
        { id: 'zh', label: '中文包', latest: 'v3.3.1-zh', root: '<not HTML>', canInstall: true, space: '190 GB' },
      ],
    }, { id: 'tequila', name: 'Tequila', installed: true, canOpen: true, latest: 'v1.0.0' }],
  }
  const state = { boot: { tracks: data } }
  let yes = false
  const tab = module('gbt-native', {
    './state': { state }, './ui': ui,
    './views': { views: { renderPane() {} } }, './feedback': { setNotice() {} },
    './confirm': { confirmAction: async () => yes },
    './gbt-bridge': {
      button: module('gbt-bridge', { './ui': ui }).button,
      workspace: (...args) => { calls.push(args); return '' }, bridge: () => data,
    },
  })
  assert.equal(tab.nativePage(data), '')
  tab.switchGroup('routes-native', '', data)
  tab.switchGroup('routes-edition', 'zh', data)
  assert.match(tab.nativePage(data), /v3\.3\.1-zh/)
  assert.match(tab.nativePage(data), /190 GB/)
  assert.doesNotMatch(tab.nativePage(data), /<not HTML>/)
  await tab.nativeOperation('native-install', data)
  assert.deepEqual(calls, [])
  yes = true
  await tab.nativeOperation('native-install', data)
  assert.deepEqual(calls, [['enginehook', 'native-install', 'zh']])
  tab.switchGroup('routes-project', 'tequila', data)
  await tab.nativeOperation('native-check', data)
  assert.deepEqual(calls[1], ['tequila', 'native-check', ''])
  assert.equal(data.track, 'vodka-continued')
  tab.switchGroup('routes-shared', '', data)
  assert.equal(tab.nativePage(data), '')
})
