import { extension } from './extension.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const pass = 'A long fictional recovery phrase'
const buttons = (page) => (name) => page.getByRole('button', { name, exact: true }).first().click()
const visible = (page, text) =>
  page.getByText(text, { exact: false }).first().waitFor({ state: 'visible', timeout: 6000 })
async function enroll(prf) {
  const { context, page, session, base, authenticatorId } = await extension({ prf })
  const tap = buttons(page)
  const requests = []
  page.on('request', (req) => {
    if (req.url().startsWith('http')) requests.push(req.url())
  })
  page.setDefaultTimeout(15000)
  try {
    await tap('Set up Folio')
    await page.getByPlaceholder('First name').fill('Private marker name')
    await page.getByText('I’ll add accounts later').click()
    await tap('Continue')
    await tap('Continue')
    await page.getByLabel('Passphrase', { exact: true }).fill(pass)
    await page.getByLabel('Repeat passphrase', { exact: true }).fill(pass)
    await page.getByText('Set up a passkey', { exact: true }).click()
    await tap('Create workspace')
    await visible(page, prf ? 'passkey verified' : 'did not provide an encryption key')
    await tap('Settings')
    await visible(page, prf ? 'Enabled for this Chrome profile.' : 'Add passkey')
    const data = await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const r = indexedDB.open('folio-local')
        r.onsuccess = () => resolve(r.result)
        r.onerror = () => reject(r.error)
      })
      try {
        return await new Promise((resolve) => {
          const get = db.transaction('encrypted').objectStore('encrypted').get('personal')
          get.onsuccess = () => resolve(get.result)
        })
      } finally {
        db.close()
      }
    })
    assert.equal(!!data.passkey, prf)
    assert(!JSON.stringify(data).includes('Private marker'))
    assert(!JSON.stringify(data).includes(pass))
    const dow = page.waitForEvent('download')
    await tap('Backup')
    const backup = await readFile(await (await dow).path())
    assert(!JSON.parse(String(backup)).passkey)
    await page.reload()
    await visible(page, 'Welcome back')
    if (prf) {
      await tap('Unlock with passkey')
      await visible(page, 'Private marker name')
      await session.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId })
      const other = await context.newPage()
      await other.goto(base + '/index.html')
      await other.getByLabel('Passphrase', { exact: true }).fill(pass)
      await buttons(other)('Use passphrase')
      await visible(other, 'Private marker name')
      await visible(page, 'Welcome back')
      console.log(
        'PRF enrollment, encryption, passkey unlock, lost authenticator recovery and cross-tab lock OK',
      )
      await other.close()
    } else {
      assert.equal(await page.getByText('Unlock with passkey').count(), 0)
      await page.getByLabel('Passphrase', { exact: true }).fill(pass)
      await tap('Unlock Folio')
      await visible(page, 'Private marker name')
      console.log('Unsupported PRF leaves a passphrase-only workspace OK')
    }
    assert.deepEqual(requests, [])
    return backup
  } catch (e) {
    console.log((await page.locator('body').innerText()).slice(-800))
    throw e
  } finally {
    await context.close()
  }
}
const backup = await enroll(true)
await enroll(false)
const { context, page } = await extension()
const tap = buttons(page)
page.setDefaultTimeout(15000)
try {
  await tap('Set up Folio')
  const restore = async (buffer) => {
    await page
      .locator('input[type="file"]')
      .setInputFiles({ name: 'Folio.folio', mimeType: 'application/octet-stream', buffer })
    await visible(page, 'Restore backup')
    await page.getByLabel('Passphrase', { exact: true }).fill(pass)
    await tap('Restore')
  }
  const corrupt = JSON.parse(String(backup))
  corrupt.data = (corrupt.data[0] === 'a' ? 'b' : 'a') + corrupt.data.slice(1)
  await restore(Buffer.from(JSON.stringify(corrupt)))
  await visible(page, 'damaged workspace')
  await tap('Cancel restore')
  await restore(backup)
  await visible(page, 'Private marker name')
  await tap('Settings')
  assert.equal(await page.getByLabel('Sync frequency').inputValue(), '0')
  assert.equal(await page.getByLabel('Auto-lock').inputValue(), '15')
  await visible(page, 'Add passkey')
  await page.clock.install()
  await page.getByLabel('Auto-lock').selectOption('5')
  await page.waitForTimeout(300)
  await page.clock.fastForward(5 * 60 * 1000 + 1000)
  await visible(page, 'Welcome back')
  console.log('Damaged backup rejected, valid restore resets authorizations, timer locks workspace OK')
} finally {
  await context.close()
}

async function generatedKey(prf) {
  const { page, context } = await extension({ prf })
  const tap = buttons(page)
  page.setDefaultTimeout(10000)
  try {
    await tap('Set up Folio')
    await page.getByText('I’ll add accounts later').click()
    await tap('Continue')
    await tap('Continue')
    await page.getByText('Set up a passkey', { exact: true }).click()
    await tap('Generate a recovery key instead')
    const secret = await page.getByLabel('Recovery key', { exact: true }).inputValue()
    assert(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){7}$/.test(secret))
    assert(await page.getByRole('button', { name: 'Create workspace' }).isDisabled())
    await page.getByText('I saved my recovery key').click()
    await tap('Create workspace')
    if (!prf) {
      await visible(page, 'No workspace was saved')
      await tap('Use my own passphrase')
      await page.reload()
      await visible(page, 'Set up Folio')
      console.log('No partial workspace on failed passkey-first enrollment OK')
      return
    }
    await visible(page, 'passkey verified')
    await page.reload()
    await tap('Unlock with passkey')
    await visible(page, 'Overview')
    await tap('Settings')
    await tap('Lock')
    await page.getByLabel('Passphrase', { exact: true }).fill(secret)
    await tap('Use passphrase')
    await visible(page, 'Overview')
    assert(!(await page.locator('body').innerText()).includes(secret))
    console.log('Passkey-first setup and separate generated recovery key OK')
  } finally {
    await context.close()
  }
}
await generatedKey(true)
await generatedKey(false)
