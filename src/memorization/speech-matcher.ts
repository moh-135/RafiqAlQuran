import { cleanRecognizedSpeech, compareArabicWords, normalizeArabicForMatch, type WordComparison } from './matcher.ts'
import type { SpeechSensitivity } from '../storage'
import { isArabicSpeechAlternative } from './orthographic-variants.ts'

export type SpeechAlternative = { transcript: string; confidence?: number }
export type SpeechMatchResult = { comparison: WordComparison; alternatives: SpeechAlternative[]; usedAlternative: number }

function alignedTranscript(expected: string, spoken: string): string | null {
  const e = expected.trim().split(/\s+/u).filter(Boolean)
  const s = spoken.trim().split(/\s+/u).filter(Boolean)
  if (e.length === s.length) return null
  // Merge only exact comparison keys; this supports bismillah tokenization without fuzzy joins.
  if (e.length === s.length + 1) {
    for (let i = 0; i < e.length - 1; i++) {
      if (normalizeArabicForMatch(e[i] + e[i + 1]) === normalizeArabicForMatch(s[i]))
        return [...s.slice(0, i), `${e[i]} ${e[i + 1]}`, ...s.slice(i + 1)].join(' ')
    }
  }
  if (s.length === e.length + 1) {
    for (let i = 0; i < s.length - 1; i++) {
      if (normalizeArabicForMatch(s[i] + s[i + 1]) === normalizeArabicForMatch(e[i]))
        return [...s.slice(0, i), e[i], ...s.slice(i + 2)].join(' ')
    }
  }
  return null
}

export function compareSpeechAlternatives(expected: string, alternatives: SpeechAlternative[], sensitivity: SpeechSensitivity = 'medium'): SpeechMatchResult | null {
  const arabicAlternatives = alternatives.filter(alternative => isArabicSpeechAlternative(alternative.transcript))
  if (!arabicAlternatives.length) return null
  const candidates = arabicAlternatives.map((alternative, index) => {
    const aligned = alignedTranscript(expected, cleanRecognizedSpeech(alternative.transcript))
    const comparison = compareArabicWords(expected, aligned ?? alternative.transcript)
    const errors = comparison.errorCount
    const uncertainty = comparison.uncertainCount
    const score = errors * 5 + uncertainty * 2 + (alternative.confidence === undefined ? 0 : (1 - alternative.confidence) * 0.2)
    return { comparison, index, score }
  }).sort((a, b) => a.score - b.score)
  const selected = candidates[0]
  // ASR spelling deviations never count as confirmed recall by themselves. Sensitivity
  // changes only whether a near miss is neutral or clearly wrong.
  let comparison = selected.comparison
  const maximumNeutralRatio = sensitivity === 'tolerant' ? 0.55 : sensitivity === 'strict' ? 0 : 0.4
  const expectedWords = comparison.expectedWords.map(word => {
    if ((word.state !== 'substitution' && word.state !== 'uncertain') || !word.heard) return word
    const left = Array.from(normalizeArabicForMatch(word.expected)).length
    const right = Array.from(normalizeArabicForMatch(word.heard)).length
    const ratio = (word.editDistance ?? 99) / Math.max(1, Math.max(left, right))
    return ratio <= maximumNeutralRatio ? { ...word, state: 'uncertain' as const } : { ...word, state: 'substitution' as const }
  })
  comparison = { ...comparison, expectedWords, correctCount: expectedWords.filter(word => word.state === 'correct').length, uncertainCount: expectedWords.filter(word => word.state === 'uncertain').length, errorCount: expectedWords.filter(word => word.state === 'substitution' || word.state === 'missing').length }
  return { comparison, alternatives: arabicAlternatives, usedAlternative: selected.index }
}

/** Build a non-final preview: possible hits show, while disagreements remain neutral. */
export function interimSpeechComparison(expected: string, alternatives: SpeechAlternative[], sensitivity: SpeechSensitivity = 'medium'): WordComparison | null {
  const result = compareSpeechAlternatives(expected, alternatives, sensitivity)
  if (!result) return null
  return { ...result.comparison, expectedWords: result.comparison.expectedWords.map(word => word.state === 'substitution' || word.state === 'missing' ? { ...word, state: 'uncertain' as const } : word), errorCount: 0 }
}
