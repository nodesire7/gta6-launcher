import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'

registerHooks({
  resolve(specifier, context, next) {
    return next(specifier === './controls' ? './controls.ts' : specifier, context)
  },
})
const { evaluateConfigFit, trimEdits } = await import('../src/budget.ts')
const cases = JSON.parse(readFileSync(new URL('vram-budget-cases.json', import.meta.url)))
const config = (launch = {}) => ({
  launch: {
    console: 'series-s', resolution: 'default', dlssPreset: 'default', dlssInt8: 'off',
    ultrawide: false, ...launch,
  },
  paths: { dataDir: 'data' },
})

for (const c of cases) {
  test('upstream VRAM model case: ' + c.name, () => {
    const hw = { driverVersion: '1.0', gpu: c.gpu, arch: c.arch, vramBytes: c.gb * 2 ** 30 }
    const cfg = config(c.launch)
    const observation = c.observed && {
      schema: 1, gpu: c.gpu, driverVersion: '1.0', windows: 3, medianBudgetMb: c.observed,
    }
    const fit = evaluateConfigFit(hw, cfg, c.settings, observation)
    assert.equal(fit.verdict, c.verdict, c.gpu)
    assert.equal(fit.estimated_gb * 1024, c.estimate, c.gpu)
    assert.equal(fit.budget_gb * 1024, c.budget, c.gpu)
    assert.deepEqual(fit.flagged_controls, c.flagged, c.gpu)
    assert.deepEqual(fit.trim_actions.map(a => a.key), c.trim, c.gpu)
    assert.equal(fit.segments.reduce((sum, s) => sum + s.gb * 1024, 0), c.estimate)
    assert.equal(fit.reasons.length === 0, c.verdict === 'fits')
  })
}

test('VRAM trim edits can be reversed without touching unrelated settings', () => {
  const hw = { driverVersion: '1', gpu: 'RTX 3070', arch: 'ampere', vendorId: 0x10de, vramBytes: 8 * 2 ** 30 }
  const cfg = config({ console: 'series-x', dlssPreset: 'M' })
  const values = Object.freeze({
    frame_rate: '60', ray_reconstruction: 'on', neural_rendering: 'on', frame_warp: 'on',
    frame_generation: '4x', upscaler_mode: 'native', texture_detail: 'full',
  })
  const fit = evaluateConfigFit(hw, cfg, values)
  assert.equal(fit.estimated_gb * 1024, 11076)
  assert.deepEqual(fit.trim_actions.map(a => a.key), [
    'neural_rendering', 'ray_reconstruction', 'frame_warp', 'dlssPreset', 'texture_detail', 'texture_detail',
    'frame_generation', 'upscaler_mode',
  ])
  const { apply, undo } = trimEdits(cfg, values, fit.trim_actions)
  assert.deepEqual(apply.launch, { dlssPreset: 'default' })
  assert.deepEqual(undo.launch, { dlssPreset: 'M' })
  assert.deepEqual({ ...values, ...apply.settings, ...undo.settings }, values)
  assert.equal('frame_rate' in apply.settings, false)
  const after = evaluateConfigFit(hw, config({ ...cfg.launch, ...apply.launch }), { ...values, ...apply.settings })
  assert.equal(after.verdict, 'tight')
  assert.deepEqual(after.trim_actions, [])
})
