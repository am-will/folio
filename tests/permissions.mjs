import { extension } from './extension.mjs'
import assert from 'node:assert/strict'
const { context, page } = await extension()
try {
  await page.locator('.feature').waitFor()
  const permissions = await page.evaluate(async () => chrome.permissions.getAll())
  assert.deepEqual(permissions.origins || [], [])
  assert.deepEqual(permissions.permissions || [], [])
  const manifest = await page.evaluate(() => chrome.runtime.getManifest())
  assert.equal(manifest.content_scripts, undefined)
  assert.equal(manifest.externally_connectable, undefined)
  assert(!manifest.content_security_policy.extension_pages.includes('unsafe-eval'))
  const tap = (name) => page.getByRole('button', { name, exact: true }).first().click({ timeout: 4000 })
  const network = []
  page.on('request', (request) => {
    if (request.url().startsWith('http')) network.push(request.url())
  })
  // A real browser would prompt the user here. Simulate their denial and
  // verify the exact request scope with the unmodified release manifest.
  await page.evaluate(() => {
    window.requests = []
    chrome.permissions.request = async ({ origins }) => {
      window.requests.push(...origins)
      return false
    }
  })
  await tap('Settings')
  await tap('AI models')
  await tap('List models')
  await page.getByText('Folio needs permission for that host').waitFor({ timeout: 3000 })
  assert.deepEqual(await page.evaluate(() => window.requests), ['http://127.0.0.1/*'])
  assert.deepEqual(network, [])
  console.log('No default grants, scoped host access, no connections after denial OK')
} finally {
  await context.close()
}
