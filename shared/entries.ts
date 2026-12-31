import type { Entry, Ledger, Row } from './types.ts'
import { daySpan, daysIn, pad, plus, shift } from './math.ts'

export const manualAccount = 'folio-manual'
export const frequencies = {
  once: 'One time',
  weekly: 'Weekly',
  biweekly: 'Every two weeks',
  semimonthly: 'Twice monthly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
}
export const perYear = {
  once: 0,
  weekly: 52,
  biweekly: 26,
  semimonthly: 24,
  monthly: 12,
  quarterly: 4,
  yearly: 1,
}

// Always anchor to the first payment, so a short February cannot move future payments.
export function halfMonthDate(start: string, index = 0) {
  const slot = index + (+start.slice(-2) > 15 ? 1 : 0)
  const month = shift(start, Math.floor(slot / 2))
  return month + '-' + (slot % 2 ? daysIn(month) : 15)
}
function occurrence(e: Entry, index: number) {
  if (e.frequency === 'semimonthly') return halfMonthDate(e.start, index)
  if (index === 0) return e.start
  if (e.frequency === 'once') return ''
  if (e.frequency === 'weekly' || e.frequency === 'biweekly')
    return plus(e.start, index * (e.frequency === 'weekly' ? 7 : 14))
  const month = shift(e.start, index * { monthly: 1, quarterly: 3, yearly: 12 }[e.frequency])
  return month + '-' + pad(Math.min(Number(e.start.slice(-2)), daysIn(month)))
}
export function datesBetween(e: Entry, from: string, until: string, limit = Infinity) {
  const end = e.end && e.end < until ? e.end : until
  const dates: string[] = []
  if (end < from || end < e.start) return dates
  const skip = new Set(e.skipped)
  const months = (+from.slice(0, 4) - +e.start.slice(0, 4)) * 12 + (+from.slice(5, 7) - +e.start.slice(5, 7))
  const offset =
    e.frequency === 'once'
      ? 0
      : e.frequency === 'weekly' || e.frequency === 'biweekly'
        ? daySpan(e.start, from) / (e.frequency === 'weekly' ? 7 : 14)
        : e.frequency === 'semimonthly'
          ? months * 2 - 1
          : months / { monthly: 1, quarterly: 3, yearly: 12 }[e.frequency]
  for (let i = Math.max(0, Math.floor(offset)); dates.length < limit; i++) {
    const day = occurrence(e, i)
    if (!day || day > end) break
    if (day >= from && !skip.has(day)) dates.push(day)
  }
  return dates
}
export function nextDate(e: Entry, after: string) {
  return datesBetween(e, plus(after, 1), '2200-12-31', 1)[0] || ''
}
export function entryRow(e: Entry, date: string): Row {
  return {
    id: 'entry-' + e.id + '-' + date,
    entryId: e.id,
    name: e.name,
    date,
    category: e.category,
    account: manualAccount,
    amount: e.kind === 'income' ? e.amount : -e.amount,
    kind: e.kind,
    note: e.note,
    manual: true,
    reviewed: true,
  }
}
// The encrypted workspace stores the schedule once. Project only dates already due,
// so neither repeated syncs nor time spent offline can cause missing or duplicate rows.
export function withEntries(d: Ledger, today: string) {
  if (!d.entries?.length) return d.rows
  return [
    ...d.rows,
    ...d.entries.flatMap((e) => datesBetween(e, e.start, today).map((date) => entryRow(e, date))),
  ]
}
