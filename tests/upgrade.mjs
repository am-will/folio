// Optional release check. Supply the previous unpacked extension directory.
// Both instances use the same disposable Chrome profile. No real profile is opened.
import { chromium } from 'playwright'
import { join, resolve } from 'node:path'
import { mkdtemp, cp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const old = resolve(process.argv[2] || 'artifacts/previous-v1')
const root = await mkdtemp(join(tmpdir(), 'folio-upgrade-'))
const dest = join(root, 'testbuild')
const pass = 'illustrative test workspace'
const latest = JSON.parse(await readFile('dist/manifest.json'))
let extensionId
try {
  for (const directory of [old, 'dist']) {
    const original = directory === old
    const info = JSON.parse(await readFile(join(directory, 'manifest.json')))
    assert.equal(info.key, latest.key)
    await cp(directory, dest, { recursive: true })
    const context = await chromium.launchPersistentContext(join(root, 'test-profile'), {
      channel: 'chromium',
      headless: true,
      args: ['--disable-extensions-except=' + dest, '--load-extension=' + dest],
    })
    try {
      const sw =
        context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker', { timeout: 10000 }))
      const id = new URL(sw.url()).hostname
      if (original) extensionId = id
      assert.equal(id, extensionId)
      const page = await context.newPage()
      page.setDefaultTimeout(9000)
      await page.goto('chrome-extension://' + id + '/index.html')
      assert.equal(await page.evaluate(() => chrome.runtime.getManifest().version), info.version)
      const tap = (name) => page.getByRole('button', { name, exact: true }).first().click()
      const fill = (name, value) => page.getByLabel(name, { exact: true }).first().fill(value)
      if (original) {
        await tap('Set up Folio')
        await page.getByPlaceholder('First name').fill('Upgrade check')
        await page.getByText('Import a CSV').click()
        await tap('Continue')
        await tap('Continue')
        await fill('Passphrase', pass)
        await fill('Repeat passphrase', pass)
        await tap('Create workspace')
        await page
          .locator('.dropzone input')
          .setInputFiles({
            name: 'Example.csv',
            mimeType: 'text/csv',
            buffer: Buffer.from('Date,Merchant,Amount\n2026-07-15,Upgrade transaction,-13.84\n'),
          })
        await page.locator('button').filter({ hasText: 'Import 1 transaction' }).click()
        await page.getByText('Upgrade transaction').first().waitFor()
        await tap('Settings')
        await page.getByRole('button', { name: 'dark', exact: true }).click()
      } else {
        await page.getByText('Welcome back').waitFor()
        await fill('Passphrase', pass)
        await tap('Unlock Folio')
        await page.getByText('Upgrade check').waitFor()
        await tap('Transactions')
        await page.getByText('Upgrade transaction').first().waitFor()
        await tap('Accounts')
        await tap('Connect with SimpleFIN')
        await page.getByText('Open SimpleFIN').waitFor()
        await page.waitForTimeout(420)
        await page.screenshot({ path: 'artifacts/simple-upgrade.png' })
        console.log(
          'In-place upgrade preserved extension ID, login, encrypted personal workspace and imported transactions.',
        )
      }
    } finally {
      await context.close()
    }
  }
} finally {
  await rm(root, { recursive: true, force: true })
}
