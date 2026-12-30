import test from 'node:test'
import assert from 'node:assert/strict'
import { handle, type Env, type Storage } from '../server/connector.ts'
import { type PlaidCall } from '../server/plaid.ts'
import { UserError } from '../shared/validate.ts'

const env: Env = {
  PLAID_CLIENT_ID: 'fictional-project',
  PLAID_SECRET: 'private-plaid-secret',
  PLAID_ENV: 'production',
  FOLIO_PAIRING_KEY: 'private-pairing-key'.repeat(3),
}
const url = 'https://secure.plaid.com/hl/fictional'
const item = 'private-plaid-id',
  access = 'private-plaid-token'
function fixture() {
  let stored: Awaited<ReturnType<Storage['read']>>
  const db: Storage = {
    read: async () => structuredClone(stored),
    write: async (data) => {
      stored = structuredClone(data)
    },
  }
  const calls: { path: string; body: any }[] = []
  let attempt = 0
  const transaction = (id: string, fields: any = {}) => ({
    transaction_id: id,
    account_id: 'private-acct',
    iso_currency_code: 'USD',
    amount: 25.9,
    date: '2026-05-08',
    name: 'Coffee',
    pending: false,
    ...fields,
  })
  const api: PlaidCall = async (_, path, body) => {
    calls.push({ path, body })
    if (path === '/link/token/create')
      return {
        link_token: 'private-link-token',
        hosted_link_url: url,
        expiration: new Date(Date.now() + 3600_000).toISOString(),
      }
    if (path === '/link/token/get')
      return {
        link_sessions: [
          {
            finished_at: '2026-05-08T20:22:55Z',
            events: [{ event_name: 'HANDOFF' }],
            results: {
              item_add_results: [
                {
                  institution: { institution_id: 'private-bank', name: 'Test Bank' },
                  public_token: 'private-public-token',
                },
              ],
            },
          },
        ],
      }
    if (path === '/item/public_token/exchange') return { item_id: item, access_token: access }
    if (path === '/item/remove') return { removed: true }
    if (path === '/transactions/sync') {
      const base = {
        accounts: [
          {
            account_id: 'private-acct',
            name: 'Checking',
            mask: '43215678',
            balances: { current: 123456.78, iso_currency_code: 'USD' },
          },
        ],
        added: [],
        modified: [],
        removed: [],
        has_more: false,
        transactions_update_status: 'HISTORICAL_UPDATE_COMPLETE',
      }
      if (!body.cursor) {
        attempt++
        return {
          ...base,
          next_cursor: 'part1',
          has_more: true,
          added: [
            transaction(attempt === 1 ? 'stale' : 'private-row', {
              pending: true,
              name: attempt === 1 ? 'stale sample' : 'Coffee',
            }),
          ],
        }
      }
      if (body.cursor === 'part1' && attempt === 1)
        throw new UserError('Plaid · TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION')
      if (body.cursor === 'part1')
        return {
          ...base,
          next_cursor: 'part2',
          added: [transaction('private-income', { name: 'Payroll', amount: -5000 })],
        }
      if (body.cursor === 'part2')
        return {
          ...base,
          next_cursor: 'last',
          removed: [{ transaction_id: 'private-row' }],
          added: [
            transaction('private-settled', { pending_transaction_id: 'private-row', amount: 26.5 }),
            transaction('private-euro', { iso_currency_code: 'EUR' }),
          ],
          modified: [transaction('private-income', { name: 'Payroll', amount: -6000 })],
        }
      throw new Error('secret upstream failure ' + access)
    }
    throw new Error('Unknown API call')
  }
  const call = async (action: string, data: any = {}, config: Env = env) => {
    const req = new Request('https://example.test/folio', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env.FOLIO_PAIRING_KEY },
      body: JSON.stringify({ action, currency: 'USD', country: 'US', cursor: '', count: 2, ...data }),
    })
    const res = await handle(req, config, db, api)
    const text = await res.text()
    assert(!text.includes('private-'), text)
    assert(!text.includes('123456.78'))
    assert(!text.includes('43215678'))
    return { ...JSON.parse(text), code: res.status }
  }
  return { call, calls, stored: () => stored }
}
test('connector requires its pairing key and a single environment, rejects unsupported methods', async () => {
  const f = fixture()
  const forbidden = await f.call('status', {}, { ...env, FOLIO_PAIRING_KEY: 'a'.repeat(40) })
  assert.equal(forbidden.code, 403)
  assert.equal((await f.call('status')).code, 200)
  assert.equal((await f.call('status', {}, { ...env, PLAID_ENV: 'sandbox' })).code, 400)
  for (const name of ['pay', 'transfer', 'auth', 'balance', 'identity', 'investments'])
    assert.equal((await f.call(name)).code, 400)
  assert.equal(f.calls.length, 0)
})
test('requested products, institution cap, duplicate warning, reauthorization and disconnection', async () => {
  const f = fixture()
  assert.equal((await f.call('start')).url, url)
  assert.equal((await f.call('resume')).url, url)
  assert.equal(f.calls.length, 1)
  assert.deepEqual(f.calls[0].body.products, ['transactions'])
  assert.equal(f.calls[0].body.transactions.days_requested, 730)
  assert.equal(f.calls[0].body.hosted_link.is_mobile_app, false)
  const { linked: id, links, used } = await f.call('finish')
  assert.equal(id, links[0].id)
  assert.equal(used, 1)
  assert.equal((await f.call('start', { count: 1 })).code, 400)
  await f.call('start')
  assert.equal((await f.call('finish')).duplicate, 'Test Bank')
  assert.equal(f.calls.filter((r) => r.path.endsWith('/exchange')).length, 1)
  await f.call('cancel')
  await f.call('start', { id })
  assert.equal(f.calls.at(-1)!.body.access_token, access)
  assert.equal(f.calls.at(-1)!.body.products, undefined)
  assert.equal((await f.call('finish')).linked, id)
  assert.equal((await f.call('disconnect', { id })).links[0].connected, false)
  assert.equal(f.stored()!.links[0].token, '')
  assert.equal(f.stored()!.used, 1)
  assert.equal((await f.call('sync', { id })).code, 400)
  f.stored()!.used = 10
  assert.equal((await f.call('start')).code, 400)
})
test('sync retries paginated mutations, handles changes and redacts secrets, IDs and balances', async () => {
  const f = fixture()
  await f.call('start')
  const { linked: id } = await f.call('finish')
  const a = await f.call('sync', { id })
  assert.equal(a.code, 200)
  assert.equal(a.cursor, 'part2')
  assert.equal(a.rows.length, 2)
  assert.equal(a.accounts[0].mask, '5678')
  assert.equal(a.accounts[0].item, id)
  assert(!('balances' in a.accounts[0]))
  assert.equal(a.rows[0].amount, -2590)
  assert(a.rows[0].pending)
  assert.equal(a.rows[1].amount, 500000)
  assert.equal(a.rows[1].kind, 'income')
  assert.deepEqual(
    f.calls.filter((c) => c.path.endsWith('/sync')).map((c) => c.body.cursor),
    [undefined, 'part1', undefined, 'part1'],
  )
  const b = await f.call('sync', { id, cursor: a.cursor })
  assert.equal(b.cursor, 'last')
  assert.equal(b.rows.length, 2)
  assert.equal(b.rows[0].replaces, a.rows[0].id)
  assert(b.removed.includes(a.rows[0].id))
  assert.equal(b.rows[1].id, a.rows[1].id)
  assert.equal(b.rows[1].amount, 600000)
  assert.match(b.links[0].status, /currencies skipped/)
  assert(!JSON.stringify(f.stored()).includes('Coffee'))
  const c = await f.call('sync', { id, cursor: b.cursor })
  assert.equal(c.code, 400)
  assert(!c.error.includes('upstream'))
})
