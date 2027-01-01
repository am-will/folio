import { z } from 'zod'
import { allGoals, type Preferences, type Ledger } from './types.ts'
import { validKind, clean } from './finance.ts'
export class UserError extends Error {}
export function check(ok: unknown, msg: string): asserts ok {
  if (!ok) throw new UserError(msg)
}
export const safe = z
  .string()
  .trim()
  .min(1)
  .max(180)
  .refine((v) => !['__proto__', 'constructor', 'prototype'].includes(v))
export const cents = z.int().min(0).max(100_000_000_000)
export const kind = z.enum(['income', 'expense', 'refund', 'transfer'])
export const modelSchema = z.strictObject({
  provider: z.enum(['ollama', 'compatible', 'openai']),
  url: z.string().trim().min(1).max(350),
  chat: z.string().trim().max(150),
  reasoning: z.string().trim().max(150),
  categorization: z.string().trim().max(150),
  context: z.int().min(2048).max(1048576),
  temperature: z.number().min(0).max(2),
  system: z.string().max(5000),
  mode: z.enum(['auto', 'basic']),
  consent: z.boolean(),
})
// A paired agent can tune the current model installation, but it cannot
// select another network destination, API key or remote consent.
export const tuningSchema = modelSchema.omit({ provider: true, url: true, consent: true }).partial()
export const chartSchema = z.strictObject({
  id: safe,
  title: safe,
  type: z.enum(['bar', 'line', 'donut']),
  group: z.enum(['month', 'category', 'merchant', 'day']),
  metric: z.enum(['spending', 'income', 'net']),
  months: z.int().min(1).max(24),
  category: z.string().max(180),
  account: z.string().max(300),
  merchant: z.string().max(180).optional(),
  start: z.iso.date().optional(),
  end: z.iso.date().optional(),
})
export const prefsSchema = z.strictObject({
  name: z.string().trim().max(60),
  streamer: z.boolean().optional(),
  theme: z.enum(['light', 'dark', 'system']),
  currency: z.enum(['USD', 'CAD', 'GBP', 'EUR', 'AUD', 'NZD', 'CHF', 'INR', 'BRL', 'MXN']),
  institutionCount: z.int().min(1).max(25),
  goals: z.array(z.enum(allGoals)).max(20),
  budgetMethod: z.enum([
    'Automatic',
    '50/30/20',
    'Flexible spending',
    'Zero-based',
    'Savings first',
    'Custom',
  ]),
  budgets: z.record(safe, cents),
  categories: z
    .array(
      z.strictObject({
        name: safe,
        color: z.string().regex(/^#[a-f0-9]{6}$/i),
        icon: z.enum([
          'house',
          'basket',
          'fork',
          'bag',
          'car',
          'play',
          'bolt',
          'heart',
          'plane',
          'tag',
          'wallet',
          'transfer',
          'card',
          'bank',
          'money',
          'repeat',
        ]),
      }),
    )
    .min(1)
    .max(300),
  rules: z.array(z.strictObject({ merchant: safe, category: safe, kind })).max(5000),
  dismissed: z.array(z.string().max(500)).max(5000),
  recurring: z.record(safe, z.enum(['include', 'exclude'])),
  monthlySavings: cents,
  savingsGoal: cents,
  goalName: safe,
  savedAlready: cents,
  charts: z.array(chartSchema).max(35),
  schedules: z
    .array(
      z.strictObject({
        id: safe,
        title: safe,
        report: z.enum(['summary', 'recurring', 'spending', 'alerts']),
        cadence: z.enum(['daily', 'weekly', 'monthly']),
        day: z.int().min(0).max(28),
        hour: z.int().min(0).max(23),
        enabled: z.boolean(),
      }),
    )
    .max(35),
  autoLock: z.union([z.literal(0), z.literal(5), z.literal(15), z.literal(30), z.literal(60)]),
  syncHours: z.int().min(0).max(168),
  largeCharge: cents,
  overspend: z.number().min(1).max(1000),
  agent: z.strictObject({ read: z.boolean(), configure: z.boolean(), sync: z.boolean() }),
})
export function patchPrefs(data: Ledger, patch: unknown, agent = false) {
  const v = prefsSchema.partial().parse(patch)
  check(
    !agent || (!('streamer' in v) && !v.agent && !('syncHours' in v) && !('autoLock' in v) && !v.currency),
    'Only the owner can change permissions, automatic lock, sync or currency.',
  )
  const old = data.preferences
  const p: Preferences = { ...old, ...v }
  check(
    !data.accounts.length || p.currency === old.currency,
    'Currency cannot change while accounts are present.',
  )
  const names = p.categories.map((c) => c.name)
  check(new Set(names.map(clean)).size === names.length, 'Category names must be unique.')
  check(
    old.categories.every((c) => names.includes(c.name)),
    'Existing categories cannot be removed or renamed here.',
  )
  check(
    [
      ...Object.keys(p.budgets),
      ...p.rules.map((r) => r.category),
      ...p.charts.map((c) => c.category).filter(Boolean),
    ].every((n) => names.includes(n)),
    'Choose an existing category.',
  )
  check(
    p.charts.every((c) => (!c.start && !c.end) || (c.start && c.end && c.start <= c.end)),
    'Check the chart date range.',
  )
  check(
    p.charts.every((c) => !c.account || data.accounts.some((a) => a.id === c.account)),
    'Check the chart account filter.',
  )
  check(!p.syncHours || p.syncHours >= 4, 'Allow at least four hours between syncs.')
  check(
    p.schedules.every((s) => s.cadence === 'daily' || (s.cadence === 'weekly' ? s.day <= 6 : s.day >= 1)),
    'Choose a valid schedule day.',
  )
  check(
    new Set(p.schedules.map((s) => s.id)).size === p.schedules.length &&
      new Set(p.charts.map((c) => c.id)).size === p.charts.length,
    'Each saved chart or schedule needs a unique ID.',
  )
  check(
    new Set(p.rules.map((r) => clean(r.merchant))).size === p.rules.length,
    'Each merchant can have one category rule.',
  )
  data.preferences = p
}
export const editSchema = z.object({
  ids: z.array(z.string().max(600)).min(1).max(10000),
  patch: z
    .strictObject({ category: safe, kind, note: z.string().max(1000), reviewed: z.boolean() })
    .partial(),
  rule: z.boolean().optional(),
})
export function editLedger(data: Ledger, input: unknown) {
  const { ids, patch, rule } = editSchema.parse(input)
  const set = new Set(ids),
    list = data.rows.filter((r) => set.has(r.id))
  check(list.length === set.size, 'A transaction changed. Please refresh.')
  if (patch.category)
    check(
      data.preferences.categories.some((c) => c.name === patch.category),
      'Choose an existing category.',
    )
  if (!patch.kind && patch.category === 'Transfers') patch.kind = 'transfer'
  if (!patch.kind && patch.category === 'Income') patch.kind = 'income'
  for (const row of list) {
    if (patch.kind)
      check(validKind(patch.kind, row.amount), 'This type does not match the direction of the transaction.')
    Object.assign(row, patch)
    if (patch.kind || patch.category) row.manual = true
  }
  if (rule) {
    const row = list[0],
      p = data.preferences
    patchPrefs(data, {
      rules: [
        { merchant: row.name, category: row.category, kind: row.kind },
        ...p.rules.filter((r) => clean(r.merchant) !== clean(row.name)),
      ],
    })
  }
}
export const errorText = (e: unknown) =>
  e instanceof UserError
    ? e.message
    : e instanceof z.ZodError
      ? 'Check the value for ' + (e.issues[0]?.path.join(' · ') || 'this setting') + '.'
      : 'Folio couldn’t finish that request. Check the local service and try again.'
