import assert from 'node:assert/strict'
import test from 'node:test'
import ts from 'typescript'
import { runInNewContext } from 'node:vm'
import { launcherScript, modules } from './launcher-source.mjs'
import { nativeBlocked } from '../src/controls.ts'

const file = modules.find(module => module.fileName === 'native-default.ts')
const source = file.statements.filter(node => !ts.isImportDeclaration(node)).map(node => node.getText().replace(/^export /, '')).join('\n')
const os = 'Windows 11 · 10.0.26300'

function fixture({ arch = 'ada', gpu = 'NVIDIA GeForce RTX 4070 SUPER', firstRun = false, renderer = 'normal', ...more } = {}) {
  const store = {}, set = []
  const s = {
    store, set, nativeBlocked, t: text => text, tx: text => text, document: { querySelector: () => s.open ?? null },
    localStorage: { getItem: key => store[key] ?? null, setItem: (key, value) => { store[key] = value } },
    confirmAction: async (_heading, body) => { s.asked = (s.asked ?? 0) + 1; s.body = body; return s.answer ?? true },
    setLaunchOptionValue: (key, value) => { set.push([key, value]); s.config.launch[key] = value },
    hardware: { arch, gpu, os }, firstRunPending: firstRun, process: null,
    boot: { firstRun, platform: null, defaultLaunch: { renderer: 'normal' } },
    config: { launch: { renderer, pathTracing: false, customEnv: '' } }, ...more,
  }
  runInNewContext(launcherScript(source), s)
  return s
}

test('other tracks never apply or offer the Continued Native renderer', async () => {
  for (const firstRun of [true, false]) {
    const s = fixture({ firstRun, foreignTrack: true })
    await s.applyNativeDefault()
    assert.equal(s.boot.defaultLaunch.renderer, 'normal')
    assert.equal(s.config.launch.renderer, 'normal')
    assert.equal(s.asked, undefined)
  }
})

test('a new installation starts on Native where it was tried', async () => {
  for (const [hw, native] of [
    [{}, true], [{ arch: 'rdna4', gpu: 'AMD Radeon RX 9070' }, true], [{ arch: 'turing', gpu: 'NVIDIA GeForce RTX 2060' }, true],
    [{ arch: 'turing', gpu: 'NVIDIA GeForce GTX 1660' }, false], [{ arch: 'rdna3', gpu: 'AMD Radeon RX 7900 XT' }, false],
    [{ arch: 'arc', gpu: 'Intel Arc B570' }, false], [{ arch: 'unknown', gpu: null }, false],
  ]) {
    const s = fixture({ ...hw, firstRun: true })
    await s.applyNativeDefault()
    assert.equal(s.config.launch.renderer, native ? 'native' : 'normal', hw.gpu)
    assert.equal(s.boot.defaultLaunch.renderer, native ? 'native' : 'normal', hw.gpu)
    assert.equal(s.asked, undefined)
  }
})

test('a player is asked once, and nothing changes without a yes', async () => {
  const s = fixture()
  s.answer = false
  await s.applyNativeDefault()
  assert.match(s.body, /more video memory[^]*several minutes/)
  assert.deepEqual(s.set, [])
  await s.applyNativeDefault()
  assert.equal(s.asked, 1)
  const yes = fixture()
  await yes.applyNativeDefault()
  assert.deepEqual(yes.set, [['renderer', 'native']])
})

test('nobody is asked who cannot use it, already does, or traces paths', async () => {
  const cases = [fixture({ arch: 'rdna2', gpu: 'AMD Radeon RX 6700 XT' }), fixture({ renderer: 'native' }), fixture(), fixture(), fixture({ process: { active: true } })]
  cases[2].config.launch.pathTracing = true
  cases[3].boot.platform = { profile: false }
  for (const s of cases) {
    await s.applyNativeDefault()
    assert.equal(s.asked, undefined)
    assert.deepEqual(s.set, [])
    assert.deepEqual(s.store, {}, 'asked at a later start')
  }
})

test('it waits for a question that is already open', async () => {
  const s = fixture()
  let close
  s.open = { addEventListener: (_name, done) => { close = done } }
  const running = s.applyNativeDefault()
  assert.equal(s.asked, undefined)
  close()
  await running
  assert.equal(s.asked, 1)
})
