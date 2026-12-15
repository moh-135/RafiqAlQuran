import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const root = process.cwd()
const manifest = JSON.parse(await readFile(resolve(root, 'src/data/warsh-checksums.json'), 'utf8'))
const compact = {
  schemaVersion: manifest.schemaVersion,
  source: { editionId: manifest.source.editionId, version: manifest.source.version, responseSha256: manifest.source.responseSha256 },
  expectedSurahs: manifest.expectedSurahs,
  surahs: manifest.surahs.map(({ number, sha256 }) => ({ number, sha256 })),
}
await writeFile(resolve(root, 'public/quran/review-checksums.json'), `${JSON.stringify(compact)}\n`, 'utf8')
