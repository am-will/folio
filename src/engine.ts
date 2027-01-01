import { applyChecks, candidates } from './subscriptions.ts'
import { checkSubscriptions } from './ai.ts'
import { remoteModel } from './network.ts'
import { changeEntry } from './entries.ts'
import { withEntries } from '../shared/entries.ts'
import { z } from 'zod'
import { claimToken, readBridge, allowBridge, monthToCheck } from './simplefin.ts'
import { defaults, emptyFeed, baseModel, type State, type Ledger } from '../shared/types.ts'
import { demo } from '../shared/demo.ts'
import { iso, resolveRows, validKind, makeReport } from '../shared/finance.ts'
import { runReports } from '../shared/schedule.ts'
import { convert, parseCsv } from '../shared/csv.ts'

import {
  patchPrefs,
  editLedger,
  tuningSchema,
  modelSchema,
  check,
  errorText,
  UserError,
} from '../shared/validate.ts'
import { endpoint, request, validateModel, grant } from './network.ts'
import { models, respond, probe, suggest } from './ai.ts'
import * as vault from './vault.ts'

import { type Local, connection, account, record } from './workspace.ts'
function fresh(sample: boolean): Local {
  return {
    ...(sample ? demo() : { preferences: defaults(), rows: [], accounts: [], reports: [] }),
    categoryVersion: 2,
    today: iso(),
    model: baseModel(),
    demo: sample,
    rev: 0,
    hasKey: false,
    modelKey: '',
    pair: '',
    simpleAccess: '',
    simpleRequests: [],
    simplefin: emptyFeed(),
    connector: '',
    cursors: {},
    links: [],
    plaid: { configured: false, env: 'sandbox', used: 0, country: 'US', pending: false },
  }
}
let local = fresh(true),
  writing = false
export function state(): State {
  const {
    categoryVersion,
    modelKey,
    pair,
    connector,
    cursors,
    attempt,
    simpleAccess,
    simpleRequests,
    ...publicState
  } = local
  const today = iso()
  return { ...publicState, rows: withEntries(local, today), today, hasKey: !!modelKey }
}
function current(data: Local): Ledger {
  const { accounts, preferences, reports } = data
  return {
    accounts,
    preferences,
    reports,
    entries: data.entries,
    rows: resolveRows(withEntries(data, iso()), preferences, accounts),
  }
}
export async function openPersonal(password: string, backup?: string, viaPasskey = false) {
  const data = await vault.unlock(password, backup, viaPasskey)
  local = data
  local.rev++
  return state()
}
async function commit(data: Local) {
  data.rev = local.rev + 1
  if (!data.demo) await vault.persist(data)
  local = data
}
export function lock() {
  vault.forget()
  local = fresh(true)
  location.reload()
}
const response = z.object({
  links: z.array(connection),
  used: z.int(),
  pending: z.boolean(),
  env: z.enum(['sandbox', 'production']),
  connector: z.uuid(),
})
async function plaid(d: Local, action: string, id = '', allowDuplicate = false) {
  check(!d.demo && d.pair && d.plaid.url, 'Pair your personal connector first.')
  const url = endpoint(d.plaid.url, true, false)
  const { ok, json } = await request(
    url + '/folio',
    d.pair,
    {
      action,
      id,
      country: d.plaid.country,
      count: Math.min(10, d.preferences.institutionCount),
      currency: d.preferences.currency,
      cursor: d.cursors[id] || '',
      allowDuplicate,
    },
    95000,
  )
  check(
    ok,
    typeof json.error === 'string' ? json.error.slice(0, 250) : 'The connector rejected that request.',
  )
  const info = response.parse(json)
  check(!d.connector || d.connector === info.connector, 'This workspace belongs to a different connector.')
  d.connector = info.connector
  const prior = d.links
  d.links = info.links.map((l) => ({
    ...l,
    synced: prior.find((i) => i.id === l.id)?.synced || '',
    error: prior.find((i) => i.id === l.id)?.error || '',
  }))
  Object.assign(d.plaid, { env: info.env, used: info.used, pending: info.pending, configured: true })
  if (action === 'sync') {
    const accounts = new Map(d.accounts.map((a) => [a.id, a]))
    const rows = new Map(d.rows.map((r) => [r.id, r]))
    for (const a of z.array(account).parse(json.accounts)) {
      check(
        a.currency === d.preferences.currency &&
          a.item === id &&
          (!accounts.has(a.id) || accounts.get(a.id)?.item === id),
        'Connector returned unexpected account data.',
      )
      accounts.set(a.id, { ...a, creditCard: accounts.get(a.id)?.creditCard })
    }
    for (const { replaces, ...r } of z.array(record).parse(json.rows)) {
      check(accounts.get(r.account)?.item === id, 'This transaction has no matching account.')
      const old = rows.get(r.id) || rows.get(replaces || '')
      check(
        !old || accounts.get(old.account)?.item === id,
        'Connector returned a transaction from another institution.',
      )
      if (old) {
        r.category = old.manual && validKind(old.kind, r.amount) ? old.category : r.category
        r.kind = old.manual && validKind(old.kind, r.amount) ? old.kind : r.kind
      }
      if (!old?.manual && r.category === 'Entertainment') r.category = 'Subscriptions'
      rows.set(r.id, {
        ...r,
        subscriptionCheck: old?.name === r.name && old.kind === r.kind ? old.subscriptionCheck : undefined,
        note: old?.note,
        manual: old?.manual,
        reviewed: old?.reviewed,
      })
    }
    for (const removed of z.array(z.string()).parse(json.removed)) {
      const row = rows.get(removed)
      if (row && accounts.get(row.account)?.item === id) rows.delete(removed)
    }
    d.cursors[id] = z.string().parse(json.cursor)
    d.accounts = [...accounts.values()]
    d.rows = [...rows.values()]
    const l = d.links.find((l) => l.id === id)
    if (l) {
      l.error = ''
      l.synced = new Date().toISOString()
    }
  }
  if (json.url)
    check(
      typeof json.url === 'string' &&
        new URL(json.url).origin === 'https://secure.plaid.com' &&
        new URL(json.url).pathname.startsWith('/hl/'),
      'Invalid Hosted Link.',
    )
  return {
    url: json.url,
    linked: json.linked,
    waiting: json.waiting,
    expired: json.expired,
    duplicate: json.duplicate,
  }
}
async function sync(data: Local, ids: string[]) {
  let synced = 0
  for (const id of ids) {
    try {
      await plaid(data, 'sync', id)
      synced++
    } catch (error) {
      const l = data.links.find((l) => l.id === id)
      if (l) l.error = errorText(error)
    }
  }
  data.attempt = Date.now()
  return { synced, failed: ids.length - synced }
}
function getModel(input: any) {
  const m = modelSchema.parse(input.model)
  m.url = validateModel(m)
  const key = input.clearKey
    ? ''
    : String(input.key || '').trim() || (m.url === local.model.url ? local.modelKey : '')
  check(!/[\r\n]/.test(key) && key.length <= 2000, 'Enter a valid API key.')
  check(m.provider !== 'openai' || key, 'Add an OpenAI API key.')
  return { m, key }
}
export async function operate(name: string, input: any = {}, agent = false): Promise<any> {
  let base = local
  if (name === 'state') return state()
  if (name === 'version') return { rev: local.rev }
  if (name === 'chat') {
    const { text, history, month, signal } = input
    return respond(local.model, local.modelKey, current(local), month, text, history, signal)
  }
  if (name === 'suggest')
    return {
      category: await suggest(
        local.model,
        local.modelKey,
        input.name,
        local.preferences.categories.map((c) => c.name),
      ),
    }
  if (name === 'models' || name === 'test') {
    const { m, key } = getModel(input)
    await grant(m.url)
    if (name === 'models') return { names: await models(m, key) }
    await probe(m, key)
    return { ok: true }
  }
  if (name === 'backup') return { content: await vault.backup() }
  let checked: { batch: ReturnType<typeof candidates>; hits: number[] } | undefined
  if (name === 'scanSubscriptions') {
    check(
      !agent && !base.demo && base.localSubscriptions && !remoteModel(base.model),
      'Local subscription checks are off.',
    )
    const batch = candidates(current(base), iso()).slice(
      0,
      Math.min(12, Math.max(1, Math.floor(base.model.context / 320))),
    )
    if (!batch.length) return {}
    const hits = await checkSubscriptions(base.model, base.modelKey, batch, input.signal)
    if (base !== local || writing || input.signal.aborted) return {}
    checked = { batch, hits }
  }
  check(!writing, 'Another change is being saved. Try again in a moment.')
  check(input.rev === undefined || input.rev === local.rev, 'Your data changed. Please refresh this view.')
  writing = true
  try {
    if (name === 'passkey') {
      check(!local.demo && !agent, 'Unlock your personal workspace first.')
      await vault.changePasskey(
        input.password,
        input.remove === true,
        input.passkeyHint,
        input.reuse === true,
      )
      return { ok: true }
    }
    if (name === 'switch') {
      if (input.target === 'demo') {
        vault.forget()
        local = fresh(true)
      } else if (input.existing) {
        await openPersonal(input.password, input.backup, input.viaPasskey)
      } else {
        const d = fresh(false)
        patchPrefs(d, input.patch)
        const warning = await vault.create(
          input.password,
          d,
          input.enroll,
          input.requirePasskey,
          input.passkeyHint,
        )
        local = d
        return { state: state(), warning }
      }
      return { state: state() }
    }
    let d = structuredClone(base)
    let result: any = {}
    switch (name) {
      case 'preferences':
        if (input.patch?.institutionCount)
          check(
            input.patch.institutionCount >= d.links.filter((l) => l.connected).length,
            'Disconnect an institution before reducing your limit.',
          )
        patchPrefs(d, input.patch, agent)
        break
      case 'scanSubscriptions':
        check(checked, 'Check subscriptions first.')
        applyChecks(checked.batch, checked.hits, d.rows)
        break
      case 'localSubscriptions':
        check(
          !agent && !d.demo && (!input.enabled || (d.model.chat && !remoteModel(d.model))),
          'Choose a local model first.',
        )
        d.localSubscriptions = input.enabled === true
        break
      case 'entry':
        check(!agent, 'Only the workspace owner can change manual entries.')
        changeEntry(d, input.entry, iso())
        break
      case 'edit':
        editLedger(d, input)
        break
      case 'import': {
        check(!d.demo, 'Switch to your personal workspace before importing.')
        const { lines } = parseCsv(input.text)
        const a = input.account
          ? d.accounts.find((a) => a.id === input.account && a.source === 'CSV')
          : {
              id: crypto.randomUUID(),
              name: String(input.name).trim().slice(0, 80),
              bank: 'Imported files',
              mask: '',
              source: 'CSV' as const,
              currency: d.preferences.currency,
            }
        check(a?.name, 'Give the account a name.')
        const { rows, errors, duplicates } = convert(lines, input.mapping, a.id, d)
        check(!errors.length, 'Correct invalid rows before importing.')
        if (!input.account && rows.length) d.accounts.push(a)
        d.rows.push(...rows)
        result = {
          added: rows.length,
          duplicates,
          month: rows
            .map((r) => r.date)
            .sort()
            .at(-1)
            ?.slice(0, 7),
        }
        break
      }
      case 'cardType': {
        const a = d.accounts.find((a) => a.id === input.id)
        check(!agent && a && a.source !== 'Manual' && !d.demo, 'Select a bank or imported account.')
        a.creditCard = z.boolean().optional().parse(input.creditCard)
        break
      }
      case 'deleteAccount': {
        const a = d.accounts.find((a) => a.id === input.id)
        check(
          a &&
            !d.demo &&
            a.source !== 'Manual' &&
            (a.source === 'CSV' ||
              (a.source === 'SimpleFIN'
                ? !d.simplefin.connected || !d.simplefin.selected.includes(a.id)
                : !d.links.some((l) => l.connected && l.id === a.item))),
          'Disconnect the bank before deleting local records.',
        )
        d.accounts = d.accounts.filter((c) => c !== a)
        d.rows = d.rows.filter((r) => r.account !== a.id)
        d.preferences.charts = d.preferences.charts.filter((c) => c.account !== a.id)
        d.reports = []
        break
      }
      case 'model': {
        const { m, key } = getModel(input)
        await grant(m.url)
        if (m.url !== d.model.url || remoteModel(m)) d.localSubscriptions = false
        d.model = m
        d.modelKey = key
        break
      }
      case 'tune': {
        check(
          agent && d.preferences.agent.configure && d.model.chat,
          'Choose an inference server and permit configuration first.',
        )
        const m = modelSchema.parse({ ...d.model, ...tuningSchema.parse(input.patch) })
        check(m.chat, 'Choose a conversation model.')
        check(
          ![m.chat, m.reasoning, m.categorization].some((id) => /(:cloud|-cloud)(:|$)/i.test(id)),
          'Only the owner can select a cloud model.',
        )
        validateModel(m)
        d.model = m
        break
      }
      case 'disableModel':
        d.localSubscriptions = false
        d.model = baseModel()
        d.modelKey = ''
        break
      case 'report': {
        const { type, start, end, title } = input
        check(start && end && start <= end && title?.trim(), 'Choose a start date, end date and title.')
        const report = makeReport(current(d), type, start, end, title)
        d.reports = [report, ...d.reports].slice(0, 200)
        result = { report }
        break
      }
      case 'deleteReport':
        d.reports = d.reports.filter((r) => r.id !== input.id)
        break
      case 'simpleSetup':
      case 'simpleList': {
        check(!d.demo && !agent, 'Unlock your personal workspace first.')
        if (name === 'simpleSetup') {
          check(!d.simpleAccess, 'Disconnect your existing SimpleFIN access first.')
          d.simpleAccess = await claimToken(input.token)
          d.simplefin = emptyFeed()
          d.simplefin.connected = true
          // Persist the one-time exchange before making another network request.
          check(base === local, 'Workspace changed during SimpleFIN setup.')
          await commit(d)
          base = local
          d = structuredClone(base)
        } else await allowBridge()
        result = await readBridge(d, 'list')
        break
      }
      case 'simpleCheck': {
        check(!agent && !d.demo, 'Unlock your personal workspace first.')
        result = await readBridge(d, 'check', undefined, z.string().parse(input.month))
        break
      }
      case 'simpleSelect':
      case 'simpleOlder':
      case 'simpleSync': {
        check(!agent && !d.demo, 'Unlock your personal workspace first.')
        const selected =
          name === 'simpleSelect'
            ? z
                .array(z.string().regex(/^sf-[a-f0-9]{64}$/))
                .min(1)
                .max(1000)
                .parse(input.selected)
            : undefined
        result = await readBridge(d, name === 'simpleOlder' ? 'older' : 'sync', selected)
        break
      }
      case 'simpleForget':
        check(!agent && !d.demo, 'Unlock your personal workspace first.')
        d.simpleAccess = ''
        d.simplefin = emptyFeed()
        break
      case 'pair': {
        check(!d.demo, 'Start a personal workspace first.')
        check(
          ['CAD', 'USD'].includes(d.preferences.currency),
          'Plaid sync is available in USD or CAD workspaces.',
        )
        const url = endpoint(input.url, input.consent, false).replace(/\/folio$/, '')
        await grant(url)
        check(input.key.trim().length >= 32, 'Enter your connector’s private pairing key.')
        d.plaid.url = url
        d.pair = input.key.trim()
        d.plaid.country = input.country
        await plaid(d, 'status')
        break
      }
      case 'unlinkConnector': {
        check(!d.plaid.pending, 'Cancel the pending session first.')
        check(
          !d.links.some((l) => l.connected) && !d.accounts.some((a) => a.source === 'Plaid'),
          'Disconnect and remove linked accounts first.',
        )
        d.pair = ''
        d.connector = ''
        d.links = []
        d.cursors = {}
        d.plaid = fresh(false).plaid
        break
      }
      case 'start':
      case 'resume':
      case 'finish':
      case 'cancel':
      case 'disconnect':
      case 'status':
        result = await plaid(d, name, input.id, input.allowDuplicate)
        if (result.waiting) return result
        break
      case 'sync':
        const activeSimple = !input.id && d.simpleAccess && d.simplefin.selected.length
        check(
          !d.links.some((l) => l.connected) || d.plaid.configured || activeSimple,
          'Pair the connector before syncing.',
        )
        result = await sync(
          d,
          d.links
            .filter((l) => d.plaid.configured && l.connected && (!input.id || input.id === l.id))
            .map((l) => l.id),
        )
        if (activeSimple) {
          const feed = await readBridge(d, 'sync')
          result.synced += feed.synced
          result.failed += feed.failed
        }
        break
      case 'tick': {
        const now = Date.now(),
          interval = d.preferences.syncHours
        const ids = d.links
          .filter(
            (l) =>
              d.plaid.configured &&
              l.connected &&
              interval &&
              now - (d.attempt || 0) > 60000 &&
              now - (Date.parse(l.synced) || 0) >
                (l.status === 'Waiting for history' ? 60000 : interval * 3600000),
          )
          .map((l) => l.id)
        if (ids.length) await sync(d, ids)
        const due =
          d.simpleAccess &&
          d.simplefin.selected.length &&
          interval &&
          now - d.simplefin.attempt >= interval * 3600000
        if (due) await readBridge(d, 'sync')
        const repair = monthToCheck(d, iso())
        if (repair) await readBridge(d, 'check', undefined, repair)
        const view = current(d)
        const count = runReports(view)
        if (!count && !ids.length && !due && !repair && d.today === iso()) return {}
        d.reports = view.reports
        d.today = iso()
        result = { count }
        break
      }
      default:
        throw new UserError('Unsupported action.')
    }
    check(base === local, 'Workspace changed during this action.')
    await commit(d)
    return { ...result, state: state() }
  } catch (e) {
    if (e instanceof z.ZodError) throw new UserError(errorText(e))
    throw e
  } finally {
    writing = false
  }
}
