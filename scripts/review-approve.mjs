import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import checksums from '../src/data/warsh-checksums.json' with { type: 'json' }
import edition from '../public/quran/warsh-edition.json' with { type: 'json' }
import { createHash } from 'node:crypto'

const [inputPath, ...args] = process.argv.slice(2)
const reviewerIndex = args.indexOf('--reviewer')
const reviewer = reviewerIndex >= 0 ? args[reviewerIndex + 1]?.trim() : ''
if (!inputPath || !reviewer || args.filter((value, index) => value === '--reviewer' && index !== reviewerIndex).length) {
  console.error('Usage: npm run review:approve -- <review-state.json> --reviewer "Reviewer name"')
  process.exit(2)
}

const input = JSON.parse(await readFile(resolve(inputPath), 'utf8'))
if (input.schema !== 'rafiq-warsh-review-state/v1' || input.checksums?.responseSha256 !== checksums.source.responseSha256 || input.checksums?.manifestVersion !== checksums.schemaVersion || input.edition?.id !== edition.id || input.edition?.editionId !== edition.source.editionId || input.edition?.version !== edition.source.version) {
  throw new Error('Review state schema or whole-text checksum does not match the current Warsh data.')
}
if (!Array.isArray(input.checksums?.surahs) || input.checksums.surahs.length !== checksums.surahs.length || checksums.surahs.some((item, index) => input.checksums.surahs[index]?.number !== item.number || input.checksums.surahs[index]?.sha256 !== item.sha256)) {
  throw new Error('Review state surah checksums do not match warsh-checksums.json.')
}
const sha = value => createHash('sha256').update(value, 'utf8').digest('hex').toUpperCase()
if (edition.surahs.some((surah, index) => sha(JSON.stringify(surah.ayahs.map(ayah => [ayah.ayahNumber, ayah.text]))) !== checksums.surahs[index]?.sha256)) {
  throw new Error('Current bundled Warsh text differs from its approved checksum manifest.')
}
if (!Array.isArray(input.review?.surahReviews) || !input.review.surahReviews.length || input.review.surahReviews.some(item => !Number.isInteger(item.surahNumber) || item.surahNumber < 1 || item.surahNumber > checksums.expectedSurahs || !Number.isFinite(Date.parse(item.reviewedAt)))) {
  throw new Error('Review state contains no valid reviewed surahs.')
}

const approval = {
  schemaVersion: 1,
  reviewedBy: reviewer,
  approvedAt: new Date().toISOString(),
  editionVersion: input.edition.version,
  textFingerprint: checksums.source.responseSha256,
  surahs: input.review.surahReviews
    .slice().sort((a, b) => a.surahNumber - b.surahNumber)
    .map(item => ({ surahNumber: item.surahNumber, reviewedAt: item.reviewedAt, textFingerprint: checksums.surahs[item.surahNumber - 1].sha256 })),
}
const outputPath = resolve('public/review-approval.json')
await writeFile(outputPath, `${JSON.stringify(approval, null, 2)}\n`, { encoding: 'utf8', flag: 'w' })
console.log(`Created ${outputPath} for ${reviewer}; ${approval.surahs.length} surahs.`)
