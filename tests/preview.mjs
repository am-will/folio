import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
mkdirSync('artifacts', { recursive: true })
const browser = await chromium.launch({ channel: 'chromium', headless: true })
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  page.on('pageerror', console.error)
  await page.goto('http://127.0.0.1:4712')
  await page.waitForSelector('.feature', { timeout: 4000 })
  await page.evaluate(() => document.fonts.ready)
  for (const [width, height] of [
    [1440, 950],
    [1280, 800],
    [1060, 770],
    [393, 852],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(100)
    await page.screenshot({ path: 'artifacts/home-' + width + '.png' })
  }
} finally {
  await browser.close()
}
