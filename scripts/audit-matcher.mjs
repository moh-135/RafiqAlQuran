import { readFileSync } from 'node:fs'
import { compareArabicWord, normalizeArabicForMatch } from '../src/memorization/matcher.ts'

const edition = JSON.parse(readFileSync(new URL('../public/quran/warsh-edition.json', import.meta.url), 'utf8'))
const alphabet = Array.from('ابتثجحخدذرزسشصضطظعغفقكلمنهوي')
const sources = new Set()
for (const surah of edition.surahs) for (const ayah of surah.ayahs) for (const word of ayah.text.trim().split(/\s+/u)) {
  const key = normalizeArabicForMatch(word)
  if (key) sources.add(key)
}
const levels = ['tolerant', 'medium', 'strict']
const names = { correct: 'correct', uncertain: 'uncertain', substitution: 'substitution' }
const before = Object.fromEntries(levels.map(x => [x, { correct: 0, uncertain: 0, substitution: 0 }]))
const after = Object.fromEntries(levels.map(x => [x, { correct: 0, uncertain: 0, substitution: 0 }]))
const legacyTolerant = { correct: 0, uncertain: 0, substitution: 0 }
const currentTolerantWithoutOrthography = { correct: 0, uncertain: 0, substitution: 0 }
const approvedOrthographicRules = new Set(['ordinary-unmarked-form','hamza-seat','hamza-alif-madda','alif-wasl','taa-marbuta-ha','maqsurah-ya','plural-waw-alif','tanween-as-nun','ha-mim-silah-waw','reviewed-rasm-alif'])
let total = 0
const kinds = { substitution: 0, deletion: 0, insertion: 0, 'waw-fa-swap': 0, 'verb-ya-ta': 0 }
const acceptedMutations = { total: 0, byKind: {}, examples: [] }
function observe(expected, heard, kind) {
  const result = compareArabicWord(expected, heard)
  const d = result.editDistance ?? 0
  const a = Array.from(normalizeArabicForMatch(expected)).length
  const b = Array.from(normalizeArabicForMatch(heard)).length
  const ratio = d / Math.max(1, a, b)
  const oldAppTolerant = d > 0 && ratio <= .55 ? 'uncertain' : 'substitution'
  if (!approvedOrthographicRules.has(result.rule ?? '')) legacyTolerant[oldAppTolerant]++
  for (const level of levels) {
    const oldState = Math.min(a, b) >= 4 && d === 1 ? 'correct' : ratio <= (level === 'tolerant' ? .55 : level === 'strict' ? .2 : .4) && Math.min(a, b) >= 3 ? 'uncertain' : 'substitution'
    before[level][oldState]++
    // Single-word equivalent of compareSpeechAlternatives' sensitivity step;
    // avoids re-running full verse alignment for every synthetic mutation.
    const state = result.state === 'correct' ? 'correct' : ratio <= (level === 'tolerant' ? .55 : level === 'strict' ? 0 : .4) ? 'uncertain' : 'substitution'
    after[level][names[state]]++
    if (level === 'tolerant' && !approvedOrthographicRules.has(result.rule ?? '')) currentTolerantWithoutOrthography[state]++
  }
  total++
  kinds[kind]++
  if (result.state === 'correct') {
    acceptedMutations.total++
    acceptedMutations.byKind[kind] = (acceptedMutations.byKind[kind] ?? 0) + 1
    if (acceptedMutations.examples.length < 12) acceptedMutations.examples.push({ expected, heard, kind, rule: result.rule })
  }
}
function addVariants(word) {
  const chars = Array.from(word), changes = new Map()
  const add = (next, kind) => { if (next !== word && normalizeArabicForMatch(next) !== word) changes.set(next, kind) }
  for (let i = 0; i < chars.length; i++) {
    for (const letter of alphabet) if (letter !== chars[i]) { const next = [...chars]; next[i] = letter; add(next.join(''), 'substitution') }
    const removed = [...chars]; removed.splice(i, 1); add(removed.join(''), 'deletion')
    const inserted = [...chars]; inserted.splice(i, 0, 'ا'); add(inserted.join(''), 'insertion')
  }
  for (let i = 0; i + 1 < chars.length; i++) if ((chars[i] === 'و' && chars[i + 1] === 'ف') || (chars[i] === 'ف' && chars[i + 1] === 'و')) {
    const swapped = [...chars]; [swapped[i], swapped[i + 1]] = [swapped[i + 1], swapped[i]]; add(swapped.join(''), 'waw-fa-swap')
  }
  if (chars.length && (chars[0] === 'ي' || chars[0] === 'ت')) add((chars[0] === 'ي' ? 'ت' : 'ي') + word.slice(chars[0].length), 'verb-ya-ta')
  for (const [next, kind] of changes) observe(word, next, kind)
}
for (const word of sources) addVariants(word)

// Independent spelling-form generator for the two-way orthography audit.
const wordSources = new Map()
const ordinary = value => value.normalize('NFC')
  .replace(/[\u0670\u0870-\u0879]/gu, '\u0627').replace(/\u06e5/gu, '\u0648').replace(/\u06e6/gu, '\u064a').replace(/\u0671/gu, '\u0627')
  .replace(/[\u064b-\u065f\u0670\u06d6-\u06ed\u08d3-\u08ff]/gu, '').replace(/\p{M}/gu, '')
  .replace(/[\u0640\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\u00ad\u034f\u061c\u0887\u0888\u180e]/gu, '')
for (const surah of edition.surahs) for (const ayah of surah.ayahs) for (const word of ayah.text.trim().split(/\s+/u)) {
  const form = ordinary(word)
  if (form) wordSources.set(form, word)
}
const spellingPairs = [
  ['\u0627\u0644\u0635\u0644\u0627\u0629','\u0627\u0644\u0635\u0644\u0648\u0629','\u0627\u0644\u0635\u0644\u0648\u0627\u0629'],
  ['\u0627\u0644\u0632\u0643\u0627\u0629','\u0627\u0644\u0632\u0643\u0648\u0629','\u0627\u0644\u0632\u0643\u0648\u0627\u0629'],
  ['\u0627\u0644\u062d\u064a\u0627\u0629','\u0627\u0644\u062d\u064a\u0648\u0629','\u0627\u0644\u062d\u064a\u0648\u0627\u0629'],
  ['\u0625\u0628\u0631\u0627\u0647\u064a\u0645','\u0625\u0628\u0631\u0627\u0647\u0627\u0645'],
  ['\u0627\u0644\u0631\u062d\u0645\u0646','\u0627\u0644\u0631\u062d\u0645\u0627\u0646'],
]
function serviceSpellings(source) {
  const base = ordinary(source), out = new Set([base]), chars = Array.from(base)
  const hamzas = ['\u0621','\u0622','\u0623','\u0625','\u0624','\u0626']
  chars.forEach((char, index) => { if (hamzas.includes(char)) for (const replacement of hamzas) if (char !== replacement) { const next = [...chars]; next[index] = replacement; out.add(next.join('')) } })
  if (base.startsWith('\u0621\u0627')) out.add('\u0622' + base.slice(2))
  if (base.startsWith('\u0622')) out.add('\u0621\u0627' + base.slice(1))
  if (base.endsWith('\u0648\u0627')) out.add(base.slice(0, -1))
  if (base.endsWith('\u0629')) out.add(base.slice(0, -1) + '\u0647')
  if (base.endsWith('\u0647')) out.add(base.slice(0, -1) + '\u0629')
  if (base.endsWith('\u0649')) out.add(base.slice(0, -1) + '\u064a')
  if (base.endsWith('\u064a')) out.add(base.slice(0, -1) + '\u0649')
  if (/[\u064b\u064c\u064d]/u.test(source)) out.add(base + '\u0646')
  if (base.endsWith('\u0647\u0645')) out.add(base + '\u0648')
  if (base.endsWith('\u0647\u0645\u0648')) out.add(base.slice(0, -1))
  for (const group of spellingPairs) if (group.includes(base)) for (const form of group) out.add(form)
  return [...out]
}
const spellingStats = { total: 0, beforeRejected: 0, afterRejected: 0, examples: [] }
function oldMatcherState(expected, heard) {
  const a = normalizeArabicForMatch(expected), b = normalizeArabicForMatch(heard)
  if (a === b) return 'correct'
  const x = Array.from(a), y = Array.from(b), row = Array.from({ length: y.length + 1 }, (_, i) => i)
  for (let i = 1; i <= x.length; i++) { let prev = row[0]; row[0] = i; for (let j = 1; j <= y.length; j++) { const old = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (x[i - 1] === y[j - 1] ? 0 : 1)); prev = old } }
  const distance = row[y.length], short = Math.min(x.length, y.length), long = Math.max(x.length, y.length)
  if (short >= 4 && distance <= 1) return 'correct'
  return short >= 3 && distance / Math.max(1, long) <= .4 ? 'uncertain' : 'substitution'
}
for (const [base, source] of wordSources) for (const spelling of serviceSpellings(source)) {
  spellingStats.total++
  const beforeState = oldMatcherState(source, spelling)
  const afterState = compareArabicWord(source, spelling).state
  if (beforeState !== 'correct') spellingStats.beforeRejected++
  if (afterState !== 'correct') {
    spellingStats.afterRejected++
    if (spellingStats.examples.length < 12) spellingStats.examples.push({ source, spelling, state: afterState })
  }
}
const punctuationMarks = ['.', ',', '?', ':', '-']
const punctuationPositions = ['prefix', 'suffix', 'middle']
const punctuationAudit = Object.fromEntries(punctuationPositions.map(position => [position, { total: 0, beforeRejected: 0, afterRejected: 0 }]))
for (const word of sources) {
  const chars = Array.from(word)
  if (!chars.length) continue
  for (const mark of punctuationMarks) for (const position of punctuationPositions) {
    let heard
    if (position === 'prefix') heard = mark + word
    else if (position === 'suffix') heard = word + mark
    else heard = [...chars.slice(0, Math.floor(chars.length / 2)), mark, ...chars.slice(Math.floor(chars.length / 2))].join('')
    const stats = punctuationAudit[position]
    stats.total++
    if (oldMatcherState(word, heard) !== 'correct') stats.beforeRejected++
    if (compareArabicWord(word, heard).state !== 'correct') stats.afterRejected++
  }
}
console.log(`Generated ${total.toLocaleString()} distinct mutations from ${sources.size.toLocaleString()} normalized Quranic word forms across ${edition.totalAyahs.toLocaleString()} ayahs.`)
console.log(`Mutation types: ${JSON.stringify(kinds)}`)
console.log('Before columns replay the legacy word-matcher threshold; the tolerant parity guard replays the prior full speech-sensitivity step.')
console.log('| Sensitivity | Before false accept | Before false reject | Before near | After false accept | After false reject | After near |')
console.log('|---|---:|---:|---:|---:|---:|---:|')
for (const level of levels) console.log(`| ${level} | ${before[level].correct} (${(100 * before[level].correct / total).toFixed(2)}%) | ${before[level].substitution} (${(100 * before[level].substitution / total).toFixed(2)}%) | ${before[level].uncertain} | ${after[level].correct} (${(100 * after[level].correct / total).toFixed(2)}%) | ${after[level].substitution} (${(100 * after[level].substitution / total).toFixed(2)}%) | ${after[level].uncertain} |`)
if (acceptedMutations.byKind['waw-fa-swap'] || acceptedMutations.byKind['verb-ya-ta'] || JSON.stringify(currentTolerantWithoutOrthography) !== JSON.stringify(legacyTolerant)) process.exitCode = 1
console.log('\nLegal spelling variants: independent rule generator; denominator is generated spelling forms from Quran data.')
console.log('| Direction | Before rejected (false red/neutral) | After rejected |')
console.log('|---|---:|---:|')
console.log(`| expected word → service spelling | ${spellingStats.beforeRejected}/${spellingStats.total} (${(100 * spellingStats.beforeRejected / spellingStats.total).toFixed(2)}%) | ${spellingStats.afterRejected}/${spellingStats.total} (${(100 * spellingStats.afterRejected / spellingStats.total).toFixed(2)}%) |`)
console.log(`Rejected examples after: ${JSON.stringify(spellingStats.examples)}`)
console.log('\nSynthetic memory mutations classified correct after (orthographic overlaps reported separately):')
console.log(JSON.stringify({ total: acceptedMutations.total, byKind: acceptedMutations.byKind, examples: acceptedMutations.examples }))
if (spellingStats.afterRejected) process.exitCode = 1
console.log('\nPunctuation-only differences (period, comma, question mark, colon, hyphen at token boundaries/interior):')
console.log('| Position | Before rejected | After rejected |')
console.log('|---|---:|---:|')
for (const position of punctuationPositions) {
  const stats = punctuationAudit[position]
  console.log(`| ${position} | ${stats.beforeRejected}/${stats.total} (${(100 * stats.beforeRejected / stats.total).toFixed(2)}%) | ${stats.afterRejected}/${stats.total} (${(100 * stats.afterRejected / stats.total).toFixed(2)}%) |`)
}
if (punctuationPositions.some(position => punctuationAudit[position].afterRejected)) process.exitCode = 1
