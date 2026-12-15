import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { compareSpeechAlternatives, interimSpeechComparison } from '../../src/memorization/speech-matcher.ts'
import { compareArabicWords } from '../../src/memorization/matcher.ts'

const edition = JSON.parse(readFileSync(new URL('../../public/quran/warsh-edition.json', import.meta.url), 'utf8'))
const firstVerse = edition.surahs[0].ayahs[0].text as string

test('a later recognition alternative can match even when the first is wrong', () => {
  const words = firstVerse.split(/\s+/u)
  const result = compareSpeechAlternatives(firstVerse, [{ transcript: 'كلام غير صحيح' }, { transcript: words.map((word: string) => word.replace(/\p{M}/gu, '')).join(' ') }])
  assert.equal(result?.usedAlternative, 1)
  assert.equal(result?.comparison.errorCount, 0)
})

test('interim disagreements remain neutral until a final result settles', () => {
  const interim = interimSpeechComparison(firstVerse, [{ transcript: 'كلام خاطئ' }])
  assert.ok(interim)
  assert.equal(interim.errorCount, 0)
  assert.ok(interim.expectedWords.every(word => word.state !== 'substitution' && word.state !== 'missing'))
  const settled = compareSpeechAlternatives(firstVerse, [{ transcript: 'كلام خاطئ' }])?.comparison
  assert.ok((settled?.errorCount ?? 0) > 0)
})

test('joined and split service tokens are aligned without changing expected word count', () => {
  const joined = compareSpeechAlternatives('بسم الله الرحمن', [{ transcript: 'بسمالله الرحمن' }])?.comparison
  assert.equal(joined?.errorCount, 0)
  assert.equal(joined?.expectedWords.length, 3)
  const split = compareSpeechAlternatives('بسمالله الرحمن', [{ transcript: 'بسم الله الرحمن' }])?.comparison
  assert.equal(split?.errorCount, 0)
  assert.equal(split?.expectedWords.length, 2)
})

test('nearby delay and intruding words do not shift the verse alignment', () => {
  const words = firstVerse.split(/\s+/u)
  const result = compareSpeechAlternatives(firstVerse, [{ transcript: `زائد ${words[0]} ${words[0]} ${words.slice(1).join(' ')}` }])?.comparison
  assert.equal(result?.errorCount, 0)
})

test('real substitutions, adjacent-word swaps, and a similar verse word are not accepted', () => {
  const words = firstVerse.split(/\s+/u)
  const swapped = [...words]; [swapped[0], swapped[1]] = [swapped[1], swapped[0]]
  assert.ok((compareSpeechAlternatives(firstVerse, [{ transcript: swapped.join(' ') }])?.comparison.errorCount ?? 0) > 0)
  const changedLetter = compareSpeechAlternatives(firstVerse, [{ transcript: `${words[0].slice(0, -1)}ب ${words.slice(1).join(' ')}` }])?.comparison
  assert.ok(changedLetter?.expectedWords[0].state !== 'correct')
  assert.ok((compareSpeechAlternatives(firstVerse, [{ transcript: 'الرحيم' }])?.comparison.errorCount ?? 0) > 0)
  assert.equal(firstVerse, edition.surahs[0].ayahs[0].text)
})

test('sensitivity changes only neutral versus red classification and never silently accepts near words', () => {
  const tolerant = compareSpeechAlternatives('الرحمن', [{ transcript: 'الرحيم' }], 'tolerant')?.comparison.expectedWords[0]
  const medium = compareSpeechAlternatives('الرحمن', [{ transcript: 'الرحيم' }], 'medium')?.comparison.expectedWords[0]
  const strict = compareSpeechAlternatives('الرحمن', [{ transcript: 'الرحيم' }], 'strict')?.comparison.expectedWords[0]
  assert.equal(tolerant?.state, 'uncertain')
  assert.equal(medium?.state, 'uncertain')
  assert.equal(strict?.state, 'substitution')
  assert.notEqual(tolerant?.state, 'correct')
})


test('single-letter edits are never correct; medium keeps them neutral and strict marks them wrong', () => {
  const cases = [
    ['\u064a\u0639\u0644\u0645\u0648\u0646', '\u062a\u0639\u0644\u0645\u0648\u0646'],
    ['\u064a\u0639\u0644\u0645\u0648\u0646', '\u064a\u0639\u0644\u0645\u0646'],
    ['\u064a\u0639\u0644\u0645\u0648\u0646', '\u064a\u0639\u0644\u0645\u0648\u0646\u0627'],
    ['\u0648\u064a\u0639\u0644\u0645\u0648\u0646', '\u0641\u064a\u0639\u0644\u0645\u0648\u0646'],
  ]
  for (const [expected, heard] of cases) {
    for (const sensitivity of ['tolerant', 'medium', 'strict'] as const) {
      const word = compareSpeechAlternatives(expected, [{ transcript: heard }], sensitivity)?.comparison.expectedWords[0]
      assert.ok(word)
      assert.notEqual(word.state, 'correct', `single-letter edit accepted at ${sensitivity}`)
      if (sensitivity === 'tolerant') assert.equal(word.state, 'uncertain')
      if (sensitivity === 'medium') assert.equal(word.state, 'uncertain')
      if (sensitivity === 'strict') assert.equal(word.state, 'substitution')
    }
  }
})


test('recognized orthographic variants are correct but genuine word changes stay unaccepted', () => {
  const accepted: Array<[string, string]> = [
    ['\u0642\u0627\u0644\u0648\u0627', '\u0642\u0627\u0644\u0648'],
    ['\u0627\u0644\u0631\u062d\u0645\u0646', '\u0627\u0644\u0631\u062d\u0645\u0627\u0646'],
    ['\u0627\u0644\u0635\u0644\u0627\u0629', '\u0627\u0644\u0635\u0644\u0648\u0629'],
    ['\u064a\u0627 \u0623\u064a\u0647\u0627', '\u064a\u0627\u0623\u064a\u0647\u0627'],
    ['\u0621\u0627\u0645\u0646\u0648\u0627', '\u0622\u0645\u0646\u0648\u0627'],
  ]
  for (const [expected, heard] of accepted) {
    const result = compareSpeechAlternatives(expected, [{ transcript: heard }], 'strict')
    assert.equal(result?.comparison.expectedWords.filter(word => word.state === 'correct').length, expected.trim().split(/\s+/u).length, `${expected} / ${heard}`)
    assert.equal(result?.comparison.errorCount, 0, `${expected} / ${heard}`)
  }
  assert.notEqual(compareSpeechAlternatives('\u0645\u0627\u0644\u0643', [{ transcript: '\u0645\u0644\u0643' }], 'medium')?.comparison.expectedWords[0].state, 'correct')
  for (const [expected, heard] of [['\u064a\u0639\u0645\u0644\u0648\u0646','\u062a\u0639\u0644\u0645\u0648\u0646'], ['\u0648\u064a\u0639\u0644\u0645\u0648\u0646','\u0641\u064a\u0639\u0644\u0645\u0648\u0646']]) {
    assert.notEqual(compareSpeechAlternatives(expected, [{ transcript: heard }], 'tolerant')?.comparison.expectedWords[0].state, 'correct')
    assert.notEqual(compareSpeechAlternatives(expected, [{ transcript: heard }], 'medium')?.comparison.expectedWords[0].state, 'correct')
    assert.equal(compareSpeechAlternatives(expected, [{ transcript: heard }], 'strict')?.comparison.expectedWords[0].state, 'substitution')
  }
})

test('Latin recognition alternatives are excluded and cannot add mismatch errors', () => {
  const expected = '\u0627\u0644\u062d\u0645\u062f \u0644\u0644\u0647'
  assert.equal(compareSpeechAlternatives(expected, [{ transcript: 'hello world' }], 'medium'), null)
  const mixed = compareSpeechAlternatives(expected, [{ transcript: 'hello world' }, { transcript: expected }], 'medium')
  assert.equal(mixed?.comparison.errorCount, 0)
  assert.equal(mixed?.alternatives.length, 1)
})

test('recognition punctuation on, within, or between words is ignored while raw spelling is retained', () => {
  const expected = '\u0627\u0644\u0631\u0651\u064e\u062d\u0650\u064a\u0645\u0650'
  const variants = [
    `${expected}.`, `${expected}،`, `${expected}?`, `${expected}:`, `${expected}-`,
    `.${expected}`, `،${expected}`, `?${expected}`, `-${expected}`,
    expected.slice(0, 4) + ',' + expected.slice(4),
  ]
  for (const transcript of variants) for (const sensitivity of ['tolerant', 'medium', 'strict'] as const) {
    const word = compareSpeechAlternatives(expected, [{ transcript }], sensitivity)?.comparison.expectedWords[0]
    assert.equal(word?.state, 'correct', `${sensitivity}: ${JSON.stringify(transcript)}`)
    assert.equal(word?.heard, transcript, 'the original recognized token remains available for display')
  }
  assert.equal(interimSpeechComparison(expected, [{ transcript: `${expected}…` }])?.expectedWords[0].state, 'correct')
  assert.equal(compareSpeechAlternatives(expected, [{ transcript: `${expected}.` }, { transcript: `${expected}،` }])?.comparison.expectedWords[0].state, 'correct')
  const comma = compareSpeechAlternatives(expected, [{ transcript: `${expected}،` }])?.comparison.expectedWords[0]
  assert.equal(comma?.rule, 'normalized-exact')
  const punctuationOnly = compareArabicWords(expected, '…—!?')
  assert.deepEqual(punctuationOnly.extraWords, [])
  assert.equal(punctuationOnly.errorCount, 1)
  const between = compareArabicWords(`${expected} \u0627\u0644\u0644\u0647`, `${expected}.، \u0627\u0644\u0644\u0647`)
  assert.equal(between.errorCount, 0)
})
