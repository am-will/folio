// Only SimpleFIN Bridge is supported. Never treat a pasted token as a general
// URL or let the feed choose another host for an authenticated request.
import { z } from 'zod'
import { check, UserError } from '../shared/validate.ts'
import { classify, iso, validKind, shift } from '../shared/math.ts'
import type { Account, Row, MonthCheck } from '../shared/types.ts'
import type { Local } from './workspace.ts'

const origins = ['https://beta-bridge.simplefin.org', 'https://bridge.simplefin.org']
export const bridgePermissions = origins.map((origin) => origin + '/*')
const badToken = 'Paste the one-time Setup Token from SimpleFIN Bridge. A bank password or URL won’t work.'
const badAccess =
  'SimpleFIN returned an unexpected address. Revoke that app in SimpleFIN and create a new token.'
const day = 86400
const span = day * 44
const schema = z.object({
  accounts: z
    .array(
      z.object({
        id: z.string().min(1).max(600),
        name: z.string(),
        conn_id: z.string().min(1).max(600),
        conn_name: z.string().optional(),
        currency: z.string(),
        transactions: z.array(z.unknown()).optional(),
      }),
    )
    .max(1000),
  connections: z
    .array(
      z.object({
        conn_id: z.string(),
        name: z.string().optional(),
        org_name: z.string().optional(),
      }),
    )
    .default([]),
  errlist: z.array(z.object({ msg: z.string(), code: z.string().optional() })).default([]),
  errors: z.array(z.string()).default([]),
})
const transaction = z.object({
  id: z.string().min(1).max(600),
  posted: z.int(),
  pending: z.boolean().optional(),
  amount: z.string(),
  description: z.string(),
  payee: z.string().nullish(),
})
function clean(x: string) {
  return x
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .trim()
    .slice(0, 180)
}
function parseUrl(text: string, error: string) {
  let url: URL
  try {
    url = new URL(text)
  } catch {
    throw new UserError(error)
  }
  check(origins.includes(url.origin) && !url.search && !url.hash, error)
  return url
}
export function claimAddress(raw: string) {
  check(typeof raw === 'string' && raw.length <= 4096, badToken)
  let value: string
  try {
    value = atob(raw.trim())
  } catch {
    throw new UserError(badToken)
  }
  const url = parseUrl(value, badToken)
  check(
    value === url.origin + url.pathname && /^\/simplefin\/claim\/[A-Za-z0-9._~-]+$/.test(url.pathname),
    badToken,
  )
  return url
}
export function accessInfo(value: string) {
  check(value.length <= 4096, badAccess)
  const url = parseUrl(value, badAccess)
  check(url.username && url.password && /^\/simplefin\/?$/.test(url.pathname), badAccess)
  try {
    const user = decodeURIComponent(url.username),
      pass = decodeURIComponent(url.password)
    check(!user.includes(':') && !/[\r\n]/.test(user + pass), badAccess)
    return { origin: url.origin, auth: 'Basic ' + btoa(user + ':' + pass) }
  } catch {
    throw new UserError(badAccess)
  }
}
export async function allowBridge() {
  const permissions = location.protocol === 'chrome-extension:' && (globalThis as any).chrome?.permissions
  check(permissions, 'Open the Folio extension in Chrome to link SimpleFIN.')
  check(
    await permissions.request({ origins: bridgePermissions }),
    'Allow access to SimpleFIN Bridge in Chrome to continue. Your token hasn’t been sent.',
  )
}

export const bridgeWaitMinutes = 3
function checkTimeout(signal: AbortSignal, auth?: string) {
  if (!signal.aborted) return
  throw new UserError(
    auth
      ? `SimpleFIN took longer than ${bridgeWaitMinutes} minutes. Your connection is saved. Try again later.`
      : 'Setup timed out. Check your apps on SimpleFIN before trying another Setup Token.',
  )
}
async function bridgeRequest(url: URL, auth?: string) {
  const api = (globalThis as any).chrome?.permissions
  if (api)
    check(
      await api.contains({ origins: [url.origin + '/*'] }),
      'Open Manage accounts and allow SimpleFIN access again.',
    )
  let res: Response
  const signal = AbortSignal.timeout(bridgeWaitMinutes * 60_000)
  try {
    // The Bridge can redirect during service migrations. Fetch strips
    // Authorization across origins. Never forward it ourselves on a redirect.
    res = await fetch(url.href, {
      method: auth ? 'GET' : 'POST',
      headers: auth ? { Authorization: auth } : {},
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'follow',
      signal,
    })
  } catch {
    checkTimeout(signal, auth)
    throw new UserError(
      auth
        ? 'The connection to SimpleFIN was interrupted. Check your network and try again later. Your access is saved.'
        : 'Couldn’t confirm setup. Check SimpleFIN for an existing authorization before trying a new token.',
    )
  }
  if (res.url)
    check(
      origins.includes(new URL(res.url).origin),
      'Unexpected SimpleFIN redirect. Check your account at SimpleFIN Bridge.',
    )
  if (res.status === 403 || res.status === 401) {
    if (!auth)
      throw new UserError(
        'That token expired or may have been claimed by someone else. Revoke it in SimpleFIN and generate a new one.',
      )
    throw new Revoked('SimpleFIN access expired or was revoked. Reconnect with a new Setup Token.')
  }
  check(res.status !== 402, 'Check your subscription on SimpleFIN Bridge before syncing.')
  check(res.status !== 429, 'SimpleFIN’s request limit was reached. Try again tomorrow.')
  if (auth && [408, 504, 524].includes(res.status))
    throw new UserError(
      `SimpleFIN reported a timeout (${res.status}). Your connection is saved. Try again later.`,
    )
  check(res.ok, 'SimpleFIN is unavailable (' + res.status + '). Please try again later.')
  // fetch can resolve with headers long before the account data finishes downloading.
  try {
    return await res.text()
  } catch {
    checkTimeout(signal, auth)
    throw new UserError(
      auth ? 'SimpleFIN’s response was interrupted. Your connection is saved. Try again later.' : badAccess,
    )
  }
}
class Revoked extends UserError {}
export async function claimToken(token: string) {
  const url = claimAddress(token)
  await allowBridge()
  const access = (await bridgeRequest(url)).trim()
  accessInfo(access)
  return access
}
const hash = async (...keys: string[]) => {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(keys)))
  return 'sf-' + Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('')
}
function amountInCents(value: string) {
  const match = /^(-?)(\d{1,10})(?:\.(\d{1,2})0*)?$/.exec(value)
  check(match, 'SimpleFIN returned an invalid transaction amount. No transactions were changed.')
  return (Number(match[2]) * 100 + Number((match[3] || '').padEnd(2, '0'))) * (match[1] ? -1 : 1)
}
function warning(value: string) {
  return clean(value.replace(/https?:\/\/\S+|[\w=+/-]{40,}/gi, '[hidden]'))
}
export async function normalize(
  raw: unknown,
  currency: string,
  selected: string[],
  preview = false,
  from = 0,
  until = Infinity,
) {
  const parsed = schema.safeParse(raw)
  check(parsed.success, 'SimpleFIN returned an incomplete account list. Try again later.')
  const data = parsed.data
  const banks = new Map(data.connections.map((c) => [c.conn_id, c.org_name || c.name]))
  const choices: Account[] = [],
    rows: Row[] = []
  const stats: MonthCheck['accounts'] = []
  const seen = new Set<string>()
  const warnings = new Set([...data.errlist.map((e) => e.msg), ...data.errors].map(warning).filter(Boolean))
  for (const a of data.accounts) {
    const id = await hash(a.conn_id, a.id)
    check(!seen.has(id), 'SimpleFIN returned conflicting account IDs.')
    seen.add(id)
    const bank = clean(banks.get(a.conn_id) || a.conn_name || 'SimpleFIN') || 'SimpleFIN'
    if (a.currency !== currency) {
      if (preview)
        warnings.add('Accounts in other currencies are excluded from this ' + currency + ' workspace.')
      continue
    }
    if (!preview && !selected.includes(id)) continue
    choices.push({ id, bank, name: clean(a.name) || 'Bank account', source: 'SimpleFIN', currency, mask: '' })
    if (preview) continue
    const stat = { id, first: '', last: '', debits: 0, credits: 0, pending: 0, outside: 0, total: 0 }
    stats.push(stat)
    const transactionIds = new Set<string>()
    for (const entry of a.transactions || []) {
      const parsedRow = transaction.safeParse(entry)
      check(parsedRow.success, 'SimpleFIN returned an invalid transaction. No transactions were changed.')
      const t = parsedRow.data
      if (t.pending || t.posted === 0) {
        stat.pending++
        continue
      }
      if (t.posted < from || t.posted >= until) {
        stat.outside++
        continue
      }
      check(
        !transactionIds.has(t.id),
        'SimpleFIN repeated a transaction ID on the same account. No changes were saved.',
      )
      transactionIds.add(t.id)
      const date = new Date(t.posted * 1000)
      check(
        t.posted > 0 && Number.isFinite(date.valueOf()) && date.getFullYear() <= 9999,
        'Invalid transaction date from SimpleFIN.',
      )
      const name = clean(t.payee || t.description) || 'Transaction',
        amount = amountInCents(t.amount)
      const stamp = iso(date)
      stat.total++
      if (amount > 0) stat.credits++
      if (amount < 0) stat.debits++
      if (!stat.first || stamp < stat.first) stat.first = stamp
      if (stamp > stat.last) stat.last = stamp
      rows.push({
        account: id,
        id: await hash(id, t.id),
        name,
        date: stamp,
        amount,
        ...classify(name, amount, '', '', t.description),
      })
    }
  }
  if (!preview && selected.some((id) => !choices.some((a) => a.id === id)))
    warnings.add(
      'Some accounts weren’t returned. Check the connection in SimpleFIN. Saved transactions are unchanged for missing accounts.',
    )
  return { choices, rows, stats, warning: [...warnings].join(' · ') }
}
export function mergeSimple(d: Local, choices: Account[], incoming: Row[]) {
  const accounts = new Map(d.accounts.map((a) => [a.id, a]))
  const rows = new Map(d.rows.map((row) => [row.id, row]))
  const before = rows.size
  for (const a of choices) {
    check(
      !accounts.has(a.id) || accounts.get(a.id)?.source === 'SimpleFIN',
      'Account conflict. Sync stopped.',
    )
    accounts.set(a.id, { ...a, creditCard: accounts.get(a.id)?.creditCard })
  }
  for (const row of incoming) {
    const old = rows.get(row.id)
    check(!old || old.account === row.account, 'Transaction conflict. Sync stopped.')
    if (old?.name === row.name && old.kind === row.kind) row.subscriptionCheck = old.subscriptionCheck
    if (old?.manual && validKind(old.kind, row.amount))
      Object.assign(row, { category: old.category, kind: old.kind, manual: true })
    rows.set(row.id, { ...row, note: old?.note, reviewed: old?.reviewed })
  }
  d.rows = [...rows.values()]
  d.accounts = [...accounts.values()]
  return rows.size - before
}
// One request per update, even with many institutions. Re-read the full
// recent window so edits from providers replace matches by stable IDs.
export async function readBridge(
  d: Local,
  mode: 'list' | 'sync' | 'older' | 'check',
  selection?: string[],
  month = '',
) {
  const feed = d.simplefin,
    now = Date.now()
  const preview = mode === 'list',
    older = mode === 'older'
  check(!d.demo && d.simpleAccess, 'Connect SimpleFIN first.')
  const selected = selection || feed.selected
  if (!preview) check(selected.length > 0, 'Choose at least one account.')
  const checking = mode === 'check'
  if (checking)
    check(
      /^\d{4}-(0[1-9]|1[0-2])$/.test(month) &&
        month <= iso().slice(0, 7) &&
        month >= '1971-01' &&
        selected.every((id) => feed.selected.includes(id)),
      'Choose a linked account and a current or past month.',
    )
  const midnight = (m: string) => new Date(m + '-01T00:00:00').getTime() / 1000
  const end = older
    ? feed.earliest
    : Math.min(checking ? midnight(shift(month, 1)) : Infinity, Math.floor(now / 1000) + 1)
  check(end > span, 'Sync recent transactions first.')
  // Anchor to UTC midnight. Repeated pulls have a stable start even when
  // provider-generated IDs depend on the requested range. Stay under 45 days.
  const start = checking ? midnight(month) : (older ? end : Math.floor(now / 1000 / day) * day) - span
  const recent = d.simpleRequests.filter((n) => now - n < day * 1000)
  if (!preview && !older && !checking) feed.attempt = now
  try {
    check(recent.length < 24, 'You’ve used today’s SimpleFIN requests. Try again later.')
    d.simpleRequests = [...recent, now]
    const { origin, auth } = accessInfo(d.simpleAccess)
    const url = new URL(origin + '/simplefin/accounts?version=2')
    if (preview) url.searchParams.set('balances-only', '1')
    else {
      url.searchParams.set('start-date', String(start))
      url.searchParams.set('end-date', String(end))
    }
    const { choices, rows, warning, stats } = await normalize(
      JSON.parse(await bridgeRequest(url, auth)),
      d.preferences.currency,
      selected,
      preview,
      start,
      end,
    )
    let added = 0
    if (!preview) {
      check(choices.length, warning || 'No selected accounts were found. Review accounts in SimpleFIN.')
      added = mergeSimple(d, choices, rows)
      if (!older && !checking) {
        if (feed.synced && feed.synced / 1000 < start) feed.earliest = 0
        if (selection) {
          if (selection.some((id) => !feed.selected.includes(id))) feed.earliest = 0
          if (
            selection.length !== feed.selected.length ||
            selection.some((id) => !feed.selected.includes(id))
          )
            feed.lastCheck = undefined
          feed.selected = selection
        }
        feed.synced = now
      }
      if (!warning && !checking) feed.earliest = older ? start : feed.earliest || start
    }
    if (checking) feed.lastCheck = { month, at: now, added, failed: false, warning, accounts: stats }
    else feed.error = warning
    return {
      ...(checking ? { received: rows.map((r) => r.id) } : {}),
      added,
      choices,
      warning,
      failed: 0,
      synced: 1,
    }
  } catch (error) {
    if (error instanceof Revoked) {
      d.simpleAccess = ''
      feed.connected = false
    }
    const warning =
      error instanceof UserError ? error.message : 'Couldn’t read SimpleFIN’s response. Please retry.'
    if (checking) feed.lastCheck = { month, at: now, added: 0, failed: true, warning, accounts: [] }
    if (!checking || error instanceof Revoked) feed.error = warning
    return { failed: 1, synced: 0, added: 0, choices: [], warning }
  }
}

// Request the entire last closed calendar month once when a linked account
// starts late. A successful response alone never proves statement coverage.
export function monthToCheck(d: Local, today: string) {
  const feed = d.simplefin
  if (
    !d.preferences.syncHours ||
    d.demo ||
    !d.simpleAccess ||
    !feed.connected ||
    feed.lastCheck ||
    !feed.synced
  )
    return ''
  const month = shift(today, -1)
  const early = new Set(
    d.rows
      .filter((r) => r.date >= month + '-01' && r.date <= month + '-07' && !r.pending)
      .map((r) => r.account),
  )
  return d.rows.some(
    (r) => feed.selected.includes(r.account) && r.date.startsWith(month) && !early.has(r.account),
  )
    ? month
    : ''
}
