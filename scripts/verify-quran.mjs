import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import * as fontkit from 'fontkit'

const paths = {
  edition: new URL('../public/quran/warsh-edition.json', import.meta.url),
  baseline: new URL('../src/data/warsh-checksums.json', import.meta.url),
  font: new URL('../public/fonts/quran-current.woff2', import.meta.url),
  reportJson: new URL('../verify-report.json', import.meta.url),
  reportMd: new URL('../verify-report.md', import.meta.url),
  reportPublic: new URL('../public/quran/verify-report.json', import.meta.url),
  priority: new URL('../public/quran/review-priority.json', import.meta.url),
}
const sha = value => createHash('sha256').update(value, 'utf8').digest('hex').toUpperCase()
const bytesSha = value => createHash('sha256').update(value).digest('hex').toUpperCase()
const readJson = async url => JSON.parse(await readFile(url, 'utf8'))
const edition = await readJson(paths.edition)
const baseline = await readJson(paths.baseline)
const priority = await readJson(paths.priority)
const fontBytes = await readFile(paths.font)
const font = fontkit.create(fontBytes)
const expectedSurahs = baseline.expectedSurahs
const expectedAyahs = baseline.expectedAyahs
const errors = []
const warnings = []
const hashes = []
const pointCounts = new Map()
const pointExamples = new Map()
const pointLocations = new Map()
const marksByPoint = new Map()
const marks = /\p{M}/u
const controls = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u
const whiteSpace = /\p{White_Space}/u
const isNoncharacter = cp => (cp >= 0xfdd0 && cp <= 0xfdef) || (cp & 0xffff) >= 0xfffe
const refCompare = (a, b) => { const [as, aa] = a.split(':').map(Number); const [bs, ba] = b.split(':').map(Number); return as - bs || aa - ba }
const anomalyGroups = { controlsOrOddSpaces: [], orphanMarks: [], duplicateMarks: [], unusualMarkOrder: [] }
const flatAyahHashes = new Map()
const nfcDifferentAyahs = []
let nfcDifferentCount = 0
const markSequenceCounts = new Map()
let ayahTotal = 0
let marksTotal = 0

if (edition.id !== 'warsh-nafi-al-azraq') errors.push({ check: 'edition-contract', detail: `Unexpected edition id ${edition.id}` })
if (!Array.isArray(edition.surahs) || edition.surahs.length !== expectedSurahs || expectedSurahs !== 114) {
  errors.push({ check: 'surah-count', expected: 114, actual: edition.surahs?.length ?? null })
}
if (baseline.source?.responseSha256 !== edition.source?.sha256) {
  warnings.push({ check: 'source-response-digest', expected: baseline.source?.responseSha256, actual: edition.source?.sha256, detail: 'Source response metadata changed; this is not by itself proof of an ayah text change.' })
}
if (!fontBytes.length) errors.push({ check: 'font-file', detail: 'Bundled WOFF2 file is empty.' })

for (let si = 0; si < (edition.surahs?.length ?? 0); si++) {
  const surah = edition.surahs[si]
  const expectedSurah = baseline.surahs?.[si]
  if (!expectedSurah) {
    errors.push({ check: 'unexpected-surah', location: `${si + 1}`, actual: surah.number })
    continue
  }
  const surahRef = String(si + 1)
  if (surah.number !== si + 1 || surah.number !== expectedSurah.number) errors.push({ check: 'surah-sequence', location: surahRef, expected: si + 1, actual: surah.number })
  if (!surah.nameArabic) errors.push({ check: 'surah-name-empty', location: surahRef })
  if (surah.ayahCount !== expectedSurah.ayahCount || surah.ayahs?.length !== surah.ayahCount) errors.push({ check: 'surah-ayah-count', location: surahRef, expected: expectedSurah.ayahCount, actual: surah.ayahs?.length ?? null, declared: surah.ayahCount })
  if (!Array.isArray(surah.ayahs)) continue
  const actualSurahPayload = JSON.stringify(surah.ayahs.map(ayah => [ayah.ayahNumber, ayah.text]))
  const actualSurahHash = sha(actualSurahPayload)
  const changedAyahs = []

  for (let ai = 0; ai < surah.ayahs.length; ai++) {
    const ayah = surah.ayahs[ai]
    const location = `${surah.number}:${ayah.ayahNumber}`
    const expectedAyah = expectedSurah.ayahs?.[ai]
    ayahTotal++
    if (ayah.surahNumber !== surah.number || ayah.ayahNumber !== ai + 1) errors.push({ check: 'ayah-sequence', location, expected: `${surah.number}:${ai + 1}`, actual: `${ayah.surahNumber}:${ayah.ayahNumber}` })
    if (typeof ayah.text !== 'string' || ayah.text.length === 0) {
      errors.push({ check: 'empty-ayah', location })
      continue
    }
    const ayahHash = sha(ayah.text)
    flatAyahHashes.set(location, ayahHash)
    if (!expectedAyah || expectedAyah.ayahNumber !== ayah.ayahNumber) {
      errors.push({ check: 'ayah-baseline-missing', location, baselineAyah: expectedAyah?.ayahNumber ?? null })
    } else if (expectedAyah.sha256 !== ayahHash) {
      changedAyahs.push({ location, expectedSha256: expectedAyah.sha256, actualSha256: ayahHash })
      errors.push({ check: 'ayah-text-digest', location, expectedSha256: expectedAyah.sha256, actualSha256: ayahHash })
    }

    if (ayah.text.normalize('NFC') !== ayah.text) {
      nfcDifferentCount++
      if (nfcDifferentAyahs.length < 100) nfcDifferentAyahs.push({ location, currentSha256: ayahHash, nfcWouldDiffer: true })
    }
    let hasBase = false
    let markRun = []
    const currentMarkRuns = []
    let previousMark = ''
    for (const char of ayah.text) {
      const cp = char.codePointAt(0)
      const codePoint = `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`
      pointCounts.set(cp, (pointCounts.get(cp) ?? 0) + 1)
      if (!pointExamples.has(cp)) pointExamples.set(cp, new Set())
      if (pointExamples.get(cp).size < 8) pointExamples.get(cp).add(location)
      if (!pointLocations.has(cp)) pointLocations.set(cp, new Set())
      pointLocations.get(cp).add(location)
      const isMark = marks.test(char)
      if (isMark) {
        marksTotal++
        marksByPoint.set(cp, (marksByPoint.get(cp) ?? 0) + 1)
        if (!hasBase) anomalyGroups.orphanMarks.push({ location, codePoint, detail: 'Combining mark has no preceding non-mark base in its local run.' })
        if (previousMark === char) anomalyGroups.duplicateMarks.push({ location, codePoint, detail: 'Same combining mark occurs consecutively.' })
        markRun.push(codePoint)
        previousMark = char
      } else {
        if (markRun.length) {
          currentMarkRuns.push(markRun)
          if (markRun.length >= 2) {
            const key = JSON.stringify(markRun)
            const entry = markSequenceCounts.get(key) ?? { sequence: markRun, count: 0, examples: [] }
            entry.count++
            if (entry.examples.length < 8) entry.examples.push(location)
            markSequenceCounts.set(key, entry)
          }
        }
        markRun = []
        previousMark = ''
        hasBase = !whiteSpace.test(char) && !controls.test(char)
      }
      if (controls.test(char) || isNoncharacter(cp) || (whiteSpace.test(char) && cp !== 0x20)) {
        anomalyGroups.controlsOrOddSpaces.push({ location, codePoint, detail: controls.test(char) ? 'Control/format/separator character in ayah text.' : isNoncharacter(cp) ? 'Unicode noncharacter in ayah text.' : 'Non-ASCII whitespace in ayah text.' })
      }
      if (!font.hasGlyphForCodePoint(cp)) errors.push({ check: 'font-cmap-missing', location, codePoint, character: char })
    }
    if (markRun.length) {
      currentMarkRuns.push(markRun)
      if (markRun.length >= 2) {
        const key = JSON.stringify(markRun)
        const entry = markSequenceCounts.get(key) ?? { sequence: markRun, count: 0, examples: [] }
        entry.count++
        if (entry.examples.length < 8) entry.examples.push(location)
        markSequenceCounts.set(key, entry)
      }
    }
    const markRunsSha256 = sha(JSON.stringify(currentMarkRuns))
    if (expectedAyah && expectedAyah.markRunsSha256 !== markRunsSha256) anomalyGroups.unusualMarkOrder.push({ location, expectedSha256: expectedAyah.markRunsSha256, actualSha256: markRunsSha256, actualMarkRuns: currentMarkRuns, detail: 'Combining-mark runs/order differs from the approved hash baseline.' })
  }
  const row = { surahNumber: surah.number, expectedSha256: expectedSurah.sha256, actualSha256: actualSurahHash, changedAyahs }
  hashes.push(row)
  if (expectedSurah.sha256 !== actualSurahHash && changedAyahs.length === 0) errors.push({ check: 'surah-text-digest', location: surahRef, expectedSha256: expectedSurah.sha256, actualSha256: actualSurahHash, detail: 'Surah fingerprint differs; no individual mismatch was located, inspect order/boundaries.' })
}
if (ayahTotal !== expectedAyahs || ayahTotal !== edition.totalAyahs || expectedAyahs !== 6214) errors.push({ check: 'total-ayah-count', expected: 6214, contract: edition.totalAyahs, actual: ayahTotal })
if (edition.surahs?.length !== baseline.surahs?.length) errors.push({ check: 'surah-baseline-count', expected: baseline.surahs?.length, actual: edition.surahs?.length })

for (const [check, rows] of Object.entries(anomalyGroups)) if (rows.length) warnings.push({ check, count: rows.length, detail: 'Review findings; text was not modified.' })
const fontHash = bytesSha(fontBytes)
const frequency = [...pointCounts.entries()].map(([cp, count]) => ({ codePoint: `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`, character: String.fromCodePoint(cp), count, coveredByFont: font.hasGlyphForCodePoint(cp), examples: [...(pointExamples.get(cp) ?? [])], ayahs: [...(pointLocations.get(cp) ?? [])].sort(refCompare) })).sort((a, b) => a.count - b.count || a.codePoint.localeCompare(b.codePoint))
const rareCodePoints = frequency.filter(item => item.count <= 100)
const stackedMarkSequences = [...markSequenceCounts.values()].sort((a, b) => a.count - b.count || JSON.stringify(a.sequence).localeCompare(JSON.stringify(b.sequence)))
const rareStackedMarkSequences = stackedMarkSequences.filter(item => item.count <= 2)
const reviewFindings = []
const severityRank = { critical: 0, high: 1, medium: 2, low: 3 }
const addFinding = ({ severity, category, title, detail, codePoint = null, locations = [] }) => {
  const orderedLocations = [...new Set(locations)].sort(refCompare)
  const id = sha(JSON.stringify({ category, codePoint, locations: orderedLocations, title }))
  reviewFindings.push({ id, severity, category, title, detail, codePoint, locations: orderedLocations })
}
for (const item of errors) addFinding({ severity: 'critical', category: item.check, title: item.check, detail: item.detail ?? `Expected ${item.expected ?? 'valid data'}; received ${item.actual ?? 'invalid value'}.`, codePoint: item.codePoint ?? null, locations: item.location?.includes(':') ? [item.location] : [] })
const controlsByCode = new Map()
for (const item of anomalyGroups.controlsOrOddSpaces) {
  const rows = controlsByCode.get(item.codePoint) ?? []
  rows.push(item); controlsByCode.set(item.codePoint, rows)
}
for (const [codePoint, rows] of controlsByCode) addFinding({ severity: 'high', category: 'controls-or-spaces', title: 'محرف تنسيق أو مسافة غير معتادة', detail: `${rows.length} ظهورًا؛ المحرف ${codePoint} معروض للمراجعة ولم يُحذف.`, codePoint, locations: rows.map(row => row.location) })
for (const [category, title, severity] of [
  ['orphanMarks', 'علامة تشكيل يتيمة محتملة', 'critical'],
  ['duplicateMarks', 'علامة تشكيل مكررة متتابعة', 'high'],
  ['unusualMarkOrder', 'تتابع العلامات يختلف عن خط الأساس', 'critical'],
]) for (const item of anomalyGroups[category]) addFinding({ severity, category, title, detail: item.detail, codePoint: item.codePoint ?? null, locations: [item.location] })
for (const item of rareCodePoints) addFinding({ severity: 'medium', category: 'rare-code-point', title: `رمز Unicode نادر ${item.codePoint}`, detail: `ظهر ${item.count} مرة؛ هذه أولوية فحص آلي وليست حكمًا بوجود خطأ.`, codePoint: item.codePoint, locations: item.ayahs })
for (const item of rareStackedMarkSequences) addFinding({ severity: 'low', category: 'rare-stacked-marks', title: 'تتابع نادر لعلامات تشكيل متراكبة', detail: `التتابع ${item.sequence.join(' + ')} ظهر ${item.count} مرة.`, locations: item.examples })
reviewFindings.sort((a, b) => severityRank[a.severity] - severityRank[b.severity] || (a.locations[0] ?? '').localeCompare(b.locations[0] ?? '', undefined, { numeric: true }) || a.title.localeCompare(b.title))
const report = {
  generatedAt: new Date().toISOString(),
  source: { provider: edition.source.provider, editionId: edition.source.editionId, version: edition.source.version, responseSha256: edition.source.sha256, baselineResponseSha256: baseline.source.responseSha256 },
  result: errors.length ? 'FAIL' : warnings.length ? 'PASS_WITH_REVIEW_FINDINGS' : 'PASS',
  counts: { surahs: edition.surahs?.length ?? 0, ayahs: ayahTotal, unicodeCodePoints: frequency.length, unicodeOccurrences: [...pointCounts.values()].reduce((a, b) => a + b, 0), combiningMarkOccurrences: marksTotal, nonNfcAyahs: nfcDifferentCount, stackedMarkSequences: stackedMarkSequences.length, rareStackedMarkSequences: rareStackedMarkSequences.length, cmapEntries: font.characterSet.length, missingGlyphs: errors.filter(item => item.check === 'font-cmap-missing').length, errors: errors.length, warnings: warnings.reduce((sum, item) => sum + (item.count ?? 1), 0) },
  font: { file: 'public/fonts/quran-current.woff2', sha256: fontHash, cmapUniquePoints: font.characterSet.length, coverage: errors.some(item => item.check === 'font-cmap-missing') ? 'FAIL' : 'PASS' },
  structuralErrors: errors.filter(item => !['ayah-text-digest', 'surah-text-digest', 'font-cmap-missing'].includes(item.check)),
  fingerprintMismatches: errors.filter(item => item.check === 'ayah-text-digest' || item.check === 'surah-text-digest'),
  fontMissingCodePoints: errors.filter(item => item.check === 'font-cmap-missing'),
  reviewFindings,
  warnings,
  unicode: { frequency, rareCodePoints, nonNfcAyahs: { count: nfcDifferentCount, examples: nfcDifferentAyahs, policy: 'NFC is measured for visibility only. The original source code point sequence is preserved and never normalized.' }, stackedMarkSequences, rareStackedMarkSequences, anomalyGroups },
  surahFingerprints: hashes,
  humanReviewNotice: 'Automated checks detect changes and technical anomalies only; they do not establish Quranic correctness. Human review against an authorized Warsh Mushaf remains required.',
}
await writeFile(paths.reportJson, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
const appReport = { generatedAt: report.generatedAt, source: report.source, result: report.result, counts: report.counts, font: report.font, reviewFindings: report.reviewFindings, humanReviewNotice: report.humanReviewNotice }
await writeFile(paths.reportPublic, JSON.stringify(appReport), 'utf8')
const lines = [
  '# تقرير التحقق الآلي من بيانات ورش', '',
  `- النتيجة: **${report.result}**`,
  `- المصدر: Quranpedia، الطبعة ${edition.source.editionId} · ${edition.source.version}`,
  `- البنية: ${report.counts.surahs} سورة، ${report.counts.ayahs} آية`,
  `- رموز Unicode: ${report.counts.unicodeCodePoints} نقطة، ${report.counts.unicodeOccurrences} ظهورًا`,
  `- الخط: ${report.font.file} · SHA-256 ${fontHash} · cmap ${report.counts.cmapEntries} نقطة · رموز ناقصة ${report.counts.missingGlyphs}`,
  `- اختلاف بصمات الآيات: ${report.fingerprintMismatches.length} · أخطاء بنيوية: ${report.structuralErrors.length} · نتائج Unicode للمراجعة: ${report.counts.warnings}`,
  '', '## فحوص البنية والبصمات', '',
  `بصمة رد المصدر في البيانات: ${edition.source.sha256}`,
  `بصمة رد المصدر عند إنشاء خط الأساس: ${baseline.source.responseSha256}`,
  '', '| السورة | SHA-256 المتوقع | SHA-256 الحالي | اختلافات الآيات |', '|---:|---|---|---:|',
  ...hashes.map(row => `| ${row.surahNumber} | ${row.expectedSha256} | ${row.actualSha256} | ${row.changedAyahs.length} |`),
  '', '### الاختلافات التفصيلية', '',
  ...(report.fingerprintMismatches.length ? report.fingerprintMismatches.map(item => `- **${item.location}** · متوقع ${item.expectedSha256} · حالي ${item.actualSha256}`) : ['لا توجد اختلافات عن البصمات المحفوظة.']),
  '', '## تغطية cmap', '',
  ...(report.fontMissingCodePoints.length ? report.fontMissingCodePoints.map(item => `- **${item.location}** · ${item.codePoint} ${item.character} غير موجود في cmap`) : ['كل نقاط Unicode المستخدمة لها glyph في الخط المضمّن.']),
  '', '## سلامة Unicode والشواذ', '',
  `آيات تختلف عن NFC: ${report.unicode.nonNfcAyahs.count} (معلومة فقط؛ تحفظ البصمة ترتيب Unicode الأصلي ولا يجري التطبيع).`,
  `محارف تحكم/مسافات غير معتادة: ${anomalyGroups.controlsOrOddSpaces.length}. علامات يتيمة: ${anomalyGroups.orphanMarks.length}. تكرار علامة متطابقة متتالٍ: ${anomalyGroups.duplicateMarks.length}. اختلاف تتابع العلامات عن خط الأساس: ${anomalyGroups.unusualMarkOrder.length}.`,
  `تتابعات العلامات المتراكبة المختلفة: ${stackedMarkSequences.length}؛ التتابعات النادرة (ظهوران أو أقل): ${rareStackedMarkSequences.length}.`,
  '', 'تُعرض هذه الحالات للتدقيق ولا تُعدّل الأداة النص. اختلاف NFC لا يُعد خطأ لأن النص القرآني يُحفظ وفق تسلسل المصدر. راجع التفاصيل والمواضع في ملف JSON.',
  '', '### نقاط Unicode النادرة (≤ 100 ظهور)', '', '| الرمز | الحرف | العدد | أمثلة سورة:آية |', '|---|---|---:|---|',
  ...rareCodePoints.map(item => `| ${item.codePoint} | ${item.character} | ${item.count} | ${item.examples.join('، ')} |`),
  '', '### توزيع تكرار جميع الرموز', '', '| الرمز | الحرف | العدد | مغطى بالخط | أمثلة سورة:آية |', '|---|---|---:|:---:|---|',
  ...frequency.map(item => `| ${item.codePoint} | ${item.character} | ${item.count} | ${item.coveredByFont ? 'نعم' : 'لا'} | ${item.examples.join('، ')} |`),
  '', '### تتابعات علامات التشكيل المتراكبة النادرة', '',
  '| التتابع | العدد | أمثلة سورة:آية |', '|---|---:|---|',
  ...rareStackedMarkSequences.map(item => `| ${item.sequence.join(' ') } | ${item.count} | ${item.examples.join('، ')} |`),
  '', '## حدود التقرير', '',
  'نجاح الفحوص لا يثبت صحة النص أو رسمه أو طريقه. البصمات تكشف الاختلاف عن خط الأساس ولا تقارن بمعنى الآية. يلزم اعتماد بشري متخصص ومقابلة بمصحف ورش مأذون. لم يُجرَ أي تعديل على نص القرآن.',
]
await writeFile(paths.reportMd, `${lines.join('\n')}\n`, 'utf8')
console.log(`Quran verification ${report.result}: ${report.counts.surahs} surahs, ${report.counts.ayahs} ayahs, ${report.counts.unicodeCodePoints} code points, ${report.counts.missingGlyphs} missing glyphs, ${report.fingerprintMismatches.length} fingerprint mismatches, ${report.counts.warnings} Unicode review findings.`)
console.log('Reports: verify-report.json and verify-report.md')
if (errors.length) process.exitCode = 1
