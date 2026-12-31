import { manualAccount } from './entries.ts'
import type { Message, Ledger, ChartSpec } from './types.ts'
import { defaultChart } from './types.ts'
import {
  fmt,
  shift,
  plus,
  endOf,
  daySpan,
  totals,
  posted,
  breakdown,
  recurring,
  nextFortnight,
  possibleDuplicates,
  discoveries,
  inPeriod,
  moneys,
  sum,
  clean,
  plan,
  isSpend,
} from './finance.ts'
export const topics = [
  'summary',
  'comparison',
  'recurring',
  'duplicates',
  'budget',
  'merchants',
  'transactions',
  'trend',
  'savings',
  'insights',
  'upcoming',
] as const
export type Query = {
  topic: (typeof topics)[number]
  start: string
  end: string
  merchant?: string
  category?: string
  account?: string
  metric?: ChartSpec['metric']
  chart?: ChartSpec['type']
}
const aliases: Record<string, string[]> = {
  Dining: ['restaurant', 'takeout', 'eating out', 'dining', 'delivery'],
  Groceries: ['grocery', 'groceries'],
  Transport: ['transport', 'gas', 'rideshare'],
  Housing: ['rent', 'housing'],
  Shopping: ['shopping'],
  Subscriptions: ['subscription'],
  'Bills & utilities': ['utilities'],
  Travel: ['travel', 'trips'],
}
const monthWords = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
]
export function interpret(q: string, data: Ledger, month: string, today: string, previous = ''): Query {
  const text = clean(q)
  const t = (re: RegExp) => re.test(text)
  const topic =
    t(/recurr|bills/) || (t(/subscription/) && !t(/spent|spend|paid|charges|transactions|cost me/))
      ? t(/next|coming|upcoming/)
        ? 'upcoming'
        : 'recurring'
      : t(/duplicate|charged twice/)
        ? 'duplicates'
        : t(/budget|limit/)
          ? 'budget'
          : t(/compare|more|less|change|why|difference/)
            ? 'comparison'
            : t(/trend|months|year|graph|chart/)
              ? 'trend'
              : t(/merchant|stores/)
                ? 'merchants'
                : t(/savings|save|cut back|reduce spending/)
                  ? 'savings'
                  : t(/insight|unusual|review|noticed/)
                    ? 'insights'
                    : t(/transactions|charges|largest|purchases/)
                      ? 'transactions'
                      : 'summary'
  let m = t(/last month|previous month/) && topic !== 'comparison' ? shift(month, -1) : month
  const word = monthWords.findIndex((w) => new RegExp('\\b(' + w + '|' + w.slice(0, 3) + ')\\b').test(text))
  if (word >= 0)
    m = (text.match(/\b20\d\d\b/)?.[0] || month.slice(0, 4)) + '-' + String(word + 1).padStart(2, '0')
  if (word >= 0 && m > today.slice(0, 7)) m = shift(m, -12)
  let end = today.startsWith(m) ? today : endOf(m)
  const n =
    Number(text.match(/\b(\d+)\s+months?/)?.[1]) ||
    (t(/three months/) ? 3 : t(/twelve months/) ? 12 : t(/six months/) ? 6 : 0)
  let start =
    shift(m, 1 - (Math.min(n, 24) || (topic === 'trend' && !t(/categor|pie|donut|this month/) ? 6 : 1))) +
    '-01'
  if (t(/this year|year to date|ytd/)) start = m.slice(0, 4) + '-01-01'
  if (t(/last year/)) {
    start = Number(m.slice(0, 4)) - 1 + '-01-01'
    end = start.slice(0, 4) + '-12-31'
  }
  if (t(/all time|all records|ever\b/)) {
    start = data.rows.reduce((d, r) => (r.date < d ? r.date : d), today)
    end = today
  }
  const days = text.match(/\b(\d+)\s+days?/)
  if (days) start = plus(end, 1 - (Math.min(730, Number(days[1])) || 7))
  if (t(/this week|last week/)) {
    const monday = plus(end, -((new Date(end + 'T12:00:00').getDay() + 6) % 7))
    if (t(/last week/)) {
      start = plus(monday, -7)
      end = plus(monday, -1)
    } else start = monday
  }
  const dates = text.match(/\d{4}-\d\d-\d\d/g)
  if (dates?.length && dates.every((d) => !isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d))) {
    start = dates[0]
    end = dates[1] || start
    if (start > end) [start, end] = [end, start]
  }
  const prior =
    /^(and|how about|what about|show me those|which ones|break (that|it) down)/.test(text) && previous
      ? interpret(previous, data, month, today)
      : null
  const merchant = [...new Set(data.rows.map((r) => r.name))]
    .sort((a, b) => b.length - a.length)
    .find((n) => clean(n).length >= 3 && text.includes(clean(n)))
  const category = data.preferences.categories.find((c) =>
    [clean(c.name), ...(aliases[c.name] || [])].some((n) => text.includes(n)),
  )?.name
  const filter = merchant
    ? { merchant }
    : category
      ? { category }
      : prior
        ? { merchant: prior.merchant, category: prior.category }
        : {}
  const metric = t(/cash flow|net\b/) ? 'net' : t(/income|earn/) ? 'income' : 'spending'
  const chart = t(/donut|pie chart/)
    ? 'donut'
    : t(/bar chart/)
      ? 'bar'
      : t(/graph|plot|line chart/)
        ? 'line'
        : undefined
  return { topic, start, end, ...filter, metric, chart }
}
export function analyse(query: Query, data: Ledger): Message {
  const { start, end, topic, merchant, category, account } = query,
    metric = query.metric || 'spending'
  const p = data.preferences,
    month = end.slice(0, 7),
    m = moneys(p.currency)
  const filtered = data.rows.filter(
    (r) =>
      (!category || clean(r.category) === clean(category)) &&
      (!merchant || clean(r.name).includes(clean(merchant))) &&
      (!account || r.account === account),
  )
  const list = posted(inPeriod(filtered, start, end)),
    t = totals(list),
    group = breakdown(list, (r) => (topic === 'merchants' ? r.name : r.category), metric)
  const what = merchant || category || '',
    title =
      (what ? what + ' · ' : '') +
      fmt(start) +
      ' – ' +
      fmt(end, { month: 'short', day: 'numeric', year: 'numeric' })
  let source = list,
    text = '',
    chart: ChartSpec | undefined
  const scope = `${title}\n\n`
  if (topic === 'recurring' || topic === 'upcoming') {
    const entries = data.entries?.filter(
      (e) =>
        (!account || account === manualAccount) &&
        (!merchant || clean(e.name).includes(clean(merchant))) &&
        (!category || clean(e.category) === clean(category)),
    )
    const streams = recurring(filtered, end, p, entries).filter(
      (c) => c.active && c.included && (topic === 'upcoming' || c.entry?.frequency !== 'once'),
    )
    const bills = topic === 'recurring' ? streams : nextFortnight(streams, end)
    source = [...new Set(bills.flatMap((b) => b.list))]
    const cost = sum(bills, (b) => b.monthly)
    text =
      topic === 'recurring'
        ? `As of ${fmt(end)}, ${bills.length} recurring charges add up to about ${m(cost)} a month, or ${m(cost * 12)} per year. These include regular bills.`
        : `I expect ${m(sum(bills, (b) => b.amount))} across ${bills.length} bills in the 14 days after ${fmt(end)}.`
    text +=
      '\n\n' +
      bills
        .slice(0, 15)
        .map((c) => `• ${c.name} · ${m(c.amount)} · ${c.cadence.toLowerCase()} · expected ${fmt(c.next)}`)
        .join('\n')
  } else if (topic === 'duplicates') {
    const dup = possibleDuplicates(list)
    source = dup.flat()
    text =
      scope +
      (dup.length
        ? `I found ${dup.length} possible duplicate groups. Check these against your receipts.\n\n` +
          dup.map((d) => `• ${d[0].name} · ${fmt(d[0].date)} · ${d.length} × ${m(-d[0].amount)}`).join('\n')
        : 'No posted charges matched on merchant, date and amount.')
  } else if (topic === 'insights') {
    const findings = discoveries({ ...data, rows: filtered }, month, end).slice(0, 4)
    text = findings.map((c) => c.title + '. ' + c.detail).join('\n\n') || 'No new findings for this period.'
    source = filtered.filter((r) => findings.some((f) => f.ids.includes(r.id)))
  } else if (!list.length) {
    text =
      scope +
      'I don’t see matching posted activity for this period. Try another date range or check the linked accounts.'
  } else if (topic === 'comparison') {
    const prev = shift(month, -1)
    const prior =
      start === month + '-01'
        ? inPeriod(
            filtered,
            prev + '-01',
            end === endOf(month) ? endOf(prev) : [endOf(prev), prev + end.slice(7)].sort()[0],
          )
        : inPeriod(filtered, plus(start, -daySpan(start, end) - 1), plus(start, -1))
    const old = totals(prior),
      diff = t[metric] - old[metric],
      prevCats = breakdown(prior, (r) => r.category, metric)
    const delta = [...new Set([...group, ...prevCats].map((d) => d.label))]
      .map((label) => ({
        label,
        change:
          (group.find((d) => d.label === label)?.value || 0) -
          (prevCats.find((d) => d.label === label)?.value || 0),
      }))
      .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
    source = posted([...list, ...prior])
    text =
      scope +
      (posted(prior).length
        ? `${metric === 'net' ? 'Net cash flow' : metric === 'income' ? 'Income' : 'Spending'} was ${m(t[metric])}, ${m(Math.abs(diff))} ${diff >= 0 ? 'higher' : 'lower'} than the prior period (${m(old[metric])}).\n\nLargest changes\n` +
          delta
            .slice(0, 5)
            .map((c) => `• ${c.label} · ${c.change >= 0 ? '+' : ''}${m(c.change)}`)
            .join('\n')
        : 'I don’t have enough activity from the prior period to make a comparison.')
  } else if (topic === 'budget') {
    const configured = Object.keys(p.budgets).length > 0
    const targets = configured ? p.budgets : plan(data.rows, month, 'Automatic', 0)
    text =
      scope +
      (configured
        ? 'Spending against your monthly targets'
        : 'Suggested monthly targets based on your recent spending') +
      '\n\n' +
      Object.entries(targets)
        .filter(([name]) => !category || category === name)
        .map(([k, v]) => `• ${k} · ${m(totals(list.filter((r) => r.category === k)).spending)} of ${m(v)}`)
        .join('\n')
  } else if (topic === 'transactions') {
    source = [...list].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
    text =
      scope +
      'Largest transactions\n\n' +
      source
        .slice(0, 8)
        .map((r) => `• ${fmt(r.date)} · ${r.name} · ${m(r.amount)}`)
        .join('\n')
  } else if (topic === 'savings') {
    text =
      scope +
      `Net cash flow was ${m(t.net)}${t.income > 0 ? ', or ' + t.savings.toFixed(1) + '% of income' : ''}. ` +
      (p.monthlySavings ? `Your monthly target is ${m(p.monthlySavings)}.` : '') +
      '\n\n' +
      group
        .filter((g) => !['Housing', 'Health', 'Bills & utilities'].includes(g.label) && g.value > 0)
        .slice(0, 3)
        .map(
          (g) =>
            `• Reducing ${g.label.toLowerCase()} by 10% would free up ${m(Math.round(g.value * 0.1))} over a similar period.`,
        )
        .join('\n')
  } else {
    const focus = (!!what || topic === 'merchants') && metric === 'spending'
    if (focus) source = list.filter(isSpend)
    text =
      scope +
      (focus
        ? `Net spending was ${m(t.spending)} across ${source.length} posted transactions.`
        : `You received ${m(t.income)} and spent ${m(t.spending)} after refunds. Net cash flow was ${m(t.net)}.`)
    if (group.length)
      text +=
        '\n\n' +
        (topic === 'merchants' ? 'Top merchants' : 'By category') +
        '\n' +
        group
          .slice(0, 6)
          .map((g) => `• ${g.label} · ${m(g.value)}`)
          .join('\n')
  }
  if ((topic === 'trend' || query.chart) && list.length) {
    const months = Math.min(
      24,
      1 +
        12 * (Number(end.slice(0, 4)) - Number(start.slice(0, 4))) +
        Number(end.slice(5, 7)) -
        Number(start.slice(5, 7)),
    )
    const by = query.chart === 'donut' ? 'category' : months === 1 ? 'day' : 'month'
    chart = {
      ...defaultChart(),
      title:
        (what ? what + ' · ' : '') +
        (metric === 'net' ? 'Cash flow' : metric === 'income' ? 'Income' : 'Spending') +
        ' by ' +
        by,
      type: query.chart || 'bar',
      group: by,
      category: category || '',
      account: account || '',
      months,
      metric,
      merchant: merchant || '',
      start,
      end,
    }
  }
  return { role: 'assistant', month, source: 'On-device analysis', text, ids: source.map((r) => r.id), chart }
}
