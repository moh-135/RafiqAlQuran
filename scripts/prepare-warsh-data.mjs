import { createHash } from 'node:crypto'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { basename, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Copies Quranpedia source strings verbatim. This script never normalizes text.
const input = resolve(process.argv[2] ?? '')
if (!process.argv[2]) throw new Error('Usage: node scripts/prepare-warsh-data.mjs <temporary-api-response.json>')
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const raw = await readFile(input)
const api = JSON.parse(raw.toString('utf8'))
if (api.id !== 4 || !Array.isArray(api.surahs)) throw new Error('Input is not Quranpedia Warsh edition 4')

const sourceHash = createHash('sha256').update(raw).digest('hex').toUpperCase()
const edition = {
  id: 'warsh-nafi-al-azraq',
  narration: "Warsh from Nafi'",
  transmission: 'Al-Azraq',
  numberingSystem: 'Madinan-latter',
  totalAyahs: 6214,
  bismillahText: api.bismillah,
  source: {
    provider: 'Quranpedia.net',
    editionId: '4',
    editionName: api.name,
    apiUrl: 'https://api.quranpedia.net/v1/mushafs/4',
    sourceUrl: 'https://quranpedia.net',
    licenseUrl: 'https://api.quranpedia.net/dumps/LICENSE.md',
    fetchedAt: '2026-12-12',
    sha256: sourceHash,
    version: 'Quranpedia edition 4; fetched 2026-12-12; license version 2026-12-01',
  },
  surahs: api.surahs.map((surah, index) => ({
    number: index + 1,
    nameArabic: surah.name,
    ayahCount: surah.ayahs.length,
    ayahs: surah.ayahs.map(ayah => ({
      surahNumber: Number(ayah.surah),
      ayahNumber: ayah.number,
      text: ayah.text,
      pageNumber: ayah.page_number,
      juzNumber: ayah.juz,
      hizbNumber: ayah.hizb,
      rukuNumber: ayah.ruku,
      ...(ayah.number_in_hafs ? { numberInHafs: ayah.number_in_hafs } : {}),
    })),
  })),
}

const errors = []
if (edition.surahs.length !== 114) errors.push(`surah count=${edition.surahs.length}`)
let total = 0
for (let si = 0; si < edition.surahs.length; si++) {
  const s = edition.surahs[si]
  if (s.number !== si + 1) errors.push(`surah order at ${si + 1}`)
  if (s.ayahCount !== s.ayahs.length) errors.push(`surah ${s.number} count mismatch`)
  for (let ai = 0; ai < s.ayahs.length; ai++) {
    const a = s.ayahs[ai]
    if (a.surahNumber !== s.number || a.ayahNumber !== ai + 1 || !a.text) errors.push(`ayah order/text ${s.number}:${ai + 1}`)
    total++
  }
}
if (total !== 6214) errors.push(`ayah count=${total}`)
if (errors.length) throw new Error(errors.slice(0, 20).join('\n'))

const pointCounts = new Map()
const pointAyahs = new Map()
const stacked = new Map()
const unicodeNames = new Map()
try {
  const coverageCsv = await readFile(resolve(root, 'fonts-eval/results/codepoint-coverage.csv'), 'utf8')
  for (const line of coverageCsv.split(/\r?\n/).slice(1)) {
    const columns = line.split(',')
    if (columns[0] && columns[2]) unicodeNames.set(columns[0], columns[2])
  }
} catch { /* code point is still reported numerically if the earlier font audit is unavailable */ }
const marks = /\p{M}/u
const rareRanges = cp => (cp >= 0x870 && cp <= 0x89f) || (cp >= 0x6d6 && cp <= 0x6ed) || (cp >= 0x8d0 && cp <= 0x8ff)
for (const surah of edition.surahs) for (const ayah of surah.ayahs) {
  const ref = `${surah.number}:${ayah.ayahNumber}`
  const chars = Array.from(ayah.text)
  let consecutiveMarks = 0
  let maxStack = 0
  for (const char of chars) {
    const cp = char.codePointAt(0)
    pointCounts.set(cp, (pointCounts.get(cp) ?? 0) + 1)
    if (rareRanges(cp)) {
      if (!pointAyahs.has(cp)) pointAyahs.set(cp, new Set())
      pointAyahs.get(cp).add(ref)
    }
    if (marks.test(char)) { consecutiveMarks++; maxStack = Math.max(maxStack, consecutiveMarks) }
    else consecutiveMarks = 0
  }
  if (maxStack >= 2) stacked.set(ref, maxStack)
}
const rare = [...pointAyahs.entries()].filter(([cp]) => (pointCounts.get(cp) ?? 0) <= 100).map(([cp, refs]) => ({
  codePoint: `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`,
  character: String.fromCodePoint(cp),
  unicodeName: unicodeNames.get(`U+${cp.toString(16).toUpperCase().padStart(4, '0')}`) ?? 'Unicode name unavailable',
  count: pointCounts.get(cp),
  ayahs: [...refs].sort((a, b) => { const [as, aa] = a.split(':').map(Number); const [bs, ba] = b.split(':').map(Number); return as - bs || aa - ba }),
})).sort((a, b) => a.count - b.count || a.codePoint.localeCompare(b.codePoint))
const report = {
  generatedAt: '2026-12-12',
  sourceResponseSha256: sourceHash,
  sourceEdition: 'Quranpedia Warsh edition 4',
  totalAyahs: total,
  method: 'Rare Unicode: code points in Arabic Extended-A, Arabic Extended-B, Quranic annotation ranges (U+06D6–06ED, U+0870–089F, U+08D0–08FF) occurring at most 100 times in the edition, with counts and ayah references. Stacked marks: two or more consecutive Unicode combining marks in unchanged source strings. Automated priority list only; not a ruling or error diagnosis.',
  rareCodePoints: rare,
  rareCodePointAyahs: [...new Set(rare.flatMap(item => item.ayahs))].sort((a, b) => { const [as, aa] = a.split(':').map(Number); const [bs, ba] = b.split(':').map(Number); return as - bs || aa - ba }),
  stackedMarkAyahs: [...stacked.entries()].map(([reference, maxConsecutiveMarks]) => ({ reference, maxConsecutiveMarks })),
}

await mkdir(resolve(root, 'public/quran'), { recursive: true })
await writeFile(resolve(root, 'public/quran/warsh-edition.json'), JSON.stringify(edition), 'utf8')
await writeFile(resolve(root, 'docs/warsh-review-priority.json'), JSON.stringify(report, null, 2), 'utf8')
await writeFile(resolve(root, 'public/quran/review-priority.json'), JSON.stringify(report), 'utf8')
console.log(JSON.stringify({ input: basename(input), sourceSha256: sourceHash, surahs: edition.surahs.length, ayahs: total, uniqueCodePoints: pointCounts.size, rareCodePoints: rare.length, rareCodePointAyahs: report.rareCodePointAyahs.length, stackedMarkAyahs: stacked.size }))
