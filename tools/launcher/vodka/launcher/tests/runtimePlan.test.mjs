import assert from 'node:assert/strict'
import test from 'node:test'
import { runtimePlan, vendor } from '../src/runtimePlan.ts'

const packages = ['agility', 'sdl', 'dlss', 'dlss-int8', 'dlss-rr', 'fsr', 'xess', 'streamline', 'mfg']
  .map(id => ({ id, status: id === 'agility' ? 'Verified' : 'Missing' }))
const selection = { upscaler: 'default', generator: 'default', generation: 'off', rr: 'off', int8: false, unlocker: false }
const ids = list => list.map(pkg => pkg.id)

test('Radeon uses FSR, including when an older NVIDIA preference is still saved', () => {
  const gpu = { gpu: 'Display Adapter', vendorId: 0x1002 }
  const result = runtimePlan(packages, gpu, { ...selection, upscaler: 'dlss', generation: '2x', rr: 'on', unlocker: true })
  assert.deepEqual(ids(result.recommended), ['agility', 'sdl', 'fsr'])
  assert.deepEqual(ids(result.pending), ['sdl', 'fsr'])
  assert.equal(result.verified, 1)
  assert.ok(ids(result.optional).includes('mfg'))
})

test('NVIDIA additions follow the chosen graphics settings and include damaged files', () => {
  const gpu = { gpu: 'GeForce RTX' }
  assert.equal(vendor(gpu), 'nvidia')
  const opts = { ...selection, rr: 'on', generation: '2x', unlocker: true }
  const result = runtimePlan(packages.map(p => p.id === 'agility' ? { ...p, status: 'Installed' } : p), gpu, opts)
  assert.deepEqual(ids(result.pending), ['agility', 'sdl', 'dlss', 'dlss-rr', 'streamline', 'mfg'])
  assert.deepEqual(ids(runtimePlan(packages, gpu, { ...selection, upscaler: 'off' }).recommended), ['agility', 'sdl'])
})
