import { extension } from './extension.mjs'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import { tmpdir } from 'node:os'
import { join, dirname, resolve, sep } from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

const root = await mkdtemp(join(tmpdir(), 'folio-release-'))
async function extract(name) {
  const entries = unzipSync(await readFile(name + '.zip'))
  const dir = join(root, name)
  for (const [k, v] of Object.entries(entries)) {
    const f = resolve(dir, k)
    assert(f.startsWith(dir + sep))
    await mkdir(dirname(f), { recursive: true })
    await writeFile(f, v)
  }
  return dir
}
try {
  const release = await extract('Folio')
  const { page, context, base } = await extension({ root: release })
  try {
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.locator('.feature').waitFor()
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const responses = []
    page.on('requestfailed', (r) => responses.push(r.url()))
    for (const file of ['start.html', 'connector.html', 'privacy.html']) {
      await page.goto(base + '/' + file)
      await page.locator('h1').waitFor()
      assert.equal(await page.evaluate(() => document.querySelector('nav img').naturalWidth > 0), true)
      assert.equal((await page.locator('section').count()) >= 3, true)
      assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
      if (file === 'start.html') await page.screenshot({ path: 'artifacts/guide.png' })
    }
    assert.deepEqual(errors, [])
    assert.deepEqual(responses, [])
    console.log('Unzipped Chrome install and local guides OK')
  } finally {
    await context.close()
  }
  const kit = await extract('Folio-Connector')
  const run = (...args) => spawnSync(process.execPath, args, { cwd: kit, encoding: 'utf8', timeout: 5000 })
  assert.equal(run('init.mjs', 'local').status, 0)
  assert.equal(run('init.mjs', 'local').status, 1)
  assert.equal(run('init.mjs', 'worker').status, 0)
  const file = await readFile(join(kit, 'folio-local.env'), 'utf8')
  const keys = file
    .split('\n')
    .filter((line) => line.startsWith('FOLIO_'))
    .map((line) => line.split('=')[1])
  assert(keys[0] !== keys[1] && keys.every((k) => k.length === 64))
  assert.equal(run('--check', 'out/connector.mjs').status, 0)
  const worker = await import(pathToFileURL(join(kit, 'out/worker.js')).href)
  let data
  const ctx = {
    storage: {
      get: async () => data,
      put: async (_, v) => {
        data = structuredClone(v)
      },
    },
  }
  const env = {
    PLAID_CLIENT_ID: 'example',
    PLAID_SECRET: 'synthetic',
    FOLIO_PAIRING_KEY: keys[0],
    PLAID_ENV: 'sandbox',
  }
  const owner = new worker.Owner(ctx, env)
  env.OWNER = { idFromName: (n) => n, get: () => owner }
  const status = (token) =>
    worker.default.fetch(
      new Request('https://example.test/folio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ action: 'status' }),
      }),
      env,
    )
  assert.equal((await status('bad')).status, 403)
  const authorized = await status(keys[0])
  assert.equal(authorized.status, 200)
  assert.equal((await authorized.json()).connector, data.user)
  assert(!JSON.stringify(data).includes('synthetic'))
  console.log(
    'Unzipped connector initialization, Worker authorization and simulated Durable Object storage OK',
  )
  const agent = await extract('Folio-Agent')
  assert.equal(spawnSync(process.execPath, ['--check', 'agent.mjs'], { cwd: agent }).status, 0)
  const src = await extract('Folio-Source')
  for (const p of [
    'README.md',
    'package-lock.json',
    'public/manifest.json',
    'docs/overview.png',
    'server/plaid.ts',
    'src/passkey.ts',
    'tests/all.mjs',
  ]) {
    assert.deepEqual(await readFile(join(src, p)), await readFile(p))
  }
  console.log('Agent bundle syntax and source archive spot checks OK')
} finally {
  await rm(root, { recursive: true, force: true })
}
