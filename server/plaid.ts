import { classify, validKind } from '../shared/finance.ts'

import type { Vault, PlaidService, Link } from './store.ts'
import { check, UserError } from '../shared/validate.ts'

type Endpoint =
  | '/link/token/create'
  | '/link/token/get'
  | '/item/public_token/exchange'
  | '/transactions/sync'
  | '/item/remove'
export type PlaidCall = (p: PlaidService, path: Endpoint, body: Record<string, unknown>) => Promise<any>
export const plaidRequest: PlaidCall = async (p, path, body) => {
  let res
  try {
    res = await fetch(
      'https://' + (p.env === 'production' ? 'production' : 'sandbox') + '.plaid.com' + path,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Plaid-Version': '2020-09-14' },
        body: JSON.stringify({ ...body, client_id: p.id, secret: p.secret }),
        redirect: 'error',
        signal: AbortSignal.timeout(35000),
      },
    )
  } catch {
    throw new UserError('Cannot reach Plaid. Check your connection before retrying.')
  }
  const data = (await res.json()) as any
  if (!res.ok) {
    const code = String(data.error_code || '').match(/^[A-Z_]{1,80}$/)?.[0] || 'REQUEST_FAILED'
    throw new UserError(
      'Plaid · ' + code + (code === 'ITEM_LOGIN_REQUIRED' ? ' · Reconnect this institution.' : ''),
    )
  }
  return data
}
export async function start(v: Vault, update = '', api = plaidRequest) {
  const p = v.plaid
  check(p.id && p.secret, 'Add your Plaid credentials first.')
  if (p.session && Date.parse(p.session.expires) > Date.now()) {
    check(p.session.update === update, 'A connection is already in progress.')
    return { url: p.session.url }
  }
  const current = p.links.find((l) => l.connected && l.id === update)
  if (update) check(current, 'Select an active connection.')
  else {
    check(
      p.env !== 'production' || p.used < 10,
      'All ten trial connections saved by this installation have been used.',
    )
    check(
      p.links.filter((l) => l.connected).length < v.personal.preferences.institutionCount,
      'Increase your institution count to add a connection.',
    )
  }
  const result = await api(p, '/link/token/create', {
    client_name: 'Folio',
    user: { client_user_id: v.id },
    country_codes: [p.country],
    language: 'en',
    hosted_link: { is_mobile_app: false },
    ...(current
      ? { access_token: current.token }
      : { products: ['transactions'], transactions: { days_requested: 730 } }),
  })
  check(
    new URL(result.hosted_link_url).origin === 'https://secure.plaid.com',
    'Plaid did not return a valid Hosted Link.',
  )
  p.session = { token: result.link_token, url: result.hosted_link_url, expires: result.expiration, update }
  return { url: p.session.url }
}
export async function complete(v: Vault, allowDuplicate = false, api = plaidRequest) {
  const p = v.plaid,
    session = p.session
  check(session, 'Start a new Plaid session.')
  const result = await api(p, '/link/token/get', { link_token: session.token })
  const sessions: any[] = result.link_sessions || []
  const data = sessions
    .flatMap(
      (x) =>
        x.results?.item_add_results ??
        (x.on_success
          ? [{ public_token: x.on_success.public_token, institution: x.on_success.metadata?.institution }]
          : []),
    )
    .find((i) => i.public_token)
  if (
    session.update &&
    sessions.some(
      (x) =>
        x.finished_at &&
        (x.on_success ||
          x.results?.item_add_results?.length ||
          x.events?.some((e: any) => e.event_name === 'HANDOFF' || e.event_name === 'SUCCESS')),
    )
  ) {
    const link = p.links.find((l) => l.id === session.update)!
    delete p.session
    link.error = ''
    return { linked: link.id }
  }
  if (!data) {
    if (
      Date.parse(session.expires) < Date.now() ||
      sessions.some(
        (x) => x.finished_at && (x.exit || x.on_exit || x.results?.item_add_results?.length === 0),
      )
    ) {
      delete p.session
      return { expired: true }
    }
    return { waiting: true }
  }
  check(!session.update, 'Verify the updated connection in Plaid.')
  const institution = data.institution?.institution_id || ''
  if (institution && p.links.some((l) => l.institution === institution && l.connected) && !allowDuplicate) {
    session.duplicate = institution
    return { duplicate: data.institution?.name || 'This institution' }
  }
  check(
    p.links.filter((l) => l.connected).length < v.personal.preferences.institutionCount,
    'Increase your institution count to add a connection.',
  )
  const item = await api(p, '/item/public_token/exchange', { public_token: data.public_token })
  check(item.item_id && item.access_token, 'Plaid did not supply an access token.')
  delete p.session
  if (p.env === 'production') p.used++
  if (!p.links.some((l) => l.id === item.item_id))
    p.links.push({
      id: item.item_id,
      alias: crypto.randomUUID(),
      institution,
      name: data.institution?.name || 'Linked bank',
      token: item.access_token,
      cursor: '',
      synced: '',
      error: '',
      status: 'Waiting for first sync',
      connected: true,
    })
  return { linked: String(item.item_id) }
}
export async function disconnect(v: Vault, id: string, api = plaidRequest) {
  const link = v.plaid.links.find((l) => l.id === id)
  check(link?.connected, 'This connection is not active.')
  await api(v.plaid, '/item/remove', { access_token: link.token })
  Object.assign(link, { connected: false, token: '', cursor: '', error: '', status: 'Disconnected' })
  if (v.plaid.session?.update === id) delete v.plaid.session
}
export async function syncLink(v: Vault, link: Link, api = plaidRequest) {
  check(link.connected && link.token, 'Reconnect this institution first.')
  for (let attempt = 0; attempt < 3; attempt++) {
    const accounts = new Map(v.personal.accounts.map((a) => [a.id, a]))
    const rows = new Map(v.personal.rows.map((r) => [r.id, r]))
    let cursor = link.cursor,
      status = '',
      mismatch = false
    const prefix = link.id + ':'
    try {
      for (let page = 0; ; page++) {
        check(page < 300, 'Too many pages from Plaid. No partial data was saved.')
        const result = await api(v.plaid, '/transactions/sync', {
          access_token: link.token,
          ...(cursor ? { cursor } : {}),
          count: 500,
        })
        for (const a of result.accounts || []) {
          const id = prefix + a.account_id
          // Retain only display metadata. Never persist account balances or full account numbers.
          const currency = a.balances?.iso_currency_code || ''
          if (currency !== v.personal.preferences.currency) {
            mismatch = true
            continue
          }
          accounts.set(id, {
            id,
            item: link.id,
            bank: link.name,
            source: 'Plaid',
            name: a.name || 'Bank account',
            mask: String(a.mask || '').slice(-4),
            currency,
          })
        }
        for (const item of [...result.added, ...result.modified]) {
          const account = prefix + item.account_id
          const id = prefix + item.transaction_id
          if (item.iso_currency_code !== v.personal.preferences.currency) {
            mismatch = true
            rows.delete(id)
            continue
          }
          if (!accounts.has(account))
            accounts.set(account, {
              id: account,
              item: link.id,
              bank: link.name,
              source: 'Plaid',
              name: 'Bank account',
              mask: '',
              currency: item.iso_currency_code,
            })
          const old =
            rows.get(id) ??
            (item.pending_transaction_id
              ? (rows.get(prefix + item.pending_transaction_id) ??
                v.personal.rows.find((r) => r.id === prefix + item.pending_transaction_id))
              : undefined)
          if (item.pending_transaction_id) rows.delete(prefix + item.pending_transaction_id)
          const name = String(item.merchant_name || item.name || 'Unknown merchant').slice(0, 180)
          const amount = -Math.round(item.amount * 100)
          check(Number.isSafeInteger(amount), 'Plaid returned an invalid amount.')
          const tag = classify(
            name,
            amount,
            item.personal_finance_category?.primary,
            item.personal_finance_category?.detailed,
            String(item.name || ''),
          )
          const manual = old?.manual && validKind(old.kind, amount)
          rows.set(id, {
            id,
            name,
            date: item.date,
            amount,
            account,
            pending: !!item.pending,
            ...tag,
            ...(manual ? { category: old.category, kind: old.kind, manual: true } : {}),
            note: old?.note,
            reviewed: old?.reviewed,
          })
        }
        for (const item of result.removed) rows.delete(prefix + item.transaction_id)
        check(
          !result.has_more || cursor !== result.next_cursor,
          'Plaid returned a repeated page. Please retry.',
        )
        cursor = result.next_cursor || cursor
        status = result.transactions_update_status || ''
        if (!result.has_more) break
      }
      v.personal.rows = [...rows.values()]
      v.personal.accounts = [...accounts.values()]
      Object.assign(link, {
        cursor,
        synced: new Date().toISOString(),
        error: '',
        status: mismatch
          ? 'Other or unknown currencies skipped'
          : status === 'HISTORICAL_UPDATE_COMPLETE'
            ? 'Up to date'
            : 'Waiting for history',
      })
      return
    } catch (error) {
      if (attempt < 2 && error instanceof UserError && error.message.includes('MUTATION_DURING_PAGINATION'))
        continue
      throw error
    }
  }
}
