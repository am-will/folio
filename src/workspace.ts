import { entrySchema } from './entries.ts'
import { manualAccount } from '../shared/entries.ts'
import { clean } from '../shared/math.ts'
import { z } from 'zod'
import { prefsSchema, modelSchema, kind, check, patchPrefs, UserError } from '../shared/validate.ts'
import { defaults, emptyFeed, type State } from '../shared/types.ts'
import { endpoint } from './network.ts'

export type Local = State & {
  categoryVersion?: number
  simpleAccess: string
  simpleRequests: number[]
  modelKey: string
  pair: string
  connector: string
  cursors: Record<string, string>
  attempt?: number
}
export const connection = z.object({
  id: z.uuid(),
  name: z.string(),
  connected: z.boolean(),
  synced: z.string(),
  status: z.string(),
  error: z.string(),
})
export const record = z.object({
  id: z.string(),
  account: z.string(),
  date: z.iso.date(),
  name: z.string().max(180),
  amount: z.int(),
  category: z.string(),
  kind,
  pending: z.boolean(),
  replaces: z.string().optional(),
})
export const account = z.object({
  id: z.string(),
  item: z.uuid(),
  bank: z.string(),
  name: z.string(),
  source: z.literal('Plaid'),
  mask: z.string(),
  currency: z.string(),
})
const personal = z.object({
  localSubscriptions: z.boolean().default(false),
  categoryVersion: z.literal(2).optional(),
  entries: z.array(entrySchema).default([]),
  preferences: prefsSchema.extend({ autoLock: prefsSchema.shape.autoLock.default(15) }),
  simpleAccess: z.string().max(4096).default(''),
  simpleRequests: z.array(z.int()).max(24).default([]),
  simplefin: z
    .object({
      lastCheck: z
        .object({
          month: z.string(),
          at: z.int(),
          added: z.int(),
          failed: z.boolean(),
          warning: z.string(),
          accounts: z.array(
            z.object({
              id: z.string(),
              first: z.string(),
              last: z.string(),
              debits: z.int(),
              credits: z.int(),
              pending: z.int(),
              outside: z.int(),
              total: z.int(),
            }),
          ),
        })
        .optional(),
      selected: z.array(z.string().regex(/^sf-[0-9a-f]{64}$/)),
      connected: z.boolean(),
      synced: z.int(),
      earliest: z.int(),
      attempt: z.int(),
      error: z.string(),
    })
    .default(emptyFeed),
  model: modelSchema,
  modelKey: z.string(),
  pair: z.string(),
  cursors: z.record(z.string(), z.string()),
  attempt: z.int().optional(),
  connector: z.union([z.uuid(), z.literal('')]),
  today: z.iso.date(),
  rev: z.int().nonnegative(),
  hasKey: z.boolean(),
  demo: z.literal(false),
  accounts: z.array(
    account.extend({
      creditCard: z.boolean().optional(),
      item: z.uuid().optional(),
      source: z.enum(['CSV', 'Plaid', 'SimpleFIN', 'Manual']),
    }),
  ),
  rows: z.array(
    record.omit({ replaces: true }).extend({
      note: z.string().max(1000).optional(),
      bankHint: z.enum(['card', 'deposit', 'mortgage']).optional(),
      subscriptionCheck: z.enum(['yes', 'once', 'repeat']).optional(),
      manual: z.boolean().optional(),
      reviewed: z.boolean().optional(),
      pending: z.boolean().optional(),
    }),
  ),
  links: z.array(connection),
  reports: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      start: z.iso.date(),
      end: z.iso.date(),
      created: z.string(),
      lines: z.array(z.string()),
      ids: z.array(z.string()),
    }),
  ),
  plaid: z.object({
    configured: z.boolean(),
    env: z.enum(['sandbox', 'production']),
    used: z.int(),
    country: z.enum(['US', 'CA']),
    pending: z.boolean(),
    url: z.string().optional(),
  }),
})
// Validate the complete decoded workspace before installing a restored backup.
export function readWorkspace(raw: unknown): Local {
  const result = personal.safeParse(raw)
  if (!result.success)
    throw new UserError('This workspace is incomplete or from an incompatible version of Folio.')
  const d = result.data
  d.simplefin.connected = !!d.simpleAccess
  if (!d.categoryVersion) {
    const p = d.preferences
    const old = p.categories.find((c) => c.name === 'Entertainment')
    const existing = p.categories.find((c) => clean(c.name) === 'subscriptions')
    if (old) {
      const keys = new Set([old.name, existing?.name])
      if (existing) p.categories = p.categories.filter((c) => c !== old)
      const target = existing || old
      target.name = 'Subscriptions'
      if (!existing) target.icon = 'repeat'
      for (const list of [d.rows, d.entries, p.rules, p.charts])
        for (const item of list) if (keys.has(item.category)) item.category = target.name
      let total = 0,
        found = false
      for (const key of keys)
        if (key && Object.hasOwn(p.budgets, key)) {
          total += p.budgets[key]
          delete p.budgets[key]
          found = true
        }
      if (found) p.budgets[target.name] = total
    }
    d.categoryVersion = 2
  }
  const accounts = new Set(d.accounts.map((a) => a.id)),
    categories = new Set(d.preferences.categories.map((c) => c.name))
  check(
    accounts.size === d.accounts.length && new Set(d.rows.map((r) => r.id)).size === d.rows.length,
    'Duplicate record IDs in this workspace.',
  )
  check(
    d.accounts.every((a) => a.currency === d.preferences.currency) &&
      d.rows.every((r) => accounts.has(r.account) && categories.has(r.category)),
    'Some records have an unknown account, currency or category.',
  )
  check(
    new Set(d.entries.map((e) => e.id)).size === d.entries.length &&
      d.accounts.every((a) => (a.source === 'Manual') === (a.id === manualAccount)) &&
      d.rows.every((r) => r.account !== manualAccount) &&
      d.entries.every((e) => accounts.has(manualAccount) && categories.has(e.category)),
    'Invalid manual entries.',
  )
  if (d.plaid.url) endpoint(d.plaid.url, true, false)
  endpoint(d.model.url, true)
  const baseline = defaults()
  baseline.currency = d.preferences.currency
  patchPrefs({ ...d, preferences: baseline }, d.preferences)
  return d
}
