import type { MemorizationMaskLevel } from '../storage'

export function maskedWordText(word: string, level: MemorizationMaskLevel, index: number, fullyRevealed: boolean): string {
  if (fullyRevealed) return word
  if (level === 'first-word') return index === 0 ? word : ''
  if (level === 'first-letter') return Array.from(word)[0] ?? ''
  return ''
}

/** Measure with the active Quran font without putting hidden Quran text in the DOM. */
export function measureQuranWord(word: string, fontSize: number): number {
  if (typeof document === 'undefined') return 0
  const context = document.createElement('canvas').getContext('2d')
  if (!context) return Array.from(word).length * fontSize * 0.65
  const family = getComputedStyle(document.documentElement).getPropertyValue('--quran-font-family').trim() || '"Rafiq Warsh Quran", serif'
  context.font = `${fontSize}px ${family}`
  context.direction = 'rtl'
  return context.measureText(word).width
}
