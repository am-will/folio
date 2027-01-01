import assert from 'node:assert/strict'
import { extension } from './extension.mjs'
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
const { page, context } = await extension()
const errors = [],
  requests = []
page.setDefaultTimeout(15000)
page.on('pageerror', (e) => errors.push(e.message))
page.on('request', (req) => {
  if (req.url().startsWith('http')) requests.push(req.url())
})
const button = (name) => page.getByRole('button', { name, exact: true }).first()
const tap = (name) => button(name).click()
const see = (t) =>
  page.getByText(t, { exact: false }).filter({ visible: true }).first().waitFor({ state: 'visible' })
const fill = (name, v) => page.getByLabel(name, { exact: true }).first().fill(v)
const field = (name) => page.getByRole('combobox', { name, exact: true }).first()
const shot = async (name) => {
  await page.waitForTimeout(650)
  await page.screenshot({ path: 'artifacts/' + name + '.png' })
}
const back = () => page.keyboard.press('Escape')
const download = async (name) => {
  const promise = page.waitForEvent('download')
  await tap(name)
  const file = await promise
  assert(!(await file.failure()))
  return await readFile(await file.path())
}
try {
  await page.locator('.feature').waitFor()
  await page.waitForTimeout(600)
  await shot('desktop')
  await field('Trend period').selectOption('6')
  await field('Trend metric').selectOption('net')
  await tap('Bars')
  assert.equal(await page.locator('.trend .rise').count(), 6)
  await page.locator('.trend svg[role=group]').focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').waitFor()
  await back()
  await tap('Chart studio')
  await tap('Create chart')
  await fill('Chart name', 'Quarterly view')
  await field('Period').selectOption('3')
  await tap('line')
  const csv = String(await download('Export data'))
  assert.equal(csv.split('\r\n').length, 4)
  for (const type of ['bar', 'line', 'donut']) {
    if (type === 'donut') await field('Group by').selectOption('category')
    await tap(type)
    const png = await download('Save PNG')
    const { width, height } = await sharp(png).metadata()
    assert.equal(width, 2080)
    assert.equal(height, 1280)
    await sharp(png)
      .resize(820)
      .toFile('artifacts/png-' + type + '.png')
  }
  await tap('Pin to Overview')
  await tap('Overview')
  await see('Quarterly view')
  await tap('Edit chart')
  await tap('Remove chart')
  await page.locator('.backdrop').waitFor({ state: 'hidden' })
  assert.equal(await page.getByText('Quarterly view').count(), 0)
  await tap('Transactions')
  await page.getByLabel('Search transactions').fill('Starbucks')
  assert(await field('Filter by category').isVisible())
  await tap('Filters')
  assert(!(await field('Filter by category').isVisible()))
  await tap('Filters')
  await field('Filter by category').selectOption('Dining')
  const records = String(await download('Export'))
  assert.match(records, /Starbucks/)
  assert(!records.includes('Cedar Heights'))
  await tap('Reset')
  await see('Cedar Heights')
  console.log('Trend controls, keyboard drilldown, saved charts, PNG/CSV and filtered transaction exports OK')
  await tap('Budgets')
  await tap('Edit budget')
  await field('Budget method').selectOption('Savings first')
  await fill('Monthly savings target', '1234.56')
  await tap('Save budget')
  await see('Savings first budget')
  await tap('Recurring')
  await tap('Ignore Netflix')
  await tap('Ignored')
  await tap('Restore Netflix')
  await tap('Active')
  await see('Netflix')
  await tap('Goals')
  await see('$1,234.56 per month')
  await tap('Edit goal')
  await fill('Goal name', 'Travel fund')
  await page.getByLabel(/^Monthly contribution/).fill('1750')
  await tap('Save goal')
  await see('$1,750.00 per month')
  await see('Travel fund')
  await tap('Reports')
  await tap('New')
  await field('Analysis').selectOption('recurring')
  await fill('Report name', 'Music and household')
  await tap('Create report')
  await page.getByText('Music and household').first().click()
  const report = String(await download('Export report'))
  assert.match(report, /Netflix/)
  await tap('Automations')
  await tap('Add schedule')
  await field('Repeat').selectOption('monthly')
  await fill('Report name', 'My monthly summary')
  await tap('Save schedule')
  await see('My monthly summary')
  await tap('Reports')
  await see('My monthly summary')
  console.log('Budget, ignore/restore, savings simulator, reports, schedule catch-up OK')
  await tap('Settings')
  await tap('dark')
  await tap('Overview')
  await shot('dark')
  await tap('Switch workspace')
  await tap('Light appearance')
  for (const [width, height] of [
    [1660, 1000],
    [1280, 800],
    [1050, 730],
    [820, 980],
    [640, 890],
    [393, 860],
    [320, 700],
  ]) {
    await page.setViewportSize({ width, height })
    await shot('view-' + width)
    const overflow = await page.evaluate(() =>
      [...document.querySelectorAll('main,.summary-grid,.content,.trend,.feature,.toolbar,.summary')]
        .filter((n) => n.scrollWidth > n.clientWidth + 3)
        .map((n) => [n.className, n.scrollWidth, n.clientWidth]),
    )
    assert.deepEqual(overflow, [], 'Layout overflow at ' + width + 'px')
  }
  assert.deepEqual(requests, [])
  assert.deepEqual(errors, [])
  console.log('Dark mode and responsive widths checked, no network requests')
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-750))
  console.log(errors)
  await shot('workflows-failure')
  throw e
} finally {
  await context.close()
}
