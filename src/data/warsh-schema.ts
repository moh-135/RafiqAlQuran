/**
 * Data contract for the KFGQPC Warsh edition (Warsh from Nafi', Tarīq al-Azraq).
 * Text is copied verbatim from a verified source; never normalize or derive it.
 */
export type QuranSourceRecord = {
  provider: string
  editionId: string
  editionName: string
  apiUrl: string
  sourceUrl: string
  licenseUrl: string
  fetchedAt: string
  /** Source file or response digest; required for snapshots and annotations. */
  sha256: string | null
  version: string | null
}

export type TajweedAnnotation = {
  /** Annotation references the exact Quran edition digest it was reviewed against. */
  editionSha256: string
  ruleId: string
  source: string
  /** Zero-based Unicode code point offsets into the unchanged ayah text. */
  startCodePoint: number
  endCodePoint: number
}

export type WarshAyah = {
  surahNumber: number
  ayahNumber: number
  /** Exact Warsh orthography, including its marks. Never run Unicode normalization. */
  text: string
  pageNumber?: number
  juzNumber?: number
  hizbNumber?: number
  rukuNumber?: number
  /** Quranpedia's cross-number mapping is metadata only, not the Warsh ayah number. */
  numberInHafs?: number[]
  tajweed?: TajweedAnnotation[]
}

export type WarshSurah = {
  number: number
  nameArabic: string
  ayahCount: number
  ayahs: WarshAyah[]
}

export type WarshEdition = {
  id: 'warsh-nafi-al-azraq'
  narration: "Warsh from Nafi'"
  transmission: 'Al-Azraq'
  numberingSystem: 'Madinan-latter'
  totalAyahs: 6214
  /** Edition-level basmala supplied by the source, separate from ayah text. */
  bismillahText: string
  source: QuranSourceRecord
  surahs: WarshSurah[]
}

/** Validate ordering and completeness without altering or interpreting Quran text. */
export function validateWarshEdition(edition: WarshEdition): string[] {
  const errors: string[] = []
  if (edition.surahs.length !== 114) errors.push(`Expected 114 surahs; received ${edition.surahs.length}`)
  let totalAyahs = 0

  edition.surahs.forEach((surah, surahIndex) => {
    const expectedSurahNumber = surahIndex + 1
    if (surah.number !== expectedSurahNumber) errors.push(`Surah at index ${surahIndex} has number ${surah.number}`)
    if (surah.ayahs.length !== surah.ayahCount) errors.push(`Surah ${surah.number} ayahCount does not match its ayah list`)
    surah.ayahs.forEach((ayah, ayahIndex) => {
      if (ayah.surahNumber !== surah.number) errors.push(`Ayah ${surah.number}:${ayahIndex + 1} has a mismatched surah number`)
      if (ayah.ayahNumber !== ayahIndex + 1) errors.push(`Ayahs in surah ${surah.number} are not sequential`)
      if (!ayah.text) errors.push(`Ayah ${surah.number}:${ayahIndex + 1} has empty text`)
      ayah.tajweed?.forEach((annotation, annotationIndex) => {
        if (annotation.startCodePoint < 0 || annotation.endCodePoint <= annotation.startCodePoint) {
          errors.push(`Ayah ${surah.number}:${ayahIndex + 1} has invalid tajweed span ${annotationIndex + 1}`)
        }
        if (annotation.editionSha256 !== edition.source.sha256) {
          errors.push(`Ayah ${surah.number}:${ayahIndex + 1} tajweed span is tied to a different source digest`)
        }
      })
      totalAyahs++
    })
  })

  if (totalAyahs !== edition.totalAyahs) errors.push(`Expected ${edition.totalAyahs} ayahs; received ${totalAyahs}`)
  return errors
}
