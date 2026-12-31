import { chromium } from 'playwright'
import { resolve } from 'node:path'
import { mkdirSync, cpSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
export async function extension({
  prf = true,
  loopbackTest = false,
  simpleTest = false,
  root = 'dist',
} = {}) {
  let folder = resolve(root)
  // Headless Chromium has no user to accept a native permission dialog. Only
  // the disposable test build pre-grants only the hosts under test.
  if (loopbackTest || simpleTest) {
    const local = mkdtempSync(resolve(tmpdir(), 'folio-integration-'))
    cpSync(folder, local, { recursive: true })
    folder = local
    const manifest = JSON.parse(readFileSync(resolve(local, 'manifest.json'), 'utf8'))
    manifest.host_permissions = simpleTest
      ? ['https://beta-bridge.simplefin.org/*', 'https://bridge.simplefin.org/*']
      : ['http://127.0.0.1/*']
    writeFileSync(resolve(local, 'manifest.json'), JSON.stringify(manifest))
  }
  mkdirSync('artifacts', { recursive: true })
  const context = await chromium.launchPersistentContext('', {
    headless: true,
    channel: 'chromium',
    viewport: { width: 1440, height: 950 },
    args: ['--disable-extensions-except=' + folder, '--load-extension=' + folder],
  })
  try {
    if (loopbackTest || simpleTest)
      context.on('close', () => rmSync(folder, { recursive: true, force: true }))
    const sw = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker', { timeout: 6000 }))
    const url = new URL(sw.url())
    const base = url.protocol + '//' + url.hostname
    const page = context.pages().find((p) => p.url().startsWith(base)) || (await context.newPage())
    await page.goto(base + '/index.html')
    await page.bringToFront()
    const session = await context.newCDPSession(page)
    await session.send('WebAuthn.enable')
    const { authenticatorId } = await session.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        ctap2Version: 'ctap2_1',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
        hasPrf: prf,
      },
    })
    return { context, sw, base, page, session, authenticatorId }
  } catch (e) {
    await context.close()
    throw e
  }
}
