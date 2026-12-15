import type { WarshEdition } from './warsh-schema'
import { validateWarshEdition } from './warsh-schema'
import { appBaseUrl } from '../config/base-url.ts'

let editionPromise: Promise<WarshEdition> | undefined

/** Fetches the bundled edition. The service worker precaches this resource for offline reading. */
export function getWarshEdition(): Promise<WarshEdition> {
  editionPromise ??= fetch(`${appBaseUrl}quran/warsh-edition.json`)
    .then(response => {
      if (!response.ok) throw new Error(`تعذر تحميل بيانات المصحف (${response.status})`)
      return response.json() as Promise<WarshEdition>
    })
    .then(edition => {
      const errors = validateWarshEdition(edition)
      if (errors.length) throw new Error(`بيانات الطبعة غير مكتملة: ${errors.slice(0, 3).join('؛ ')}`)
      return edition
    })
    .catch(error => { editionPromise = undefined; throw error })
  return editionPromise
}
