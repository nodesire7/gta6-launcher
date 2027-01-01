import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const file = new URL('../../../../vodka-continued-zh/zh-CN.tsv', import.meta.url)
const rows = readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map(line => line.split('\t'))
const dictionary = new Map(rows.map(([key, value]) => [key, value]))

test('Continued translations keep every distinct argument and have unique keys', () => {
  assert.equal(dictionary.size, rows.length)
  for (const [key, value, kind, ...extra] of rows) {
    assert.ok(key && value && !extra.length, key)
    if (kind === undefined) continue
    assert.equal(kind, 'p', key)
    const count = key.split('{}').length - 1
    assert.ok(count > 0, key)
    const indexes = new Set(Array.from(value.matchAll(/\{(\d+)\}/g), m => Number(m[1])))
    assert.deepEqual(indexes, new Set(Array.from({ length: count }, (_, i) => i)), key)
  }
})

test('Continued 1.1.5 covers the full first-run dialog and every shader stage', () => {
  // A generic "Open {}" entry used to leave the button half in English.
  assert.equal(dictionary.get('Open the game'), '启动游戏')
  for (const key of [
    'Before you play for the first time',
    'The game opens once to find the shaders it needs. Start the story from the menu. When the world starts to load, the game closes by itself.',
    'The game opens again once the shaders are ready.',
    'Your settings are kept. This happens only once.',
    'Checking the shader cache',
    'The game checks which shaders are ready for your graphics driver and which ones still need work.',
    'Preparing shaders',
    'This happens on first start and after a graphics driver update. It helps prevent stutters while you play.',
    'Finishing up',
    'Waiting for the graphics driver to finish its work.',
    'Play now',
    'New areas may stutter. The rest of the shaders will be prepared next time.',
    'Skip the wait for the graphics driver.',
    'The game is starting…',
    'This window will close when the game opens.',
    'working out how long it takes',
    'less than a minute left',
    'about {} minute left',
    'about {} minutes left',
    '{}, this can take over a minute',
    'Low on virtual memory, {} of {} workers',
    'Low on free RAM, {} of {} workers',
  ]) {
    const translation = dictionary.get(key)
    assert.ok(translation && /[\u4e00-\u9fff]/u.test(translation), key)
    assert.doesNotMatch(translation, /[a-z]{3,}/i, key)
  }
})
