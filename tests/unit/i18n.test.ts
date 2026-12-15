import test from 'node:test'
import assert from 'node:assert/strict'
import { ar } from '../../src/i18n/ar.ts'
import { en } from '../../src/i18n/en.ts'

test('Arabic and English translation dictionaries contain the same complete key set', () => {
  assert.deepEqual(Object.keys(ar).sort(), Object.keys(en).sort())
  assert.ok(Object.values(ar).every(value => typeof value === 'string' && value.length > 0))
  assert.ok(Object.values(en).every(value => typeof value === 'string' && value.length > 0))
  assert.ok(Object.values(en).every(value => !/[\u0600-\u06ff]/u.test(value)))
})
