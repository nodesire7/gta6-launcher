import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test, { after } from 'node:test'

const hooks = registerHooks({
  resolve(specifier, context, next) {
    const local = specifier.startsWith('.') && context.parentURL?.includes('/launcher/src/')
    return next(local && !specifier.endsWith('.ts') ? specifier + '.ts' : specifier, context)
  },
})
const { ModLoadSummary } = await import('../src/pages/mod-load-summary.ts')
const { appendLogs, showProcessResult } = await import('../src/pages/logs.ts')
const { state } = await import('../src/state.ts')
const { setLanguage } = await import('../src/i18n.ts')
after(() => hooks.deregister())

const game = text => ({ source: 'stderr', category: 'game', level: 'info', text })
const loaded = game('Mod Sky Map loaded (mods\\Sky Map.DLL).')
const trace = game('2026-01-01T10:00:00.000Z  INFO vodka::mods: mod loaded mod_name=Sky Map path=mods\\Sky Map.DLL')
const failed = game('Mod Rain did not load (Windows error 126): running without it.')
const warning = game('WARN vodka::mods: mod failed to load mod_name=Rain path=mods/Rain.dll error=126')
const plugin = game('Mod Panel: left to ViceHook.dll, which loads the .asi files beside it.')
const handoff = game('INFO vodka::mods: mod left to its plugin host mod_name=Panel path=mods/Panel.asi host=mods/ViceHook.dll')
const off = game('INFO vodka::mods: mods: off (LARP_NO_MODS=1)')

test('trace and stderr pairs count once in either order and expose only counts and labels', () => {
  const lines = [loaded, trace, warning, failed, plugin, handoff]
  for (const order of [lines, lines.toReversed()]) {
    const summary = new ModLoadSummary()
    assert.deepEqual(order.map(line => summary.add(line)), [true, false, true, false, true, false])
    assert.equal(summary.text(), 'Mods · Active 1 · Failed 1 → Logs · Plugins 1 → ViceHook')
  }
})

test('console messages suffice without tracing and plugin handoff never implies success', () => {
  const summary = new ModLoadSummary()
  summary.add(plugin)
  assert.equal(summary.text(), 'Mods · Plugins 1 → ViceHook')
  summary.add(loaded)
  summary.add(failed)
  assert.equal(summary.text(), 'Mods · Active 1 · Failed 1 → Logs · Plugins 1 → ViceHook')
})

test('same-stem DLL and ASI files count separately when their extensions are available', () => {
  const summary = new ModLoadSummary()
  for (const line of [loaded, trace, game('Mod Sky Map loaded (mods/Sky Map.asi).'),
    failed, warning, game('WARN vodka::mods: mod failed to load mod_name=Rain path=mods/Rain.ASI error=126'), failed]) {
    summary.add(line)
  }
  assert.equal(summary.text(), 'Mods · Active 2 · Failed 2 → Logs')
})

test('the loader folds ASCII case only and keeps distinct non-ASCII file names', () => {
  const summary = new ModLoadSummary()
  for (const name of ['Écho', 'ÉCHO', 'écho']) {
    summary.add(game('Mod ' + name + ' loaded (mods/' + name + '.dll).'))
  }
  assert.equal(summary.text(), 'Mods · Active 2')
})

test('unrelated, truncated and quoted output do not establish a mod outcome', () => {
  const summary = new ModLoadSummary()
  for (const line of [
    game('No native mods found.'), game('LARP_NO_MODS=1'), game('INFO other: mods: off (LARP_NO_MODS=1)'),
    game('Previous output: ' + loaded.text), game(trace.text + ' [truncated]'),
    game('Mod Example loaded (archive.txt).'), game('mod failed to load'),
    { ...off, category: 'shaders' }, { ...off, category: 'launcher', source: 'launcher' },
  ]) assert.equal(summary.add(line), false)
  assert.equal(summary.add(off), true)
  assert.equal(summary.add(off), false)
  assert.equal(summary.text(), 'Mods are off')
})

function launcher() {
  const timers = new Map()
  const shown = []
  let current
  let next = 0
  globalThis.window = {
    setTimeout(fn) { timers.set(++next, fn); return next },
    clearTimeout(id) { timers.delete(id) },
  }
  globalThis.document = {
    documentElement: {},
    getElementById: id => id === 'diagnostics-toast' ? current : null,
    body: { append(node) { shown.push(node); current = node } },
    createElement: () => ({
      setAttribute(name, value) { this[name] = value },
      remove() { if (current === this) current = undefined },
    }),
  }
  state.tab = state.subTab = 'Play'
  const play = () => { state.process = { kind: 'play', active: true } }
  const exit = () => {
    state.process = { kind: 'play', active: false, crash: {} }
    showProcessResult(state.process)
  }
  const settle = () => {
    for (const [id, fn] of [...timers]) {
      timers.delete(id)
      fn()
    }
  }
  return { timers, shown, play, exit, settle }
}

test('closed Logs groups batches once per Play, keeps recovery notices and resets on exit', () => {
  const { play, exit, timers, shown, settle } = launcher()
  play()
  const notice = state.notice = { text: 'Recovery' }
  appendLogs([game('\x1b[32m' + trace.text + '\x1b[0m')], '10:00')
  const first = [...timers.keys()]
  assert.equal(first.length, 1)
  appendLogs([loaded, game('Game running')], '10:00')
  assert.deepEqual([...timers.keys()], first)
  state.process = { ...state.process, message: 'Game running' }
  appendLogs([failed, plugin], '10:01')
  assert.equal(timers.size, 1)
  assert.equal(timers.has(first[0]), false)
  assert.equal(shown.length, 0)
  settle()
  assert.equal(shown[0].role, 'status')
  assert.equal(shown[0].textContent, 'Mods · Active 1 · Failed 1 → Logs · Plugins 1 → ViceHook')
  assert.equal(state.notice, notice)
  appendLogs([game('Mod Late loaded (mods/Late.dll).')], '10:02')
  settle()
  assert.equal(shown.length, 1)
  exit()
  play()
  appendLogs([loaded], '10:03')
  settle()
  assert.equal(shown[1].textContent, 'Mods · Active 1')
  exit()
})

test('exit cancels pending and late batches, and shader, separate native and silent runs stay quiet', () => {
  const { play, exit, timers, shown, settle } = launcher()
  play()
  appendLogs([loaded], '10:00')
  const stale = [...timers.values()][0]
  exit()
  assert.equal(timers.size, 0)
  appendLogs([failed], '10:01')
  for (const process of [{ kind: 'shaders' }, { kind: 'play', preparing: true }, { kind: 'play', native: true }]) {
    state.process = { active: true, ...process }
    appendLogs([off], '10:02')
  }
  play()
  stale()
  appendLogs([game('Game running')], '10:03')
  settle()
  assert.equal(shown.length, 0)
  appendLogs([off], '10:04')
  settle()
  assert.equal(shown[0].textContent, 'Mods are off')
  exit()
})

test('the toast uses the selected language at settle time', async () => {
  const { play, exit, shown, settle } = launcher()
  play()
  appendLogs([loaded, failed], '10:00')
  await setLanguage('fr', null)
  settle()
  assert.equal(shown[0].textContent, 'Mods · Actif 1 · Échec 1 → Journaux')
  exit()
  play()
  appendLogs([off], '10:01')
  settle()
  assert.equal(shown[1].textContent, 'Les mods sont désactivés')
  exit()
  await setLanguage('en', null)
})
