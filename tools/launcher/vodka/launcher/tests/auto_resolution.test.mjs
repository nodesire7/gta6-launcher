import assert from 'node:assert/strict'
import test from 'node:test'
import { allowsNative, outputSize, renderDimensions } from '../src/controls.ts'

const display = (displayWidth, displayHeight) => ({ displayWidth, displayHeight })

test('Auto without a display keeps the console default', () => {
  assert.equal(outputSize('series-s', 'default'), '1920x1080')
  assert.equal(outputSize('series-x', 'default'), '3840x2160')
})

test('an explicit resolution wins over Auto and the display', () => {
  const d = display(3840, 1600)
  assert.equal(outputSize('series-x', '3440x1440', d, true), '3440x1440')
  assert.equal(outputSize('series-s', '1280x720', d, false), '1280x720')
})

test('Auto without Ultrawide follows the display aspect and console budget', () => {
  const cases = [
    [[3840, 2400], '1920x1200', '3840x2400'],
    [[3840, 2160], '2560x1440', '3840x2160'],
    [[3440, 1440], '2560x1440', '3440x1440'],
    [[2880, 1800], '1920x1200', '2560x1600'],
    [[1366, 768], '1280x720', '1280x720'],
    [[1024, 600], '1280x720', '1280x720'],
  ]
  for (const [[w, h], s, x] of cases) {
    assert.equal(outputSize('series-s', 'default', display(w, h)), s, `${w}x${h}`)
    assert.equal(outputSize('series-x', 'default', display(w, h)), x, `${w}x${h}`)
  }
})

test('Auto + Ultrawide uses the real display size, including sizes outside the manual choices', () => {
  for (const [w, h] of [[3840, 1600], [5120, 2160], [5120, 1440], [3440, 1440], [2560, 1080], [1920, 1080]]) {
    for (const profile of ['series-s', 'series-x']) {
      assert.equal(outputSize(profile, 'default', display(w, h), true), `${w}x${h}`, `${profile} ${w}x${h}`)
    }
  }
})

test('Auto + Ultrawide ignores an out-of-range or missing display', () => {
  for (const d of [undefined, display(7681, 2160), display(5120, 4321), display(639, 360), display(640, 359)]) {
    for (const profile of ['series-s', 'series-x']) {
      assert.equal(
        outputSize(profile, 'default', d, true),
        outputSize(profile, 'default', d, false),
        `${profile} ${JSON.stringify(d)}`,
      )
    }
  }
})

test('Native eligibility and render preview resolve the same Auto + Ultrawide output', () => {
  const d = display(3840, 1600)
  // Series S would treat 1920x1080 as Native-capable; the native display size is not in that set.
  assert.equal(allowsNative('series-s', 'default', 'dlss', true, d, true), false)
  assert.equal(allowsNative('series-s', 'default', 'dlss', true, display(1920, 1080), false), true)
  assert.equal(
    renderDimensions('series-x', 'default', 'quality', 'fsr', false, true, d, true),
    renderDimensions('series-x', '3840x1600', 'quality', 'fsr', false, true),
  )
  assert.equal(outputSize('series-x', 'default', d, true), '3840x1600')
})

test('Auto without Ultrawide previews the same resolution that controls the selected output', () => {
  const d = display(3840, 1600)
  assert.equal(outputSize('series-x', 'default', d, false), '3440x1440')
  assert.equal(outputSize('series-s', 'default', d, false), '2560x1440')
  assert.equal(
    renderDimensions('series-x', 'default', 'quality', 'fsr', false, true, d, false),
    renderDimensions('series-x', '3440x1440', 'quality', 'fsr', false, true),
  )
})
