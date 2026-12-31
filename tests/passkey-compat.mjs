import { extension } from './extension.mjs'
import assert from 'node:assert/strict'
const baseline = process.argv.includes('--baseline')
const { page, context } = await extension({ root: baseline ? 'artifacts/previous-1.2.0' : 'dist' })
const tap = (name) => page.getByRole('button', { name, exact: true }).first().click()
const see = (text) => page.getByText(text, { exact: false }).first().waitFor()
const fill = (name, v) => page.getByLabel(name, { exact: true }).first().fill(v)
const pass = 'Synthetic passkey compatibility example'
page.setDefaultTimeout(9000)
// Reformat a genuine test authenticator result only in this throwaway profile.
// The same credential must also unlock after reload with native WebAuthn output.
async function emulateProvider(shape) {
  await page.evaluate((mode) => {
    const original = PublicKeyCredential.prototype.getClientExtensionResults
    PublicKeyCredential.prototype.getClientExtensionResults = function () {
      const obj = original.call(this)
      const first = obj.prf?.results?.first
      if (!first) return obj
      const list = Array.from(new Uint8Array(first))
      if (mode === 'invalid') list[4] = 300
      if (mode === 'missing') return {}
      return { ...obj, prf: { results: { first: list } } }
    }
  }, shape)
}
try {
  await tap('Set up Folio')
  await page.getByText('I’ll add accounts later').click()
  await tap('Continue')
  await tap('Continue')
  await fill('Passphrase', pass)
  await fill('Repeat passphrase', pass)
  await tap('Create workspace')
  await tap('Settings')
  await tap('Add passkey')
  if (!baseline) await page.getByLabel('Preferred passkey method').selectOption('security-key')
  await emulateProvider('array')
  await fill('Confirm passphrase', pass)
  await tap('Create passkey')
  if (baseline) {
    await see('This provider does not support encrypted unlock')
    console.log('1.2.0 reproduced the reported PRF message with valid bytes in a plain array.')
  } else {
    await see('Enabled for this Chrome profile.')
    await tap('Lock')
    await tap('Unlock with passkey')
    await see('Overview')
    await page.reload()
    await emulateProvider('array')
    await tap('Unlock with passkey')
    await see('Overview')
    await tap('Settings')
    await tap('Remove')
    await fill('Confirm passphrase', pass)
    await tap('Confirm removal')
    await see('Add passkey')
    await tap('Add passkey')
    await fill('Confirm passphrase', pass)
    await tap('Use saved passkey')
    await see('Enabled for this Chrome profile.')
    await page.reload()
    await tap('Unlock with passkey')
    await see('Overview')
    await tap('Settings')
    await tap('Remove')
    await fill('Confirm passphrase', pass)
    await tap('Confirm removal')
    await see('Add passkey')
    console.log('Reusing an existing discoverable passkey, reload and unlock OK.')
    for (const mode of ['missing', 'invalid']) {
      await page.reload()
      await fill('Passphrase', pass)
      await tap('Unlock Folio')
      await tap('Settings')
      await tap('Add passkey')
      await emulateProvider(mode)
      await fill('Confirm passphrase', pass)
      await tap('Create passkey')
      await page
        .getByRole('alert')
        .filter({ hasText: /encryption key/ })
        .waitFor()
      await page.reload()
      await see('Welcome back')
      assert.equal(await page.getByRole('button', { name: 'Unlock with passkey' }).count(), 0)
    }
    await fill('Passphrase', pass)
    await tap('Unlock Folio')
    await see('Overview')
    console.log(
      'Array format, standard WebAuthn unlock, unsupported and malformed responses, and passphrase recovery OK.',
    )
  }
} finally {
  await context.close()
}
