import { clean, groupBy } from '../shared/math.ts'
import { recurring } from '../shared/finance.ts'
import type { Ledger, Row } from '../shared/types.ts'

// Give the model only merchant labels and coarse cadence, never raw ledger records.
export function candidates(data: Ledger, today: string) {
  const rules = new Set(data.preferences.rules.map((r) => clean(r.merchant)))
  const eligible = data.rows.filter(
    (r) =>
      !r.entryId &&
      !r.manual &&
      !r.pending &&
      r.kind === 'expense' &&
      r.date <= today &&
      !rules.has(clean(r.name)) &&
      !['Housing', 'Transfers', 'Income', 'Subscriptions'].includes(r.category),
  )
  const repeats = new Map(
    recurring(eligible, today, data.preferences)
      .filter((r) => r.included)
      .map((r) => [r.key, r.cadence]),
  )
  return [...groupBy(eligible, (r) => clean(r.name))]
    .flatMap(([key, rows]) => {
      const cadence = repeats.get(key) || ''
      const wanted = rows.filter((r) => !r.subscriptionCheck || (cadence && r.subscriptionCheck === 'once'))
      if (
        !wanted.length ||
        (!cadence && !rows.some((r) => r.category === 'Other' || r.category === 'Bills & utilities'))
      )
        return []
      const merchant = key
        .replace(/https?:\/\/\S+|\S+@\S+|\d{4,}/g, ' ')
        .trim()
        .slice(0, 80)
      if (!merchant) return []
      return [{ merchant, cadence, rows: wanted }]
    })
    .sort((a, b) => Number(!!b.cadence) - Number(!!a.cadence))
}
export function applyChecks(batch: ReturnType<typeof candidates>, hits: number[], rows: Row[]) {
  const labels = new Map<string, 'once' | 'repeat' | 'yes'>()
  batch.forEach(({ rows, cadence }, i) => {
    for (const r of rows) labels.set(r.id, hits.includes(i) ? 'yes' : cadence ? 'repeat' : 'once')
  })
  for (const row of rows) {
    const value = labels.get(row.id)
    if (value && !row.manual) row.subscriptionCheck = value
  }
}
