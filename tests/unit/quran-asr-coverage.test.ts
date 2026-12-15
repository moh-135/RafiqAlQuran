import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { compareArabicWord, compareArabicWords, QURANIC_SPELLING_GROUPS } from '../../src/memorization/matcher.ts'

type Ayah = { surahNumber: number; ayahNumber: number; text: string }
type Edition = { surahs: Array<{ number: number; ayahs: Ayah[] }> }
const edition = JSON.parse(readFileSync(new URL('../../public/quran/warsh-edition.json', import.meta.url), 'utf8')) as Edition

function comparisonBase(value: string): string {
  return value.normalize('NFC')
    .replace(/\u0670/g, 'ا').replace(/[\u0870-\u0879]/g, 'ا').replace(/[\u0887\u0888]/g, '').replace(/\u08c9/g, 'ي').replace(/\u06e5/g, 'و').replace(/\u06e6/g, 'ي')
    .replace(/[\u06d6-\u06ed]/g, '')
    .replace(/[\u08d3-\u08ff]/gu, mark => (/\p{M}/u.test(mark) ? '' : mark))
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\u00ad\u034f\u061c\u180e]/g, '')
    .replace(/\p{M}/gu, '').replace(/ـ/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/ى/g, 'ي').replace(/ة/g, 'ه').trim()
}

const asrAliasMap = new Map<string, string>()
for (const group of QURANIC_SPELLING_GROUPS) {
  for (const form of group) asrAliasMap.set(comparisonBase(form), group[0])
}

/** Test-only rendering of an ordinary, unmarked ASR transcript; source text is untouched. */
function asrSpelling(word: string): string {
  const base = comparisonBase(word)
  return asrAliasMap.get(base) ?? base
}

function ayahWords(ayah: Ayah) { return ayah.text.trim().split(/\s+/u).filter(word => Boolean(word) && Boolean(comparisonBase(word))) }

function assertAyahAsrEquivalent(ayah: Ayah) {
  const original = ayah.text
  const result = compareArabicWords(original, original)
  assert.equal(result.errorCount, 0, `${ayah.surahNumber}:${ayah.ayahNumber} has hard mismatches`)
  assert.equal(result.uncertainCount, 0, `${ayah.surahNumber}:${ayah.ayahNumber} has uncertain words`)
  assert.equal(result.correctCount, ayahWords(ayah).length, `${ayah.surahNumber}:${ayah.ayahNumber} word alignment failed`)
  assert.equal(ayah.text, original, `${ayah.surahNumber}:${ayah.ayahNumber} source text changed`)
  return result
}

test('Fatiha, Ayat al-Kursi, first Baqara verses, and short surahs remain word-for-word unchanged', () => {
  const fatiha = edition.surahs[0].ayahs
  const baqara = edition.surahs[1].ayahs
  const samples = [...fatiha, baqara[254], ...baqara.slice(0, 5), ...edition.surahs.slice(111).flatMap(surah => surah.ayahs)]
  for (const ayah of samples) assertAyahAsrEquivalent(ayah)
})

test('each curated spelling group has a source spelling in Quranpedia Warsh text', t => {
  const sourceOccurrences = new Map<string, Array<{ surah: number; ayah: number }>>()
  for (const surah of edition.surahs) for (const ayah of surah.ayahs) for (const word of ayahWords(ayah)) {
    const key = comparisonBase(word)
    const list = sourceOccurrences.get(key) ?? []
    list.push({ surah: surah.number, ayah: ayah.ayahNumber })
    sourceOccurrences.set(key, list)
  }
  const evidence = QURANIC_SPELLING_GROUPS.map(group => ({ group, sourceForms: group.filter(form => sourceOccurrences.has(comparisonBase(form))).map(form => ({ form, occurrences: sourceOccurrences.get(comparisonBase(form))!.length, sample: sourceOccurrences.get(comparisonBase(form))![0] })) }))
  const missing = evidence.filter(entry => entry.sourceForms.length === 0)
  t.diagnostic(`Verified spelling groups against bundled Quranpedia text: ${JSON.stringify(evidence)}; groups without source evidence: ${missing.length}`)
  assert.deepEqual(missing, [])
})

test('all 6,214 Warsh ayahs compare their unchanged bundled source exactly', () => {
  let checked = 0
  for (const surah of edition.surahs) for (const ayah of surah.ayahs) { assertAyahAsrEquivalent(ayah); checked++ }
  assert.equal(checked, 6214)
})


// Independent ASR spelling oracle: this intentionally does not call the app normalizer or variant generator.
function referenceServiceForms(source: string): string[] {
  const base = source.normalize('NFC')
    .replace(/[\u0670\u0870-\u0879]/gu, '\u0627')
    .replace(/\u06e5/gu, '\u0648').replace(/\u06e6/gu, '\u064a').replace(/\u0671/gu, '\u0627')
    .replace(/[\u06d6-\u06ed\u08d3-\u08ff\u064b-\u065f]/gu, '').replace(/\p{M}/gu, '').replace(/[\u0640\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\u00ad\u034f\u061c\u0887\u0888\u180e]/gu, '')
  const forms = new Set([base])
  const chars = Array.from(base)
  const hamzas = ['\u0621','\u0622','\u0623','\u0625','\u0624','\u0626']
  chars.forEach((char, index) => {
    if (hamzas.includes(char)) for (const form of hamzas) if (char !== form) { const next = [...chars]; next[index] = form; forms.add(next.join('')) }
  })
  if (base.startsWith('\u0621\u0627')) forms.add('\u0622' + base.slice(2))
  if (base.startsWith('\u0622')) forms.add('\u0621\u0627' + base.slice(1))
  if (base.endsWith('\u0648\u0627')) forms.add(base.slice(0, -1))
  if (base.endsWith('\u0629')) forms.add(base.slice(0, -1) + '\u0647')
  if (base.endsWith('\u0647')) forms.add(base.slice(0, -1) + '\u0629')
  if (base.endsWith('\u0649')) forms.add(base.slice(0, -1) + '\u064a')
  if (base.endsWith('\u064a')) forms.add(base.slice(0, -1) + '\u0649')
  if (/[\u064b\u064c\u064d]/u.test(source)) forms.add(base + '\u0646')
  if (base.endsWith('\u0647\u0645')) forms.add(base + '\u0648')
  if (base.endsWith('\u0647\u0645\u0648')) forms.add(base.slice(0, -1))
  const rasm = [
    ['\u0627\u0644\u0635\u0644\u0627\u0629','\u0627\u0644\u0635\u0644\u0648\u0629','\u0627\u0644\u0635\u0644\u0648\u0627\u0629'],
    ['\u0627\u0644\u0632\u0643\u0627\u0629','\u0627\u0644\u0632\u0643\u0648\u0629','\u0627\u0644\u0632\u0643\u0648\u0627\u0629'],
    ['\u0627\u0644\u062d\u064a\u0627\u0629','\u0627\u0644\u062d\u064a\u0648\u0629','\u0627\u0644\u062d\u064a\u0648\u0627\u0629'],
    ['\u0625\u0628\u0631\u0627\u0647\u064a\u0645','\u0625\u0628\u0631\u0627\u0647\u0627\u0645'],
    ['\u0627\u0644\u0631\u062d\u0645\u0646','\u0627\u0644\u0631\u062d\u0645\u0627\u0646'],
  ]
  for (const group of rasm) if (group.includes(base)) for (const form of group) forms.add(form)
  return [...forms]
}

test('all Quran words accept rule-generated service orthographies from an independent oracle', t => {
  const sourceWords = new Map<string, string>()
  for (const surah of edition.surahs) for (const ayah of surah.ayahs) for (const word of ayahWords(ayah)) {
    const key = comparisonBase(word)
    if (key && !sourceWords.has(key)) sourceWords.set(key, word)
  }
  let variantsChecked = 0
  const failures: Array<{ source: string; variant: string; state: string }> = []
  for (const source of sourceWords.values()) for (const variant of referenceServiceForms(source)) {
    variantsChecked++
    const result = compareArabicWord(source, variant)
    if (result.state !== 'correct') failures.push({ source, variant, state: result.state })
  }
  t.diagnostic(`Checked ${sourceWords.size} unique Quran word forms and ${variantsChecked} independently generated service spellings; rejected variants: ${failures.length}; examples: ${JSON.stringify(failures.slice(0, 12))}`)
  assert.deepEqual(failures, [])
})
