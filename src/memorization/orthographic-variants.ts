const HAMZA_FORMS = ['\u0621', '\u0622', '\u0623', '\u0625', '\u0624', '\u0626', '\u0627']
const MARKS = /[\u064b-\u065f\u0670\u06d6-\u06ed\u08d3-\u08ff]/gu
const DROP = /[\u0640\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\u00ad\u034f\u061c\u0887\u0888\u180e]/gu

// Variants are generated from written forms and reviewed rules, never from edit distance.
export function ordinarySpeechForm(value: string): string {
  return value.normalize('NFC')
    .replace(/[\u0670\u0870-\u0879]/gu, '\u0627')
    .replace(/\u06e5/gu, '\u0648').replace(/\u06e6/gu, '\u064a')
    .replace(/\u0671/gu, '\u0627')
    .replace(MARKS, '').replace(DROP, '').replace(/\p{M}/gu, '')
}

export type OrthographicVariant = { text: string; rule: string }

const RASM_GROUPS = [
  ['\u0627\u0644\u0635\u0644\u0627\u0629', '\u0627\u0644\u0635\u0644\u0648\u0629', '\u0627\u0644\u0635\u0644\u0648\u0627\u0629'],
  ['\u0627\u0644\u0632\u0643\u0627\u0629', '\u0627\u0644\u0632\u0643\u0648\u0629', '\u0627\u0644\u0632\u0643\u0648\u0627\u0629'],
  ['\u0627\u0644\u062d\u064a\u0627\u0629', '\u0627\u0644\u062d\u064a\u0648\u0629', '\u0627\u0644\u062d\u064a\u0648\u0627\u0629'],
  ['\u0625\u0628\u0631\u0627\u0647\u064a\u0645', '\u0625\u0628\u0631\u0627\u0647\u0627\u0645'],
  ['\u0627\u0644\u0631\u062d\u0645\u0646', '\u0627\u0644\u0631\u062d\u0645\u0627\u0646'],
]

export function generateOrthographicVariants(value: string): OrthographicVariant[] {
  const base = ordinarySpeechForm(value)
  const variants = new Map<string, string>()
  const add = (text: string, rule: string) => { if (text !== base) variants.set(text, variants.get(text) ?? rule) }
  const chars = Array.from(base)

  // Alternate written seats for an existing hamza; plain unhamzated alef is never changed.
  chars.forEach((char, index) => {
    if (HAMZA_FORMS.includes(char)) for (const form of HAMZA_FORMS) if (form !== char) {
      const next = [...chars]; next[index] = form; add(next.join(''), 'hamza-seat')
    }
  })
  if (base.startsWith('\u0621\u0627')) add('\u0622' + base.slice(2), 'hamza-alif-madda')
  if (base.startsWith('\u0622')) add('\u0621\u0627' + base.slice(1), 'hamza-alif-madda')
  if (base.startsWith('\u0671')) add('\u0627' + base.slice(1), 'alif-wasl')
  if (base.endsWith('\u0629')) add(base.slice(0, -1) + '\u0647', 'taa-marbuta-ha')
  if (base.endsWith('\u0647')) add(base.slice(0, -1) + '\u0629', 'taa-marbuta-ha')
  if (base.endsWith('\u0649')) add(base.slice(0, -1) + '\u064a', 'maqsurah-ya')
  if (base.endsWith('\u064a')) add(base.slice(0, -1) + '\u0649', 'maqsurah-ya')

  // The plural marker alif after waw is frequently omitted by ordinary ASR spelling.
  if (base.endsWith('\u0648\u0627')) add(base.slice(0, -1), 'plural-waw-alif')

  // In tanween contexts services may spell the pronounced final n explicitly.
  if (/[\u064b\u064c\u064d]/u.test(value)) add(base + '\u0646', 'tanween-as-nun')

  // Optional written waw for the ha-mim pronoun-silah convention.
  if (base.endsWith('\u0647\u0645')) add(base + '\u0648', 'ha-mim-silah-waw')
  if (base.endsWith('\u0647\u0645\u0648')) add(base.slice(0, -1), 'ha-mim-silah-waw')

  for (const group of RASM_GROUPS) if (group.includes(base)) {
    for (const form of group) if (form !== base) add(form, 'reviewed-rasm-alif')
  }
  return [{ text: base, rule: 'ordinary-unmarked-form' }, ...Array.from(variants, ([text, rule]) => ({ text, rule }))]
}

export function hasLatinLetters(value: string): boolean { return /\p{Script=Latin}/u.test(value) }
export function isArabicSpeechAlternative(value: string): boolean {
  return !hasLatinLetters(value) && /\p{Script=Arabic}/u.test(value)
}
