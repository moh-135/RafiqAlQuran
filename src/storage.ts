import { openDB } from 'idb'

export type VerseStatus = 'memorized' | 'review' | 'new'
export type ProgressRecord = { key: string; status: VerseStatus; updatedAt: string }
export type SpeechLanguage = 'ar-SA'
export type AppLanguage = 'ar' | 'en'
export type ThemePreference = 'light' | 'dark' | 'system'
export type MemorizationMaskLevel = 'full' | 'first-letter' | 'first-word'
export type SpeechSensitivity = 'tolerant' | 'medium' | 'strict'
export type SpeechDisputeRecord = { id: string; createdAt: string; surahNumber: number; ayahNumber: number; expectedWord: string; alternatives: { text: string; confidence?: number }[]; decision: 'accepted' | 'uncertain' | 'rejected'; sensitivity: SpeechSensitivity; userAccepted: boolean | null }
export type SpeechSessionPosition = { id: 'active'; surahNumber: number; firstAyah: number; lastAyah: number; ayahNumber: number; wordIndex: number; savedAt: string }
export type AppSettings = { key: 'settings'; dailyGoal: number; fontScale: number; lastRead: { surah: number; ayah: number } | null; bookmarks: string[]; streak: number; lastStudyDate: string | null; audioRecitation?: string; speechLanguage?: SpeechLanguage; appLanguage?: AppLanguage; theme?: ThemePreference; speechSensitivity?: SpeechSensitivity; speechSilenceSeconds?: number; saveSpeechDisputes?: boolean; showComparisonDetails?: boolean; memorizationMaskLevel?: MemorizationMaskLevel }
export type SurahReviewRecord = { surahNumber: number; reviewedAt: string }
export type AyahNoteRecord = { key: string; surahNumber: number; ayahNumber: number; note: string; updatedAt: string }
export type IgnoredFindingRecord = { findingId: string; ignoredAt: string }
export type ReviewState = { surahReviews: SurahReviewRecord[]; ayahNotes: AyahNoteRecord[]; ignoredFindings: IgnoredFindingRecord[] }
export type AudioTiming = [ayah: number, startMs: number, endMs: number]
export type AudioDownloadRecord = { key: string; recitationCode: string; surahNumber: number; blob: Blob; sizeBytes: number; timings: AudioTiming[]; aligned: boolean; downloadedAt: string }
export type MemorizationMistake = { surahNumber: number; ayahNumber: number; wordIndex: number; word: string; heard?: string }
export type MemorizationAttempt = { id: string; mode: 'manual' | 'speech'; surahNumber: number; firstAyah: number; lastAyah: number; totalWords: number; correctWords: number; mistakes: MemorizationMistake[]; sessionStats?: { completedAyahs: number; wrong: number; near: number }; endedAt: string }

const defaults: AppSettings = { key: 'settings', dailyGoal: 3, fontScale: 1, lastRead: null, bookmarks: [], streak: 0, lastStudyDate: null, audioRecitation: 'ahmad-deeban/r7', speechLanguage: 'ar-SA', appLanguage: 'ar', theme: 'system', speechSensitivity: 'medium', speechSilenceSeconds: 6, saveSpeechDisputes: false, showComparisonDetails: false, memorizationMaskLevel: 'full' }
const dbPromise = openDB('rafiq-al-quran', 7, { upgrade(db) {
  if (!db.objectStoreNames.contains('progress')) db.createObjectStore('progress', { keyPath: 'key' })
  if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' })
  if (!db.objectStoreNames.contains('surahReviews')) db.createObjectStore('surahReviews', { keyPath: 'surahNumber' })
  if (!db.objectStoreNames.contains('ayahNotes')) db.createObjectStore('ayahNotes', { keyPath: 'key' })
  if (!db.objectStoreNames.contains('ignoredFindings')) db.createObjectStore('ignoredFindings', { keyPath: 'findingId' })
  if (!db.objectStoreNames.contains('audioDownloads')) db.createObjectStore('audioDownloads', { keyPath: 'key' })
  if (!db.objectStoreNames.contains('memorizationAttempts')) db.createObjectStore('memorizationAttempts', { keyPath: 'id' })
  if (!db.objectStoreNames.contains('speechDisputes')) db.createObjectStore('speechDisputes', { keyPath: 'id' })
  if (!db.objectStoreNames.contains('speechSessionPositions')) db.createObjectStore('speechSessionPositions', { keyPath: 'id' })
} })

export async function getSettings(): Promise<AppSettings> {
  const db = await dbPromise
  const stored = await db.get('settings', 'settings')
  const settings = stored ? { ...defaults, ...stored } : defaults
  if (settings.speechLanguage !== 'ar-SA') {
    settings.speechLanguage = 'ar-SA'
    await db.put('settings', settings)
  }
  return settings
}
export async function saveSettings(settings: AppSettings) { const db = await dbPromise; await db.put('settings', { ...settings, speechLanguage: 'ar-SA' }) }
export async function getProgress(): Promise<ProgressRecord[]> { const db = await dbPromise; return db.getAll('progress') }
export async function setVerseStatus(key: string, status: VerseStatus) {
  const db = await dbPromise
  await db.put('progress', { key, status, updatedAt: new Date().toISOString() } satisfies ProgressRecord)
}
export async function getSurahReviews(): Promise<SurahReviewRecord[]> { const db = await dbPromise; return db.getAll('surahReviews') }
export async function setSurahReviewed(surahNumber: number, reviewed: boolean) {
  const db = await dbPromise
  if (reviewed) await db.put('surahReviews', { surahNumber, reviewedAt: new Date().toISOString() } satisfies SurahReviewRecord)
  else await db.delete('surahReviews', surahNumber)
}
export async function getAyahNotes(): Promise<AyahNoteRecord[]> { const db = await dbPromise; return db.getAll('ayahNotes') }
export async function saveAyahNote(surahNumber: number, ayahNumber: number, note: string) {
  const db = await dbPromise
  const key = `${surahNumber}:${ayahNumber}`
  if (!note.trim()) await db.delete('ayahNotes', key)
  else await db.put('ayahNotes', { key, surahNumber, ayahNumber, note: note.trim(), updatedAt: new Date().toISOString() } satisfies AyahNoteRecord)
}
export async function getIgnoredFindings(): Promise<IgnoredFindingRecord[]> { const db = await dbPromise; return db.getAll('ignoredFindings') }
export async function ignoreFinding(findingId: string, ignored: boolean) {
  const db = await dbPromise
  if (ignored) await db.put('ignoredFindings', { findingId, ignoredAt: new Date().toISOString() } satisfies IgnoredFindingRecord)
  else await db.delete('ignoredFindings', findingId)
}
export async function replaceReviewState(state: ReviewState) {
  const db = await dbPromise
  const tx = db.transaction(['surahReviews', 'ayahNotes', 'ignoredFindings'], 'readwrite')
  await Promise.all([
    tx.objectStore('surahReviews').clear(), tx.objectStore('ayahNotes').clear(), tx.objectStore('ignoredFindings').clear(),
  ])
  await Promise.all([
    ...state.surahReviews.map(record => tx.objectStore('surahReviews').put(record)),
    ...state.ayahNotes.map(record => tx.objectStore('ayahNotes').put(record)),
    ...state.ignoredFindings.map(record => tx.objectStore('ignoredFindings').put(record)),
  ])
  await tx.done
}
export function audioDownloadKey(recitationCode: string, surahNumber: number) { return `${recitationCode}:${surahNumber}` }
export async function getAudioDownload(recitationCode: string, surahNumber: number): Promise<AudioDownloadRecord | undefined> {
  const db = await dbPromise
  return db.get('audioDownloads', audioDownloadKey(recitationCode, surahNumber))
}
export async function saveAudioDownload(record: Omit<AudioDownloadRecord, 'key' | 'downloadedAt'>) {
  const db = await dbPromise
  await db.put('audioDownloads', { ...record, key: audioDownloadKey(record.recitationCode, record.surahNumber), downloadedAt: new Date().toISOString() } satisfies AudioDownloadRecord)
}
export async function deleteAudioDownload(recitationCode: string, surahNumber: number) {
  const db = await dbPromise
  await db.delete('audioDownloads', audioDownloadKey(recitationCode, surahNumber))
}
export async function saveMemorizationAttempt(attempt: Omit<MemorizationAttempt, 'id' | 'endedAt'>) {
  const db = await dbPromise
  const record = { ...attempt, id: crypto.randomUUID(), endedAt: new Date().toISOString() } satisfies MemorizationAttempt
  await db.put('memorizationAttempts', record)
  return record
}
export async function getMemorizationAttempts(): Promise<MemorizationAttempt[]> {
  const db = await dbPromise
  return (await db.getAll('memorizationAttempts')).sort((a, b) => b.endedAt.localeCompare(a.endedAt))
}
export async function updateMemorizationAttempt(attempt: MemorizationAttempt) {
  const db = await dbPromise
  await db.put('memorizationAttempts', attempt)
  return attempt
}
export async function saveSpeechDispute(record: Omit<SpeechDisputeRecord, 'id' | 'createdAt'>) {
  const db = await dbPromise
  const item = { ...record, id: crypto.randomUUID(), createdAt: new Date().toISOString() } satisfies SpeechDisputeRecord
  await db.put('speechDisputes', item)
}
export async function getSpeechDisputes(): Promise<SpeechDisputeRecord[]> {
  const db = await dbPromise
  return (await db.getAll('speechDisputes')).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}
export async function saveSpeechSessionPosition(position: Omit<SpeechSessionPosition, 'id' | 'savedAt'>) {
  const db = await dbPromise
  await db.put('speechSessionPositions', { ...position, id: 'active', savedAt: new Date().toISOString() } satisfies SpeechSessionPosition)
}
export async function getSpeechSessionPosition(): Promise<SpeechSessionPosition | undefined> {
  const db = await dbPromise
  return db.get('speechSessionPositions', 'active')
}
export async function clearSpeechSessionPosition() {
  const db = await dbPromise
  await db.delete('speechSessionPositions', 'active')
}
