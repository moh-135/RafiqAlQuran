import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { compareArabicWord, compareArabicWords, normalizeArabicForMatch } from '../../src/memorization/matcher.ts'

const edition = JSON.parse(readFileSync(new URL('../../public/quran/warsh-edition.json', import.meta.url), 'utf8'))
const text = edition.surahs[0].ayahs[0].text as string
const words = text.trim().split(/\s+/u)

test('source Warsh words compare as correct without changing source text', () => {
  const before = text
  const result = compareArabicWords(text, text)
  assert.equal(result.correctCount, words.length)
  assert.equal(result.errorCount, 0)
  assert.equal(text, before)
})

test('a missing source word is aligned as missing', () => {
  const missingIndex = Math.floor(words.length / 2)
  const spoken = words.filter((_, index) => index !== missingIndex).join(' ')
  const result = compareArabicWords(text, spoken)
  assert.equal(result.expectedWords[missingIndex].state, 'missing')
  assert.ok(result.errorCount >= 1)
})

test('a swapped pair is detected rather than silently accepted', () => {
  assert.ok(words.length >= 2)
  const spoken = [...words]
  ;[spoken[0], spoken[1]] = [spoken[1], spoken[0]]
  const result = compareArabicWords(text, spoken.join(' '))
  assert.ok(result.errorCount >= 1)
  assert.ok(result.distance >= 1)
})

test('an extra word is reported', () => {
  const result = compareArabicWords(text, `${text} ${words[0]}`)
  assert.ok(result.extraWords.includes(words[0]))
  assert.equal(result.errorCount, 0)
  assert.equal(result.correctCount, words.length)
})

test('diacritics and the specified Arabic letter forms compare equivalently', () => {
  const withoutMarks = text.replace(/\u0670/gu, '\u0627').replace(/\p{M}/gu, '')
  const result = compareArabicWords(text, withoutMarks)
  assert.equal(result.correctCount, words.length)
  assert.equal(result.errorCount, 0)
  assert.equal(normalizeArabicForMatch('\u0623\u064e\u0625\u0650\u0622\u0621\u0624\u0626\u0649\u064a\u064e\u0629'), '\u0627\u0627\u0622\u0621\u0624\u0626\u064a\u064a\u0647')
})

test('Quranic spelling variants and small signs compare without changing the source form', () => {
  assert.equal(normalizeArabicForMatch('ٱلصَّلَوٰة'), normalizeArabicForMatch('الصلاة'))
  assert.equal(normalizeArabicForMatch('ٱلزَّكَوٰة'), normalizeArabicForMatch('الزكاة'))
  assert.equal(normalizeArabicForMatch('ٱلْحَيَوٰة'), normalizeArabicForMatch('الحياة'))
  assert.equal(normalizeArabicForMatch('إِبْرَٰهِيم'), normalizeArabicForMatch('ابراهام'))
  assert.equal(normalizeArabicForMatch('ࣉ'), normalizeArabicForMatch('ي'))
  const source = 'ٱلرَّحْمَٰنُ۞'
  const before = source
  assert.equal(normalizeArabicForMatch(source), normalizeArabicForMatch('الرحمان'))
  assert.equal(source, before)
})

test('near but uncertain real words remain neutral for user confirmation', () => {
  const result = compareArabicWord('ٱلرَّحْمَٰنِ', 'الرَّحِيمِ')
  assert.equal(result.state, 'uncertain')
  assert.ok((result.editDistance ?? 0) > 1)
})

test('one-letter edits are never confirmed correct, regardless of word length', () => {
  const sourceWord = edition.surahs[0].ayahs[3].text.trim().split(/\s+/u).find((word: string) => normalizeArabicForMatch(word) === normalizeArabicForMatch('نعبد')) as string
  assert.ok(sourceWord)
  assert.notEqual(compareArabicWord(sourceWord, 'نعبده').state, 'correct')
  assert.equal(compareArabicWord('هو', 'ها').state, 'substitution')
})

test('different real Quran words and a missing word are rejected', () => {
  const sourceAyah = edition.surahs[0].ayahs[3].text as string
  const otherRealWord = edition.surahs[0].ayahs[4].text.trim().split(/\s+/u)[1] as string
  const sourceWords = sourceAyah.trim().split(/\s+/u)
  const wrong = [...sourceWords]
  wrong[0] = otherRealWord
  const wrongResult = compareArabicWords(sourceAyah, wrong.join(' '))
  assert.equal(wrongResult.expectedWords[0].state, 'substitution')
  assert.ok(wrongResult.errorCount > 0)

  const missing = sourceWords.filter((_, index) => index !== 1).join(' ')
  const missingResult = compareArabicWords(sourceAyah, missing)
  assert.equal(missingResult.errorCount, 1)
  assert.equal(missingResult.expectedWords[1].state, 'missing')
})

test('repeated and extra recognized words do not shift correct words after them', () => {
  const transcript = `${words[0]} ${words[0]} ${words[1]} زائد ${words.slice(2).join(' ')}`
  const result = compareArabicWords(text, transcript)
  assert.equal(result.errorCount, 0)
  assert.equal(result.correctCount, words.length)
  assert.equal(result.extraWords.length, 2)
  assert.ok(result.extraWords.includes('زائد'))
})
