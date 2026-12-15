import { chromium } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const svgPath = resolve(projectRoot, 'public/icon.svg')
const outputPath = resolve(projectRoot, 'assets/shortcut/rafiq-al-quran.ico')
const svg = await readFile(svgPath, 'utf8')
const browser = await chromium.launch({ channel: 'msedge', headless: true })

try {
  const page = await browser.newPage({ viewport: { width: 256, height: 256 }, deviceScaleFactor: 1 })
  await page.setContent(`<html><body style="margin:0;width:256px;height:256px;background:transparent">${svg}</body></html>`)
  const png = await page.screenshot({ omitBackground: true })
  const header = Buffer.alloc(22)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(1, 4)
  header.writeUInt8(0, 6)
  header.writeUInt8(0, 7)
  header.writeUInt8(0, 8)
  header.writeUInt8(0, 9)
  header.writeUInt16LE(1, 10)
  header.writeUInt16LE(32, 12)
  header.writeUInt32LE(png.length, 14)
  header.writeUInt32LE(22, 18)
  await (await import('node:fs/promises')).mkdir(resolve(projectRoot, 'assets/shortcut'), { recursive: true })
  await writeFile(outputPath, Buffer.concat([header, png]))
  console.log(`Created ICO: ${outputPath}`)
} finally {
  await browser.close()
}
