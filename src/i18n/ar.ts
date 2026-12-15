import { en } from './en.ts'

// Arabic source phrases are the stable lookup keys used by the lightweight UI translator.
export const ar: Record<keyof typeof en, string> = Object.fromEntries(
  Object.keys(en).map(key => [key, key]),
) as Record<keyof typeof en, string>
