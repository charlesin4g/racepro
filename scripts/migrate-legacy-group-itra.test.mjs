import test from 'node:test'
import assert from 'node:assert/strict'
import { optionValue } from './migrate-legacy-group-itra.mjs'

test('optionValue reads a following non-option argument and ignores missing values', () => {
  assert.equal(optionValue(['--race-id', 'race-1'], '--race-id'), 'race-1')
  assert.equal(optionValue(['--env-file', 'a.env', '--race-id', 'race-2'], '--race-id'), 'race-2')
  assert.equal(optionValue(['--env-file', 'a.env', '--race-id', 'race-2'], '--env-file'), 'a.env')
  assert.equal(optionValue(['--env-file', 'a.env'], '--race-id'), undefined)
  assert.equal(optionValue(['--race-id', '--env-file', 'a.env'], '--race-id'), undefined)
  assert.equal(optionValue(['--race-id'], '--race-id'), undefined)
  assert.equal(optionValue([], '--race-id'), undefined)
})
