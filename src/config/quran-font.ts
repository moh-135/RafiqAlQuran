import { appBaseUrl } from './base-url.ts'

/** Replace this one asset/config entry when an approved Warsh font becomes available. */
export const quranFont = {
  family: 'Rafiq Warsh Quran',
  file: `${appBaseUrl}fonts/quran-current.woff2`,
  format: 'woff2',
} as const

export async function loadQuranFont(): Promise<void> {
  if (!('FontFace' in window)) return
  const face = new FontFace(quranFont.family, `url("${quranFont.file}")`, { style: 'normal', weight: '400' })
  await face.load()
  document.fonts.add(face)
  document.documentElement.style.setProperty('--quran-font-family', `"${quranFont.family}", serif`)
}
