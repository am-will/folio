import { extension } from './extension.mjs'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { localStorage, localServer } from '../server/local.ts'
import { iso } from '../shared/math.ts'

const key = () => randomBytes(32).toString('hex')
const bridgeKey = key()
const env = {
  PLAID_CLIENT_ID: 'example',
  PLAID_SECRET: 'fictional',
  PLAID_ENV: 'sandbox',
  FOLIO_PAIRING_KEY: key(),
}
const prompt = 'The local model replied.'
const calls = []
const dir = await mkdtemp(join(tmpdir(), 'folio-connector-'))
const db = localStorage(dir, randomBytes(32))
const urls = []
const bank = localServer(env, db, async (_, path, body) => {
  calls.push({ path, body })
  if (path === '/link/token/create')
    return {
      link_token: 'link-value',
      hosted_link_url: 'https://secure.plaid.com/hl/example',
      expiration: new Date(Date.now() + 3600000).toISOString(),
    }
  if (path === '/link/token/get')
    return {
      link_sessions: [
        {
          finished_at: iso(),
          events: [{ event_name: 'HANDOFF' }],
          results: {
            item_add_results: [
              {
                public_token: 'public-token-example',
                institution: { name: 'Demo bank', institution_id: 'testbank' },
              },
            ],
          },
        },
      ],
    }
  if (path === '/item/public_token/exchange')
    return { access_token: 'simulated-credential', item_id: 'private-item' }
  if (path === '/transactions/sync') {
    const tx = {
      transaction_id: 'first',
      name: 'Example purchase',
      amount: 12.34,
      iso_currency_code: 'USD',
      date: iso(),
      account_id: 'main',
    }
    return {
      accounts: [
        { account_id: 'main', mask: '4343', name: 'Family savings', balances: { iso_currency_code: 'USD' } },
      ],
      added: body.cursor ? [] : [tx],
      modified: body.cursor ? [{ ...tx, amount: 13.99 }] : [],
      removed: [],
      has_more: false,
      next_cursor: 'next',
      transactions_update_status: 'HISTORICAL_UPDATE_COMPLETE',
    }
  }
  if (path === '/item/remove') return {}
  throw Error('unexpected call')
})
let online = true
const inferred = []
const model = createServer(async (req, res) => {
  const chunks = []
  for await (const buf of req) chunks.push(buf)
  const data = JSON.parse(Buffer.concat(chunks).toString() || '{}')
  inferred.push({ url: req.url, data })
  const response = (out, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(out))
  }
  if (!online) return response({ error: 'Unavailable' }, 503)
  if (req.url === '/v1/models')
    return response({ data: [{ id: 'conversation' }, { id: 'planner' }, { id: 'categorizer' }] })
  if (req.url === '/v1/chat/completions') {
    const answer = (content) => response({ choices: [{ message: { content } }] })
    const q = JSON.stringify({ topic: 'summary', start: iso().slice(0, 7) + '-01', end: iso() })
    if (data.model === 'planner' && data.tools)
      return response({
        choices: [{ message: { tool_calls: [{ function: { name: 'inspect_ledger', arguments: q } }] } }],
      })
    if (data.model === 'planner') return answer(q)
    if (data.model === 'categorizer' && data.messages[0].content.includes('zero-based')) {
      assert.deepEqual(JSON.parse(data.messages[1].content), [
        { id: 0, merchant: 'example purchase', cadence: '' },
      ])
      return answer('{"subscriptions":[0]}')
    }
    if (data.model === 'categorizer') return answer('Subscriptions')
    return answer(prompt)
  }
  return response({}, 404)
})
const listen = async (server) => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return 'http://127.0.0.1:' + server.address().port
}
const bankUrl = await listen(bank),
  modelUrl = (await listen(model)) + '/v1'
const { context, page } = await extension({ loopbackTest: true })
const bridge = spawn(process.execPath, ['server/cli.ts', 'mcp'], {
  env: { ...process.env, FOLIO_AGENT_KEY: bridgeKey },
  stdio: ['pipe', 'pipe', 'pipe'],
})
const errors = []
page.on('request', (req) => {
  if (req.url().startsWith('http')) urls.push(req.url())
})
page.on('pageerror', (err) => errors.push(err.message))
page.setDefaultTimeout(15000)
const button = (name) => page.getByRole('button', { name, exact: true }).first()
const tap = (name) => button(name).click()
const see = async (text) =>
  page.getByText(text, { exact: false }).filter({ visible: true }).first().waitFor({ state: 'visible' })
const fill = (label, value) => page.getByLabel(label, { exact: true }).first().fill(value)
const field = (name) => page.getByRole('combobox', { name, exact: true }).first()
const esc = () => page.keyboard.press('Escape')
const brief = () => page.waitForTimeout(130)
async function tool(tool, args = {}) {
  const res = await fetch('http://127.0.0.1:47832/tool', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + bridgeKey },
    body: JSON.stringify({ tool, args }),
    signal: AbortSignal.timeout(4500),
  })
  return res.json()
}
async function ask() {
  await page.getByRole('textbox', { name: 'Ask about your money' }).fill('How much did I spend?')
  await tap('Send')
}
try {
  const [notice] = await once(bridge.stderr, 'data')
  assert.match(notice.toString(), /bridge listening/)
  bridge.stdin.write(JSON.stringify({ id: 1, jsonrpc: '2.0', method: 'tools/list', params: {} }) + '\n')
  const [line] = await once(bridge.stdout, 'data')
  assert(JSON.parse(line).result.tools.some((t) => t.name === 'configure'))
  await tap('Set up Folio')
  await tap('Continue')
  await tap('Continue')
  await fill('Passphrase', 'An example secret for test')
  await fill('Repeat passphrase', 'An example secret for test')
  await tap('Create workspace')
  await page.getByRole('dialog', { name: 'Connect with SimpleFIN' }).waitFor()
  await esc()
  await page.locator('summary').filter({ hasText: 'Advanced · Plaid' }).click()
  await tap('Connect with Plaid')
  await fill('Connector URL', bankUrl)
  await fill('Pairing key', env.FOLIO_PAIRING_KEY)
  await page.getByText('I trust this connector').click()
  await tap('Pair connector')
  await tap('Start secure connection')
  await see('Open Plaid sign-in')
  assert.equal(
    await page.locator('a.btn.primary').getAttribute('href'),
    'https://secure.plaid.com/hl/example',
  )
  await esc()
  await tap('Resume connection')
  await tap('Resume Plaid sign-in')
  await see('Open Plaid sign-in')
  await tap('I’ve finished · Check status')
  await see('Family savings')
  assert.equal(calls.filter((c) => c.path === '/transactions/sync').length, 1)
  const saved = await readFile(join(dir, 'connector.enc'))
  assert(!saved.includes('simulated-credential'))
  assert.equal((await db.read()).links[0].token, 'simulated-credential')
  await tap('Reconnect')
  await see('Open Plaid sign-in')
  await tap('I’ve finished · Check status')
  await page.locator('.backdrop').waitFor({ state: 'hidden' })
  await tap('Transactions')
  await see('Example purchase')
  await see('$13.99')
  assert.equal(await page.locator('button.tr').count(), 1)
  console.log(
    'Paired connector, link, resume, reconnect, encrypted token storage, sync and modified records OK',
  )
  await tap('Settings')
  await tap('AI models')
  await field('Provider').selectOption({ label: 'OpenAI' })
  assert(await button('List models').isDisabled())
  assert(await button('Save models').isDisabled())
  await field('Provider').selectOption({ label: 'OpenAI-compatible' })
  await page.getByLabel(/^Base URL/).fill(modelUrl)
  await fill('API key (if required)', 'simulated-model-key')
  await tap('List models')
  await see('3 models available.')
  await fill('Conversation', 'conversation')
  await fill('Analysis & query planning', 'planner')
  await fill('Categorization', 'categorizer')
  await fill('System instructions', 'Prefer short answers.')
  await tap('Test connection')
  await see('Your chat model responded')
  await tap('Save models')
  await tap('Categories')
  await page.getByRole('switch', { name: /Find subscriptions with my local model/ }).click()
  await see('Up to date')
  await tap('Transactions')
  await page.locator('button.tr').filter({ hasText: 'Subscriptions' }).first().waitFor()
  await page.locator('button.tr').first().click()
  await tap('Suggest category')
  await see('Suggested Subscriptions')
  await field('Category').selectOption('Shopping')
  await page.getByPlaceholder('Add a note…').fill('Private marker note')
  await tap('Save changes')
  await see('Shopping')
  await tap('Ask Folio')
  await ask()
  await see(prompt)
  await tap('Close chat')
  const planning = inferred.find((x) => x.data.tools)
  assert.equal(planning.data.model, 'planner')
  const chat = inferred.at(-1).data
  assert.equal(chat.model, 'conversation')
  assert.match(chat.messages[0].content, /Prefer short answers/)
  assert.match(chat.messages.at(-1).content, /13\.99/)
  for (const word of [
    'Private marker note',
    env.FOLIO_PAIRING_KEY,
    'simulated-credential',
    'simulated-model-key',
    'Family savings',
  ])
    assert(!JSON.stringify(inferred).includes(word))
  await tap('Settings')
  await tap('AI models')
  await field('Analysis mode').selectOption('basic')
  await tap('Save models')
  await tap('Ask Folio')
  await ask()
  await see(prompt)
  assert.equal(await page.getByText(prompt).count(), 1)
  assert.equal(inferred.at(-1).data.messages.length, 2)
  assert.equal(inferred.at(-2).data.tools, undefined)
  online = false
  await ask()
  await see('Offline analysis')
  await tap('Close chat')
  console.log(
    'Model discovery, consent, category, tool planning, plain mode, offline fallback, limited context OK',
  )
  await tap('Settings')
  await tap('Permissions')
  await page.getByText('Read financial data', { exact: true }).click()
  await brief()
  await fill('Session key', bridgeKey)
  await tap('Pair agent')
  await see('Agent paired')
  const settings = (await tool('configuration')).data
  assert.equal(settings.demo, false)
  const audit = (await tool('transactions')).data
  assert.equal(audit.count, 1)
  assert.equal(audit.rows[0].amount, -1399)
  assert(!JSON.stringify(audit).includes('Private marker'))
  assert(!JSON.stringify(settings).includes('simulated-model-key'))
  assert((await tool('configure', { revision: settings.revision, patch: { monthlySavings: 45000 } })).error)
  assert((await tool('sync')).error)
  await page.getByText('Edit local settings', { exact: true }).click()
  await brief()
  const revision = (await tool('configuration')).data.revision
  assert(
    (await tool('configure', { revision, patch: { agent: { read: true, configure: true, sync: true } } }))
      .error,
  )
  assert((await tool('tune', { revision, patch: { url: 'https://example.com' } })).error)
  assert((await tool('tune', { revision, patch: { chat: 'remote:cloud' } })).error)
  const tuned = await tool('tune', { revision, patch: { context: 4096, temperature: 0.15 } })
  assert.equal((await tool('configuration')).data.model.context, 4096)
  assert(
    (await tool('configure', { revision: tuned.data.revision, patch: { monthlySavings: 45000 } })).data.saved,
  )
  assert((await tool('configure', { revision, patch: { monthlySavings: 49000 } })).error)
  await esc()
  await tap('Overview')
  await page.waitForTimeout(4500)
  await tap('Settings')
  await tap('Permissions')
  await page.getByText('Request a sync', { exact: true }).click()
  await brief()
  assert.equal((await tool('sync')).data.synced, 1)
  assert.equal((await tool('transactions')).data.rows[0].category, 'Shopping')
  await tap('End session')
  await esc()
  assert.deepEqual(errors, [])
  assert(urls.length && urls.every((u) => u.startsWith('http://127.0.0.1:')))
  console.log(
    'MCP discovery, read and write gates, stale revision protection, manual sync, no outside requests OK',
  )
} catch (e) {
  const diagnostics = (await page.locator('body').innerText()).slice(-950)
  console.log(diagnostics)
  console.log(errors)
  await page.screenshot({ path: 'artifacts/integration-failure.png' })
  throw e
} finally {
  bridge.stdin.end()
  await context.close()
  for (const server of [bank, model]) {
    server.closeAllConnections()
    server.close()
  }
  await rm(dir, { recursive: true, force: true })
}
