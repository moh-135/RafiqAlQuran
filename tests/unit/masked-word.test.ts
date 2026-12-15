import assert from 'node:assert/strict'
import test from 'node:test'
import { maskedWordText } from '../../src/memorization/masked-word.ts'

test('mask levels expose only the configured hint or a fully revealed word', () => {
  const word = 'الرَّحِيمِ'
  assert.equal(maskedWordText(word, 'full', 0, false), '')
  assert.equal(maskedWordText(word, 'first-letter', 0, false), 'ا')
  assert.equal(maskedWordText(word, 'first-word', 0, false), word)
  assert.equal(maskedWordText(word, 'first-word', 1, false), '')
  for (const level of ['full', 'first-letter', 'first-word'] as const) assert.equal(maskedWordText(word, level, 1, true), word)
})
