import { halfMonthDate, entryRow, frequencies, nextDate, perYear, datesBetween } from './entries.ts'
import type { Entry, Row, Ledger, Preferences, Insight, Report, Schedule } from './types.ts'
import {
  fmt,
  shift,
  plus,
  pad,
  daysIn,
  daySpan,
  monthsTo,
  sum,
  groupBy,
  clean,
  moneys,
  rate,
  posted,
  inPeriod,
  breakdown,
  periods,
  totals,
  endOf,
} from './math.ts'
export * from './math.ts'

export function discoveries(data: Ledger, month: string, today: string) {
  const { rows, preferences: p } = data
  const { current, previous, now, then, prev, currentEnd, previousEnd } = periods(rows, month, today)
  const m = moneys(p.currency),
    out: Insight[] = []
  const add = (
    type: string,
    goal: Insight['goal'],
    title: string,
    detail: string,
    list: Row[],
    action = 'View transactions',
    key = type,
  ) => {
    const id = month + ':' + key
    if (!p.dismissed.includes(id) && p.goals.includes(goal))
      out.push({ id, type, goal, title, detail, ids: list.map((r) => r.id), action })
  }
  if (!current.length) return out
  const prior = breakdown(previous),
    groups = breakdown(current)
  const changes = groups
    .map((c) => ({ ...c, old: prior.find((x) => x.label === c.label) }))
    .filter((c) => c.old && c.old.value > 0 && c.value > 0)
    .map((c) => ({ ...c, diff: c.value - c.old!.value }))
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))
  const reduced = changes.find((c) => c.diff <= -1000)
  const period =
    fmt(prev, { month: 'long' }) +
    (previousEnd === endOf(prev) ? '' : ' through ' + Number(previousEnd.slice(-2)))
  if (reduced) {
    const c = reduced
    const label = c.label === 'Dining' ? 'dining out' : c.label.toLowerCase()
    add(
      'Spending shift',
      'reduce',
      `You spent ${m(-c.diff, true)} less on ${label}`,
      `${c.list.length} purchases totaled ${m(c.value)} this month, down from ${m(c.old!.value)} in ${period}. That’s a ${Math.round(rate(-c.diff, c.old!.value))}% drop.`,
      [...c.list, ...c.old!.list],
      'Compare spending',
    )
  }
  const allBills = recurring(rows, currentEnd, p, data.entries).filter((c) => c.active && c.included)
  const rec = allBills.filter((c) => c.entry?.frequency !== 'once')
  const increases = rec.filter(
    (c) =>
      c.changed > 0 &&
      c.list.length > 2 &&
      c.last.date.startsWith(month) &&
      c.list.at(-2)!.amount === c.list.at(-3)!.amount,
  )
  for (const c of increases.slice(0, 3)) {
    add(
      'Price change',
      'subscriptions',
      `${c.name} went up by ${m(c.changed)}`,
      `Your latest charge was ${m(c.amount)}. The previous two were ${m(c.amount - c.changed)} each. Check your plan or bill for details.`,
      c.list,
      'Review charges',
      'increase' + c.key,
    )
  }
  for (const a of possibleDuplicates(current).slice(0, 5)) {
    add(
      'Possible duplicate',
      'alerts',
      `${a.length} matching charges at ${a[0].name}`,
      `Each was ${m(-a[0].amount)} on ${fmt(a[0].date)}. They may be separate purchases. Check your receipts before disputing a charge.`,
      a,
      'Check charges',
      'dupe' + a[0].id,
    )
  }
  if (now.income > 0) {
    add(
      'Cash flow',
      'overview',
      now.net >= 0
        ? `You kept ${Math.round(now.savings)}% of your income`
        : `Spending exceeded income by ${m(-now.net, true)}`,
      `Posted income was ${m(now.income)} and net spending was ${m(now.spending)}. This excludes internal transfers and pending transactions.`,
      posted(current),
      'See cash flow',
    )
  }
  const more = changes.find((c) => c.diff > 1000)
  if (more)
    add(
      'Spending shift',
      'reduce',
      `${more.label} is up ${m(more.diff, true)}`,
      `${m(more.value)} across ${more.list.length} purchases, compared with ${m(more.old!.value)} in ${period}.`,
      [...more.list, ...more.old!.list],
      'Compare spending',
      'higher',
    )
  const small = posted(current).filter((r) => r.kind === 'expense' && r.amount < 0 && r.amount > -1500)
  if (small.length > 2)
    add(
      'Small purchases',
      'reduce',
      `Purchases under ${m(1500, true)} added up to ${m(-sum(small, (r) => r.amount), true)}`,
      `There were ${small.length} small purchases across ${new Set(small.map((r) => r.name)).size} merchants this month.`,
      small,
    )
  for (const c of groups.filter(
    (c) => p.budgets[c.label] > 0 && rate(c.value, p.budgets[c.label]) >= p.overspend,
  )) {
    add(
      'Budget check',
      'budget',
      `${c.label} reached ${Math.round(rate(c.value, p.budgets[c.label]))}% of budget`,
      `You’ve spent ${m(c.value)} of a ${m(p.budgets[c.label])} monthly target.`,
      c.list,
      'Review budget',
      'budget' + c.label,
    )
  }
  const large =
    p.largeCharge === 0
      ? []
      : posted(current).filter(
          (r) =>
            r.kind === 'expense' && -r.amount >= p.largeCharge && !rec.some((c) => c.key === clean(r.name)),
        )
  if (large.length)
    add(
      'Large purchases',
      'alerts',
      `${large.length} ${large.length === 1 ? 'charge' : 'charges'} of ${m(p.largeCharge, true)} or more`,
      'These purchases are above your review threshold and don’t match an active recurring bill.',
      large,
    )
  if (rec.length)
    add(
      'Recurring payments',
      'subscriptions',
      `${rec.length} bills repeat regularly`,
      `At current prices these total about ${m(sum(rec, (c) => c.monthly))} a month. Review the estimates and exclude any one-off purchases.`,
      rec.map((c) => c.last),
      'Review recurring',
    )
  if (now.income && p.monthlySavings)
    add(
      'Savings',
      'save',
      `${m(Math.max(0, p.monthlySavings - now.net), true)} to your monthly target`,
      `Your net cash flow is ${m(now.net)} against a savings target of ${m(p.monthlySavings)}.`,
      posted(current),
      'Review budget',
    )
  if (p.savingsGoal)
    add(
      'Goal',
      'goal',
      `${p.goalName} is ${Math.round(rate(p.savedAlready, p.savingsGoal))}% funded`,
      `You’ve recorded ${m(p.savedAlready)} of ${m(p.savingsGoal)} toward this goal.`,
      [],
      'See goals',
    )
  const debt = posted(current).filter(
    (r) => r.kind === 'expense' && /interest (charge|payment)|finance charge|loan payment/i.test(r.name),
  )
  if (debt.length)
    add(
      'Debt',
      'debt',
      `${m(totals(debt).spending)} in possible debt costs`,
      'These descriptions mention interest, a finance charge or a loan payment. Review them before treating them as debt expenses.',
      debt,
    )
  const upcoming = nextFortnight(allBills, currentEnd)
  if (upcoming.length)
    add(
      'Upcoming bills',
      'forecast',
      `${m(
        sum(upcoming, (c) => c.amount),
        true,
      )} expected over the next 14 days`,
      `Based on ${upcoming.length} recurring charges as of ${fmt(currentEnd)}. Amounts and dates can vary.`,
      [...new Set(upcoming.map((c) => c.last))],
      'Review recurring',
    )
  if (now.spending > 0 && groups[0])
    add(
      'Top category',
      'overview',
      `${groups[0].label} leads your spending`,
      `At ${m(groups[0].value)}, this is ${Math.round(rate(groups[0].value, now.spending))}% of net spending.${then.spending ? ' Total spending was ' + m(then.spending) + ' in ' + period + '.' : ''}`,
      groups[0].list,
    )
  return out
}

export function makeReport(
  data: Ledger,
  report: Schedule['report'],
  start: string,
  end: string,
  title: string,
): Report {
  const list = posted(inPeriod(data.rows, start, end)),
    totalsNow = totals(list),
    days = daySpan(start, end) + 1
  const previous = posted(inPeriod(data.rows, plus(start, -days), plus(start, -1)))
  const m = moneys(data.preferences.currency)
  let evidence = list
  const lines: string[] = []
  if (report === 'summary' || report === 'spending') {
    lines.push(`Spending was ${m(totalsNow.spending)} after refunds.`)
    if (report === 'summary')
      lines.push(`Income was ${m(totalsNow.income)}, for a net cash flow of ${m(totalsNow.net)}.`)
    if (previous.length)
      lines.push(`In the preceding ${days} days, spending was ${m(totals(previous).spending)}.`)
    for (const c of breakdown(list).slice(0, 8))
      lines.push(`${c.label} · ${m(c.value)} across ${c.list.length} transactions`)
  } else if (report === 'recurring') {
    const rec = recurring(data.rows, end, data.preferences, data.entries).filter(
      (c) => c.active && c.included && c.entry?.frequency !== 'once',
    )
    lines.push(
      `${rec.length} recurring items as of ${fmt(end)}, estimated at ${m(sum(rec, (c) => c.monthly))} per month.`,
    )
    evidence = rec.flatMap((c) => c.list)
    for (const c of rec) lines.push(`${c.name} · ${m(c.amount)} · ${c.cadence} · expected ${fmt(c.next)}`)
  } else {
    const dupes = possibleDuplicates(list),
      large =
        data.preferences.largeCharge === 0
          ? []
          : list.filter((r) => r.kind === 'expense' && -r.amount >= data.preferences.largeCharge)
    evidence = [...new Set([...dupes.flat(), ...large])]
    lines.push(
      `${dupes.length} possible duplicate groups and ${large.length} purchases of at least ${m(data.preferences.largeCharge)}.`,
    )
    for (const r of evidence.slice(0, 15)) lines.push(`${fmt(r.date)} · ${r.name} · ${m(-r.amount)}`)
  }
  if (!list.length)
    lines.push('There are no posted purchases or income for this period. Check account coverage.')
  return {
    id: crypto.randomUUID(),
    title,
    start,
    end,
    created: new Date().toISOString(),
    lines,
    ids: evidence.map((r) => r.id),
  }
}

export type Recurring = {
  entry?: Entry
  name: string
  key: string
  list: Row[]
  last: Row
  next: string
  amount: number
  monthly: number
  cadence: string
  changed: number
  confidence: string
  active: boolean
  included: boolean
}
export function recurring(rows: Row[], until: string, p: Preferences, entries: Entry[] = []) {
  const results: Recurring[] = []
  const manual = groupBy(
    rows.filter((r) => r.entryId && r.date <= until),
    (r) => r.entryId!,
  )
  for (const e of entries) {
    if (e.kind !== 'expense') continue
    const next = nextDate(e, until)
    if (!next) continue
    const list = (manual.get(e.id) || []).sort((a, b) => a.date.localeCompare(b.date))
    results.push({
      entry: e,
      key: e.id,
      name: e.name,
      list,
      last: list.at(-1) || entryRow(e, next),
      next,
      amount: e.amount,
      monthly: Math.round((e.amount * perYear[e.frequency]) / 12),
      cadence: frequencies[e.frequency],
      changed: 0,
      confidence: 'Confirmed',
      active: true,
      included: true,
    })
  }
  for (const [key, list] of groupBy(
    rows.filter((r) => !r.entryId && r.date <= until && !r.pending && r.kind === 'expense' && r.amount < 0),
    (r) => clean(r.name),
  )) {
    const included = p.recurring[key] !== 'exclude',
      forced = p.recurring[key] === 'include'
    if (list.length < 2 && !forced) continue
    list.sort((a, b) => a.date.localeCompare(b.date))
    const last = list.at(-1)!,
      recent = list.slice(-7)
    const gaps = recent.slice(1).map((r, i) => daySpan(recent[i].date, r.date))
    const options = [
      { name: 'Weekly', days: 7, margin: 1, factor: 52 / 12 },
      { name: 'Biweekly', days: 14, margin: 2, factor: 26 / 12 },
      { name: 'Monthly', days: 30, margin: 4, factor: 1 },
      { name: 'Quarterly', days: 91, margin: 8, factor: 1 / 3 },
      { name: 'Annual', days: 365, margin: 14, factor: 1 / 12 },
    ]
    const twiceMonthly =
      recent.length >= 4 && recent.every((r, i) => r.date === halfMonthDate(recent[0].date, i))
    const cadence = twiceMonthly
      ? { name: frequencies.semimonthly, days: 15, margin: 2, factor: 2 }
      : options.find(
          (c) =>
            gaps.length &&
            gaps.filter((g) => Math.abs(g - c.days) <= c.margin).length >= Math.ceil(gaps.length * 0.75),
        )
    const stable =
      recent.filter((r) => Math.abs(r.amount / last.amount - 1) < 0.25).length >=
      Math.ceil(recent.length * 0.6)
    if (
      !forced &&
      (!cadence ||
        (!stable && !['Housing', 'Bills & utilities'].includes(last.category)) ||
        (list.length < 3 && list[0].amount !== last.amount))
    )
      continue
    const c = cadence || options[2]
    const month = shift(last.date, Math.round(c.days / 30))
    // A charge on the 31st moves to February's last day, then back to
    // the 31st. Preserve the established day when short months intervene.
    const days = recent.map((r) => Number(r.date.slice(-2)))
    const preferred = Math.max(...days)
    const monthDay = recent.every((r, i) => days[i] === Math.min(preferred, daysIn(r.date.slice(0, 7))))
      ? preferred
      : days.at(-1)!
    const next = twiceMonthly
      ? halfMonthDate(last.date, 1)
      : c.days < 30
        ? plus(last.date, c.days)
        : month + '-' + pad(Math.min(monthDay, daysIn(month)))
    results.push({
      name: last.name,
      key,
      list,
      last,
      next,
      amount: -last.amount,
      monthly: Math.round(-last.amount * c.factor),
      cadence: c.name,
      changed: (list.at(-2)?.amount ?? last.amount) - last.amount,
      confidence: forced ? 'Confirmed' : list.length >= 3 && stable ? 'High' : 'Possible',
      active: daySpan(next, until) <= c.margin + 3,
      included,
    })
  }
  return results.sort((a, b) => a.next.localeCompare(b.next))
}
export function nextFortnight(items: Recurring[], after: string) {
  const end = plus(after, 14),
    events: Recurring[] = []
  for (const item of items) {
    if (!item.included || !item.active) continue
    if (item.entry) {
      for (const next of datesBetween(item.entry, plus(after, 1), end)) events.push({ ...item, next })
      continue
    }
    if (item.next > after && item.next <= end) events.push(item)
    if (item.cadence === frequencies.semimonthly) {
      for (let i = 1; ; i++) {
        const next = halfMonthDate(item.next, i)
        if (next > end) break
        if (next > after) events.push({ ...item, next })
      }
    }
    // A weekly bill can land twice in this forecast window.
    const interval = item.cadence === 'Weekly' ? 7 : item.cadence === 'Biweekly' ? 14 : 0
    if (interval)
      for (let next = plus(item.next, interval); next <= end; next = plus(next, interval)) {
        if (next > after) events.push({ ...item, next })
      }
  }
  return events.sort((a, b) => a.next.localeCompare(b.next))
}
export function possibleDuplicates(rows: Row[]) {
  return [
    ...groupBy(
      posted(rows).filter((r) => r.kind === 'expense'),
      (r) => [clean(r.name), r.date, r.amount].join('|'),
    ).values(),
  ].filter((a) => a.length > 1)
}
export function typical(rows: Row[], month: string) {
  const history = monthsTo(shift(month, -1), 3)
    .map((m) => posted(rows.filter((r) => r.date.startsWith(m))))
    .filter((g) => g.length)
  const baseline = history.length ? history : [posted(rows.filter((r) => r.date.startsWith(month)))]
  const spending = breakdown(baseline.flat()).filter((c) => c.value > 0)
  return {
    months: history.length,
    income: Math.round(totals(baseline.flat()).income / baseline.length),
    average: Math.round(totals(baseline.flat()).spending / baseline.length),
    categories: spending.map((c) => ({ ...c, value: Math.round(c.value / baseline.length) })),
  }
}
export function plan(rows: Row[], month: string, method: string, target: number) {
  const { income, categories } = typical(rows, month)
  const fixed = ['Housing', 'Groceries', 'Transport', 'Health', 'Bills & utilities']
  const needs = categories.filter((c) => fixed.includes(c.label))
  const wants = categories.filter((c) => !fixed.includes(c.label))
  const necessities = sum(needs, (c) => c.value)
  const available = Math.max(0, income - target)
  const amounts = new Map(categories.map((c) => [c.label, c.value]))
  // Round cumulative shares so the sum matches the pool down to the last cent.
  function allocate(group: typeof categories, pool: number) {
    const total = sum(group, (c) => c.value)
    let weight = 0,
      assigned = 0
    for (const c of group) {
      weight += c.value
      const next = Math.round(pool * (weight / total))
      amounts.set(c.label, next - assigned)
      assigned = next
    }
  }
  if (method === '50/30/20') {
    const needsPool = Math.round(income * 0.5)
    allocate(needs, needsPool)
    allocate(wants, income - Math.round(income * 0.2) - needsPool)
  }
  if (method === 'Zero-based') allocate(categories, available)
  if (method === 'Flexible spending') allocate(wants, Math.max(0, income - necessities))
  if (method === 'Savings first') {
    allocate(needs, Math.min(necessities, available))
    // Leave unneeded income unallocated instead of inflating discretionary limits.
    allocate(
      wants,
      Math.min(
        sum(wants, (c) => c.value),
        Math.max(0, available - necessities),
      ),
    )
  }
  return Object.fromEntries(amounts)
}
