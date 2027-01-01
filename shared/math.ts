import type { Account, Row, ChartSpec, Kind, Preferences } from './types.ts'
export const pad = (n: number) => String(n).padStart(2, '0')
export const iso = (d = new Date()) => [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
export const date = (s: string) => new Date((s.length === 7 ? s + '-01' : s) + 'T12:00:00')
export const fmt = (s: string, options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) =>
  date(s).toLocaleDateString('en-US', options)
export const monthName = (s: string, short = false) =>
  fmt(s, { month: short ? 'short' : 'long', year: 'numeric' })
export const shift = (month: string, by: number) => {
  const d = date(month.slice(0, 7))
  d.setMonth(d.getMonth() + by)
  return iso(d).slice(0, 7)
}
export const plus = (s: string, days: number) => {
  const d = date(s)
  d.setDate(d.getDate() + days)
  return iso(d)
}
export const daysIn = (m: string) => Number(plus(shift(m, 1) + '-01', -1).slice(-2))
export const endOf = (m: string) => m + '-' + daysIn(m)
export const daySpan = (a: string, b: string) =>
  Math.round((date(b).getTime() - date(a).getTime()) / 86400000)
export const monthsTo = (month: string, n: number) =>
  Array.from({ length: n }, (_, i) => shift(month, i - n + 1))
export const sum = <T>(items: T[], f: (r: T) => number) => items.reduce((total, r) => total + f(r), 0)
export function groupBy<T>(items: T[], f: (r: T) => string) {
  const map = new Map<string, T[]>()
  for (const item of items) {
    const key = f(item)
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(item)
  }
  return map
}
export const clean = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
export function money(cents: number, currency = 'USD', round = false) {
  return new Intl.NumberFormat('en-US', {
    currency,
    style: 'currency',
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: round ? 0 : 2,
    maximumFractionDigits: round ? 0 : 2,
  }).format(cents / 100)
}
export const moneys =
  (currency: string) =>
  (amount: number, round = false) =>
    money(amount, currency, round)
export const rate = (v: number, total: number) => (total ? (100 * v) / total : 0)
export const change = (v: number, prev: number) => (prev ? (100 * (v - prev)) / Math.abs(prev) : null)
export const isSpend = (r: Row) => r.kind === 'expense' || r.kind === 'refund'
export const posted = (rows: Row[]) => rows.filter((r) => !r.pending && r.kind !== 'transfer')
export const inPeriod = (rows: Row[], start: string, end: string) =>
  rows.filter((r) => r.date >= start && r.date <= end)
export function totals(rows: Row[]) {
  let income = 0,
    spending = 0
  for (const r of rows) {
    if (r.pending || r.kind === 'transfer') continue
    if (r.kind === 'income') income += r.amount
    else spending -= r.amount
  }
  return { income, spending, net: income - spending, savings: rate(income - spending, income) }
}
export function breakdown(
  rows: Row[],
  by: (r: Row) => string = (r) => r.category,
  metric: ChartSpec['metric'] = 'spending',
) {
  return [
    ...groupBy(
      posted(rows).filter(
        (r) => metric === 'net' || (metric === 'income' ? r.kind === 'income' : isSpend(r)),
      ),
      by,
    ),
  ]
    .map(([label, list]) => ({ label, value: totals(list)[metric], list }))
    .sort((a, b) => b.value - a.value)
}
export function periods(rows: Row[], month: string, today: string) {
  const prev = shift(month, -1),
    currentEnd = month === today.slice(0, 7) ? today : endOf(month)
  const through = Number(currentEnd.slice(-2))
  const previousEnd =
    through === daysIn(month) ? endOf(prev) : prev + '-' + pad(Math.min(through, daysIn(prev)))
  const current = inPeriod(rows, month + '-01', currentEnd),
    previous = inPeriod(rows, prev + '-01', previousEnd)
  return {
    current,
    previous,
    prev,
    currentEnd,
    previousEnd,
    through,
    now: totals(current),
    then: totals(previous),
  }
}
export function chartData(rows: Row[], month: string, c: ChartSpec) {
  month = c.end?.slice(0, 7) || month
  const months = monthsTo(month, c.group === 'day' ? 1 : c.months)
  const merchant = clean(c.merchant || '')
  const list = inPeriod(rows, c.start || months[0] + '-01', c.end || endOf(month)).filter(
    (r) =>
      (!merchant || clean(r.name).includes(merchant)) &&
      (!c.category || clean(r.category) === clean(c.category)) &&
      (!c.account || r.account === c.account),
  )
  if (c.group === 'category' || c.group === 'merchant')
    return breakdown(list, (r) => (c.group === 'merchant' ? r.name : r.category), c.metric)
  const keys =
    c.group === 'day' ? Array.from({ length: daysIn(month) }, (_, i) => month + '-' + pad(i + 1)) : months
  const groups = groupBy(
    posted(list).filter(
      (r) => c.metric === 'net' || (c.metric === 'income' ? r.kind === 'income' : isSpend(r)),
    ),
    (r) => (c.group === 'day' ? r.date : r.date.slice(0, 7)),
  )
  return keys
    .filter((k) => (!c.start || k >= c.start.slice(0, k.length)) && (!c.end || k <= c.end.slice(0, k.length)))
    .map((k) => {
      const group = groups.get(k) || []
      return {
        label: c.group === 'day' ? fmt(k) : fmt(k, { month: 'short', year: '2-digit' }),
        value: totals(group)[c.metric],
        list: group,
      }
    })
}
const map: Record<string, string> = {
  RENT_AND_UTILITIES: 'Bills & utilities',
  GENERAL_MERCHANDISE: 'Shopping',
  PERSONAL_CARE: 'Health',
  TRAVEL: 'Travel',
  TRANSPORTATION: 'Transport',
  FOOD_AND_DRINK: 'Dining',
  MEDICAL: 'Health',
  HOME_IMPROVEMENT: 'Housing',
  INCOME: 'Income',
}
const subscriptionMerchant =
  /\b(subscriptions?|membership|netflix|spotify|hulu|disney plus|disneyplus|youtube (premium|music|tv)|amazon prime|prime video|icloud|apple (music|tv plus|one)|paramount plus|audible|crunchyroll|chatgpt|claude (pro|max)|adobe creative cloud|adobe acrobat|notion labs|nytimes|new york times digital|the athletic|kindle unlimited|prime membership|paramountplus|hbo max|peacock tv|siriusxm|xbox game pass|playstation plus|apple tv plus|github copilot|duolingo plus|grammarly|canva pro|microsoft 365|google one|dropbox|figma|patreon|substack)\b|\b(disney|paramount|apple tv)\+/
const keywords: [RegExp, string][] = [
  [subscriptionMerchant, 'Subscriptions'],
  [/\b(whole foods|trader joe|groceries|kroger|safeway|aldi|costco|market)\b/, 'Groceries'],
  [/\b(rent|mortgage)\b/, 'Housing'],
  [/\b(doordash|uber eats|coffee|starbucks|cafe|pizza|restaurant|sweetgreen|chipotle)\b/, 'Dining'],
  [/\b(lyft|uber|shell|metro|parking|transit)\b/, 'Transport'],
  [/\b(amazon|target|nike|zara)\b/, 'Shopping'],
  [/\b(internet|gas bill|electric|utilities|verizon|at&t|comcast)\b/, 'Bills & utilities'],
  [/\b(pharmacy|fitness|gym|cvs)\b/, 'Health'],
  [/\b(hotel|airbnb|airlines)\b/, 'Travel'],
]
// The feed can supply a generic payee and a much more specific bank description.
// Use both for payment detection without retaining the full description.

const words = (text: string) =>
  clean(text)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
const mortgageLabel = /\b(?:mortgage|mortg|mtg|mtge|mrtg)\b/
export function mortgageDebit(name: string, amount: number, description = '') {
  const label = words(name + ' ' + description)
  return (
    amount < 0 && mortgageLabel.test(label) && !/\b(?:reversal|refund|returned|insurance only)\b/.test(label)
  )
}
const cardIssuer =
  /\b(amex|american express|americanexpress|amexepayment|chase credit (?:crd|card)|citi cards?|citicards|discover card|capital one card|barclaycard)\b/
const paymentWords = /\b(e ?payment|epay|auto ?pay(?:ment)?|pymt|pmt|payment|paymnt|bill ?pay)\b/
const depositWords =
  /\b(payroll|salary|paycheck|direct dep(?:osit)?|dir dep|cash deposit|mobile (?:check )?deposit|check deposit|ach credit|merchant settlement)\b/
const unrelated =
  /\b(refund|reversal|reversed|returned|return|cash ?back|rewards?|statement credit|fees?|interest|purchase|travel|gift card|dispute|chargeback)\b/
const genericPayment =
  /^(?:(?:online|mobile|automatic|electronic|scheduled|ach|auto|credit card|card|bank|internet|web) )?(?:payments?|pmt|pymt|autopay|epayment)(?: received)?(?: thank you)?(?: \d+)?$/
export function isCardAccount(a?: Account) {
  if (!a) return false
  if (a.creditCard !== undefined) return a.creditCard
  const name = words(a.name)
  return (
    !/\b(checking|savings?|debit|loan|deposit|money market|prepaid)\b/.test(name) &&
    /\b(credit (?:card|crd)|blue cash (?:everyday|preferred)|sapphire (?:preferred|reserve)|freedom (?:unlimited|flex)|visa (?:signature|infinite)|prime visa|active cash visa|prime rewards visa|apple card|discover it|quicksilver|venture x|citi double cash|(?:amex|american express) (?:gold|platinum|green)|(?:platinum|gold) card)\b/.test(
      name,
    )
  )
}
function cardPayment(name: string, amount: number, description = '', account?: Account) {
  const text = words(name + ' ' + description)
  if (unrelated.test(text) || depositWords.test(text)) return false
  if (
    /\b(credit (?:card|crd) (?:payment|pmt|pymt|auto ?pay)|cardmember payment|amexepayment|payment to (?:your )?(?:credit )?card)\b/.test(
      text,
    )
  )
    return true
  if (cardIssuer.test(text) && paymentWords.test(text)) return true
  if (
    amount < 0 &&
    /^(?:[a-z0-9 ]+ )?credit (?:card|crd)(?: \d+)?$/.test(words(name)) &&
    !isCardAccount(account)
  )
    return true
  if (amount > 0 && isCardAccount(account))
    return genericPayment.test(words(name)) || genericPayment.test(words(description))
  return false
}
export function classify(
  name: string,
  amount: number,
  primary = '',
  detail = '',
  description = '',
): { kind: Kind; category: string; bankHint?: Row['bankHint'] } {
  const n = clean(name)
  if (mortgageDebit(name, amount, description))
    return { category: 'Housing', kind: 'expense', ...(description ? { bankHint: 'mortgage' as const } : {}) }
  if (
    /^(TRANSFER_IN|TRANSFER_OUT)$/.test(primary) ||
    /CREDIT_CARD_PAYMENT/.test(detail) ||
    /\b(internal transfer|transfer (to|from) (savings|checking))\b/.test(n)
  )
    return { category: 'Transfers', kind: 'transfer' }
  if (primary !== 'INCOME' && !/REFUND/.test(detail) && cardPayment(name, amount, description))
    return { category: 'Transfers', kind: 'transfer', ...(description ? { bankHint: 'card' as const } : {}) }
  if (
    amount > 0 &&
    depositWords.test(words(name + ' ' + description)) &&
    !/REFUND/.test(detail) &&
    !unrelated.test(words(name + ' ' + description))
  )
    return { category: 'Income', kind: 'income', ...(description ? { bankHint: 'deposit' as const } : {}) }
  const category = /GROCERIES/.test(detail)
    ? 'Groceries'
    : /(RENT$|MORTGAGE)/.test(detail)
      ? 'Housing'
      : (keywords.find(([re]) => re.test(n))?.[1] ?? map[primary] ?? 'Other')
  if (amount > 0) {
    if (
      /refund|reversal|return\b|statement credit/.test(clean(n + ' ' + description)) ||
      /REFUND/.test(detail) ||
      (!['Other', 'Income'].includes(category) &&
        primary !== 'INCOME' &&
        !/\b(payroll|direct dep(osit)?|salary|paycheck)\b/.test(n))
    )
      return { category, kind: 'refund' }
    return { category: 'Income', kind: 'income' }
  }
  return { category: category === 'Income' ? 'Other' : category, kind: 'expense' }
}
export const validKind = (kind: Kind, amount: number) =>
  kind === 'transfer' || (amount <= 0 ? kind === 'expense' : kind === 'income' || kind === 'refund')

export function applyRule(row: Row, p: Preferences, account?: Account): Row {
  if (row.manual) return row
  const rule = p.rules.find((r) => clean(r.merchant) === clean(row.name) && validKind(r.kind, row.amount))
  if (rule) return { ...row, category: rule.category, kind: rule.kind, classification: 'rule' }
  if (row.amount < 0 && (row.bankHint === 'mortgage' || mortgageDebit(row.name, row.amount)))
    return { ...row, kind: 'expense', category: 'Housing', classification: 'mortgage' }
  // Resolve old imports as well as new ones. Never invert a signed bank amount.
  if (
    row.amount > 0 &&
    !isCardAccount(account) &&
    (row.bankHint === 'deposit' ||
      (depositWords.test(words(row.name)) && !unrelated.test(words(row.name)) && row.kind === 'income'))
  )
    return { ...row, kind: 'income', category: 'Income', classification: 'deposit' }
  if (row.kind !== 'refund' && (row.bankHint === 'card' || cardPayment(row.name, row.amount, '', account)))
    return { ...row, kind: 'transfer', category: 'Transfers', classification: 'card' }
  if (
    row.amount > 0 &&
    row.kind !== 'transfer' &&
    (isCardAccount(account) || /\b(?:statement credit|stmt credit)\b/.test(words(row.name)))
  )
    return {
      ...row,
      kind: 'refund',
      category: row.category === 'Income' ? 'Other' : row.category,
      classification: 'credit',
    }
  if (
    row.kind === 'expense' &&
    row.category !== 'Subscriptions' &&
    (row.subscriptionCheck === 'yes' ||
      (row.category !== 'Housing' && subscriptionMerchant.test(clean(row.name))))
  )
    return {
      ...row,
      category: 'Subscriptions',
      ...(row.subscriptionCheck === 'yes' ? { classification: 'model' as const } : {}),
    }
  return row
}
// Only link unique, opposite amounts across accounts. A card payment needs
// corroboration on the other side so an unrelated deposit or purchase stays put.
export function reconcile(rows: Row[], accounts = new Map<string, Account>()) {
  const eligible = (r: Row) =>
    r.kind === 'transfer' ||
    (!r.manual &&
      !r.classification &&
      r.kind !== 'refund' &&
      !mortgageDebit(r.name, r.amount) &&
      !unrelated.test(words(r.name)) &&
      !depositWords.test(words(r.name)))
  const byAmount = groupBy(
    rows.filter((r) => !r.pending && r.amount !== 0 && eligible(r)),
    (r) => String(r.amount),
  )
  function compatible(a: Row, b: Row) {
    if (a.classification !== 'card' || b.kind === 'transfer') return true
    if (b.amount < 0) return cardIssuer.test(words(b.name)) || genericPayment.test(words(b.name))
    const account = accounts.get(b.account)
    if (
      account?.creditCard === false ||
      /\b(checking|savings?|debit|deposit)\b/.test(words(account?.name || ''))
    )
      return false
    return genericPayment.test(words(b.name))
  }
  function candidates(a: Row) {
    return (byAmount.get(String(-a.amount)) || []).filter(
      (b) =>
        a.account !== b.account &&
        (a.kind === 'transfer' || b.kind === 'transfer') &&
        compatible(a, b) &&
        compatible(b, a) &&
        Math.abs(daySpan(a.date, b.date)) <= 4,
    )
  }
  return rows.map((r) => {
    if (r.pending || !eligible(r)) return r
    const matches = candidates(r)
    if (matches.length !== 1 || candidates(matches[0]).length !== 1) return r
    if (r.kind === 'transfer') return { ...r, pairedId: matches[0].id }
    return {
      ...r,
      kind: 'transfer' as const,
      category: 'Transfers',
      classification: 'pair' as const,
      pairedId: matches[0].id,
    }
  })
}
export function resolveRows(rows: Row[], p: Preferences, accounts: Account[]) {
  const byId = new Map(accounts.map((a) => [a.id, a]))
  return reconcile(
    rows.map((r) => applyRule(r, p, byId.get(r.account))),
    byId,
  ).sort((a, b) => b.date.localeCompare(a.date))
}
