import assert from 'node:assert/strict'
import { extension } from './extension.mjs'
import { readFileSync } from 'node:fs'
const { context, page, base, sw } = await extension()
const issues = []
page.on('pageerror', (e) => {
  console.error(e)
  issues.push(e.message)
})
page.on('console', (msg) => {
  if (msg.type() === 'error') console.error('console', msg.text().slice(0, 250))
})
page.setDefaultTimeout(15000)
const button = (name) => page.getByRole('button', { name, exact: true })
const tap = (name) => button(name).first().click()
const wait = async (ms) => page.waitForTimeout(ms)
const shot = async (name, fullPage = false) => {
  await wait(350)
  await page.screenshot({ path: 'artifacts/' + name + '.png', fullPage })
}
const label = (name) => page.getByLabel(name, { exact: true })
const fill = (name, v) => label(name).first().fill(v)
const expect = async (s) => await page.getByText(s, { exact: false }).first().waitFor({ state: 'visible' })
const esc = () => page.keyboard.press('Escape')
const pass = 'a fictional story for 2026'
try {
  console.log(base, await context.browser()?.version())
  await page.locator('.feature').waitFor()
  await wait(1000)
  await shot('dashboard')
  await tap('Next insight')
  await tap('See details')
  await shot('insight')
  await esc()
  await tap('Ask Folio')
  await shot('chat')
  await page.getByText('Graph my spending over six months').click()
  await expect('Customize chart')
  await shot('reply')
  await tap('Close chat')
  await tap('Search')
  await page.getByPlaceholder('Find a merchant, category, amount or page…').fill('Spotify')
  await expect('Matching transactions')
  await esc()
  for (const screen of [
    'Transactions',
    'Categories',
    'Budgets',
    'Recurring',
    'Goals',
    'Accounts',
    'Insights',
    'Chart studio',
    'Reports',
    'Automations',
    'Settings',
  ]) {
    await tap(screen)
    await page
      .locator('h1')
      .first()
      .getByText(screen, { exact: true })
      .or(page.locator('h1').first().filter({ hasText: screen }))
      .first()
      .waitFor()
    await shot(screen)
  }
  console.log('all views rendered')
  await tap('Overview')
  await tap('Set up Folio')
  await shot('onboarding')
  await page.getByPlaceholder('First name').fill('Test')
  await page.getByText('Import a CSV').click()
  await tap('One more institution')
  await tap('Continue')
  await shot('presets')
  await tap('Continue')
  await fill('Passphrase', pass)
  await fill('Repeat passphrase', pass)
  await tap('Create workspace')
  await expect('Import transactions')
  const csv =
    'Date,Merchant,Amount,Transaction ID\n2026-08-01,Payroll,5000,dep1\n2026-08-04,Test Coffee,-25.73,c1\n2026-08-04,Test Coffee,-25.73,c2\n2026-08-05,Payment thank you,42,cc\n2026-08-14,Sample shop,-58.90,s1\n'
  const upload = () =>
    page
      .locator('.dropzone input')
      .setInputFiles({ name: 'Example.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await upload()
  await shot('import')
  await tap('Import 5 transactions')
  await expect('Sample shop')
  await shot('imported')
  await page.locator('button.tr').first().click()
  await page.getByPlaceholder('Add a note…').fill('Private test marker')
  await page.getByRole('combobox', { name: 'Category', exact: true }).selectOption({ label: 'Shopping' })
  await tap('Save changes')
  await wait(250)
  await tap('Import')
  await upload()
  await page.getByRole('combobox', { name: 'Destination', exact: true }).selectOption({ label: 'Example' })
  await expect('5 duplicates skipped')
  await esc()
  await tap('Settings')
  await tap('Add passkey')
  await fill('Confirm passphrase', pass)
  await tap('Create passkey')
  await expect('Enabled for this Chrome profile.')
  const getDownload = page.waitForEvent('download')
  await tap('Backup')
  const contents = JSON.parse(readFileSync(await (await getDownload).path(), 'utf8'))
  assert(!contents.passkey)
  assert(!JSON.stringify(contents).includes('Private test marker'))
  await tap('Lock')
  await expect('Unlock with passkey')
  await shot('unlock')
  await tap('Unlock with passkey')
  await expect('Overview')
  await tap('Transactions')
  await tap('All time')
  await expect('Sample shop')
  await page.locator('button.tr').first().click()
  assert.equal(await page.getByPlaceholder('Add a note…').inputValue(), 'Private test marker')
  await esc()
  await tap('Settings')
  await tap('Remove')
  await fill('Confirm passphrase', pass)
  await tap('Confirm removal')
  await expect('Add passkey')
  await tap('Lock')
  await wait(400)
  assert.equal(await button('Unlock with passkey').count(), 0)
  await fill('Passphrase', 'wrong test passphrase')
  await tap('Unlock Folio')
  await expect('Couldn’t unlock')
  await fill('Passphrase', pass)
  await tap('Unlock Folio')
  await expect('Overview')
  console.log('passkey add, encrypted backup, reload, passkey unlock, removal, wrong and right passphrase OK')
  assert.equal(issues.length, 0)
} catch (e) {
  console.error((await page.locator('body').innerText()).slice(-1500))
  await shot('failure')
  throw e
} finally {
  await context.close()
}
