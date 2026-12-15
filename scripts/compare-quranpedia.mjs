import { createHash } from 'node:crypto'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const endpoint = 'https://api.quranpedia.net/v1/mushafs/4'
const currentPath = new URL('../public/quran/warsh-edition.json', import.meta.url)
const reportJsonPath = new URL('../quran-update-diff.json', import.meta.url)
const reportMdPath = new URL('../quran-update-diff.md', import.meta.url)
const sha = bytes => createHash('sha256').update(bytes).digest('hex').toUpperCase()
const tempDirectory = await mkdtemp(join(tmpdir(), 'rafiq-quranpedia-'))
const temporaryResponse = join(tempDirectory, 'edition-4.json')

try {
  const response = await fetch(endpoint, { signal: AbortSignal.timeout(60_000), headers: { Accept: 'application/json' } })
  if (!response.ok) throw new Error(`Quranpedia returned HTTP ${response.status}`)
  const responseBytes = Buffer.from(await response.arrayBuffer())
  await writeFile(temporaryResponse, responseBytes)
  const remote = JSON.parse(await readFile(temporaryResponse, 'utf8'))
  if (remote.id !== 4 || !Array.isArray(remote.surahs)) throw new Error('Response is not Quranpedia Warsh edition 4')
  const current = JSON.parse(await readFile(currentPath, 'utf8'))
  const oldByRef = new Map(current.surahs.flatMap(s => s.ayahs.map(a => [`${s.number}:${a.ayahNumber}`, a.text])))
  const newByRef = new Map(remote.surahs.flatMap((s, index) => s.ayahs.map(a => [`${index + 1}:${a.number}`, a.text])))
  const differences = []
  for (const [location, oldText] of oldByRef) {
    if (!newByRef.has(location)) differences.push({ location, type: 'removed', oldText, newText: null })
    else if (newByRef.get(location) !== oldText) differences.push({ location, type: 'changed', oldText, newText: newByRef.get(location) })
  }
  for (const [location, newText] of newByRef) if (!oldByRef.has(location)) differences.push({ location, type: 'added', oldText: null, newText })
  const sortRef = (a, b) => { const [as, aa] = a.location.split(':').map(Number); const [bs, ba] = b.location.split(':').map(Number); return as - bs || aa - ba }
  differences.sort(sortRef)
  const report = {
    comparedAt: new Date().toISOString(),
    endpoint,
    currentEdition: 'Quranpedia Warsh edition 4 (local snapshot)',
    incomingEditionId: remote.id,
    incomingEditionName: remote.name,
    incomingDescription: remote.description,
    incomingResponseSha256: sha(responseBytes),
    incomingSurahs: remote.surahs.length,
    incomingAyahs: newByRef.size,
    currentResponseSha256: current.source.sha256,
    differences,
    applied: false,
    note: 'Read-only comparison. No application dataset, font, baseline, or source metadata was replaced.',
  }
  await writeFile(reportJsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  const markdown = [
    '# مقارنة تحديث Quranpedia · ورش 4', '',
    `- وقت المقارنة: ${report.comparedAt}`,
    `- بصمة الاستجابة الجديدة: ${report.incomingResponseSha256}`,
    `- عدد السور/الآيات الجديدة: ${report.incomingSurahs} / ${report.incomingAyahs}`,
    `- مواضع متغيرة: ${differences.filter(row => row.type === 'changed').length}`,
    `- آيات مضافة: ${differences.filter(row => row.type === 'added').length}`,
    `- آيات محذوفة: ${differences.filter(row => row.type === 'removed').length}`,
    '', 'هذه مقارنة فقط؛ لم يُستبدل أي ملف.', '',
    '| الموضع | الحالة | النص الحالي | النص الوارد |', '|---|---|---|---|',
    ...(differences.length ? differences.map(row => `| ${row.location} | ${row.type} | ${String(row.oldText ?? '—').replaceAll('|', '\\|').replaceAll('\n', ' ')} | ${String(row.newText ?? '—').replaceAll('|', '\\|').replaceAll('\n', ' ')} |`) : ['| — | لا اختلاف | — | — |']),
  ].join('\n') + '\n'
  await writeFile(reportMdPath, markdown, 'utf8')
  console.log(`Compared Quranpedia edition 4: ${differences.length} verse differences. No data was replaced.`)
  console.log('Reports: quran-update-diff.json and quran-update-diff.md')
} finally {
  await rm(tempDirectory, { recursive: true, force: true })
}
