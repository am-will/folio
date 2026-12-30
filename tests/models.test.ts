import test from 'node:test'
import assert from 'node:assert/strict'
import { baseModel } from '../shared/types.ts'
import { demo } from '../shared/demo.ts'
import { chartData, totals } from '../shared/finance.ts'
import { analyse } from '../shared/query.ts'
import { validateModel, endpoint } from '../src/network.ts'
import { models, probe, respond, suggest } from '../src/ai.ts'
import { readWorkspace } from '../src/workspace.ts'

Object.defineProperty(globalThis, 'location', { value: { protocol: 'http:' } })
const config = { ...baseModel(), chat: 'dialog', reasoning: 'planner', categorization: 'sorter' }
const ledger = demo('2026-08-31')
test('endpoints require explicit consent off loopback, HTTPS on public addresses and no embedded credentials', () => {
  assert.equal(endpoint('http://127.0.0.1:1234/v1/', false), 'http://127.0.0.1:1234/v1')
  assert.throws(() => endpoint('http://192.168.1.25:8080/v1', false))
  assert.equal(endpoint('http://192.168.1.25:8080/v1', true), 'http://192.168.1.25:8080/v1')
  assert.throws(() => endpoint('http://192.168.1.25:8080', true, false))
  for (const url of [
    'data:,ok',
    'http://example.test',
    'http://10.0.0.1.example.test',
    'https://me:pass@example.test',
    'https://example.test?token=test',
  ])
    assert.throws(() => endpoint(url, true))
  assert.throws(() => validateModel({ ...config, provider: 'openai', url: 'https://api.openai.com/v1' }))
  assert.throws(() =>
    validateModel({ ...config, provider: 'openai', url: 'https://api.example.test/v1', consent: true }),
  )
  assert.throws(() => validateModel({ ...config, reasoning: 'reason:cloud' }))
})
test('Ollama native requests use configured roles, context and temperature and hide cloud models', async (t) => {
  const sent: any[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert(url.startsWith('http://127.0.0.1:11434/'))
    assert.equal(init.redirect, 'error')
    assert.equal(init.credentials, 'omit')
    if (url.endsWith('/api/tags'))
      return Response.json({
        models: [{ name: 'local' }, { name: 'alias', remote_host: 'example.test' }, { name: 'demo:cloud' }],
      })
    assert(url.endsWith('/api/chat'))
    const body = JSON.parse(String(init.body))
    sent.push(body)
    const query = { topic: 'summary', start: '2026-08-01', end: '2026-08-31', category: 'Dining' }
    const message =
      body.model === 'planner'
        ? { tool_calls: [{ function: { name: 'inspect_ledger', arguments: query } }] }
        : { content: body.model === 'sorter' ? 'Dining' : 'Local response' }
    return Response.json({ message })
  })
  assert.deepEqual(await models(config, ''), ['local'])
  assert.equal(await suggest(config, '', 'Pizzeria', ['Dining', 'Travel']), 'Dining')
  const result = await respond(config, '', ledger, '2026-08', 'Summarize Dining', [])
  assert.deepEqual(
    sent.map((m) => m.model),
    ['sorter', 'planner', 'dialog'],
  )
  assert.equal(sent[1].tools[0].function.name, 'inspect_ledger')
  assert.equal(sent[2].options.num_ctx, config.context)
  assert.equal(sent[2].options.temperature, config.temperature)
  assert(result.calculation?.includes('Dining'))
  assert.equal(result.text, 'Local response')
})
test('unsupported tools fall back on the chosen host, failed models return on-device analysis', async (t) => {
  let available = true
  const sent: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    sent.push(url)
    if (!available) throw Error('offline')
    const body = JSON.parse(String(init.body))
    if (body.tools) return Response.json({ error: 'unsupported' }, { status: 400 })
    return Response.json({ choices: [{ message: { content: 'Basic reply' } }] })
  })
  const local = { ...config, provider: 'compatible' as const, url: 'http://localhost:8080/v1' }
  const msg = await respond(local, '', ledger, '2026-08', 'What changed since last month?', [])
  assert.equal(msg.text, 'Basic reply')
  assert(msg.calculation?.includes('prior period'))
  available = false
  const offline = await respond(local, '', ledger, '2026-08', 'What changed since last month?', [])
  assert.equal(offline.source, 'Offline analysis')
  assert(offline.ids?.length)
  assert.equal(sent.length, 3)
  assert(sent.every((u) => u === 'http://localhost:8080/v1/chat/completions'))
})
test('remote OpenAI request must be authorized and does not request server-side storage', async (t) => {
  const m = { ...config, provider: 'openai' as const, url: 'https://api.openai.com/v1' }
  const calls = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://api.openai.com/v1/chat/completions')
    assert.equal(JSON.parse(String(init.body)).store, false)
    assert.equal((init.headers as Record<string, string>).Authorization, 'Bearer synthetic')
    return Response.json({ choices: [{ message: { content: 'OK' } }] })
  })
  await assert.rejects(probe(m, 'synthetic'))
  assert.equal(calls.mock.callCount(), 0)
  await probe({ ...m, consent: true }, 'synthetic')
  assert.equal(calls.mock.callCount(), 1)
})
test('a chat chart matches the evidence and preserves merchant and partial dates', () => {
  const a = analyse(
    {
      start: '2026-07-15',
      end: '2026-08-15',
      merchant: 'Uber',
      topic: 'trend',
      metric: 'spending',
      chart: 'line',
    },
    ledger,
  )
  const d = chartData(ledger.rows, '2026-09', a.chart!)
  assert(d.length === 2)
  const rows = ledger.rows.filter((r) => a.ids?.includes(r.id))
  assert(rows.length > 0)
  assert.equal(
    d.reduce((v, p) => v + p.value, 0),
    totals(rows).spending,
  )
  assert(
    d.every((p) =>
      p.list.every((r) => r.name.includes('Uber') && r.date >= '2026-07-15' && r.date <= '2026-08-15'),
    ),
  )
})
test('workspace validation rejects incomplete or inconsistent decoded backups', () => {
  assert.throws(() => readWorkspace({ preferences: {} }))
  const personal = {
    ...ledger,
    accounts: ledger.accounts.map((a) => ({ ...a, source: 'CSV' })),
    links: [],
    connector: '',
    today: '2026-08-31',
    cursors: {},
    model: baseModel(),
    modelKey: '',
    pair: '',
    hasKey: false,
    demo: false,
    rev: 2,
    plaid: { used: 0, configured: false, pending: false, country: 'US', env: 'sandbox' },
  }
  assert.equal(readWorkspace(personal).rows.length, ledger.rows.length)
  assert.throws(() => readWorkspace({ ...personal, accounts: [] }))
  assert.throws(() => readWorkspace({ ...personal, rows: [...personal.rows, personal.rows[0]] }))
})
