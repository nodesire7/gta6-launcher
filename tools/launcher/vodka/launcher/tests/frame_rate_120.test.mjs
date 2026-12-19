import assert from 'node:assert/strict'
import test from 'node:test'
import { frameRateOptions } from '../src/controls.ts'

test('120 FPS cap is offered only by runtimes that support it', () => {
  assert.equal(frameRateOptions(true).some(option => option.value === '120'), true)
  assert.equal(frameRateOptions(false).some(option => option.value === '120'), false)
  for (const option of frameRateOptions(false)) {
    assert.notEqual(option.value, '120')
    assert.equal(frameRateOptions(true).includes(option), true)
  }
})
