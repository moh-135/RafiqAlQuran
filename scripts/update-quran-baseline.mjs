import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'

const approval = process.argv.slice(2).join(' ').trim()
if (approval.length < 24) {
  console.error('Refusing to update hashes. Provide a documented approval/reference: npm run baseline:quran -- "Approved reference ..."')
  process.exit(2)
}

const path = new URL('../public/quran/warsh-edition.json', import.meta.url)
const edition = JSON.parse(await readFile(path, 'utf8'))
const sha256 = value => createHash('sha256').update(value, 'utf8').digest('hex').toUpperCase()
const manifest = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  approvalReference: approval,
  source: { provider: edition.source.provider, editionId: edition.source.editionId, version: edition.source.version, responseSha256: edition.source.sha256 },
  expectedSurahs: 114,
  expectedAyahs: 6214,
  surahs: edition.surahs.map(surah => {
    const rows = surah.ayahs.map(ayah => {
      const markRuns = []
      let run = []
      for (const char of ayah.text) {
        if (/\p{M}/u.test(char)) run.push(`U+${char.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`)
        else if (run.length) { markRuns.push(run); run = [] }
      }
      if (run.length) markRuns.push(run)
      return { ayahNumber: ayah.ayahNumber, sha256: sha256(ayah.text), markRunsSha256: sha256(JSON.stringify(markRuns)) }
    })
    const stablePayload = JSON.stringify(surah.ayahs.map(ayah => [ayah.ayahNumber, ayah.text]))
    return { number: surah.number, nameArabic: surah.nameArabic, ayahCount: surah.ayahCount, sha256: sha256(stablePayload), ayahs: rows }
  }),
}
await writeFile(new URL('../src/data/warsh-checksums.json', import.meta.url), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
console.log(`Wrote hashes for ${manifest.expectedSurahs} surahs and ${manifest.expectedAyahs} ayahs.`)
