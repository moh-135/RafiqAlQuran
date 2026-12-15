import { expect, test } from '@playwright/test'

test('Pages subpath loads assets, review data and manual memorization online and offline', async ({ page }) => {
  const runtimeErrors: string[] = []
  page.on('pageerror', error => runtimeErrors.push(error.message))
  const response = await page.goto('./')
  expect(response?.ok()).toBeTruthy()
  await expect(page.locator('#root')).toContainText('\u0631\u0641\u064a\u0642 \u0627\u0644\u0642\u0631\u0622\u0646')

  const resources = await page.evaluate(async () => {
    const base = new URL('.', location.href).pathname
    const [edition, priority, report, checksums] = await Promise.all([
      fetch(`${base}quran/warsh-edition.json`).then(response => response.json()),
      fetch(`${base}quran/review-priority.json`).then(response => response.json()),
      fetch(`${base}quran/verify-report.json`).then(response => response.json()),
      fetch(`${base}quran/review-checksums.json`).then(response => response.json()),
    ])
    const font = await fetch(`${base}fonts/quran-current.woff2`)
    const registration = await navigator.serviceWorker.ready
    const cacheUrls = (await Promise.all((await caches.keys()).map(async key => (await caches.open(key)).keys()))).flat().map(item => item.url)
    return {
      base,
      edition: edition.surahs.length,
      ayahText: edition.surahs[0].ayahs[0].text,
      priority: Array.isArray(priority.rareCodePoints),
      report: report.counts.ayahs,
      checksums: checksums.surahs.length,
      fontStatus: font.status,
      fontLoaded: document.fonts.check('29px "Rafiq Warsh Quran"'),
      scope: registration.scope,
      cacheUrls,
      approvalStatus: (await fetch(`${base}review-approval.json`)).status,
    }
  })
  expect(resources.base).toBe('/RafiqAlQuran/')
  expect(resources.edition).toBe(114)
  expect(resources.ayahText).toMatch(/[\u0600-\u06ff]/u)
  expect(resources.priority).toBe(true)
  expect(resources.report).toBe(6214)
  expect(resources.checksums).toBe(114)
  expect(resources.fontStatus).toBe(200)
  expect(resources.fontLoaded).toBe(true)
  expect(resources.scope).toBe('http://127.0.0.1:4174/RafiqAlQuran/')
  expect(resources.cacheUrls.length).toBeGreaterThan(5)
  expect(resources.cacheUrls.every(url => new URL(url).pathname.startsWith('/RafiqAlQuran/'))).toBe(true)
  expect(resources.approvalStatus).toBe(404)

  await page.getByRole('button', { name: '\u0627\u0644\u0645\u0635\u062d\u0641', exact: true }).click()
  await expect(page.locator('.warsh-ayah-text')).toBeVisible()
  await expect(page.locator('.warsh-ayah-text')).toContainText(resources.ayahText)
  await expect(page.locator('.warsh-ayah-text')).toHaveAttribute('dir', 'rtl')

  await page.getByRole('button', { name: '\u0645\u0631\u0627\u062c\u0639\u0629 \u0627\u0644\u0645\u0635\u062d\u0641', exact: true }).click()
  await expect(page.locator('.review-workspace')).toBeVisible()
  await expect(page.getByText('\u0627\u0644\u0646\u0635 \u0642\u064a\u062f \u0627\u0644\u0645\u0631\u0627\u062c\u0639\u0629').first()).toBeVisible()

  await page.getByRole('button', { name: '\u0627\u062e\u062a\u0628\u0627\u0631 \u0627\u0644\u062d\u0641\u0638', exact: true }).click()
  await page.getByRole('button', { name: '\u0627\u0628\u062f\u0623 \u0627\u0644\u062a\u0633\u0645\u064a\u0639 \u0627\u0644\u064a\u062f\u0648\u064a' }).click()
  const hidden = page.locator('.manual-verse-word')
  await expect(hidden.first()).toBeVisible()
  await expect(hidden).toHaveText(Array((await hidden.count())).fill(''))
  await page.getByRole('button', { name: '\u0643\u0634\u0641 \u0627\u0644\u0643\u0644\u0645\u0629 \u0627\u0644\u062a\u0627\u0644\u064a\u0629' }).click()
  await expect(hidden.first()).not.toHaveText('')

  await page.getByRole('button', { name: '\u0627\u0644\u062e\u0637\u0648\u0637 \u0648\u0627\u0644\u0645\u0635\u0627\u062f\u0631', exact: true }).click()
  await expect(page.getByRole('heading', { name: '\u0639\u0646 \u0627\u0644\u062e\u0637\u0648\u0637 \u0648\u0627\u0644\u0645\u0635\u0627\u062f\u0631' })).toBeVisible()
  const attribution = page.locator(`a[href="${resources.base}THIRD_PARTY.md"]`)
  await expect(attribution).toBeVisible()
  const attributionResponse = await page.request.get(new URL(`${resources.base}THIRD_PARTY.md`, page.url()).toString())
  expect(attributionResponse.ok()).toBe(true)
  expect(await attributionResponse.text()).toContain('Quranpedia.net')

  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.context().setOffline(true)
  await page.reload()
  await expect(page.locator('#root')).toContainText('\u0631\u0641\u064a\u0642 \u0627\u0644\u0642\u0631\u0622\u0646')
  await page.getByRole('button', { name: '\u0627\u0644\u0645\u0635\u062d\u0641', exact: true }).click()
  await expect(page.locator('.warsh-ayah-text')).toBeVisible()
  expect(runtimeErrors).toEqual([])
})

test('review pages show a build hint when the generated verification report is missing', async ({ page }) => {
  const context = await page.context().browser()!.newContext({ baseURL: 'http://127.0.0.1:4174/RafiqAlQuran/', serviceWorkers: 'block' })
  const isolatedPage = await context.newPage()
  try {
    await isolatedPage.route('**/quran/verify-report.json', route => route.fulfill({ status: 404, contentType: 'application/json', body: '{}' }))
    await isolatedPage.goto('./')
    await isolatedPage.getByRole('button', { name: 'مراجعة المصحف', exact: true }).click()
    await expect(isolatedPage.getByText(/لم يُنشأ بعد، شغّل البناء/)).toBeVisible()
    await isolatedPage.getByRole('button', { name: 'حالة المراجعة', exact: true }).click()
    await expect(isolatedPage.getByText(/لم يُنشأ بعد، شغّل البناء/)).toBeVisible()
  } finally {
    await context.close()
  }
})
