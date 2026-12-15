import assert from 'node:assert/strict'
import { test } from 'node:test'
import { advanceSessionTokens, buildSessionSummary, classifySilence, retryPolicy, skipExpectedWord, startContinuousSession } from '../../src/memorization/continuous-session.ts'

const verses = [
  { ayahNumber: 1, text: 'بسم الله الرحمن' },
  { ayahNumber: 2, text: 'الرحيم مالك يوم' },
  { ayahNumber: 3, text: 'الدين إياك نعبد' },
]

test('continuous recognition progresses through correct and wrong words and finishes the range', () => {
  let state = startContinuousSession(verses)
  state = advanceSessionTokens(state, ['بسم', 'الله', 'الرحمن'])
  assert.equal(state.ayahIndex, 1)
  state = advanceSessionTokens(state, ['الرحيم', 'خاطئة', 'يوم'])
  assert.equal(state.ayahIndex, 2)
  assert.equal(state.words[1].words[1].state, 'missing')
  assert.equal(state.words[1].extras.some(word => word.heard === 'خاطئة'), true)
  state = advanceSessionTokens(state, ['الدين', 'إياك', 'نعبد'])
  assert.equal(state.finished, true)
  const summary = buildSessionSummary(state)
  assert.equal(summary.completedAyahs, 3)
  assert.equal(summary.wrong, 1)
  assert.deepEqual(summary.failedAyahs.map(item => item.ayahNumber), [2])
})

test('anticipatory first word advances across a dropped verse tail', () => {
  let state = startContinuousSession(verses)
  state = advanceSessionTokens(state, ['بسم'])
  state = advanceSessionTokens(state, ['الرحيم'])
  assert.equal(state.ayahIndex, 1)
  assert.equal(state.words[0].words[1].state, 'missing')
  assert.equal(state.words[1].words[0].state, 'correct')
})

test('anticipatory recognition also finishes a one-word final ayah', () => {
  let state = startContinuousSession([{ ayahNumber: 1, text: 'بسم الله' }, { ayahNumber: 2, text: 'طه' }])
  state = advanceSessionTokens(state, ['بسم', 'طه'])
  assert.equal(state.finished, true)
  assert.deepEqual(state.completedAyahs, [1, 2])
})

test('silence makes no judgment and reveal skips neutrally', () => {
  let state = startContinuousSession(verses)
  const afterSilence = classifySilence(state)
  assert.equal(afterSilence, state)
  state = skipExpectedWord(state)
  assert.equal(state.words[0].words[0].state, 'skipped')
  assert.equal(buildSessionSummary(state).wrong, 0)
})

test('merged and split service tokens align expected words', () => {
  let state = startContinuousSession([{ ayahNumber: 1, text: 'بسم الله' }])
  state = advanceSessionTokens(state, ['بسمالله'])
  assert.equal(state.finished, true)
  assert.deepEqual(state.words[0].words.map(word => word.state), ['correct', 'correct'])
  state = startContinuousSession([{ ayahNumber: 1, text: 'بسمالله' }])
  state = advanceSessionTokens(state, ['بسم', 'الله'])
  assert.equal(state.finished, true)
  assert.equal(state.words[0].words[0].state, 'correct')
})

test('a known later token is treated as extra without shifting expected words', () => {
  let state = startContinuousSession(verses)
  state = advanceSessionTokens(state, ['يوم'])
  assert.equal(state.words[0].extras[0].heard, 'يوم')
  assert.equal(state.wordIndex, 0)
  assert.equal(buildSessionSummary(state).wrong, 0)
})

test('unrelated filler and repeated prior words do not fail or shift the next expected word', () => {
  let state = startContinuousSession([{ ayahNumber: 1, text: 'بسم الله الرحمن' }])
  state = advanceSessionTokens(state, ['بسم', 'بسم', 'دخيل', 'الله'])
  assert.equal(state.wordIndex, 2)
  assert.equal(state.words[0].extras.length, 1)
  assert.equal(state.words[0].extras[0].heard, 'دخيل')
  assert.equal(state.words[0].words[0].state, 'correct')
  assert.equal(state.words[0].words[1].state, 'correct')
})

test('a recognition alternative matching the expected word is used', () => {
  let state = startContinuousSession([{ ayahNumber: 1, text: 'بسم الله' }])
  state = advanceSessionTokens(state, ['خطأ'], [['خطأ', 'بسم']])
  assert.equal(state.words[0].words[0].state, 'correct')
  assert.equal(state.words[0].words[0].heard, 'بسم')
})

test('recognition restart policy bounds rapid loops', () => {
  const now = Date.now()
  assert.equal(retryPolicy(0, 0, now).allowed, true)
  assert.equal(retryPolicy(2, now - 800, now).allowed, true)
  assert.equal(retryPolicy(3, now - 700, now).allowed, false)
})
