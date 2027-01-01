import test from 'node:test'
import assert from 'node:assert/strict'
import { defaults, baseModel, emptyFeed } from '../shared/types.ts'
import { readWorkspace } from '../src/workspace.ts'
import {
  claimAddress,
  claimToken,
  accessInfo,
  normalize,
  readBridge,
  monthToCheck,
  bridgePermissions,
} from '../src/simplefin.ts'
const host = 'https://beta-bridge.simplefin.org'
const setup = host + '/simplefin/claim/one-time-key'
const credential = 'https://user:pass@beta-bridge.simplefin.org/simplefin'
const tx = {
  posted: Math.floor(Date.now() / 1000) - 600,
  id: 'same',
  amount: '-0.29',
  description: 'Bought groceries',
  payee: 'Whole Foods',
}
const sample = {
  errlist: [],
  connections: [{ conn_id: 'bank1', name: 'Example' }],
  accounts: [
    { id: 'a', name: 'Checking', conn_id: 'bank1', currency: 'USD', balance: '89998.79', transactions: [tx] },
  ],
}
const fresh = () =>
  readWorkspace({
    preferences: defaults(),
    rows: [],
    accounts: [],
    reports: [],
    model: baseModel(),
    today: '2026-10-01',
    modelKey: '',
    hasKey: false,
    demo: false,
    links: [],
    pair: '',
    cursors: {},
    connector: '',
    rev: 3,
    plaid: { configured: false, env: 'sandbox', used: 0, country: 'US', pending: false },
  })
test('only accepts official SimpleFIN setup and credential URLs', () => {
  assert.equal(claimAddress(btoa(setup)).href, setup)
  assert.equal(accessInfo(credential).auth, 'Basic ' + btoa('user:pass'))
  for (const url of [
    setup.replace('https:', 'http:'),
    setup.replace('.org', '.org.bad.test'),
    setup + '?forward=abc',
    setup + '#',
    setup.replace('.org', '.org:8000'),
    setup.replace('beta-bridge', 'x@beta-bridge'),
    setup + '/../../test',
    credential,
    'http://127.0.0.1:8000/v1',
    'javascript:alert(1)',
  ]) {
    assert.throws(() => claimAddress(btoa(url)))
  }
  for (const url of [
    credential.replace('.org', '.org.bad.test'),
    credential.replace('.org', '.org:3000'),
    credential + '/password',
    credential.replace('https:', 'http:'),
    setup,
  ])
    assert.throws(() => accessInfo(url))
})
test('no claim without permission, no redirects to untrusted access hosts, 403 guidance', async (t) => {
  Object.defineProperty(globalThis, 'location', {
    value: { protocol: 'chrome-extension:' },
    configurable: true,
  })
  let allowed = false,
    requests = 0
  Object.defineProperty(globalThis, 'chrome', {
    configurable: true,
    value: {
      permissions: {
        request: async ({ origins }: { origins: string[] }) => {
          assert.deepEqual(origins, bridgePermissions)
          return allowed
        },
        contains: async () => allowed,
      },
    },
  })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'chrome')
    Reflect.deleteProperty(globalThis, 'location')
  })
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    requests++
    assert.equal(url, setup)
    assert.equal(options.credentials, 'omit')
    assert.equal(options.referrerPolicy, 'no-referrer')
    return requests === 1
      ? new Response('', { status: 403 })
      : new Response('https://private:pass@bad.test/simplefin')
  })
  await assert.rejects(claimToken(btoa(setup)), /permission|Allow access/)
  assert.equal(requests, 0)
  allowed = true
  await assert.rejects(claimToken(btoa(setup)), /Revoke/)
  await assert.rejects(claimToken(btoa(setup)), /unexpected address/)
  assert.equal(requests, 2)
})
test('IDs are scoped to each connection, cents are exact, pending, foreign and unselected records excluded', async () => {
  const a = sample.accounts[0]
  const raw = {
    ...sample,
    accounts: [
      a,
      {
        ...a,
        conn_id: 'bank2',
        transactions: [tx, { ...tx, id: 'two', amount: '32.10' }, { ...tx, id: 'pending', posted: 0 }],
      },
      { ...a, id: 'foreign', currency: 'CAD' },
    ],
  }
  const list = await normalize(raw, 'USD', [], true)
  assert.equal(list.rows.length, 0)
  assert.equal(list.choices.length, 2)
  assert(!JSON.stringify(list).includes('89998.79'))
  assert.match(list.warning, /other currencies/)
  const selected = list.choices.map((a) => a.id)
  const sync = await normalize(raw, 'USD', selected)
  assert.deepEqual(
    sync.rows.map((r) => r.amount),
    [-29, -29, 3210],
  )
  assert.equal(new Set(sync.rows.map((r) => r.id)).size, 3)
  assert.equal((await normalize(raw, 'USD', selected.slice(0, 1))).rows.length, 1)
  await assert.rejects(
    normalize(
      { ...sample, accounts: [{ ...a, transactions: [{ ...tx, amount: '0.001' }] }] },
      'USD',
      selected,
    ),
    /invalid transaction amount/,
  )
})
test('old vault defaults, pause on revocation, preserve user edits, protect records on incomplete fetches', async (t) => {
  const d = fresh()
  assert.deepEqual(d.simplefin, emptyFeed())
  d.simpleAccess = credential
  d.simplefin.connected = true
  let status = 200
  const bank = structuredClone(sample)
  t.mock.method(globalThis, 'fetch', async (url: string, opts: RequestInit) => {
    assert.equal(opts.method, 'GET')
    assert.equal(new URL(url).origin, host)
    assert(!url.includes('pass'))
    assert.equal((opts.headers as Record<string, string>).Authorization, accessInfo(credential).auth)
    return Response.json(bank, { status })
  })
  const list = await readBridge(d, 'list')
  assert.equal(
    (
      await readBridge(
        d,
        'sync',
        list.choices.map((a) => a.id),
      )
    ).added,
    1,
  )
  Object.assign(d.rows[0], { note: 'test', manual: true, category: 'Dining', reviewed: true })
  bank.accounts[0].transactions[0].amount = '-12.05'
  const end = d.simplefin.earliest
  assert.equal((await readBridge(d, 'sync')).added, 0)
  assert.equal(d.rows[0].category, 'Dining')
  assert.equal(d.rows[0].amount, -1205)
  assert.equal(d.rows[0].note, 'test')
  assert.equal(d.rows[0].reviewed, true)
  await readBridge(d, 'older')
  assert(d.simplefin.earliest < end)
  for (status of [402, 429, 503, 403]) {
    assert.equal((await readBridge(d, 'sync')).failed, 1)
    assert.equal(d.rows.length, 1)
    assert(!d.simplefin.error.includes('pass'))
  }
  assert(!d.simpleAccess)
  assert(!d.simplefin.connected)
})
test('refuse a 25th daily request without transmitting credentials', async (t) => {
  const d = fresh()
  d.simpleAccess = credential
  d.simpleRequests = Array(24).fill(Date.now())
  const calls = t.mock.method(globalThis, 'fetch', async () => Response.json(sample))
  const result = await readBridge(d, 'list')
  assert.equal(result.failed, 1)
  assert.match(result.warning, /requests/)
  assert.equal(calls.mock.callCount(), 0)
})

test('a slow Bridge preserves access and distinguishes local, gateway and network failures', async (t) => {
  const d = fresh()
  d.simpleAccess = credential
  d.simplefin.connected = true
  let controller: AbortController
  const timeout = t.mock.method(AbortSignal, 'timeout', () => {
    controller = new AbortController()
    return controller.signal
  })
  const expire = () => {
    controller.abort(new DOMException('', 'TimeoutError'))
    throw controller.signal.reason
  }
  let attempt = 0
  t.mock.method(globalThis, 'fetch', async () => {
    switch (++attempt) {
      case 1:
        return expire()
      case 2:
        return { ok: true, status: 200, text: async () => expire() }
      case 3:
        return new Response('', { status: 504 })
      case 4:
        throw new TypeError('failed to fetch')
      default:
        return Response.json(sample)
    }
  })
  for (const expected of [/longer than 3 minutes/, /longer than 3 minutes/, /timeout \(504\)/, /network/]) {
    const result = await readBridge(d, 'list')
    assert.equal(result.failed, 1)
    assert.match(result.warning, expected)
    assert.equal(d.simpleAccess, credential)
    assert.equal(d.simplefin.connected, true)
    assert.equal(d.simpleRequests.length, attempt)
  }
  assert.equal((await readBridge(d, 'list')).choices.length, 1)
  assert.equal(d.simplefin.error, '')
  assert.equal(attempt, 5)
  assert.deepEqual(
    timeout.mock.calls.map((c) => c.arguments[0]),
    Array(5).fill(180000),
  )
})
test('repair the start of a partial month without skipping dates, changing the sync window or losing edits', async (t) => {
  const d = fresh()
  d.simpleAccess = credential
  d.simplefin.connected = true
  const posted = (day: number) => new Date(2025, 2, day, 12).getTime() / 1000
  const paid = (day: number) => ({
    ...tx,
    amount: '900.00',
    payee: 'Payroll',
    description: 'DIRECT DEPOSIT',
    posted: posted(day),
    id: String(day),
  })
  const a = sample.accounts[0]
  const selected = (await normalize(sample, 'USD', [], true)).choices[0]
  d.accounts = [{ ...selected, creditCard: false }]
  d.simplefin.selected = [selected.id]
  d.simplefin.earliest = posted(-10)
  let feed = [paid(22), paid(31)]
  let requests = 0
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const args = new URL(url).searchParams
    assert.equal(+args.get('start-date')!, new Date(2025, 2, 1).getTime() / 1000)
    assert.equal(+args.get('end-date')!, new Date(2025, 3, 1).getTime() / 1000)
    requests++
    return Response.json({ ...sample, accounts: [{ ...a, transactions: feed }] })
  })
  const before = structuredClone(d.simplefin)
  assert.equal((await readBridge(d, 'check', [selected.id], '2025-03')).added, 2)
  d.rows[0].manual = true
  d.rows[0].note = 'preserve'
  feed = [paid(1), paid(15), paid(22), paid(31)]
  const reply = await readBridge(d, 'check', [selected.id], '2025-03')
  assert.equal(reply.added, 2)
  assert.equal(reply.received?.length, 4)
  assert.equal((await readBridge(d, 'check', [selected.id], '2025-03')).added, 0)
  assert.equal(d.rows.length, 4)
  assert.equal(d.rows[0].note, 'preserve')
  assert.equal(d.accounts[0].creditCard, false)
  const { lastCheck, ...feedAfter } = d.simplefin
  assert.equal(lastCheck?.accounts[0].credits, 4)
  assert.deepEqual(feedAfter, before)
  assert.deepEqual(d.rows.map((r) => r.date).sort(), ['2025-03-01', '2025-03-15', '2025-03-22', '2025-03-31'])
  await assert.rejects(readBridge(d, 'check', ['other'], '2025-03'))
  assert.equal(requests, 3)
})
test('one full calendar month across linked accounts includes first and last seconds, payroll, mortgage and debits', async (t) => {
  const d = fresh()
  const start = new Date(2025, 11, 1).getTime() / 1000
  const end = new Date(2026, 0, 1).getTime() / 1000
  const posted = (id: string, when: number) => ({
    ...tx,
    id,
    posted: when,
    payee: 'Generic',
    description: 'Example MORTG',
  })
  const accounts = [
    {
      ...sample.accounts[0],
      transactions: [
        posted('early', start - 1),
        posted('first', start),
        { ...posted('pay', start + 14 * 86400), amount: '500.00', description: 'Payroll' },
        posted('last', end - 1),
        posted('out', end),
        { ...posted('pending', 0), pending: true },
      ],
    },
    {
      ...sample.accounts[0],
      id: 'b',
      name: 'Visa Signature',
      transactions: [posted('second', start + 86400)],
    },
  ]
  d.simpleAccess = credential
  d.simplefin.connected = true
  d.simplefin.synced = end * 1000
  d.accounts = (await normalize({ accounts }, 'USD', [], true)).choices
  d.simplefin.selected = d.accounts.map((a) => a.id)
  d.rows = [
    {
      id: 'prior',
      account: d.accounts[0].id,
      date: '2025-12-22',
      kind: 'expense',
      amount: -1100,
      category: 'Other',
      name: 'Example',
    },
  ]
  d.preferences.syncHours = 0
  assert.equal(monthToCheck(d, '2026-01-01'), '')
  d.preferences.syncHours = 24
  assert.equal(monthToCheck(d, '2026-01-01'), '2025-12')
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const params = new URL(url).searchParams
    assert.equal(Number(params.get('start-date')), start)
    assert.equal(Number(params.get('end-date')), end)
    return Response.json({ accounts })
  })
  const result = await readBridge(d, 'check', undefined, '2025-12')
  assert.equal(result.added, 4)
  assert.equal(d.rows[1].bankHint, 'mortgage')
  assert.equal(d.rows[2].bankHint, 'deposit')
  assert.equal(d.simplefin.lastCheck?.accounts.length, 2)
  assert.deepEqual(d.simplefin.lastCheck?.accounts[0], {
    id: d.accounts[0].id,
    first: '2025-12-01',
    last: '2025-12-31',
    total: 3,
    pending: 1,
    outside: 2,
    debits: 2,
    credits: 1,
  })
  assert.equal(monthToCheck(d, '2026-01-01'), '')
  assert.equal((await readBridge(d, 'check', undefined, '2025-12')).added, 0)
  assert.equal(d.rows.length, 5)
  assert.equal(readWorkspace(d).simplefin.lastCheck?.accounts[0].total, 3)
})
