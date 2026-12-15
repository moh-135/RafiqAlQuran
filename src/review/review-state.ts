import type { WarshEdition } from '../data/warsh-schema'
import type { ReviewState } from '../storage'
import { appBaseUrl } from '../config/base-url.ts'

export const REVIEW_STATE_SCHEMA = 'rafiq-warsh-review-state/v1'
export type ReviewApproval = {
  schemaVersion: 1
  reviewedBy: string
  approvedAt: string
  editionVersion: string
  textFingerprint: string
  surahs: { surahNumber: number; reviewedAt: string; textFingerprint: string }[]
}
export type ReviewStateExport = {
  schema: typeof REVIEW_STATE_SCHEMA
  exportedAt: string
  edition: { id: string; editionId: string; version: string }
  checksums: { manifestVersion: number; responseSha256: string; surahs: { number: number; sha256: string }[] }
  review: ReviewState
}

type ReviewChecksums = { schemaVersion: number; source: { responseSha256: string }; expectedSurahs: number; surahs: { number: number; sha256: string }[] }
let checksumsPromise: Promise<ReviewChecksums> | undefined
export function getReviewChecksums() {
  checksumsPromise ??= fetch(`${appBaseUrl}quran/review-checksums.json`).then(response => {
    if (!response.ok) throw new Error(`تعذر تحميل بصمات ورش (${response.status})`)
    return response.json() as Promise<ReviewChecksums>
  }).catch(error => { checksumsPromise = undefined; throw error })
  return checksumsPromise
}

export async function createReviewStateExport(review: ReviewState, edition: WarshEdition): Promise<ReviewStateExport> {
  const checksums = await getReviewChecksums()
  return {
    schema: REVIEW_STATE_SCHEMA,
    exportedAt: new Date().toISOString(),
    edition: { id: edition.id, editionId: edition.source.editionId, version: edition.source.version ?? '' },
    checksums: {
      manifestVersion: checksums.schemaVersion,
      responseSha256: checksums.source.responseSha256,
      surahs: checksums.surahs.map(surah => ({ number: surah.number, sha256: surah.sha256 })),
    },
    review,
  }
}

export async function validateReviewStateExport(value: unknown, edition: WarshEdition): Promise<{ ok: true; review: ReviewState } | { ok: false; reason: string }> {
  const checksums = await getReviewChecksums()
  if (!value || typeof value !== 'object') return { ok: false, reason: 'الملف ليس كائن JSON صالحًا.' }
  const item = value as Partial<ReviewStateExport>
  if (item.schema !== REVIEW_STATE_SCHEMA) return { ok: false, reason: 'إصدار ملف المراجعة غير مدعوم.' }
  if (!item.edition || item.edition.id !== edition.id || item.edition.editionId !== edition.source.editionId || item.edition.version !== (edition.source.version ?? '')) return { ok: false, reason: 'إصدار بيانات ورش في الملف لا يطابق بيانات التطبيق.' }
  if (!item.checksums || item.checksums.manifestVersion !== checksums.schemaVersion || item.checksums.responseSha256 !== checksums.source.responseSha256 || !Array.isArray(item.checksums.surahs)) return { ok: false, reason: 'بصمة النص في الملف لا تطابق بصمة بيانات التطبيق؛ لم تُستعد أي حالة.' }
  const importedHashes = item.checksums.surahs
  if (importedHashes.length !== checksums.surahs.length || checksums.surahs.some((surah, index) => importedHashes[index]?.number !== surah.number || importedHashes[index]?.sha256 !== surah.sha256)) return { ok: false, reason: 'بصمات السور في الملف لا تطابق warsh-checksums.json؛ لم تُستعد أي حالة.' }
  const actualHashes = await getActualSurahFingerprints(edition)
  if (checksums.surahs.some(surah => actualHashes.get(surah.number) !== surah.sha256)) return { ok: false, reason: 'بصمة بيانات التطبيق الحالية لا تطابق warsh-checksums.json؛ لم تُستعد أي حالة.' }
  const review = item.review
  if (!review || !Array.isArray(review.surahReviews) || !Array.isArray(review.ayahNotes) || !Array.isArray(review.ignoredFindings)) return { ok: false, reason: 'بيانات حالة المراجعة ناقصة أو غير صالحة.' }
  const validSurahs = new Set(edition.surahs.map(surah => surah.number))
  if (review.surahReviews.some(record => !validSurahs.has(record.surahNumber) || !isDate(record.reviewedAt))) return { ok: false, reason: 'قائمة السور أو تواريخ المراجعة غير صالحة.' }
  if (review.ayahNotes.some(note => !validSurahs.has(note.surahNumber) || !Number.isInteger(note.ayahNumber) || note.ayahNumber < 1 || note.ayahNumber > (edition.surahs[note.surahNumber - 1]?.ayahCount ?? 0) || note.key !== `${note.surahNumber}:${note.ayahNumber}` || typeof note.note !== 'string' || !isDate(note.updatedAt))) return { ok: false, reason: 'ملاحظات المراجع في الملف غير صالحة.' }
  if (review.ignoredFindings.some(finding => typeof finding.findingId !== 'string' || !finding.findingId || !isDate(finding.ignoredAt))) return { ok: false, reason: 'قرارات تجاهل ملاحظات Unicode في الملف غير صالحة.' }
  return { ok: true, review: structuredClone(review) }
}

export async function evaluateReviewApproval(value: unknown, edition: WarshEdition) {
  const checksums = await getReviewChecksums()
  if (!value || typeof value !== 'object') return { approval: null, validSurahs: new Set<number>(), staleSurahs: [] as number[] }
  const approval = value as ReviewApproval
  if (approval.schemaVersion !== 1 || !Array.isArray(approval.surahs) || typeof approval.reviewedBy !== 'string' || typeof approval.approvedAt !== 'string' || typeof approval.textFingerprint !== 'string') return { approval: null, validSurahs: new Set<number>(), staleSurahs: [] as number[] }
  const actualHashes = await getActualSurahFingerprints(edition)
  const approvalFingerprintChanged = approval.textFingerprint !== checksums.source.responseSha256 || approval.editionVersion !== edition.source.version
  const validSurahs = new Set<number>()
  const staleSurahs: number[] = []
  for (const surah of approval.surahs) {
    if (!approvalFingerprintChanged && checksums.surahs.find(item => item.number === surah.surahNumber)?.sha256 === surah.textFingerprint && actualHashes.get(surah.surahNumber) === surah.textFingerprint && isDate(surah.reviewedAt)) validSurahs.add(surah.surahNumber)
    else staleSurahs.push(surah.surahNumber)
  }
  return { approval, validSurahs, staleSurahs }
}

export async function getReviewApprovalStatus(edition: WarshEdition) {
  const response = await fetch(`${appBaseUrl}review-approval.json`)
  if (response.status === 404) return { approval: null, validSurahs: new Set<number>(), staleSurahs: [] as number[] }
  if (!response.headers.get('content-type')?.includes('application/json')) return { approval: null, validSurahs: new Set<number>(), staleSurahs: [] as number[] }
  if (!response.ok) throw new Error(`تعذر تحميل ملف اعتماد المراجعة (${response.status})`)
  return evaluateReviewApproval(await response.json(), edition)
}

export async function getActualSurahFingerprints(edition: WarshEdition): Promise<Map<number, string>> {
  const result = new Map<number, string>()
  for (const surah of edition.surahs) {
    const payload = JSON.stringify(surah.ayahs.map(ayah => [ayah.ayahNumber, ayah.text]))
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload))
    result.set(surah.number, [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase())
  }
  return result
}

function isDate(value: unknown): value is string { return typeof value === 'string' && Number.isFinite(Date.parse(value)) }
