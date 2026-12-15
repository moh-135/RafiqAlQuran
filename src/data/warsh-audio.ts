/**
 * Curated from the MP3Quran v4 catalogue on 2026-12-12.
 * Only catalogue rows explicitly tagged Warsh from Nafi' and Tariq al-Azraq
 * are offered. Audio remains remote until a user plays or downloads a surah.
 */
export type AudioRecitation = {
  code: string
  reciterArabic: string
  reciterLatin: string
  riwayah: string
  tariq: string
  style: string
  surahs: readonly number[]
  apiUrl: string
  sourceUrl: string
  licenseUrl: string
  filePattern: string
  format: 'MP3'
}

const allSurahs = Array.from({ length: 114 }, (_, i) => i + 1)

export const WARSH_AUDIO_SOURCE = {
  name: 'MP3Quran.net',
  api: 'https://api.mp3quran.net/v4',
  sourceUrl: 'https://mp3quran.net/',
  licenseUrl: 'https://apiquran.mp3quran.net/eng/contact-us',
  docsUrl: 'https://docs.mp3quran.net/',
  catalogueCheckedAt: '2026-12-12',
} as const

export const WARSH_RECITATIONS: readonly AudioRecitation[] = [
  {
    code: 'ahmad-deeban/r7',
    reciterArabic: 'أحمد ديبان',
    reciterLatin: 'Ahmad Deeban',
    riwayah: 'Warsh from Nafi\u0027',
    tariq: 'Al-Azraq',
    style: 'Murattal',
    surahs: allSurahs,
    apiUrl: `${WARSH_AUDIO_SOURCE.api}/recitations/ahmad-deeban/r7`,
    sourceUrl: 'https://server16.mp3quran.net/deban/Rewayat-Warsh-A-n-Nafi-Men-Tariq-Alazraq/',
    licenseUrl: WARSH_AUDIO_SOURCE.licenseUrl,
    filePattern: '{surah:03d}.mp3',
    format: 'MP3',
  },
  {
    code: 'muhammad-iraoui/r1',
    reciterArabic: 'محمد الأيراوي',
    reciterLatin: 'Mohammad Al-Airawy',
    riwayah: 'Warsh from Nafi\u0027',
    tariq: 'Al-Azraq',
    style: 'Murattal',
    surahs: allSurahs.filter(number => ![5, 6, 41].includes(number)),
    apiUrl: `${WARSH_AUDIO_SOURCE.api}/recitations/muhammad-iraoui/r1`,
    sourceUrl: 'https://server6.mp3quran.net/earawi/',
    licenseUrl: WARSH_AUDIO_SOURCE.licenseUrl,
    filePattern: '{surah:03d}.mp3',
    format: 'MP3',
  },
]

export function getWarshRecitation(code: string) {
  return WARSH_RECITATIONS.find(recitation => recitation.code === code) ?? WARSH_RECITATIONS[0]
}
