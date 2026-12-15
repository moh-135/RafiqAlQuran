import { cleanRecognizedSpeech, compareArabicWord, normalizeArabicForMatch, type WordState } from './matcher.ts'

export type SessionWord = { expected: string; heard?: string; state: WordState | 'extra' | 'skipped'; alternatives: string[]; interim: boolean; userCorrect?: boolean }
export type SessionAyah = { number: number; text: string; words: SessionWord[]; extras: SessionWord[]; completed: boolean }
export type SessionStep = { ayahIndex: number; wordIndex: number; completedAyahs: number[]; finished: boolean; words: SessionAyah[] }

export function createSessionAyah(number: number, text: string): SessionAyah {
  return { number, text, completed: false, extras: [], words: text.trim().split(/\s+/u).filter(Boolean).map(expected => ({ expected, state: 'missing', alternatives: [], interim: false })) }
}

export function advanceSession(state: SessionStep, token: string, alternatives: string[] = [token], interim = false): SessionStep {
  if (state.finished || !token.trim()) return state
  const ayah = state.words[state.ayahIndex]
  if (!ayah) return { ...state, finished: true }
  const index = state.wordIndex
  const expected = ayah.words[index]
  if (index > 0 && compareArabicWord(ayah.words[index - 1].expected, token).state === 'correct') return state
  const comparison = expected ? compareArabicWord(expected.expected, token) : null
  const nextExpected = ayah.words[index + 1]
  if (expected && nextExpected && normalizeArabicForMatch(expected.expected + nextExpected.expected) === normalizeArabicForMatch(cleanRecognizedSpeech(token))) {
    const words = state.words.map((item, i) => i === state.ayahIndex ? { ...item, words: item.words.map((word, j) => j === index || j === index + 1 ? { ...word, heard: token, state: 'correct' as const, alternatives, interim } : word) } : item)
    if (index + 2 >= ayah.words.length) return finishAyah({ ...state, words }, state.ayahIndex)
    return { ...state, words, wordIndex: index + 2 }
  }
  if (comparison?.state === 'correct' || comparison?.state === 'uncertain') {
    const changed = { ...expected, heard: token, state: comparison.state, alternatives, interim }
    const words = state.words.map((item, i) => i === state.ayahIndex ? { ...item, words: item.words.map((word, j) => j === index ? changed : word) } : item)
    const nextWord = index + 1
    if (nextWord < ayah.words.length) return { ...state, words, wordIndex: nextWord }
    return finishAyah({ ...state, words }, state.ayahIndex)
  }

  const laterMatch = ayah.words.slice(index + 1, index + 3).findIndex(word => compareArabicWord(word.expected, token).state === 'correct')
  if (laterMatch >= 0) {
    const targetIndex = index + laterMatch + 1
    const words = state.words.map((item, i) => i === state.ayahIndex ? { ...item, words: item.words.map((word, j) => j === targetIndex ? { ...word, heard: token, state: 'correct' as const, alternatives, interim } : word) } : item)
    if (targetIndex + 1 >= ayah.words.length) return finishAyah({ ...state, words }, state.ayahIndex)
    return { ...state, words, wordIndex: targetIndex + 1 }
  }

  // Anticipate a following verse when a recognizable opening word arrives,
  // even if the current verse tail was omitted.
  const nextAyah = state.words[state.ayahIndex + 1]
  if (nextAyah?.words[0] && compareArabicWord(nextAyah.words[0].expected, token).state === 'correct') {
    const words = state.words.map((item, i) => i === state.ayahIndex ? { ...item, completed: true } : i === state.ayahIndex + 1 ? { ...item, words: item.words.map((word, j) => j === 0 ? { ...word, heard: token, state: 'correct' as const, alternatives, interim } : word) } : item)
    const nextState = { ...state, words, ayahIndex: state.ayahIndex + 1, wordIndex: 1, completedAyahs: [...state.completedAyahs, ayah.number], finished: false }
    return nextAyah.words.length === 1 ? finishAyah(nextState, state.ayahIndex + 1) : nextState
  }

  const laterSessionWord = state.words.slice(state.ayahIndex + 1).some(future => future.words.some(word => compareArabicWord(word.expected, token).state === 'correct'))
  if (laterSessionWord || expected && index < ayah.words.length - 1) {
    const extra = { expected: '', heard: token, state: 'extra' as const, alternatives, interim }
    const words = state.words.map((item, i) => i === state.ayahIndex ? { ...item, extras: [...item.extras, extra] } : item)
    return { ...state, words }
  }

  const stateName = comparison?.state ?? 'extra'
  const recorded: SessionWord = expected
    ? { ...expected, heard: token, state: stateName, alternatives, interim }
    : { expected: '', heard: token, state: 'extra', alternatives, interim }
  const words = state.words.map((item, i) => i === state.ayahIndex ? { ...item, words: [...item.words.slice(0, index), recorded, ...item.words.slice(index + 1)] } : item)
  // An intruder or a wrong word occupies this expected position and progresses.
  if (expected && index + 1 < ayah.words.length) return { ...state, words, wordIndex: index + 1 }
  if (expected) return finishAyah({ ...state, words }, state.ayahIndex)
  return { ...state, words }
}

export function advanceSessionTokens(state: SessionStep, tokens: string[], alternatives: string[][] = tokens.map(token => [token])): SessionStep {
  let next = state
  for (let i = 0; i < tokens.length && !next.finished; i++) {
    const ayah = next.words[next.ayahIndex]
    const expected = ayah?.words[next.wordIndex]?.expected
    if (expected && tokens[i + 1] && normalizeArabicForMatch(expected) === normalizeArabicForMatch(cleanRecognizedSpeech(tokens[i] + tokens[i + 1]))) {
      const currentAyah = next.words[next.ayahIndex]
      const index = next.wordIndex
      const words = next.words.map((item, ayahIndex) => ayahIndex === next.ayahIndex ? { ...item, words: item.words.map((word, wordIndex) => wordIndex === index ? { ...word, heard: `${tokens[i]} ${tokens[i + 1]}`, state: 'correct' as const, alternatives: [...(alternatives[i] ?? []), ...(alternatives[i + 1] ?? [])], interim: false } : word) } : item)
      next = index + 1 >= (currentAyah?.words.length ?? 0) ? finishAyah({ ...next, words }, next.ayahIndex) : { ...next, words, wordIndex: index + 1 }
      i++
    } else {
      const options = alternatives[i]?.length ? alternatives[i] : [tokens[i]]
      const expectedOptions = [next.words[next.ayahIndex]?.words[next.wordIndex]?.expected, next.words[next.ayahIndex]?.words[next.wordIndex + 1]?.expected, next.words[next.ayahIndex + 1]?.words[0]?.expected].filter((word): word is string => !!word)
      const candidate = options.map(text => ({ text, rank: Math.min(...expectedOptions.map(expectedWord => {
        const state = compareArabicWord(expectedWord, text).state
        return state === 'correct' ? 0 : state === 'uncertain' ? 1 : 2
      })) })).sort((a, b) => a.rank - b.rank)[0]
      const chosen = candidate && candidate.rank <= 1 ? candidate.text : tokens[i]
      next = advanceSession(next, chosen, options)
    }
  }
  return next
}

function finishAyah(state: SessionStep, index: number): SessionStep {
  const ayah = state.words[index]
  const words = state.words.map((item, i) => i === index ? { ...item, completed: true } : item)
  const completedAyahs = [...state.completedAyahs, ayah.number]
  if (index >= words.length - 1) return { ...state, words, completedAyahs, finished: true }
  return { ...state, words, completedAyahs, ayahIndex: index + 1, wordIndex: 0 }
}

export function startContinuousSession(verses: Array<{ ayahNumber: number; text: string }>): SessionStep {
  const words = verses.map(verse => createSessionAyah(verse.ayahNumber, verse.text))
  return { words, ayahIndex: 0, wordIndex: 0, completedAyahs: [], finished: words.length === 0 }
}

export function classifySilence(state: SessionStep): SessionStep { return state }

export function skipExpectedWord(state: SessionStep): SessionStep {
  const ayah = state.words[state.ayahIndex]
  const index = state.wordIndex
  if (!ayah?.words[index]) return state
  const words = state.words.map((item, i) => i === state.ayahIndex ? { ...item, words: item.words.map((word, j) => j === index ? { ...word, state: 'skipped' as const } : word) } : item)
  return index + 1 >= ayah.words.length ? finishAyah({ ...state, words }, state.ayahIndex) : { ...state, words, wordIndex: index + 1 }
}

export function retryPolicy(restarts: number, lastRestartAt: number, now: number): { allowed: boolean; delayMs: number } {
  const quickRestarts = now - lastRestartAt < 2500 ? restarts + 1 : 1
  return { allowed: quickRestarts <= 3, delayMs: quickRestarts === 1 ? 350 : quickRestarts === 2 ? 700 : 1200 }
}

export function buildSessionSummary(state: SessionStep) {
  const evaluatedAyahs = state.words.filter((ayah, index) => ayah.completed || !state.finished && index === state.ayahIndex)
  const words = evaluatedAyahs.flatMap(ayah => ayah.words)
  return {
    completedAyahs: state.completedAyahs.length,
    correct: words.filter(word => word.state === 'correct' || word.userCorrect).length,
    wrong: evaluatedAyahs.reduce((sum, ayah) => sum + ayah.words.filter(word => word.state === 'substitution' || ayah.completed && word.state === 'missing').length, 0),
    near: words.filter(word => word.state === 'uncertain').length,
    failedAyahs: evaluatedAyahs.filter(ayah => ayah.words.some(word => word.state === 'substitution' || ayah.completed && word.state === 'missing')).map(ayah => ({ ayahNumber: ayah.number, words: ayah.words.filter(word => word.state === 'substitution' || ayah.completed && word.state === 'missing').map(word => word.expected) })),
  }
}

export function isEmptyToken(value: string) { return !normalizeArabicForMatch(cleanRecognizedSpeech(value)) }
