export type WordState = 'correct' | 'uncertain' | 'substitution' | 'missing'
import { generateOrthographicVariants } from './orthographic-variants.ts'

export type MatchedWord = { expected: string; state: WordState; heard?: string; index: number; editDistance?: number; expectedNormalized?: string; heardNormalized?: string; rule?: string }
export type WordComparison = { expectedWords: MatchedWord[]; extraWords: string[]; correctCount: number; uncertainCount: number; errorCount: number; distance: number }

/** Recognition punctuation and symbols are comparison noise; the original token is retained for display. */
export function cleanRecognizedSpeech(value: string): string {
  return value.replace(/[\p{P}\p{S}]/gu, '').trim()
}

/** Keep each original token for the UI while ignoring punctuation-only tokens. */
export function recognizedSpeechTokens(value: string): string[] {
  return value.trim().split(/\s+/u).filter(token => Boolean(cleanRecognizedSpeech(token)))
}

/**
 * These spelling groups are comparison-only aliases. The unit audit verifies
 * that every group contains a spelling found in the bundled Quranpedia edition.
 * Never use these forms to render or modify source Quran text.
 */
export const QURANIC_SPELLING_GROUPS = [
  ['الصلاة', 'الصلوة', 'الصلواة'],
  ['الزكاة', 'الزكوة', 'الزكواة'],
  ['الحياة', 'الحيوة', 'الحيواة'],
  ['إبراهيم', 'إبراهام'],
  ['الرحمن', 'الرحمان'],
] as const

function baseComparisonKey(value: string): string {
  return value
    .normalize('NFC')
    .replace(/\u0670/g, 'ا') // dagger alif becomes an ordinary alif in the comparison form
    .replace(/[\u0870-\u0879]/g, 'ا') // Quranic alef letters with attached marks
    .replace(/[\u0887\u0888]/g, '') // round-dot recitation signs
    .replace(/\u08c9/g, 'ي') // small Farsi yeh is a contrastive letter in Warsh orthography
    .replace(/\u06e5/g, 'و') // small waw
    .replace(/\u06e6/g, 'ي') // small yeh
    .replace(/[\u06d6-\u06ed]/g, '') // Quranic annotation signs
    .replace(/[\u08d3-\u08ff]/gu, mark => (/\p{M}/u.test(mark) ? '' : mark))
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\u00ad\u034f\u061c\u180e]/g, '')
    .replace(/\p{M}/gu, '') // Arabic vowel/recitation marks, including U+064B–U+065F
    .replace(/ـ/g, '')
    .replace(/[أإٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .trim()
}

const spellingAliases = new Map<string, string>()
for (const group of QURANIC_SPELLING_GROUPS) {
  const canonical = baseComparisonKey(group[0])
  for (const form of group) spellingAliases.set(baseComparisonKey(form), canonical)
}

/** Comparison-only key. Its return value must never be displayed or persisted as Quran text. */
export function normalizeArabicForMatch(value: string): string {
  const key = baseComparisonKey(value)
  return spellingAliases.get(key) ?? key
}

export function compareArabicWord(expected: string, heard: string): Omit<MatchedWord, 'index'> {
  const expectedKey = normalizeArabicForMatch(expected)
  const heardKey = normalizeArabicForMatch(cleanRecognizedSpeech(heard))
  const details = { expectedNormalized: expectedKey, heardNormalized: heardKey }
  if (expectedKey === heardKey) return { expected, heard, state: 'correct', editDistance: 0, ...details, rule: 'normalized-exact' }

  for (const variant of generateOrthographicVariants(expected)) {
    if (normalizeArabicForMatch(variant.text) === heardKey) {
      const editDistance = arabicEditDistance(expectedKey, heardKey)
      return { expected, heard, state: 'correct', editDistance, ...details, rule: variant.rule }
    }
  }

  const left = Array.from(expectedKey)
  const right = Array.from(heardKey)
  const editDistance = arabicEditDistance(expectedKey, heardKey)
  const shorterLength = Math.min(left.length, right.length)
  const longerLength = Math.max(left.length, right.length)

  // Fuzzy distance may mark a result neutral, but never confirms recall.
  const isUncertain = shorterLength >= 3 && editDistance / Math.max(1, longerLength) <= 0.4
  return { expected, heard, state: isUncertain ? 'uncertain' : 'substitution', editDistance, ...details, rule: isUncertain ? 'relative-edit-distance-neutral-only' : 'not-an-approved-spelling-variant' }
}

export function arabicEditDistance(leftKey: string, rightKey: string): number {
  const left = Array.from(leftKey)
  const right = Array.from(rightKey)
  const rows = left.length + 1
  const cols = right.length + 1
  const cost = Array.from({ length: rows }, () => Array<number>(cols).fill(0))
  for (let i = 0; i < rows; i++) cost[i][0] = i
  for (let j = 0; j < cols; j++) cost[0][j] = j
  for (let i = 1; i < rows; i++) for (let j = 1; j < cols; j++) {
    cost[i][j] = Math.min(cost[i - 1][j] + 1, cost[i][j - 1] + 1, cost[i - 1][j - 1] + (left[i - 1] === right[j - 1] ? 0 : 1))
  }
  return cost[left.length][right.length]
}

type EditOperation = { kind: 'match' | 'substitution' | 'missing' | 'extra'; expectedIndex?: number; heardIndex?: number; state?: WordState; editDistance?: number; cost: number }

/** Word-level alignment; repeated and extra recognized words are skipped without shifting the rest of the verse. */
export function compareArabicWords(expectedText: string, spokenText: string): WordComparison {
  const expected = expectedText.trim().split(/\s+/u).filter(word => Boolean(word) && Boolean(normalizeArabicForMatch(word)))
  const spoken = recognizedSpeechTokens(spokenText)
  const rows = expected.length + 1
  const cols = spoken.length + 1
  const costs = Array.from({ length: rows }, () => Array<number>(cols).fill(0))
  const operations = Array.from({ length: rows }, () => Array<EditOperation | null>(cols).fill(null))
  for (let i = 1; i < rows; i++) { costs[i][0] = i; operations[i][0] = { kind: 'missing', expectedIndex: i - 1, cost: 1 } }
  for (let j = 1; j < cols; j++) { costs[0][j] = j; operations[0][j] = { kind: 'extra', heardIndex: j - 1, cost: 1 } }

  for (let i = 1; i < rows; i++) for (let j = 1; j < cols; j++) {
    const word = compareArabicWord(expected[i - 1], spoken[j - 1])
    const diagonalCost = word.state === 'correct' ? 0 : word.state === 'uncertain' ? 0.55 : 1
    const choices: EditOperation[] = [
      { kind: word.state === 'substitution' ? 'substitution' : 'match', expectedIndex: i - 1, heardIndex: j - 1, state: word.state, editDistance: word.editDistance, cost: costs[i - 1][j - 1] + diagonalCost },
      { kind: 'missing', expectedIndex: i - 1, cost: costs[i - 1][j] + 1 },
      { kind: 'extra', heardIndex: j - 1, cost: costs[i][j - 1] + 1 },
    ]
    // On equal costs prefer exact/near matches, then skips; this keeps duplicate
    // words from being mistaken for substitutions in the following positions.
    choices.sort((a, b) => a.cost - b.cost || (a.kind === 'match' ? -1 : b.kind === 'match' ? 1 : a.kind === 'missing' ? -1 : 1))
    operations[i][j] = choices[0]
    costs[i][j] = choices[0].cost
  }

  const aligned: Array<MatchedWord | null> = Array(expected.length).fill(null)
  const extras: string[] = []
  let i = expected.length
  let j = spoken.length
  while (i > 0 || j > 0) {
    const operation = operations[i][j]
    if (!operation) break
    if (operation.kind === 'extra') { extras.unshift(spoken[operation.heardIndex!]); j--; continue }
    if (operation.kind === 'missing') {
      aligned[operation.expectedIndex!] = { expected: expected[operation.expectedIndex!], state: 'missing', index: operation.expectedIndex! }
      i--; continue
    }
    const expectedIndex = operation.expectedIndex!
    const heardIndex = operation.heardIndex!
    const comparison = compareArabicWord(expected[expectedIndex], spoken[heardIndex])
    aligned[expectedIndex] = { ...comparison, state: operation.state ?? comparison.state, index: expectedIndex }
    i--; j--
  }

  const expectedWords = aligned.map((item, index) => item ?? { expected: expected[index], state: 'missing' as const, index })
  const correctCount = expectedWords.filter(word => word.state === 'correct').length
  const uncertainCount = expectedWords.filter(word => word.state === 'uncertain').length
  const errorCount = expectedWords.filter(word => word.state === 'substitution' || word.state === 'missing').length
  return { expectedWords, extraWords: extras, correctCount, uncertainCount, errorCount, distance: costs[expected.length][spoken.length] }
}
