/** Quran content boundary. Only verified, licensed Warsh data belongs here. */
export type Ayah = { surah: number; ayah: number; text: string }
export type Surah = { id: number; name: string; ayahCount: number }
export const quranSource = {
  narration: 'رواية ورش عن نافع',
  transmission: 'طريق الأزرق',
  status: 'pending-verification' as const,
  sourceName: null as string | null,
  sourceUrl: null as string | null,
  version: null as string | null,
  license: null as string | null,
}

// Deliberately empty until a verified source file and its redistribution terms are recorded.
export const surahs: Surah[] = []
export const ayahs: Ayah[] = []
