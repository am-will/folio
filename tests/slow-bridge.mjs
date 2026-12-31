// Run against a disposable extension with a delayed synthetic Bridge, never a personal account.
import assert from 'node:assert/strict'
import { extension } from './extension.mjs'
const baseline = process.argv.includes('--baseline')
const { page, context } = await extension({
  simpleTest: true,
  root: baseline ? 'artifacts/previous-1.1.0' : 'dist',
})
const tap = (name) => page.getByRole('button', { name, exact: true }).first().click()
let claims = 0,
  reads = 0,
  start = 0
const pass = 'Synthetic finance lab passphrase 2026'
page.setDefaultTimeout(65000)
try {
  await context.route('https://*.simplefin.org/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/simplefin/claim/synthetic') {
      claims++
      return route.fulfill({ body: 'https://example:simulated-secret@beta-bridge.simplefin.org/simplefin' })
    }
    assert.equal(url.pathname, '/simplefin/accounts')
    assert.equal(url.searchParams.get('balances-only'), '1')
    if (++reads === 1) return route.abort('failed')
    start = Date.now()
    await new Promise((resolve) => setTimeout(resolve, 46000))
    if (page.isClosed()) return
    await route.fulfill({
      json: {
        accounts: [
          { name: 'Example checking', id: 'demo', conn_id: 'demo-bank', currency: 'USD', transactions: [] },
        ],
        connections: [{ conn_id: 'demo-bank', name: 'Example Bank' }],
        errlist: [],
      },
    })
  })
  await tap('Set up Folio')
  await tap('Continue')
  await tap('Continue')
  await page.getByLabel('Passphrase', { exact: true }).fill(pass)
  await page.getByLabel('Repeat passphrase', { exact: true }).fill(pass)
  await tap('Create workspace')
  await page
    .getByLabel('Setup Token', { exact: true })
    .fill(btoa('https://beta-bridge.simplefin.org/simplefin/claim/synthetic'))
  await tap('Choose accounts')
  await page.getByRole('button', { name: 'Refresh account list' }).waitFor()
  // Reopen the encrypted workspace after the failed preview, as after a release update.
  await page.reload()
  await page.getByLabel('Passphrase', { exact: true }).fill(pass)
  await tap('Unlock Folio')
  await tap('Accounts')
  await tap('Choose accounts')
  await tap('Refresh account list')
  await page.getByText('Checking accounts…').first().waitFor()
  if (baseline) {
    await page.getByText('Couldn’t reach SimpleFIN', { exact: false }).first().waitFor()
    await page.getByRole('button', { name: 'Refresh account list' }).waitFor()
    assert(Date.now() - start >= 39000 && Date.now() - start < 46000)
  } else {
    await page
      .getByRole('status')
      .filter({ hasText: /Still waiting/ })
      .first()
      .waitFor()
    await page.locator('.sf-option').first().waitFor()
    assert(Date.now() - start >= 45000)
    await page.getByText('Example checking').first().waitFor()
  }
  assert.equal(claims, 1)
  assert.equal(reads, 2)
  console.log(
    baseline ? 'Baseline reproduced the network error' : 'Account picker opened',
    (Date.now() - start) / 1000,
    's after refresh, one claim, one read per attempt.',
  )
} finally {
  await context.close()
}
