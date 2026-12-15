import { expect, test } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'

async function openSection(page: import('@playwright/test').Page, name: string) {
  await page.goto('/')
  if (await page.locator('.menu-toggle').isVisible()) await page.locator('.menu-toggle').click()
  const link = page.getByRole('button', { name: new RegExp(name) }).first()
  await link.click()
}

function contrastRatio(foreground: string, background: string) {
  const luminance = (color: string) => {
    const channels = color.match(/[\da-f]{2}/gi)?.map(value => parseInt(value, 16) / 255) ?? []
    const [r, g, b] = channels.map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a)
  return (values[0] + 0.05) / (values[1] + 0.05)
}

async function firstTwoWordRects(page: import('@playwright/test').Page, selector: string) {
  return page.locator(selector).first().evaluate(element => {
    const wordElements = Array.from(element.querySelectorAll('.verse-word,.manual-verse-word'))
    if (wordElements.length >= 2) return wordElements.slice(0, 2).map(word => {
      const rect = word.getBoundingClientRect()
      return { x: rect.x, y: rect.y, text: word.textContent?.trim() ?? '' }
    })
    const textNode = Array.from(element.childNodes).find(node => node.nodeType === Node.TEXT_NODE && !!node.textContent?.trim()) as Text | undefined
    if (!textNode) return []
    const matches = Array.from(textNode.data.matchAll(/\S+/gu)).slice(0, 2)
    return matches.map(match => {
      const range = document.createRange()
      range.setStart(textNode, match.index!)
      range.setEnd(textNode, match.index! + match[0].length)
      const rect = range.getBoundingClientRect()
      return { x: rect.x, y: rect.y, text: match[0] }
    })
  })
}

async function expectQuranRTL(page: import('@playwright/test').Page, selector: string) {
  const element = page.locator(selector).first()
  await expect(element).toHaveAttribute('dir', 'rtl')
  await expect(element).toHaveAttribute('lang', 'ar')
  const rects = await firstTwoWordRects(page, selector)
  expect(rects, `${selector} should contain two consecutive words`).toHaveLength(2)
  expect(Math.abs(rects[0].y - rects[1].y), `${selector} words should be on one line`).toBeLessThan(2)
  expect(rects[0].x, `${selector} first source word must be right of the second`).toBeGreaterThan(rects[1].x)
  return rects
}

test('reader loads the complete Quranpedia Warsh edition and keeps RTL/source text', async ({ page }) => {
  await openSection(page, 'المصحف')
  await expect(page.locator('.warsh-ayah-text')).toHaveAttribute('dir', 'rtl')
  await expect(page.locator('.warsh-reading')).toBeVisible()
  await expect(page.getByText(/وضع المعاينة|لا يوجد نص قرآني/)).toHaveCount(0)
  await expect(page.locator('.warsh-reading h2')).toContainText('الفاتحة')
  const data = await page.evaluate(async () => {
    const response = await fetch('/quran/warsh-edition.json')
    const edition = await response.json()
    return { surahs: edition.surahs.length, ayahs: edition.surahs.reduce((sum: number, surah: { ayahs: unknown[] }) => sum + surah.ayahs.length, 0), digest: edition.source.sha256 }
  })
  expect(data).toEqual({ surahs: 114, ayahs: 6214, digest: '44D8C428E4A5A30B1FD03C4D293A735682708F9C8655B09AA172FEE558E33E51' })
  await expect(page.locator('.warsh-ayah-text')).toBeVisible()
  const sourceText = await page.evaluate(async () => (await (await fetch('/quran/warsh-edition.json')).json()).surahs[0].ayahs[0].text)
  await expect(page.locator('.warsh-ayah-text')).toHaveText(sourceText)
  await expect(page.locator('.warsh-reading .warsh-ayah-text')).toHaveCount(1)
  await expect(page.locator('.warsh-ayah-text')).toHaveCSS('font-family', /Rafiq Warsh Quran/)
})

test('app language switches immediately, keeps Quran text Arabic RTL, and persists after reload', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'الإعدادات' }).click()
  await page.getByLabel('لغة التطبيق').selectOption('en')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr')
  await expect(page.getByRole('button', { name: 'Home' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
  await page.getByRole('button', { name: 'Quran', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Warsh Quran' })).toBeVisible()
  await expect(page.locator('.warsh-ayah-text')).toHaveAttribute('dir', 'rtl')
  const ayah = await page.locator('.warsh-ayah-text').innerText()
  expect(ayah).toMatch(/[\u0600-\u06ff]/u)
  const remainingUiArabic = await page.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    const remaining: string[] = []
    let node: Text | null
    while ((node = walker.nextNode() as Text | null)) {
      const text = node.nodeValue?.trim() ?? ''
      if (!/[\u0600-\u06ff]/u.test(text)) continue
      if (node.parentElement?.closest('.warsh-ayah-text,.quran-script,.manual-verse-text,.session-ayah-text,.warsh-reading-heading,.review-surah-heading,.audio-card-heading .review-badge,.source-icon,.note-ornament,option')) continue
      remaining.push(text)
    }
    return remaining
  })
  expect(remainingUiArabic).toEqual([])
  const checkCurrentPage = async () => {
    const remaining = async () => page.evaluate(() => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      const found: string[] = []
      let node: Text | null
      while ((node = walker.nextNode() as Text | null)) {
        const text = node.nodeValue?.trim() ?? ''
        if (!/[\u0600-\u06ff]/u.test(text)) continue
        if (node.parentElement?.closest('.warsh-ayah-text,.quran-script,.manual-verse-text,.session-ayah-text,.warsh-reading-heading,.review-surah-heading,.review-surah-list,.audio-card-heading .review-badge,.source-icon,.note-ornament,option')) continue
        found.push(text)
      }
      return found
    })
    await expect.poll(remaining, { timeout: 5000 }).toEqual([])
  }
  await page.getByRole('button', { name: 'Review Quran', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Review Quran' })).toBeVisible()
  await checkCurrentPage()
  await page.getByRole('button', { name: 'Recitation', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Listen to Warsh recitation' })).toBeVisible()
  await checkCurrentPage()
  await page.getByRole('button', { name: 'Memorization test', exact: true }).click()
  await checkCurrentPage()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await checkCurrentPage()
  await page.getByRole('button', { name: 'Fonts and sources', exact: true }).click()
  await checkCurrentPage()
  await page.getByRole('button', { name: 'Home', exact: true }).click()
  await checkCurrentPage()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr')
  await expect(page.getByRole('button', { name: 'Home' })).toBeVisible()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.locator('.language-switch select').selectOption('ar')
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(page.getByRole('button', { name: 'المصحف', exact: true })).toBeVisible()
})

test('theme follows light, dark, and system settings immediately and persists across reloads', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'الإعدادات' }).click()
  const theme = page.getByLabel('الثيم')
  await expect(theme).toHaveValue('system')
  await theme.selectOption('dark')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#171a18')
  expect(await page.evaluate(() => localStorage.getItem('rafiq-theme'))).toBe('dark')
  await expect(page.locator('.setting-panel')).toHaveCSS('background-color', 'rgb(32, 36, 33)')
  await page.reload()
  await page.getByRole('button', { name: 'الإعدادات' }).click()
  await expect(page.getByLabel('الثيم')).toHaveValue('dark')
  await page.getByLabel('الثيم').selectOption('light')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#f7f6f1')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.getByRole('button', { name: 'الإعدادات' }).click()
  await page.getByLabel('الثيم').selectOption('system')
  const systemTheme = await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  await expect(page.locator('html')).toHaveAttribute('data-theme', systemTheme)
  expect(await page.evaluate(() => localStorage.getItem('rafiq-theme'))).toBe('system')
})

test('capture reader, session, and settings in both themes, languages, and viewport sizes', async ({ page }) => {
  mkdirSync('artifacts/theme-matrix', { recursive: true })
  const navigate = async (name: string) => {
    const toggle = page.locator('.menu-toggle')
    if (await toggle.isVisible() && !await page.locator('.sidebar').evaluate(element => element.classList.contains('sidebar-open'))) await toggle.click()
    await page.getByRole('button', { name, exact: true }).click()
  }
  const closeDrawer = async (language: 'ar' | 'en') => {
    const sidebar = page.locator('.sidebar')
    const wasOpen = await sidebar.evaluate(element => element.classList.contains('sidebar-open'))
    if (wasOpen) await page.locator('.close-menu').click()
    await expect(sidebar).not.toHaveClass(/sidebar-open/)
    if (wasOpen) await page.waitForTimeout(250)
    if (await page.locator('.menu-toggle').isVisible()) {
      const offscreenX = language === 'en' ? -256 : (await page.evaluate(() => innerWidth))
      await expect.poll(async () => (await sidebar.boundingBox())?.x ?? 0).toBe(offscreenX)
      await expect(page.locator('.scrim')).toHaveCount(0)
    }
  }
  await page.addInitScript(() => {
    class FakeRecognition {
      lang = ''; continuous = false; interimResults = false; maxAlternatives = 0
      onresult = null; onerror = null; onend = null
      start() {}
      stop() {}
    }
    Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: FakeRecognition })
  })
  for (const viewport of [{ name: 'desktop', width: 1440, height: 1000 }, { name: 'mobile', width: 390, height: 844 }]) {
    for (const theme of ['light', 'dark'] as const) {
      for (const language of ['ar', 'en'] as const) {
        await page.setViewportSize({ width: viewport.width, height: viewport.height })
        await page.emulateMedia({ colorScheme: theme })
        await page.goto('/')
        const currentLanguage = await page.locator('html').getAttribute('lang')
        await navigate(currentLanguage === 'en' ? 'Settings' : 'الإعدادات')
        await page.locator('.theme-select select').selectOption(theme)
        await page.locator('.language-switch select').selectOption(language)
        await expect(page.locator('html')).toHaveAttribute('lang', language)
        await navigate(language === 'en' ? 'Quran' : 'المصحف')
        await expect(page.locator('.warsh-ayah-text')).toBeVisible()
        await closeDrawer(language)
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width)
        await page.screenshot({ path: `artifacts/theme-matrix/${theme}-${language}-${viewport.name}-reader.png`, fullPage: true })

        await navigate(language === 'en' ? 'Memorization test' : 'اختبار الحفظ')
        await page.locator('.memorization-modes button').nth(1).click()
        await page.getByLabel(language === 'en' ? 'Last ayah' : 'آخر آية').selectOption('2')
        await page.locator('.memorization-begin').click()
        await expect(page.locator('.continuous-session')).toBeVisible()
        await expect(page.locator('.continuous-toolbar')).toBeVisible()
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width)
        await closeDrawer(language)
        await page.screenshot({ path: `artifacts/theme-matrix/${theme}-${language}-${viewport.name}-session.png`, fullPage: true })

        await navigate(language === 'en' ? 'Settings' : 'الإعدادات')
        await expect(page.locator('.setting-panel')).toBeVisible()
        await closeDrawer(language)
        expect(await page.locator('.setting-panel').innerText()).not.toContain('?????')
        await page.screenshot({ path: `artifacts/theme-matrix/${theme}-${language}-${viewport.name}-settings.png`, fullPage: true })
      }
    }
  }
})

test('all Quran-facing screens keep source word order across Arabic-English-Arabic and both themes', async ({ page }) => {
  test.setTimeout(60_000)
  mkdirSync('artifacts/rtl-order', { recursive: true })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.addInitScript(() => {
    const speechWindow = window as Window & { activeRecognition?: FakeRecognition; emitSpeech?: (text: string) => void }
    class FakeRecognition {
      lang = ''; continuous = false; interimResults = false; maxAlternatives = 0
      onresult: ((event: { resultIndex: number; results: Array<{ 0: { transcript: string; confidence: number }; length: number; isFinal: boolean }> }) => void) | null = null
      onerror: ((event: { error: string }) => void) | null = null
      onend: (() => void) | null = null
      start() { speechWindow.activeRecognition = this }
      stop() {}
    }
    speechWindow.emitSpeech = text => {
      const recognition = speechWindow.activeRecognition
      if (!recognition) throw new Error('No active fake recognition')
      recognition.onresult?.({ resultIndex: 0, results: [{ 0: { transcript: text, confidence: 0.9 }, length: 1, isFinal: true }] })
      recognition.onend?.()
    }
    Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: FakeRecognition })
  })
  await page.goto('/')

  const nav = async (language: 'ar' | 'en', section: string) => {
    const names: Record<string, { ar: string; en: string }> = {
      settings: { ar: 'الإعدادات', en: 'Settings' }, reader: { ar: 'المصحف', en: 'Quran' },
      review: { ar: 'مراجعة المصحف', en: 'Review Quran' }, memorize: { ar: 'اختبار الحفظ', en: 'Memorization test' },
    }
    await page.getByRole('button', { name: names[section][language], exact: true }).click()
  }
  const preferences = async (language: 'ar' | 'en', theme: 'light' | 'dark') => {
    const current = await page.locator('html').getAttribute('lang') as 'ar' | 'en' | null
    await nav(current ?? 'ar', 'settings')
    await page.locator('.theme-select select').selectOption(theme)
    await page.locator('.language-switch select').selectOption(language)
    await expect(page.locator('html')).toHaveAttribute('lang', language)
    const details = page.locator('.setting-panel input[type="checkbox"]').first()
    if (!await details.isChecked()) await details.check()
    await expect(details).toBeChecked()
  }
  const measureTextBlock = async (selector: string) => {
    const rects = await expectQuranRTL(page, selector)
    return rects
  }

  for (const theme of ['light', 'dark'] as const) {
    for (const [cycle, language] of (['ar', 'en', 'ar'] as const).entries()) {
      await preferences(language, theme)

      await nav(language, 'reader')
      await measureTextBlock('.warsh-ayah-text')
      await page.screenshot({ path: `artifacts/rtl-order/${theme}-${language}-${cycle}-reader.png`, fullPage: true })

      await nav(language, 'review')
      await expect(page.locator('.quran-script').first()).toBeVisible()
      await measureTextBlock('.quran-script')
      await page.screenshot({ path: `artifacts/rtl-order/${theme}-${language}-${cycle}-review.png`, fullPage: true })

      await nav(language, 'memorize')
      await page.locator('.memorization-modes button').first().click()
      await page.getByLabel(language === 'en' ? 'Last ayah' : 'آخر آية').selectOption('1')
      await page.locator('.memorization-begin').click()
      await measureTextBlock('.manual-verse-text')
      const manualWords = page.locator('.manual-verse-word')
      await page.locator('.memorization-reveal').click()
      await expect(manualWords.nth(0)).toHaveAttribute('aria-hidden', 'false')
      await expect(manualWords.nth(1)).toHaveAttribute('aria-hidden', 'true')
      await page.locator('.correct-answer').click()
      await expect(manualWords.nth(0)).toHaveClass(/correct/)
      await page.locator('.memorization-reveal').click()
      await expect(manualWords.nth(1)).toHaveClass(/current/)
      await page.screenshot({ path: `artifacts/rtl-order/${theme}-${language}-${cycle}-manual.png`, fullPage: true })

      await nav(language, 'reader')
      await page.evaluate(async () => {
        delete (window as Window & { activeRecognition?: unknown }).activeRecognition
        const db = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('rafiq-al-quran'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
        await new Promise<void>((resolve, reject) => { const request = db.transaction('speechSessionPositions', 'readwrite').objectStore('speechSessionPositions').delete('active'); request.onsuccess = () => resolve(); request.onerror = () => reject(request.error) })
      })
      await nav(language, 'memorize')
      await page.locator('.memorization-modes button').nth(1).click()
      await page.getByLabel(language === 'en' ? 'Last ayah' : 'آخر آية').selectOption('1')
      await page.locator('.memorization-begin').click()
      await expect(page.locator('.session-ayah-text')).toBeVisible()
      const recognitionStarted = await page.evaluate(() => !!(window as Window & { activeRecognition?: unknown }).activeRecognition)
      if (!recognitionStarted) await page.evaluate(() => (document.querySelector('.continuous-buttons .primary-button') as HTMLButtonElement | null)?.click())
      await expect.poll(() => page.evaluate(() => !!(window as Window & { activeRecognition?: unknown }).activeRecognition)).toBe(true)
      await measureTextBlock('.session-ayah-text')
      await page.screenshot({ path: `artifacts/rtl-order/${theme}-${language}-${cycle}-connected.png`, fullPage: true })
    }
  }
})

test('session summary snapshots cover both themes and interface languages', async ({ page }) => {
  test.setTimeout(60_000)
  mkdirSync('artifacts/rtl-order', { recursive: true })
  await page.addInitScript(() => {
    const w = window as Window & { summaryTranscript?: string; activeRecognition?: FakeRecognition }
    class FakeRecognition {
      lang = ''; continuous = false; interimResults = false; maxAlternatives = 0
      onresult: ((event: { resultIndex: number; results: Array<{ 0: { transcript: string; confidence: number }; length: number; isFinal: boolean }> }) => void) | null = null
      onerror: ((event: { error: string }) => void) | null = null
      onend: (() => void) | null = null
      start() { w.activeRecognition = this; queueMicrotask(() => { this.onresult?.({ resultIndex: 0, results: [{ 0: { transcript: w.summaryTranscript ?? '', confidence: 0.9 }, length: 1, isFinal: true }] }); this.onend?.() }) }
      stop() {}
    }
    Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: FakeRecognition })
  })
  const labels = { settings: { ar: 'الإعدادات', en: 'Settings' }, memorize: { ar: 'اختبار الحفظ', en: 'Memorization test' } }
  for (const theme of ['light', 'dark'] as const) for (const language of ['ar', 'en'] as const) {
    await page.goto('/')
    const initial = await page.locator('html').getAttribute('lang')
    await page.getByRole('button', { name: labels.settings[initial === 'en' ? 'en' : 'ar'], exact: true }).click()
    await page.locator('.theme-select select').selectOption(theme)
    await page.locator('.language-switch select').selectOption(language)
    await expect(page.locator('html')).toHaveAttribute('lang', language)
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('rafiq-al-quran'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
      await new Promise<void>((resolve, reject) => { const request = db.transaction('speechSessionPositions', 'readwrite').objectStore('speechSessionPositions').delete('active'); request.onsuccess = () => resolve(); request.onerror = () => reject(request.error) })
    })
    await page.getByRole('button', { name: labels.memorize[language], exact: true }).click()
    await page.locator('.memorization-modes button').nth(1).click()
    await page.getByLabel(language === 'en' ? 'Last ayah' : 'آخر آية').selectOption('1')
    const verse = await page.evaluate(async () => (await (await fetch('/quran/warsh-edition.json')).json()).surahs[0].ayahs[0].text as string)
    await page.evaluate(text => { (window as Window & { summaryTranscript?: string }).summaryTranscript = text }, verse)
    await page.locator('.memorization-begin').click()
    const alreadyStarted = await page.evaluate(() => !!(window as Window & { activeRecognition?: unknown }).activeRecognition)
    if (!alreadyStarted) await page.evaluate(() => (document.querySelector('.continuous-buttons .primary-button') as HTMLButtonElement | null)?.click())
    await expect(page.locator('.session-summary')).toBeVisible()
    await page.screenshot({ path: `artifacts/rtl-order/${theme}-${language}-summary.png`, fullPage: true })
  }
})

test('Arabic joining and special Warsh code points remain unchanged in the DOM', async ({ page }) => {
  await page.goto('/')
  const metrics = await page.evaluate(() => {
    const context = document.createElement('canvas').getContext('2d')!
    context.font = '32px Arial'
    const joined = context.measureText('سلام').width
    const separated = context.measureText('س\u200cل\u200cا\u200cم').width
    const plain = context.measureText('ب').actualBoundingBoxAscent
    const marked = context.measureText('بَ').actualBoundingBoxAscent
    const specimen = '\u0873\u0876\u0878\u0879\u0887\u0888\u08c9\u08f0'
    const node = document.createElement('span'); node.dir = 'rtl'; node.textContent = specimen; document.body.append(node)
    const same = node.textContent === specimen; node.remove()
    return { joined, separated, plain, marked, same }
  })
  expect(metrics.joined).not.toBe(metrics.separated)
  expect(metrics.marked).toBeGreaterThanOrEqual(metrics.plain)
  expect(metrics.same).toBe(true)
})

test('review status and ayah notes persist in IndexedDB; notes can be exported', async ({ page }) => {
  await openSection(page, 'مراجعة المصحف')
  await expect(page.locator('.review-workspace')).toBeVisible()
  const controlFinding = page.locator('.audit-finding.severity-high').filter({ hasText: 'U+200F' })
  await expect(controlFinding).toBeVisible()
  await expect(controlFinding.locator('.finding-locations button')).toHaveCount(13)
  await controlFinding.getByRole('button', { name: 'تجاهل هذه الملاحظة' }).click()
  await expect(page.locator('.audit-finding.severity-high').filter({ hasText: 'U+200F' })).toHaveCount(0)
  await expect(page.locator('.review-surah-heading .review-badge')).toHaveText('النص قيد المراجعة')
  await page.getByRole('button', { name: 'تمت مراجعتها', exact: true }).click()
  await expect(page.locator('.review-surah-heading .review-badge')).toContainText('غير معتمدة')
  await page.locator('#review-1\\:1').getByRole('button', { name: 'أبلغ عن ملاحظة' }).click()
  await page.getByLabel(/ملاحظة المراجع/).fill('يراجع المختص موضع العلامة')
  await page.getByRole('button', { name: 'حفظ الملاحظة' }).click()
  await expect(page.locator('#review-1\\:1 .saved-note')).toContainText('يراجع المختص موضع العلامة')
  await page.reload()
  await openSection(page, 'مراجعة المصحف')
  await expect(page.locator('.audit-finding.severity-high').filter({ hasText: 'U+200F' })).toHaveCount(0)
  await expect(page.locator('.review-surah-heading .review-badge')).toContainText('غير معتمدة')
  await expect(page.locator('#review-1\\:1 .saved-note')).toContainText('يراجع المختص موضع العلامة')
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'تصدير الملاحظات' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('rafiq-warsh-review-notes.json')
})

test('review state export and import round-trip; mismatched checksum is rejected without applying', async ({ page }) => {
  await openSection(page, 'مراجعة المصحف')
  await page.locator('.review-controls .primary-button').click()
  await page.locator('#review-1\\:1 .note-button').click()
  await page.locator('#note-1\\:1').fill('ملاحظة مراجعة تجريبية')
  await page.getByRole('button', { name: 'حفظ الملاحظة' }).click()
  const findingCount = await page.locator('.audit-finding').count()
  await page.locator('.audit-finding .ignore-finding').first().click()

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'تصدير حالة المراجعة' }).click()
  const download = await downloadPromise
  const exported = JSON.parse(await readFile(await download.path(), 'utf8'))
  expect(exported.schema).toBe('rafiq-warsh-review-state/v1')
  expect(exported.review.surahReviews).toHaveLength(1)
  expect(exported.review.surahReviews[0].reviewedAt).toBeTruthy()
  expect(exported.review.ayahNotes[0].note).toBe('ملاحظة مراجعة تجريبية')
  expect(exported.review.ignoredFindings).toHaveLength(1)
  expect(exported.checksums.surahs).toHaveLength(114)
  expect(exported.edition.version).toContain('Quranpedia edition 4')

  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('rafiq-al-quran'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
    const tx = db.transaction(['surahReviews', 'ayahNotes', 'ignoredFindings'], 'readwrite')
    tx.objectStore('surahReviews').clear(); tx.objectStore('ayahNotes').clear(); tx.objectStore('ignoredFindings').clear()
    await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error) })
  })
  const changed = structuredClone(exported)
  changed.checksums.responseSha256 = '0'.repeat(64)
  await page.locator('.review-import-button input').setInputFiles({ name: 'wrong-fingerprint.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(changed)) })
  await expect(page.locator('.review-notice')).toContainText('لا تطابق')
  const afterRejectedImport = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('rafiq-al-quran'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
    return Promise.all(['surahReviews', 'ayahNotes', 'ignoredFindings'].map(store => new Promise<unknown[]>((resolve, reject) => { const request = db.transaction(store).objectStore(store).getAll(); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })))
  })
  expect(afterRejectedImport.map(items => items.length)).toEqual([0, 0, 0])

  await page.locator('.review-import-button input').setInputFiles({ name: 'valid-review-state.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exported)) })
  await expect(page.locator('.review-controls .review-complete')).toBeVisible()
  await expect(page.locator('#review-1\\:1 .saved-note')).toContainText('ملاحظة مراجعة تجريبية')
  await expect(page.locator('.audit-finding')).toHaveCount(findingCount - 1)
})

test('approval badge is embedded per checksum and returns to review when live text changes', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: null }) })
  const checksums = JSON.parse(await readFile('public/quran/review-checksums.json', 'utf8'))
  const edition = JSON.parse(await readFile('public/quran/warsh-edition.json', 'utf8'))
  const changedEdition = structuredClone(edition)
  changedEdition.surahs[0].ayahs[0].text += 'ت'
  const approval = { schemaVersion: 1, reviewedBy: 'مراجع الاختبار', approvedAt: '2026-12-13T00:00:00.000Z', editionVersion: edition.source.version, textFingerprint: checksums.source.responseSha256, surahs: [{ surahNumber: 1, reviewedAt: '2026-12-12T00:00:00.000Z', textFingerprint: checksums.surahs[0].sha256 }] }
  let changed = false
  await page.route('**/review-approval.json', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify(approval) }))
  await page.route('**/quran/warsh-edition.json', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify(changed ? changedEdition : edition) }))
  await openSection(page, 'المصحف')
  await expect(page.locator('.review-approval-badge')).toContainText('مراجع الاختبار')
  changed = true
  await page.reload()
  await openSection(page, 'المصحف')
  await expect(page.locator('.reader-workspace [role="alert"]')).toContainText('تغيّرت بصمة النص')
  await expect(page.locator('.review-approval-badge')).toHaveCount(0)
  await expect(page.locator('.review-badge')).toContainText('قيد المراجعة')
})

test('mark-all requires two confirmations and review-status counts approvals and Unicode findings', async ({ page }) => {
  await openSection(page, 'مراجعة المصحف')
  const dialogs: string[] = []
  let confirmAll = false
  page.on('dialog', async dialog => { dialogs.push(dialog.message()); if (confirmAll) await dialog.accept(); else await dialog.dismiss() })
  await page.getByRole('button', { name: 'تعليم كل السور كمراجَعة' }).click()
  await expect.poll(() => page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('rafiq-al-quran'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
    return new Promise<number>((resolve, reject) => { const request = db.transaction('surahReviews').objectStore('surahReviews').count(); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
  })).toBe(0)
  confirmAll = true
  await page.getByRole('button', { name: 'تعليم كل السور كمراجَعة' }).click()
  await expect.poll(() => page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('rafiq-al-quran'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
    return new Promise<number>((resolve, reject) => { const request = db.transaction('surahReviews').objectStore('surahReviews').count(); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
  })).toBe(114)
  expect(dialogs).toHaveLength(3)
  await expect(page.locator('.review-controls .review-complete')).toBeVisible()
  await openSection(page, 'حالة المراجعة')
  await expect(page.locator('.review-status-cards article').nth(0).locator('strong')).toHaveText('0')
  await expect(page.locator('.review-status-cards article').nth(1).locator('strong')).toHaveText('114')
  await expect(page.locator('.review-status-cards article').nth(3).locator('strong')).not.toHaveText('0')
})

test('reader position, bookmark, and font size still persist', async ({ page }) => {
  await openSection(page, 'المصحف')
  await page.locator('.reader-controls select').nth(0).selectOption('2')
  await page.locator('.reader-controls select').nth(1).selectOption('3')
  await page.getByRole('button', { name: 'حفظ علامة' }).click()
  await page.getByRole('button', { name: 'حفظ الموضع' }).click()
  await page.getByRole('button', { name: 'تكبير الخط' }).click()
  await expect(page.locator('.font-stepper span')).toHaveText('105%')
  await page.reload()
  await openSection(page, 'المصحف')
  await expect(page.locator('.reader-controls select').nth(0)).toHaveValue('2')
  await expect(page.locator('.reader-controls select').nth(1)).toHaveValue('3')
  await expect(page.getByRole('button', { name: 'إزالة العلامة' })).toBeVisible()
  await expect(page.locator('.font-stepper span')).toHaveText('105%')
})

test('surah navigation renders sequential source ayahs and marks incomplete surahs', async ({ page }) => {
  await openSection(page, 'مراجعة المصحف')
  await page.locator('#review-surah').selectOption('2')
  await expect(page.locator('.review-surah-heading')).toContainText('البقرة')
  await expect(page.locator('.review-surah-heading .review-badge')).toHaveText('النص قيد المراجعة')
  await expect(page.locator('.review-ayah')).toHaveCount(285)
  await expect(page.locator('#review-2\\:285')).toBeVisible()
})

test('reader shows only selected ayah and crosses ayah/surah boundaries', async ({ page }) => {
  await openSection(page, 'المصحف')
  await page.locator('.reader-controls select').nth(0).selectOption('1')
  await page.locator('.reader-controls select').nth(1).selectOption('1')
  await expect(page.locator('.warsh-ayah-text')).toHaveText(/لْعَٰلَمِينَ/)
  await page.getByRole('button', { name: 'التالية' }).click()
  await expect(page.locator('.reader-page-nav span')).toHaveText('1 : 2')
  await expect(page.locator('.warsh-ayah-text')).not.toContainText('لْعَٰلَمِينَ')
  await page.locator('.reader-controls select').nth(1).selectOption('7')
  await page.getByRole('button', { name: 'التالية' }).click()
  await expect(page.locator('.reader-controls select').nth(0)).toHaveValue('2')
  await expect(page.locator('.reader-controls select').nth(1)).toHaveValue('1')
  const sourceAyah = await page.evaluate(async () => (await (await fetch('/quran/warsh-edition.json')).json()).surahs[1].ayahs[0].text)
  await expect(page.locator('.warsh-ayah-text')).toHaveText(sourceAyah)
  await expect(page.locator('.reader-page-nav span')).toHaveText('2 : 1')
  await page.screenshot({ path: 'test-results/warsh-reader-albaqara-edge.png', fullPage: true })
  await page.getByRole('button', { name: 'السابقة' }).click()
  await expect(page.locator('.reader-controls select').nth(0)).toHaveValue('1')
  await expect(page.locator('.reader-controls select').nth(1)).toHaveValue('7')
})

test('rare Unicode review report links to the source ayah in the review mode', async ({ page }) => {
  await openSection(page, 'مراجعة المصحف')
  const priority = page.locator('.review-priority')
  await expect(priority).toBeVisible()
  await expect(priority).toContainText('U+06E9')
  await priority.locator('summary').click()
  await priority.locator('.priority-references button').first().click()
  await expect(page.locator('#review-surah')).toHaveValue('7')
  await expect(page.locator('#review-7\\:206')).toBeVisible()
})

test('audit findings link to a specific surah and ayah', async ({ page }) => {
  await openSection(page, 'مراجعة المصحف')
  await page.locator('.audit-finding.severity-high').filter({ hasText: 'U+200F' }).locator('.finding-locations button').first().click()
  await expect(page.locator('#review-surah')).toHaveValue('8')
  await expect(page.locator('#review-8\\:65')).toBeVisible()
})

test('desktop and mobile reading layout stays within the viewport', async ({ page }) => {
  for (const viewport of [{ width: 1365, height: 900, name: 'desktop' }, { width: 390, height: 844, name: 'mobile' }]) {
    await page.setViewportSize(viewport)
    await openSection(page, 'المصحف')
    await page.waitForLoadState('networkidle')
    const metrics = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }))
    expect(metrics.scroll).toBeLessThanOrEqual(metrics.viewport)
    await expect(page.locator('.warsh-selected-ayah')).toBeVisible()
    await page.screenshot({ path: `test-results/warsh-reader-edge-${viewport.name}.png`, fullPage: true })
  }
})

test('font and source attribution page is reachable', async ({ page }) => {
  await openSection(page, 'الخطوط والمصادر')
  await expect(page.getByRole('heading', { name: 'عن الخطوط والمصادر' })).toBeVisible()
  await expect(page.getByText('Scheherazade New 4.500')).toBeVisible()
  await expect(page.locator('.build-version')).toContainText('إصدار التطبيق:')
  await expect(page.getByRole('link', { name: 'ترخيص بيانات Quranpedia' })).toHaveAttribute('href', /api\.quranpedia\.net/)
  expect(await page.evaluate(() => document.fonts.check('28px "Rafiq Warsh Quran"'))).toBe(true)
})

test('bundled Quran text and font remain readable offline after first visit', async ({ page, context }) => {
  await openSection(page, 'المصحف')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) await new Promise<void>(resolve => navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }))
  })
  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await openSection(page, 'المصحف')
  await expect(page.locator('.warsh-reading')).toBeVisible()
  await expect(page.locator('.warsh-ayah-text')).toBeVisible()
  expect(await page.evaluate(() => document.fonts.check('28px "Rafiq Warsh Quran"'))).toBe(true)
})

test('audio catalogue is route-verified, selectable, and persists the reciter choice', async ({ page }) => {
  const timings = Array.from({ length: 8 }, (_, index) => [index, 1000 + index * 5000, 5000 + index * 5000])
  await page.route('https://api.mp3quran.net/**', async route => {
    const isTimings = route.request().url().includes('ayah-timings')
    await route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' }, body: JSON.stringify(isTimings
      ? { data: { surah: 1, complete: true, ayahs: timings } }
      : { data: { surah: 1, files: { original: { url: 'https://server16.mp3quran.net/deban/Rewayat-Warsh-A-n-Nafi-Men-Tariq-Alazraq/001.mp3', bytes: 2028525 } } } }) })
  })
  await openSection(page, 'التلاوة')
  await expect(page.getByRole('heading', { name: 'الاستماع برواية ورش' })).toBeVisible()
  await expect(page.getByRole('button', { name: /تنزيل هذه السورة للاستخدام دون اتصال/ })).toContainText('2.0 ميغابايت')
  await expect(page.getByRole('button', { name: /تشغيل الآية/ })).toBeEnabled()
  await page.screenshot({ path: 'test-results/warsh-audio-player-edge-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  if (await page.locator('.sidebar-open').count()) await page.getByRole('button', { name: 'إغلاق القائمة' }).click()
  await page.waitForTimeout(300)
  await expect(page.locator('.audio-workspace')).toBeVisible()
  await page.screenshot({ path: 'test-results/warsh-audio-player-edge-mobile.png', fullPage: true })
  await page.getByLabel('القارئ').selectOption('muhammad-iraoui/r1')
  await expect(page.getByRole('button', { name: /تشغيل الآية/ })).toBeEnabled()
  await page.reload()
  await openSection(page, 'التلاوة')
  await expect(page.getByLabel('القارئ')).toHaveValue('muhammad-iraoui/r1')
})

test('audio disables verse linking when a timing has an extra Warsh ayah number', async ({ page }) => {
  await page.route('https://api.mp3quran.net/**', async route => {
    const url = route.request().url()
    const isTimings = url.includes('ayah-timings')
    const rows = Array.from({ length: 131 }, (_, index) => [index + 1, 1000 + index * 5000, 5000 + index * 5000])
    await route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' }, body: JSON.stringify(isTimings
      ? { data: { surah: 9, complete: true, ayahs: rows } }
      : { data: { surah: 9, files: { original: { url: 'https://server16.mp3quran.net/deban/Rewayat-Warsh-A-n-Nafi-Men-Tariq-Alazraq/009.mp3', bytes: 2_000_000 } } } }) })
  })
  await openSection(page, 'التلاوة')
  await page.locator('.audio-controls select[aria-label="السورة"]').selectOption('9')
  await expect(page.getByText(/توقيتات الآيات لا تطابق أعداد آيات هذه السورة/)).toBeVisible()
  await expect(page.getByRole('button', { name: /تشغيل الآية/ })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'تشغيل السورة' })).toBeEnabled()
})

test('audio player reports unavailable network recordings and fits desktop/mobile', async ({ page }) => {
  await page.setViewportSize({ width: 1365, height: 900 })
  await page.goto('/')
  await page.route('https://api.mp3quran.net/**', route => route.abort())
  await page.getByRole('button', { name: /التلاوة/ }).first().click()
  await expect(page.getByText(/تعذر الاتصال بمصدر MP3Quran/)).toBeVisible()
  let metrics = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }))
  expect(metrics.scroll).toBeLessThanOrEqual(metrics.viewport)
  await page.screenshot({ path: 'test-results/warsh-audio-edge-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  metrics = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }))
  expect(metrics.scroll).toBeLessThanOrEqual(metrics.viewport)
  await page.screenshot({ path: 'test-results/warsh-audio-edge-mobile.png', fullPage: true })
})

test('manual memorization reveals source words, records self-rated results, and works offline', async ({ page, context }) => {
  mkdirSync('artifacts/memorization', { recursive: true })
  await page.addInitScript(() => {
    ;(window as Window & { micCalls?: number }).micCalls = 0
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => { (window as Window & { micCalls?: number }).micCalls!++; throw new Error('microphone must not be requested in manual mode') } } })
  })
  await page.goto('/')
  if (await page.locator('.menu-toggle').isVisible()) await page.locator('.menu-toggle').click()
  await page.getByRole('button', { name: 'اختبار الحفظ' }).click()
  await expect(page.getByRole('heading', { name: 'اختبار الحفظ' })).toBeVisible()
  const sourceWords = await page.evaluate(async () => {
    const edition = await (await fetch('/quran/warsh-edition.json')).json()
    return edition.surahs[0].ayahs[0].text.trim().split(/\s+/u)
  })
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) await new Promise<void>(resolve => navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }))
  })
  await context.setOffline(true)
  await page.getByLabel('سورة الاختبار').selectOption('1')
  await page.getByLabel('أول آية').selectOption('1')
  await page.getByLabel('آخر آية').selectOption('1')
  await page.getByRole('button', { name: 'ابدأ التسميع اليدوي' }).click()
  await expect(page.getByText(/الكلمة 1 من/)).toBeVisible()
  await page.getByRole('button', { name: '\u0643\u0634\u0641 \u0627\u0644\u0643\u0644\u0645\u0629 \u0627\u0644\u062a\u0627\u0644\u064a\u0629' }).click()
  await page.screenshot({ path: 'artifacts/memorization/manual-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  if (await page.getByRole('button', { name: '\u0625\u063a\u0644\u0627\u0642 \u0627\u0644\u0642\u0627\u0626\u0645\u0629' }).isVisible()) await page.evaluate(() => (document.querySelector('.close-menu') as HTMLButtonElement | null)?.click())
  await expect(page.locator('.sidebar')).not.toHaveClass(/sidebar-open/)
  await page.waitForTimeout(250)
  await page.screenshot({ path: 'artifacts/memorization/manual-mobile.png', fullPage: true })
  for (let index = 0; index < sourceWords.length; index++) {
    if (index > 0) await page.getByRole('button', { name: 'كشف الكلمة التالية' }).click()
    if (index === 0) await expect(page.locator('.manual-verse-word').first()).toHaveText(sourceWords[0])
    await page.getByRole('button', { name: 'عرفتها' }).click()
  }
  await expect(page.getByRole('heading', { name: 'انتهت المحاولة' })).toBeVisible()
  expect(await page.evaluate(() => (window as Window & { micCalls?: number }).micCalls)).toBe(0)
  expect(await page.evaluate(async () => (await indexedDB.databases()).map(db => db.name))).toContain('rafiq-al-quran')
  await page.setViewportSize({ width: 1365, height: 900 })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'اختبار الحفظ' }).click()
  await expect(page.locator('.last-attempt')).toContainText(`${sourceWords.length}`)
  if (await page.locator('.sidebar-open').count()) await page.getByRole('button', { name: 'إغلاق القائمة' }).click()
  await page.setViewportSize({ width: 1365, height: 900 })
  await page.screenshot({ path: 'test-results/warsh-memorization-manual-edge-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  if (await page.locator('.sidebar-open').count()) await page.getByRole('button', { name: 'إغلاق القائمة' }).click()
  await page.waitForTimeout(250)
  await page.screenshot({ path: 'test-results/warsh-memorization-manual-edge-mobile.png', fullPage: true })
})

test('memorization keeps the offline manual mode available when speech recognition is unsupported', async ({ page }) => {
  await page.addInitScript(() => {
    const speechWindow = window as Window & { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }
    delete speechWindow.SpeechRecognition
    delete speechWindow.webkitSpeechRecognition
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'اختبار الحفظ' }).click()
  await expect(page.getByText('هذا المتصفح لا يدعم التعرف على الكلام؛ افتح التطبيق في Edge أو Chrome')).toBeVisible()
  await expect(page.getByRole('button', { name: /التعرف على الكلام/ })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'ابدأ التسميع اليدوي' })).toBeEnabled()
})

test('speech mode uses browser recognition, reveals matched source words, and persists the attempt without saving audio', async ({ page }) => {
  await page.addInitScript(() => {
    ;(window as Window & { fakeSpeechTranscript?: string; fakeSpeechStarts?: number; fakeSpeechLang?: string }).fakeSpeechTranscript = ''
    ;(window as Window & { fakeSpeechTranscript?: string; fakeSpeechStarts?: number; fakeSpeechLang?: string }).fakeSpeechStarts = 0
    class FakeRecognition {
      lang = ''
      continuous = false
      interimResults = false
      onresult: ((event: { results: Array<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null = null
      onerror: ((event: { error: string }) => void) | null = null
      onend: (() => void) | null = null
      start() {
        const speechWindow = window as Window & { fakeSpeechTranscript?: string; fakeSpeechStarts?: number; fakeSpeechLang?: string }
        speechWindow.fakeSpeechStarts!++
        speechWindow.fakeSpeechLang = this.lang
        queueMicrotask(() => {
          this.onresult?.({ results: [{ 0: { transcript: speechWindow.fakeSpeechTranscript ?? '' }, isFinal: true }] })
          this.onend?.()
        })
      }
      stop() {}
    }
    Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: FakeRecognition })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'الإعدادات' }).click()
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('rafiq-al-quran'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
    await new Promise<void>((resolve, reject) => { const request = db.transaction('settings', 'readwrite').objectStore('settings').put({ key: 'settings', speechLanguage: 'ar-DZ' }); request.onsuccess = () => resolve(); request.onerror = () => reject(request.error) })
  })
  await expect(page.locator('#speech-language')).toHaveCount(0)
  await page.waitForTimeout(150)
  await page.reload()
  await page.getByRole('button', { name: 'اختبار الحفظ' }).click()
  expect(await page.evaluate(() => window.isSecureContext)).toBe(true)
  const verseText = await page.evaluate(async () => {
    const edition = await (await fetch('/quran/warsh-edition.json')).json()
    return edition.surahs[0].ayahs[0].text
  })
  await page.evaluate(text => { (window as Window & { fakeSpeechTranscript?: string }).fakeSpeechTranscript = text }, verseText)
  expect(await page.evaluate(() => (window as Window & { fakeSpeechStarts?: number }).fakeSpeechStarts)).toBe(0)
  await page.getByRole('button', { name: /التعرف على الكلام/ }).click()
  await page.getByRole('button', { name: 'ابدأ التسميع بالتعرف الصوتي' }).click()
  await expect(page.getByRole('heading', { name: 'انتهت الجلسة' })).toBeVisible()
  await expect(page.locator('.session-summary')).toContainText('الخاطئة/الناقصة: 0')
  expect(await page.evaluate(() => (window as Window & { fakeSpeechStarts?: number }).fakeSpeechStarts)).toBe(1)
  expect(await page.evaluate(() => (window as Window & { fakeSpeechLang?: string }).fakeSpeechLang)).toBe('ar-SA')
  await page.reload()
  const migratedLanguage = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('rafiq-al-quran'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
    return new Promise<string>((resolve, reject) => { const request = db.transaction('settings').objectStore('settings').get('settings'); request.onsuccess = () => resolve(request.result.speechLanguage); request.onerror = () => reject(request.error) })
  })
  expect(migratedLanguage).toBe('ar-SA')
  await page.getByRole('button', { name: 'اختبار الحفظ' }).click()
  await expect(page.locator('.last-attempt')).toContainText('من')
})

test('speech recognition failures explain the reason and keep the session position', async ({ page }) => {
  await page.addInitScript(() => {
    ;(window as Window & { fakeSpeechError?: string }).fakeSpeechError = 'not-allowed'
    class FakeRecognition {
      lang = ''
      continuous = false
      interimResults = false
      onresult: ((event: { results: Array<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null = null
      onerror: ((event: { error: string }) => void) | null = null
      onend: (() => void) | null = null
      start() {
        const code = (window as Window & { fakeSpeechError?: string }).fakeSpeechError ?? ''
        queueMicrotask(() => { this.onerror?.({ error: code }); this.onend?.() })
      }
      stop() {}
    }
    Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: FakeRecognition })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'اختبار الحفظ' }).click()
  await page.getByRole('button', { name: /التعرف على الكلام/ }).click()
  await page.getByRole('button', { name: /التعرف على الكلام/ }).click()
  await page.getByRole('button', { name: 'ابدأ التسميع بالتعرف الصوتي' }).click()
  await expect(page.getByRole('button', { name: 'استئناف' })).toBeEnabled()
  await expect(page.getByText(/الميكروفون|خدمة الكلام/).first()).toBeVisible()
  await expect(page.locator('.session-ayah.current')).toContainText('الآية 1')
})

test('near Warsh spelling stays amber until the user confirms the exact source word', async ({ page }) => {
  await page.addInitScript(() => {
    ;(window as Window & { fakeSpeechTranscript?: string }).fakeSpeechTranscript = ''
    class FakeRecognition {
      lang = ''
      continuous = false
      interimResults = false
      onresult: ((event: { results: Array<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null = null
      onerror: ((event: { error: string }) => void) | null = null
      onend: (() => void) | null = null
      start() {
        const transcript = (window as Window & { fakeSpeechTranscript?: string }).fakeSpeechTranscript ?? ''
        queueMicrotask(() => { this.onresult?.({ results: [{ 0: { transcript }, isFinal: true }] }); this.onend?.() })
      }
      stop() {}
    }
    Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: FakeRecognition })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'اختبار الحفظ' }).click()
  const source = await page.evaluate(async () => {
    const edition = await (await fetch('/quran/warsh-edition.json')).json()
    return edition.surahs[0].ayahs[1].text as string
  })
  const sourceWords = source.trim().split(/\s+/u)
  const nearTranscript = [...sourceWords]
  nearTranscript[0] = sourceWords[1]
  await page.evaluate(text => { (window as Window & { fakeSpeechTranscript?: string }).fakeSpeechTranscript = text }, nearTranscript.join(' '))
  await page.getByLabel('أول آية').selectOption('2')
  await page.getByLabel('آخر آية').selectOption('2')
  await page.getByRole('button', { name: /التعرف على الكلام/ }).click()
  await page.getByRole('button', { name: 'ابدأ التسميع بالتعرف الصوتي' }).click()
  await expect(page.locator('.verse-word.uncertain')).toContainText(sourceWords[0])
  await expect(page.locator('.verse-confirm').first()).toBeVisible()
  expect(await page.evaluate(async () => (await (await fetch('/quran/warsh-edition.json')).json()).surahs[0].ayahs[1].text)).toBe(source)
})

test('an unspoken missing word stays hidden without changing the Warsh source text', async ({ page }) => {
  await page.addInitScript(() => {
    ;(window as Window & { fakeSpeechTranscript?: string }).fakeSpeechTranscript = ''
    class FakeRecognition {
      lang = ''
      continuous = false
      interimResults = false
      onresult: ((event: { results: Array<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null = null
      onerror: ((event: { error: string }) => void) | null = null
      onend: (() => void) | null = null
      start() {
        const transcript = (window as Window & { fakeSpeechTranscript?: string }).fakeSpeechTranscript ?? ''
        queueMicrotask(() => { this.onresult?.({ results: [{ 0: { transcript }, isFinal: true }] }); this.onend?.() })
      }
      stop() {}
    }
    Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: FakeRecognition })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'اختبار الحفظ' }).click()
  const source = await page.evaluate(async () => (await (await fetch('/quran/warsh-edition.json')).json()).surahs[0].ayahs[0].text as string)
  const words = source.trim().split(/\s+/u)
  const transcript = words.filter((_, index) => index !== 2).join(' ')
  await page.evaluate(value => { (window as Window & { fakeSpeechTranscript?: string }).fakeSpeechTranscript = value }, transcript)
  await page.getByRole('button', { name: /التعرف على الكلام/ }).click()
  await page.getByRole('button', { name: 'ابدأ التسميع بالتعرف الصوتي' }).click()
  await expect(page.locator('.verse-word').nth(2)).toHaveText('')
  await expect(page.locator('.verse-word').nth(2)).toHaveAttribute('aria-hidden', 'true')
  expect(await page.evaluate(async () => (await (await fetch('/quran/warsh-edition.json')).json()).surahs[0].ayahs[0].text)).toBe(source)
})

test('speech uses max alternatives and keeps interim mismatches neutral until final comparison', async ({ page }) => {
  await page.addInitScript(() => {
    class FakeRecognition {
      lang = ''
      continuous = false
      interimResults = false
      maxAlternatives = 0
      onresult: ((event: { results: Array<{ 0?: { transcript: string; confidence?: number }; 1?: { transcript: string; confidence?: number }; length: number; isFinal: boolean }> }) => void) | null = null
      onerror: ((event: { error: string }) => void) | null = null
      onend: (() => void) | null = null
      start() {
        ;(window as Window & { speechMaxAlternatives?: number }).speechMaxAlternatives = this.maxAlternatives
        const correct = (window as Window & { expectedSpeech?: string }).expectedSpeech ?? ''
        queueMicrotask(() => {
          this.onresult?.({ results: [{ 0: { transcript: 'كلام غير صحيح' }, length: 1, isFinal: false }] })
          this.onresult?.({ results: [{ 0: { transcript: 'كلام مختلف' }, 1: { transcript: correct }, length: 2, isFinal: true }] })
          this.onend?.()
        })
      }
      stop() {}
    }
    Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: FakeRecognition })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'اختبار الحفظ' }).click()
  const verse = await page.evaluate(async () => (await (await fetch('/quran/warsh-edition.json')).json()).surahs[0].ayahs[0].text as string)
  await page.evaluate(value => { (window as Window & { expectedSpeech?: string }).expectedSpeech = value }, verse)
  await page.getByRole('button', { name: /التعرف على الكلام/ }).click()
  await page.getByRole('button', { name: 'ابدأ التسميع بالتعرف الصوتي' }).click()
  await expect(page.getByRole('heading', { name: 'انتهت الجلسة' })).toBeVisible()
  expect(await page.evaluate(() => (window as Window & { speechMaxAlternatives?: number }).speechMaxAlternatives)).toBe(5)
})

test('unrelated captured words remain separate extras without prematurely marking expected words wrong', async ({ page }) => {
  await page.addInitScript(() => {
    class FakeRecognition {
      lang = ''; continuous = false; interimResults = false; maxAlternatives = 0
      onresult: ((event: { results: Array<{ 0: { transcript: string }; length: number; isFinal: boolean }> }) => void) | null = null
      onerror: ((event: { error: string }) => void) | null = null
      onend: (() => void) | null = null
      start() { queueMicrotask(() => { this.onresult?.({ results: [{ 0: { transcript: 'كلام دخيل' }, length: 1, isFinal: true }] }); this.onend?.() }) }
      stop() {}
    }
    Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: FakeRecognition })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'اختبار الحفظ' }).click()
  await page.getByRole('button', { name: /التعرف على الكلام/ }).click()
  await page.getByRole('button', { name: 'ابدأ التسميع بالتعرف الصوتي' }).click()
  await expect(page.locator('.verse-extra')).toHaveCount(2)
  await expect(page.locator('.verse-word.substitution, .verse-word.missing')).toHaveCount(0)
})

test('memorization mask level persists and first-letter mode exposes only initials', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'الإعدادات' }).click()
  await page.getByLabel('مستوى الإخفاء').selectOption('first-letter')
  await page.reload()
  await page.getByRole('button', { name: 'الإعدادات' }).click()
  await expect(page.getByLabel('مستوى الإخفاء')).toHaveValue('first-letter')
  const words = await page.evaluate(async () => {
    const edition = await (await fetch('/quran/warsh-edition.json')).json()
    return edition.surahs[0].ayahs[0].text.trim().split(/\s+/u) as string[]
  })
  await page.getByRole('button', { name: 'اختبار الحفظ' }).click()
  await page.getByLabel('آخر آية').selectOption('1')
  await page.getByRole('button', { name: 'ابدأ التسميع اليدوي' }).click()
  await expect(page.locator('.manual-verse-word')).toHaveText(words.map(word => Array.from(word)[0] ?? ''))
  await expect(page.locator('.manual-verse-word').nth(0)).not.toContainText(words[0].slice(1))
})

test('memorization conceals unspoken and future words and preserves measured positions', async ({ page }) => {
  mkdirSync('artifacts/memorization-mask', { recursive: true })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.emulateMedia({ colorScheme: 'light' })
  await page.addInitScript(() => {
    const speechWindow = window as Window & { activeRecognition?: FakeRecognition; emitSpeech?: (text: string) => void }
    class FakeRecognition {
      lang = ''; continuous = false; interimResults = false; maxAlternatives = 0
      onresult: ((event: { resultIndex: number; results: Array<{ 0: { transcript: string; confidence: number }; length: number; isFinal: boolean }> }) => void) | null = null
      onerror: ((event: { error: string }) => void) | null = null
      onend: (() => void) | null = null
      start() { speechWindow.activeRecognition = this }
      stop() {}
    }
    speechWindow.emitSpeech = text => {
      const recognition = speechWindow.activeRecognition
      if (!recognition) throw new Error('No active fake recognition')
      recognition.onresult?.({ resultIndex: 0, results: [{ 0: { transcript: text, confidence: 0.99 }, length: 1, isFinal: true }] })
      recognition.onend?.()
    }
    Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: FakeRecognition })
  })
  await page.goto('/')
  if (await page.locator('.menu-toggle').isVisible()) await page.locator('.menu-toggle').click()
  await page.getByRole('button', { name: 'اختبار الحفظ' }).click()
  const data = await page.evaluate(async () => (await (await fetch('/quran/warsh-edition.json')).json()).surahs[0].ayahs.slice(0, 3).map((ayah: { text: string }) => ayah.text as string))
  await page.getByLabel('آخر آية').selectOption('3')
  await page.getByRole('button', { name: /التعرف على الكلام/ }).click()
  await page.getByRole('button', { name: 'ابدأ التسميع بالتعرف الصوتي' }).click()
  const tokens = data[0].trim().split(/\s+/u)
  const initial = page.locator('.session-ayah.current .session-ayah-text')
  await expect(page.locator('.session-ayah')).toHaveCount(1)
  await expect(initial.locator('.verse-word')).toHaveCount(tokens.length)
  await expect(initial.locator('.verse-word')).toHaveText(tokens.map(() => ''))
  expect((await initial.innerText()).trim()).toBe('')
  await expect(page.locator('.session-ayah-list')).not.toContainText(data[1])
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.screenshot({ path: 'artifacts/memorization-mask/connected-hidden-dark-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: 'artifacts/memorization-mask/connected-hidden-dark-mobile.png', fullPage: true })
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.setViewportSize({ width: 1280, height: 900 })
  const before = await initial.locator('.verse-word').evaluateAll(elements => elements.slice(0, 2).map(element => { const r = element.getBoundingClientRect(); const parent = element.closest('.session-ayah-text')!.getBoundingClientRect(); return { x: r.x - parent.x, y: r.y - parent.y, width: r.width, height: r.height } }))
  await page.screenshot({ path: 'artifacts/memorization-mask/connected-hidden-light-desktop.png', fullPage: true })
  await page.evaluate(text => (window as Window & { emitSpeech?: (text: string) => void }).emitSpeech?.(text), tokens.slice(0, 2).join(' '))
  await expect(initial.locator('.verse-word').nth(0)).toHaveText(tokens[0])
  await expect(initial.locator('.verse-word').nth(1)).toHaveText(tokens[1])
  await expect(initial.locator('.verse-word').nth(2)).toHaveText('')
  const after = await initial.locator('.verse-word').evaluateAll(elements => elements.slice(0, 2).map(element => { const r = element.getBoundingClientRect(); const parent = element.closest('.session-ayah-text')!.getBoundingClientRect(); return { x: r.x - parent.x, y: r.y - parent.y, width: r.width, height: r.height } }))
  for (let i = 0; i < 2; i++) {
    expect(Math.abs(before[i].x - after[i].x)).toBeLessThan(1)
    expect(Math.abs(before[i].y - after[i].y)).toBeLessThan(1)
    expect(Math.abs(before[i].width - after[i].width)).toBeLessThan(1)
  }
  await page.screenshot({ path: 'artifacts/memorization-mask/connected-two-words-light-desktop.png', fullPage: true })
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.screenshot({ path: 'artifacts/memorization-mask/connected-two-words-dark-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: 'artifacts/memorization-mask/connected-two-words-dark-mobile.png', fullPage: true })
  await page.emulateMedia({ colorScheme: 'light' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: 'artifacts/memorization-mask/connected-two-words-light-mobile.png', fullPage: true })

  await page.reload()
  if (await page.locator('.menu-toggle').isVisible()) await page.locator('.menu-toggle').click()
  await page.getByRole('button', { name: 'اختبار الحفظ' }).click()
  await page.getByLabel('آخر آية').selectOption('1')
  await page.getByRole('button', { name: 'ابدأ التسميع اليدوي' }).click()
  const manual = page.locator('.manual-verse-text')
  await expect(manual.locator('.manual-verse-word')).toHaveText(tokens.map(() => ''))
  await page.screenshot({ path: 'artifacts/memorization-mask/manual-hidden-light-mobile.png', fullPage: true })
  const hiddenRects = await manual.locator('.manual-verse-word').evaluateAll(elements => elements.map(element => { const r = element.getBoundingClientRect(); const parent = element.closest('.manual-verse-text')!.getBoundingClientRect(); return { x: r.x - parent.x, y: r.y - parent.y, width: r.width } }))
  await page.getByRole('button', { name: 'كشف الكلمة التالية' }).click()
  await expect(manual.locator('.manual-verse-word').nth(0)).toHaveText(tokens[0])
  await expect(manual.locator('.manual-verse-word').nth(1)).toHaveText('')
  const revealedRects = await manual.locator('.manual-verse-word').evaluateAll(elements => elements.map(element => { const r = element.getBoundingClientRect(); const parent = element.closest('.manual-verse-text')!.getBoundingClientRect(); return { x: r.x - parent.x, y: r.y - parent.y, width: r.width } }))
  for (let i = 0; i < tokens.length; i++) {
    expect(Math.abs(hiddenRects[i].x - revealedRects[i].x)).toBeLessThan(1)
    expect(Math.abs(hiddenRects[i].y - revealedRects[i].y)).toBeLessThan(1)
    expect(Math.abs(hiddenRects[i].width - revealedRects[i].width)).toBeLessThan(1)
  }
})

test('four-ayah connected speech session flows through correct, near, wrong, and summary states', async ({ page }) => {
  mkdirSync('artifacts/speech-session', { recursive: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.addInitScript(() => {
    const speechWindow = window as Window & { activeRecognition?: FakeRecognition; speechStarts?: number; emitSpeech?: (text: string) => void }
    class FakeRecognition {
      lang = ''; continuous = false; interimResults = false; maxAlternatives = 0
      onresult: ((event: { resultIndex: number; results: Array<{ 0: { transcript: string; confidence: number }; length: number; isFinal: boolean }> }) => void) | null = null
      onerror: ((event: { error: string }) => void) | null = null
      onend: (() => void) | null = null
      start() { speechWindow.speechStarts = (speechWindow.speechStarts ?? 0) + 1; speechWindow.activeRecognition = this }
      stop() {}
    }
    speechWindow.speechStarts = 0
    speechWindow.emitSpeech = text => {
      const recognition = speechWindow.activeRecognition
      if (!recognition) throw new Error('No active fake recognition')
      recognition.onresult?.({ resultIndex: 0, results: [{ 0: { transcript: text, confidence: 0.9 }, length: 1, isFinal: true }] })
      recognition.onend?.()
    }
    Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: FakeRecognition })
  })
  await page.goto('/')
  if (await page.locator('.menu-toggle').isVisible()) await page.locator('.menu-toggle').click()
  await page.getByRole('button', { name: 'اختبار الحفظ' }).click()
  const data = await page.evaluate(async () => (await (await fetch('/quran/warsh-edition.json')).json()).surahs[0].ayahs.slice(0, 4).map((ayah: { text: string }) => ayah.text as string))
  await page.getByLabel('آخر آية').selectOption('4')
  await page.getByRole('button', { name: /التعرف على الكلام/ }).click()
  await page.getByRole('button', { name: 'ابدأ التسميع بالتعرف الصوتي' }).click()
  await expect(page.locator('.session-live-audio > summary')).toBeVisible()
  expect(await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }))).toMatchObject({ viewport: 390, scroll: 390 })

  await page.evaluate(text => (window as Window & { emitSpeech?: (text: string) => void }).emitSpeech?.(text), data[0])
  await expect(page.locator('.session-ayah.current')).toContainText('\u0627\u0644\u0622\u064a\u0629 2')
  const checkpoint = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('rafiq-al-quran'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
    return new Promise<{ ayahNumber: number; wordIndex: number; [key: string]: unknown }>((resolve, reject) => { const request = db.transaction('speechSessionPositions').objectStore('speechSessionPositions').get('active'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
  })
  expect(checkpoint.ayahNumber).toBe(2)
  expect(JSON.stringify(checkpoint)).not.toContain(data[0])

  const nearWords = data[1].split(/\s+/u)
  nearWords[1] = nearWords[1].replace(String.fromCodePoint(0x064a), '')
  await page.evaluate(text => (window as Window & { emitSpeech?: (text: string) => void }).emitSpeech?.(text), nearWords.join(' '))
  await expect(page.locator('.session-ayah.current')).toContainText('\u0627\u0644\u0622\u064a\u0629 3')
  await expect(page.locator('.verse-word.uncertain')).toBeVisible()
  await expect(page.locator('.verse-confirm').first()).toBeVisible()

  const wrongWords = data[2].split(/\s+/u)
  wrongWords[wrongWords.length - 1] = '\u062e\u0627\u0637\u0626\u0629'
  await page.evaluate(text => (window as Window & { emitSpeech?: (text: string) => void }).emitSpeech?.(text), wrongWords.join(' '))
  await expect(page.locator('.session-ayah.current')).toContainText('\u0627\u0644\u0622\u064a\u0629 4')
  await expect(page.locator('.verse-word.substitution')).toBeVisible()
  const darkErrorColor = await page.locator('.verse-word.substitution').first().evaluate(element => getComputedStyle(element).color)
  const darkNearColor = await page.locator('.verse-word.uncertain').first().evaluate(element => getComputedStyle(element).color)
  expect(contrastRatio('#ff8b82', '#20231f')).toBeGreaterThanOrEqual(4.5)
  expect(contrastRatio('#f1c45c', '#20231f')).toBeGreaterThanOrEqual(4.5)
  expect(darkErrorColor).toBe('rgb(255, 139, 130)')
  expect(darkNearColor).toBe('rgb(241, 196, 92)')
  expect(await page.locator('.continuous-session').evaluate(element => getComputedStyle(element).backgroundColor)).toBe('rgb(32, 35, 31)')
  await page.screenshot({ path: 'artifacts/memorization-mask/red-yellow-dark-mobile.png', fullPage: true })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.screenshot({ path: 'artifacts/memorization-mask/red-yellow-dark-desktop.png', fullPage: true })
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.setViewportSize({ width: 1280, height: 900 })
  const lightErrorColor = await page.locator('.verse-word.substitution').first().evaluate(element => getComputedStyle(element).color)
  const lightNearColor = await page.locator('.verse-word.uncertain').first().evaluate(element => getComputedStyle(element).color)
  expect(contrastRatio('#a9231c', '#f7f6f1')).toBeGreaterThanOrEqual(4.5)
  expect(contrastRatio('#76500a', '#f7f6f1')).toBeGreaterThanOrEqual(4.5)
  expect(lightErrorColor).toBe('rgb(169, 35, 28)')
  expect(lightNearColor).toBe('rgb(118, 80, 10)')
  expect(lightErrorColor).not.toBe(darkErrorColor)
  await page.screenshot({ path: 'artifacts/memorization-mask/red-yellow-light-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: 'artifacts/memorization-mask/red-yellow-light-mobile.png', fullPage: true })

  await page.evaluate(text => (window as Window & { emitSpeech?: (text: string) => void }).emitSpeech?.(text), data[3])
  await expect(page.getByRole('heading', { name: '\u0627\u0646\u062a\u0647\u062a \u0627\u0644\u062c\u0644\u0633\u0629' })).toBeVisible()
  await expect(page.locator('.session-summary')).toContainText('\u0627\u0644\u0622\u064a\u0627\u062a \u0627\u0644\u0645\u0646\u062c\u0632\u0629: 4')
  await expect(page.locator('.session-summary')).toContainText('\u0627\u0644\u062e\u0627\u0637\u0626\u0629/\u0627\u0644\u0646\u0627\u0642\u0635\u0629: 1')
  await expect(page.locator('.session-summary span[dir="rtl"][lang="ar"]')).toBeVisible()
  await page.screenshot({ path: 'artifacts/speech-session/summary-light-desktop.png', fullPage: true })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 390, height: 844 })
  if (await page.locator('.sidebar-open').count()) await page.evaluate(() => (document.querySelector('.close-menu') as HTMLButtonElement | null)?.click())
  await expect(page.locator('.sidebar')).not.toHaveClass(/sidebar-open/)
  await page.waitForTimeout(250)
  const attempts = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('rafiq-al-quran'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
    return new Promise<unknown>((resolve, reject) => { const request = db.transaction('memorizationAttempts').objectStore('memorizationAttempts').getAll(); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
  })
  expect(JSON.stringify(attempts)).not.toContain(wrongWords.join(' '))
  await page.screenshot({ path: 'artifacts/speech-session/summary-dark-mobile.png', fullPage: true })
})
