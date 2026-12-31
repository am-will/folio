import { z } from 'zod'
import type { Entry, Ledger } from '../shared/types.ts'
import { check, safe, cents } from '../shared/validate.ts'
import { datesBetween, halfMonthDate, manualAccount } from '../shared/entries.ts'

const date = z.iso
  .date()
  .min(10)
  .refine((s) => s >= '1900-01-01' && s <= '2199-12-31')
const fields = z.strictObject({
  kind: z.enum(['expense', 'income']),
  name: safe,
  amount: cents.positive(),
  category: safe,
  start: date,
  end: z.union([date, z.literal('')]),
  frequency: z.enum(['once', 'weekly', 'biweekly', 'semimonthly', 'monthly', 'quarterly', 'yearly']),
  note: z.string().trim().max(1000),
})
export const entrySchema = fields
  .extend({ id: z.uuid(), skipped: z.array(date) })
  .refine((e) => !e.end || (e.frequency !== 'once' && e.end >= e.start))

export function changeEntry(d: Ledger, input: unknown, today: string) {
  const { action, id, day, values } = z
    .strictObject({
      action: z.enum(['save', 'remove', 'stop']),
      id: z.uuid().optional(),
      day: date.optional(),
      values: fields.optional(),
    })
    .parse(input)
  const entries = (d.entries ??= [])
  const old = entries.find((e) => e.id === id)
  check(!id || old, 'This entry changed. Please reopen it.')
  if (day) {
    check(
      old && old.frequency !== 'once' && datesBetween(old, day, day).length && day <= today,
      'This occurrence changed. Please reopen it.',
    )
  }
  if (action === 'stop') {
    check(
      old && old.frequency !== 'once' && old.start <= today && !day && (!old.end || old.end > today),
      'This schedule is not active.',
    )
    old.end = today
    return
  }
  let next: Entry | undefined
  if (action === 'save') {
    check(values && (!day || values.frequency === 'once'), 'Check the transaction details.')
    check(
      d.preferences.categories.some((c) => c.name === values.category),
      'Choose an existing category.',
    )
    check(!values.end || values.end >= values.start, 'The end date must be on or after the first payment.')
    if (values.frequency === 'semimonthly')
      check(
        !values.end || values.end >= halfMonthDate(values.start),
        'Choose an end date that includes at least one payment.',
      )
    next = entrySchema.parse({
      ...values,
      id: day || !id ? crypto.randomUUID() : id,
      skipped: day || values.frequency === 'once' ? [] : old?.skipped || [],
    })
  } else check(old, 'Choose a manual entry first.')
  if (day && old) old.skipped.push(day)
  else if (old) entries.splice(entries.indexOf(old), 1)
  if (next) entries.push(next)
  if (entries.length && !d.accounts.some((a) => a.id === manualAccount)) {
    d.accounts.push({
      id: manualAccount,
      source: 'Manual',
      bank: 'Entered by you',
      name: 'Manual entries',
      mask: '',
      currency: d.preferences.currency,
    })
  }
  return next
}
