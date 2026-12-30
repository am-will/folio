// A connector serves ONE owner's extension, never a pool of end users.
import { start, complete, disconnect, syncLink, plaidRequest, type PlaidCall } from './plaid.ts'
import { emptyVault, type PlaidService } from './store.ts'
import { check, errorText } from '../shared/validate.ts'

export type Env = {
  PLAID_CLIENT_ID: string
  PLAID_SECRET: string
  PLAID_ENV: 'sandbox' | 'production'
  FOLIO_PAIRING_KEY: string
}
type Stored = {
  user: string
  env: string
  project: string
  links: PlaidService['links']
  session?: PlaidService['session']
  used: number
}
export type Storage = { read: () => Promise<Stored | undefined>; write: (data: Stored) => Promise<void> }
export const reply = (obj: unknown, status = 200) =>
  Response.json(obj, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  })
export async function authorize(req: Request, env: Env) {
  if (
    req.method !== 'POST' ||
    new URL(req.url).pathname !== '/folio' ||
    req.headers.get('content-type') !== 'application/json'
  )
    return false
  if (
    !env.FOLIO_PAIRING_KEY ||
    env.FOLIO_PAIRING_KEY.length < 32 ||
    !env.PLAID_CLIENT_ID ||
    !env.PLAID_SECRET ||
    !['sandbox', 'production'].includes(env.PLAID_ENV)
  )
    return false
  const hash = (input: string) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  const expected = new Uint8Array(await hash('Bearer ' + env.FOLIO_PAIRING_KEY)),
    sent = new Uint8Array(await hash(req.headers.get('authorization') || ''))
  let diff = 0
  for (let i = 0; i < sent.length; i++) diff |= expected[i] ^ sent[i]
  return diff === 0
}
async function alias(key: string) {
  const input = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
  return Array.from(new Uint8Array(input))
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('')
}
export async function handle(req: Request, env: Env, db: Storage, api?: PlaidCall) {
  if (!(await authorize(req, env)))
    return reply({ error: 'Check your connector URL, pairing key and server configuration.' }, 403)
  try {
    const raw = await req.text()
    check(raw.length <= 4096, 'Invalid request.')
    const { action, id, currency, count, country, allowDuplicate, cursor } = JSON.parse(raw)
    const vault = emptyVault(),
      p = vault.plaid
    const stored = await db.read()
    const project = await alias(env.PLAID_CLIENT_ID)
    if (stored) {
      check(
        stored.project === project && stored.env === env.PLAID_ENV,
        'Use a separate connector for each Plaid project and environment.',
      )
      vault.id = stored.user
      p.links = stored.links
      p.used = stored.used
      p.session = stored.session
    }
    p.id = env.PLAID_CLIENT_ID
    p.secret = env.PLAID_SECRET
    p.env = env.PLAID_ENV
    p.country = country === 'CA' ? 'CA' : 'US'
    vault.personal.preferences.institutionCount =
      Number.isInteger(count) && count >= 1 && count <= 10 ? count : 1
    vault.personal.preferences.currency = currency === 'CAD' ? 'CAD' : 'USD'
    const link = p.links.find((l) => l.alias === id)
    let payload: any = {}
    switch (action) {
      case 'resume':
        if (p.session && Date.parse(p.session.expires) > Date.now()) payload = { url: p.session.url }
        else {
          delete p.session
          payload = { expired: true }
        }
        break
      case 'status':
        break
      case 'start':
        check(!id || link, 'Unknown connection.')
        payload = await start(vault, link?.id, api)
        break
      case 'cancel':
        delete p.session
        break
      case 'finish': {
        const done = await complete(vault, allowDuplicate === true, api)
        payload = { ...done, linked: p.links.find((l) => l.id === done.linked)?.alias }
        break
      }
      case 'disconnect':
        check(link, 'Unknown connection.')
        await disconnect(vault, link.id, api)
        break
      case 'sync': {
        check(link?.connected, 'Unknown connection.')
        // A new browser/profile can independently fetch history. The client
        // gets an opaque cursor, never an Item ID or Plaid access token.
        check(typeof cursor === 'string' && cursor.length <= 256, 'Invalid cursor.')
        link.cursor = cursor
        const removed = new Set<string>(),
          replaced = new Map<string, string>()
        await syncLink(vault, link, async (p, path, body) => {
          if (!body.cursor || body.cursor === cursor) {
            removed.clear()
            replaced.clear()
          }
          const response = await (api || plaidRequest)(p, path, body)
          for (const r of response.removed) removed.add(link.id + ':' + r.transaction_id)
          for (const r of [...response.added, ...response.modified]) {
            if (r.iso_currency_code !== vault.personal.preferences.currency)
              removed.add(link.id + ':' + r.transaction_id)
            else removed.delete(link.id + ':' + r.transaction_id)
            if (!r.pending_transaction_id) continue
            const old = link.id + ':' + r.pending_transaction_id
            removed.add(old)
            replaced.set(link.id + ':' + r.transaction_id, old)
          }
          return response
        })
        const accounts = await Promise.all(
          vault.personal.accounts.map(async (a) => ({ ...a, item: link.alias, id: await alias(a.id) })),
        )
        const rows = await Promise.all(
          vault.personal.rows.map(async (r) => ({
            ...r,
            id: await alias(r.id),
            account: await alias(r.account),
            replaces: replaced.has(r.id) ? await alias(replaced.get(r.id)!) : undefined,
          })),
        )
        payload = { accounts, rows, removed: await Promise.all([...removed].map(alias)), cursor: link.cursor }
        link.cursor = ''
        break
      }
      default:
        check(false, 'Unknown connector action.')
    }
    await db.write({ user: vault.id, project, env: p.env, used: p.used, links: p.links, session: p.session })
    return reply({
      ...payload,
      env: p.env,
      used: p.used,
      pending: !!p.session,
      connector: vault.id,
      links: p.links.map(({ alias: id, name, connected, status, synced, error }) => ({
        id,
        name,
        connected,
        status,
        synced,
        error,
      })),
    })
  } catch (e) {
    return reply({ error: errorText(e) }, 400)
  }
}
