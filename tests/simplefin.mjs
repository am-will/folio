import { extension } from './extension.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { passwordKey, unseal } from '../src/vault.ts'

const live = process.argv.includes('--demo')
const host = 'https://beta-bridge.simplefin.org'
let token = btoa(host + '/simplefin/claim/synthetic')
if (live) {
  const guide = await (await fetch(host + '/info/developers')).text()
  token = guide.match(/^aHR0\S+/m)?.[0]
  assert(
    token &&
      /^https:\/\/beta-bridge\.simplefin\.org\/simplefin\/claim\/DEMO-v2-[A-Z0-9]+$/i.test(atob(token)),
  )
}
const pass = 'example long backup recipe'
const { page, context } = await extension({ simpleTest: true })
const tap = (name) => page.getByRole('button', { name, exact: true }).first().click()
const see = (text) => page.getByText(text, { exact: false }).first().waitFor({ state: 'visible' })
const shot = async (name) => {
  await page.waitForTimeout(350)
  await page.screenshot({ path: 'artifacts/simple-' + name + '.png' })
}
const count = async () => page.locator('button.tr').count()
let claims = 0,
  fetches = 0,
  revoked = false
const today = Math.floor(Date.now() / 1000)
if (!live)
  await context.route('https://*.simplefin.org/**', async (route) => {
    const r = route.request(),
      url = new URL(r.url())
    assert.equal(url.origin, host)
    if (url.pathname === '/simplefin/claim/synthetic') {
      claims++
      assert.equal(r.method(), 'POST')
      assert(!r.headers().authorization)
      return route.fulfill({ body: 'https://example:simulated-secret@beta-bridge.simplefin.org/simplefin' })
    }
    assert.equal(r.method(), 'GET')
    assert.equal(url.pathname, '/simplefin/accounts')
    assert.equal(r.headers().authorization, 'Basic ' + btoa('example:simulated-secret'))
    assert.equal(url.searchParams.get('version'), '2')
    if (revoked) return route.fulfill({ status: 403 })
    const preview = url.searchParams.has('balances-only')
    if (!preview) {
      fetches++
      assert(+url.searchParams.get('end-date') - +url.searchParams.get('start-date') <= 45 * 86400)
      assert.equal(+url.searchParams.get('start-date') % 86400, 0)
    }
    const accounts = ['River Checking', 'Hidden account'].map((name, i) => ({
      name,
      id: 'private-acct-' + i,
      conn_id: 'private-bank',
      balance: '999999.87',
      currency: 'USD',
      transactions: preview
        ? []
        : [
            {
              id: 'purchase',
              posted: today - 300,
              description: i ? 'Unselected shop' : 'Test Bakery',
              amount: '-18.45',
            },
            { id: 'income', posted: today - 300, description: 'Test payroll', amount: '300.00' },
            { id: 'pending', posted: 0, description: 'Pending shop', amount: '-1.23', pending: true },
          ],
    }))
    return route.fulfill({
      json: { accounts, connections: [{ conn_id: 'private-bank', name: 'River Bank' }], errlist: [] },
    })
  })
page.setDefaultTimeout(live ? 45000 : 15000)
const demoIds = new Set()
if (live)
  page.on('response', async (res) => {
    const url = new URL(res.url())
    if (url.pathname !== '/simplefin/accounts' || url.searchParams.has('balances-only')) return
    console.log('Demo feed status', res.status())
    if (!res.ok()) return
    const a = (await res.json()).accounts[0]
    const rows = a.transactions.filter(
      (t) =>
        !t.pending &&
        t.posted >= Number(url.searchParams.get('start-date')) &&
        t.posted < Number(url.searchParams.get('end-date')),
    )
    const previous = demoIds.size
    for (const row of rows) demoIds.add(row.id)
    console.log('Public sample', rows.length, 'posted,', demoIds.size - previous, 'new IDs.')
  })
const errors = []
page.on('pageerror', (e) => errors.push(e.name))
try {
  await tap('Set up Folio')
  await tap('Continue')
  await tap('Continue')
  await page.getByLabel('Passphrase', { exact: true }).fill(pass)
  await page.getByLabel('Repeat passphrase', { exact: true }).fill(pass)
  await tap('Create workspace')
  await see('Open SimpleFIN')
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await shot('setup')
  const input = page.getByLabel('Setup Token', { exact: true })
  await input.fill('wrong')
  await tap('Choose accounts')
  await see('Paste the one-time')
  await input.fill(token)
  await tap('Choose accounts')
  await page.locator('.sf-option').first().waitFor({ timeout: 45000 })
  await shot('choices')
  const options = page.locator('.sf-option')
  assert((await options.count()) >= 2)
  await tap('Clear all')
  await options.first().click()
  await tap('Sync 1 account')
  await see('Spending by category')
  await tap('Transactions')
  await page.locator('button.tr').first().waitFor()
  const first = await count()
  if (!live) {
    assert.equal(first, 2)
    await see('Test Bakery')
  }
  await tap('Accounts')
  await see('1 selected account')
  await shot('accounts')
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await tap('Sync now')
  await page.locator('.toast').waitFor({ state: 'visible' })
  const message = await page.locator('.toast').innerText()
  console.log('Repeat sync result', message)
  assert.match(message, /No new transactions/)
  await tap('Transactions')
  assert.equal(await count(), first)
  await tap('Settings')
  const download = page.waitForEvent('download')
  await tap('Backup')
  const backup = JSON.parse(await readFile(await (await download).path(), 'utf8'))
  const key = await crypto.subtle.unwrapKey(
    'raw',
    Buffer.from(backup.recovery.wrapped, 'base64'),
    await passwordKey(pass, backup.salt),
    { name: 'AES-GCM', iv: Buffer.from(backup.recovery.nonce, 'base64') },
    'AES-GCM',
    false,
    ['decrypt'],
  )
  const data = await unseal(backup, key)
  assert.equal(data.simpleAccess, '')
  assert.equal(data.simplefin.connected, false)
  assert.equal(data.accounts.length, 1)
  assert(data.rows.length > 0)
  if (live) {
    assert(demoIds.size > 0)
    assert.equal(data.rows.length, demoIds.size)
    assert.equal(new Set(data.rows.map((r) => r.id)).size, data.rows.length)
  }
  const raw = JSON.stringify(data)
  for (const item of [
    token,
    'simulated-secret',
    '999999.87',
    'private-bank',
    'private-acct',
    'Hidden account',
    'Unselected shop',
    'Pending shop',
  ])
    assert(!raw.includes(item))
  await page.reload()
  await page.getByLabel('Passphrase', { exact: true }).fill(pass)
  await tap('Unlock Folio')
  await tap('Accounts')
  await see('Load older transactions')
  if (!live) {
    await tap('Load older transactions')
    await see('No new transactions')
    assert.equal(claims, 1)
    assert.equal(fetches, 3)
    revoked = true
    await tap('Sync now')
    await see('SimpleFIN access expired')
    await see('Reconnect SimpleFIN')
  } else {
    await tap('Manage accounts')
    await tap('Disconnect SimpleFIN')
    await tap('Disconnect locally')
    await see('Sync off')
  }
  await tap('Transactions')
  assert.equal(await count(), first)
  assert.deepEqual(errors, [])
  console.log(
    live ? 'Official SimpleFIN demo' : 'Synthetic feed',
    data.rows.length,
    'posted transactions. Discovery, account selection, repeated sync, encryption, backup redaction, unlock and disconnection verified.',
  )
} catch (e) {
  console.log('Visible status:', await page.locator('.toast,.callout').allTextContents())
  throw e
} finally {
  await context.close()
}
