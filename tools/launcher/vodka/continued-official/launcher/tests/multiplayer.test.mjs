import assert from 'node:assert/strict'
import test from 'node:test'
import ts from 'typescript'
import { runInNewContext } from 'node:vm'
import { launcherScript, modules } from './launcher-source.mjs'

const file = modules.find(module => module.fileName === 'pages/multiplayer.ts')
const source = file.statements.filter(node => !ts.isImportDeclaration(node)).map(node => node.getText().replace(/^export /, '')).join('\n')
const list = [
  { name: 'Vice <b>RP</b>', description: 'Serious', tags: ['build-any', 'roleplay'], players: 40, maxPlayers: 64, join: '1.2.3.4:30120', fingerprint: 'ab'.repeat(32), mode: 'any' },
  { name: 'Cruise', description: 'Cars and races', tags: ['freeroam'], players: 3, maxPlayers: 32, join: 'cars.example:30120', fingerprint: 'cd'.repeat(32), mode: 'free' },
  { name: 'Cruise story', description: '', tags: [], players: 1, maxPlayers: 32, join: 'cars.example:30120', fingerprint: 'cd'.repeat(32), mode: 'story' },
]

function fixture(fasterMp, more = {}) {
  const calls = [], nodes = {}
  const s = {
    calls, nodes, mods: { fasterMp, noMods: false }, ready: true, config: { launch: { disableNativeMods: false } }, icons: {}, stored: 'Alex',
    t: text => text, tx: text => text, esc: text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
    el: id => nodes[id], isBusyProcess: () => !!s.busy, profileEditBlocked: () => !!s.busy,
    renderPane: () => { s.html = s.render() }, refreshMods: async () => s.renderPane(), saveConfig: async () => calls.push('save'),
    flashSaved() {}, setNotice: text => calls.push(String(text)), installFasterMp: async () => { calls.push('install'); s.mods.fasterMp = s.offline ? s.mods.fasterMp : { installed: true, enabled: true } },
    invoke: async (command, args) => {
      if (command === 'multiplayer_name') return s.stored
      if (command === 'multiplayer_servers') { calls.push('list'); if (s.offline) throw 'offline'; return list }
      calls.push([command, args])
    }, ...more,
  }
  runInNewContext(launcherScript(source), s)
  return s
}
const on = { installed: true, enabled: true }
const plain = value => JSON.parse(JSON.stringify(value))

test('nothing is asked from the server list before FasterMP is installed', async () => {
  for (const mod of [null, { installed: false, enabled: false }]) {
    const s = fixture(mod)
    await s.openMultiplayer()
    assert.deepEqual(s.calls, [])
    assert.equal(s.html.includes('Install FasterMP'), mod?.installed === false)
    assert.equal(s.html.includes('Windows only'), mod === null)
  }
})

test('the page shows the name, the servers and escapes what strangers wrote', async () => {
  const s = fixture(on)
  await s.openMultiplayer()
  assert.match(s.html, /value="Alex"[^]*Choose in the game with F8[^]*Vice &lt;b>RP[^]*40\/64[^]*Cruise/)
  assert.doesNotMatch(s.html, /<b>RP|build-any/)
  assert.match(s.html, /id="mp-play" data-action="play-online" >/)
  assert.deepEqual(plain(s.foundServers(list, 'cars RACES').map(server => server.name)), ['Cruise'])
  s.offline = true
  await s.refreshServers()
  assert.match(s.html, /could not be loaded/)
})

test('Play online saves the name and hands the chosen server to this start only', async () => {
  const s = fixture(on)
  await s.openMultiplayer()
  s.nodes['mp-servers'] = { querySelector: () => ({ value: 'story cars.example:30120' }) }
  s.wire()
  s.nodes['mp-servers'].onchange()
  s.calls.length = 0
  await s.playOnline(() => s.handOverServer())
  await s.handOverServer()
  assert.deepEqual(plain(s.calls), [
    ['set_multiplayer_name', { name: 'Alex' }],
    ['join_at_start', { server: { join: 'cars.example:30120', fingerprint: 'cd'.repeat(32), mode: 'story' } }],
    ['join_at_start', { server: null }],
  ])
})

test('there is no switch: only Play online starts the game with FasterMP', async () => {
  const s = fixture({ ...on })
  await s.openMultiplayer()
  assert.doesNotMatch(s.html, /checkbox|role="switch"|data-launcher/)
  assert.match(s.html, /FasterMP loads only when you start the game here/)
  const shell = modules.find(module => module.fileName === 'shell.ts').getText()
  assert.match(shell, /playOnline\(\(\) => launchProcess\('play', false, true\)\)/)
  assert.equal(shell.match(/launchProcess\([^)]*true\)/g).filter(call => !call.includes("'shaders'")).length, 1)
  assert.match(shell, /if \(online\) await handOverServer\(\)\s+await invoke<void>\('start_process', \{[^}]*\{\}, online \}\)/)
})

test('files that a mod profile parked are taken back first', async () => {
  const s = fixture({ installed: true, enabled: false })
  await s.openMultiplayer()
  s.calls.length = 0
  await s.playOnline(async () => s.calls.push('play'))
  assert.deepEqual(plain(s.calls), ['install', ['set_multiplayer_name', { name: 'Alex' }], 'play'])
  const locked = fixture({ installed: true, enabled: false })
  await locked.openMultiplayer()
  locked.offline = true
  locked.calls.length = 0
  await locked.playOnline(async () => locked.calls.push('play'))
  assert.deepEqual(locked.calls, ['install'])
})

test('it needs a name, FasterMP and mods that are on', async () => {
  const s = fixture(on)
  for (const [name, fits] of [['abc', 1], ['Alex Rivera', 1], ['a_b-c 9', 1], ['ab', 0], ['-abc', 0], ['a  b', 0], ['Player', 0], ['Zoë', 0], ['x'.repeat(17), 0], ['Sixteen letters1', 1]]) {
    assert.equal(s.nameFits(name), !!fits, name)
  }
  for (const change of [s => { s.stored = null }, s => { s.config.launch.disableNativeMods = true }, s => { s.busy = true }]) {
    const s = fixture({ ...on })
    change(s)
    await s.openMultiplayer()
    assert.match(s.html, /id="mp-play" data-action="play-online" disabled>/)
    s.calls.length = 0
    await s.playOnline(async () => s.calls.push('play'))
    assert.deepEqual(s.calls, [])
  }
})
