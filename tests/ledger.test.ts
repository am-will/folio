import test from 'node:test'
import assert from 'node:assert/strict'
import { parseCsv, compareStatement, convert, csvCell, exportRows } from '../shared/csv.ts'
import { defaults, type Ledger, type Row, type Schedule, defaultChart } from '../shared/types.ts'
import {
  totals,
  breakdown,
  periods,
  classify,
  recurring,
  applyRule,
  reconcile,
  resolveRows,
  discoveries,
  possibleDuplicates,
  chartData,
  plan,
  makeReport,
  daysIn,
  daySpan,
} from '../shared/finance.ts'
import { patchPrefs, editLedger } from '../shared/validate.ts'
import { runReports, windowFor } from '../shared/schedule.ts'
import { interpret, analyse } from '../shared/query.ts'
import { demo } from '../shared/demo.ts'

const sample = (values: Partial<Row> = {}): Row => ({
  id: crypto.randomUUID(),
  date: '2026-02-02',
  name: 'Test shop',
  category: 'Shopping',
  amount: -1000,
  account: 'first',
  kind: 'expense',
  ...values,
})
function ledger(rows: Row[] = []): Ledger {
  return { preferences: defaults(), rows, accounts: [], reports: [] }
}
const salary = sample({ kind: 'income', amount: 123456, category: 'Income' })
const coffee = sample({ name: 'Coffee', category: 'Dining', amount: -429 })
const transfer = sample({ name: 'Card payment', amount: -4000, kind: 'transfer', category: 'Transfers' })
const pending = sample({ pending: true, amount: -99999 })
const refund = sample({ name: 'Coffee', kind: 'refund', amount: 50, category: 'Dining' })
const rows = [salary, coffee, transfer, pending, refund]
test('posted totals exclude pending and transfers, and refunds reduce spending', () => {
  const a = totals(rows)
  assert.equal(a.income, 123456)
  assert.equal(a.spending, 379)
  assert.equal(a.net, 123077)
  assert.equal(breakdown(rows)[0].value, 379)
  assert.equal(breakdown(rows, (r) => r.name, 'income')[0].value, 123456)
  const chart = chartData(rows, '2026-02', { ...defaultChart(), group: 'day' })
  assert.equal(chart[1].value, 379)
  assert.equal(chart.length, 28)
  assert.equal(chart[1].list.length, 2)
  assert.equal(chartData(rows, '2026-02', { ...defaultChart(), account: 'other' }).at(-1)?.value, 0)
})
test('time windows handle short months, leap day, daylight saving and partial months', () => {
  assert.equal(daysIn('2028-02'), 29)
  assert.equal(daySpan('2026-03-07', '2026-03-09'), 2)
  assert.equal(periods(rows, '2026-02', '2026-02-09').previousEnd, '2026-01-09')
  assert.equal(periods(rows, '2026-02', '2026-03-01').previousEnd, '2026-01-31')
  assert.equal(periods(rows, '2026-03', '2026-03-30').previousEnd, '2026-02-28')
})
test('only match unambiguous transfer pairs on different accounts, never override manual choices', () => {
  const credit = sample({ kind: 'income', amount: 4000, account: 'second', date: '2026-02-03' })
  assert.equal(reconcile([transfer, credit])[1].kind, 'transfer')
  assert.equal(reconcile([transfer, { ...credit, manual: true }])[1].kind, 'income')
  assert.equal(reconcile([transfer, { ...credit, account: 'first' }])[1].kind, 'income')
  assert.equal(reconcile([transfer, credit, { ...credit, account: 'third' }])[1].kind, 'income')
  assert.equal(reconcile([transfer, { ...credit, date: '2026-02-07' }])[1].kind, 'income')
  assert.equal(reconcile([{ ...transfer, kind: 'expense' }, credit])[1].kind, 'income')
})
test('merchant matching and Plaid category hints classify without an LLM', () => {
  assert.equal(classify('Credit card payment', -12034).kind, 'transfer')
  assert.equal(classify('Store', -999, 'FOOD_AND_DRINK', 'FOOD_AND_DRINK_GROCERIES').category, 'Groceries')
  assert.equal(classify('Coffee', 600).kind, 'refund')
  assert.equal(classify('Payroll', 123).kind, 'income')
  assert.equal(classify('Card', -345, 'LOAN_PAYMENTS', 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT').kind, 'transfer')
  assert.equal(classify('New vendor', -30).category, 'Other')
})
test('quoted CSV, duplicates, debit/credit, signs, decimal convention and strict dates', () => {
  const { lines, mapping } = parseCsv(
    '\uFEFFDate,Description,Debit,Credit\r\n"20/04/2026","Store, ""Bell""","$1,203.45",\r\n20/04/2026,Pay,,42\r\n20/04/2026,Pay,,42\r\n',
  )
  mapping.format = 'DMY'
  const a = convert(lines, mapping, 'a', ledger())
  assert.equal(a.rows[0].name, 'Store, "Bell"')
  assert.deepEqual(
    a.rows.map((r) => r.amount),
    [-120345, 4200, 4200],
  )
  assert.deepEqual(a.errors, [])
  assert.equal(convert(lines, mapping, 'a', ledger(a.rows)).duplicates, 3)
  assert.equal(convert(lines, mapping, 'b', ledger(a.rows)).duplicates, 0)
  assert.equal(convert(lines, { ...mapping, invert: true }, 'a', ledger()).rows[0].amount, 120345)
  const euro = parseCsv(
    'Date;Name;Amount;ID\n2026-02-28;Shop;(1.200,50);e1\n2026-02-28;Shop;1,99;e2\n2026-02-28;Shop;1,99;e2\n2026-02-29;Test;100;e3',
  )
  assert.deepEqual(convert(euro.lines, euro.mapping, 'a', ledger()).errors, [2, 3, 4, 5])
  const b = convert(euro.lines, { ...euro.mapping, decimal: ',' }, 'a', ledger())
  assert.deepEqual(
    b.rows.map((r) => r.amount),
    [-120050, 199],
  )
  assert.equal(b.duplicates, 1)
  assert.deepEqual(b.errors, [5])
  assert.throws(() => parseCsv('Date,Name\n2026-01-01,"Broken'))
})
test('spreadsheet export quotes text including unsafe leading characters', () => {
  assert.equal(csvCell('=1+1'), '"\'=1+1"')
  const text = exportRows([sample({ name: '@Test', note: '"A"\nB' })], ledger())
  assert.match(text, /\"'@Test\"/)
  assert.match(text, /\"\"A\"\"/)
  assert.match(text, /,-10\.00,/)
})
test('rules are reversible, manual categorization is sticky, impossible direction changes fail', () => {
  const a = ledger([sample(), sample()])
  editLedger(a, { ids: [a.rows[0].id], patch: { category: 'Dining' }, rule: true })
  assert.equal(applyRule(a.rows[1], a.preferences).category, 'Dining')
  patchPrefs(a, { rules: [] })
  assert.equal(applyRule(a.rows[0], a.preferences).category, 'Dining')
  assert.equal(applyRule(a.rows[1], a.preferences).category, 'Shopping')
  assert.throws(() => editLedger(a, { ids: [a.rows[1].id], patch: { kind: 'income' } }))
  assert.throws(() => patchPrefs(a, { budgets: { Imaginary: 40 } }))
  assert.throws(() => patchPrefs(a, { institutionCount: 26 }))
  for (const patch of [
    { autoLock: 0 },
    { syncHours: 0 },
    { agent: { read: true, configure: true, sync: true } },
    { currency: 'CAD' },
  ])
    assert.throws(() => patchPrefs(a, patch, true))
})
test('recurrence accounts for month length, missed payments, price changes and opt-outs', () => {
  const list = ['2025-12-31', '2026-01-31', '2026-02-28'].map((date, i) =>
    sample({ date, name: 'Subscription', amount: i === 2 ? -1200 : -1000 }),
  )
  const a = ledger(list),
    until = '2026-02-28'
  const [r] = recurring(list, until, a.preferences)
  assert.equal(r.cadence, 'Monthly')
  assert.equal(r.next, '2026-03-31')
  assert.equal(r.changed, 200)
  assert.equal(r.monthly, 1200)
  assert(discoveries(a, '2026-02', until).some((i) => i.type === 'Price change'))
  assert(!recurring(list, '2026-05-01', a.preferences)[0].active)
  a.preferences.recurring.subscription = 'exclude'
  assert(!recurring(list, until, a.preferences)[0].included)
  a.preferences.recurring = { coffee: 'include' }
  assert(recurring([coffee], until, a.preferences)[0].included)
  assert.equal(recurring([coffee, pending], until, a.preferences).length, 1)
  assert.equal(possibleDuplicates([coffee, { ...coffee, id: 'repeat' }, refund, pending]).length, 1)
})
test('allocations handle integer rounding, reserve targets and bound discretionary spending', () => {
  const history = [
    { ...salary, amount: 100001 },
    sample({ amount: -40000, category: 'Housing' }),
    sample({ amount: -19000, category: 'Shopping' }),
    sample({ amount: -10001, category: 'Dining' }),
  ]
  const budget = (method: string, t = 25000) => plan(history, '2026-03', method, t)
  const sum = (x: Record<string, number>) => Object.values(x).reduce((t, v) => t + v, 0)
  assert.equal(budget('Automatic').Shopping, 19000)
  assert.equal(sum(budget('Zero-based')), 75001)
  assert.equal(sum(budget('50/30/20')), 80001)
  assert.equal(sum(budget('Flexible spending')), 100001)
  assert.equal(sum(budget('Savings first')), 69001)
  assert.equal(sum(budget('Savings first', 90000)), 10001)
  assert.equal(sum(budget('Zero-based', 200000)), 0)
})
test('scheduled summaries use local time, catch up one period and never duplicate', () => {
  const a = ledger(rows)
  const s: Schedule = {
    id: 'one',
    title: 'Monthly review',
    report: 'summary',
    cadence: 'monthly',
    day: 1,
    hour: 9,
    enabled: true,
  }
  const now = new Date(2026, 2, 1, 9)
  assert.equal(windowFor(s, new Date(2026, 2, 1, 8, 59)).end, '2026-01-31')
  assert.equal(windowFor(s, now).end, '2026-02-28')
  assert.equal(windowFor({ ...s, cadence: 'weekly', day: 1 }, now).end, '2026-02-22')
  assert.equal(windowFor({ ...s, cadence: 'daily' }, now).start, '2026-02-28')
  a.preferences.schedules = [s]
  assert.equal(runReports(a, now), 1)
  assert.equal(runReports(a, now), 0)
  assert.equal(a.reports.length, 1)
  assert.equal(a.reports[0].ids.length, 3)
  assert.match(makeReport(a, 'summary', '2026-02-01', '2026-02-28', 'Test').lines.join(' '), /\$3\.79/)
})
test('offline prompts compute local evidence across the entire ledger and respect filters', () => {
  const data = demo('2026-12-30')
  const q = (text: string) => interpret(text, data, '2026-12', '2026-12-30')
  assert.equal(q('Graph my spending over six months').start, '2026-07-01')
  assert.equal(q('How much did I spend on dining last month?').category, 'Dining')
  assert.equal(q('Transport last week').end, '2026-12-27')
  assert.equal(q('Check for duplicate charges').topic, 'duplicates')
  assert.equal(q('Show all records').start, '2025-10-01')
  assert.equal(q('What changed since last month?').topic, 'comparison')
  assert.equal(analyse(q('Graph my spending over six months'), data).chart?.months, 6)
  assert.equal(analyse(q('Check for duplicate charges'), data).ids?.length, 2)
  const reply = analyse(q('Show Starbucks last month'), data)
  assert(
    reply.ids?.every((id) =>
      data.rows.some((r) => r.id === id && r.name === 'Starbucks' && r.date.startsWith('2026-11')),
    ),
  )
})

test('the upcoming bill forecast includes both weekly occurrences without duplicating evidence', () => {
  const data = ledger(
    ['2026-05-01', '2026-05-08', '2026-05-15'].map((date) =>
      sample({ name: 'Newspaper', date, amount: -999 }),
    ),
  )
  const reply = analyse({ topic: 'upcoming', start: '2026-05-01', end: '2026-05-15' }, data)
  assert.match(reply.text, /\$19.98/)
  assert.match(reply.text, /May 22/)
  assert.match(reply.text, /May 29/)
  assert.equal(reply.ids?.length, 3)
})
test('saved card payments and statement credits resolve without a resync or sign changes', () => {
  const accounts = [
    'Checking',
    'Blue Cash Everyday®',
    'Freedom Unlimited',
    'Prime Rewards Visa Signature',
    'Active Cash Visa®',
    'Savings',
  ].map((name, i) => ({
    id: String(i),
    name,
    bank: 'Example',
    source: 'SimpleFIN' as const,
    currency: 'USD',
    mask: '',
  }))
  const credit = (account: string, name: string, amount: number) =>
    sample({ kind: 'income', category: 'Income', account, name, amount })
  const saved = [
    sample({ account: '0', name: 'American Express Credit Card', amount: -78910, category: 'Other' }),
    credit('1', 'Payment', 78910),
    credit('2', 'Payment', 500),
    credit('3', 'Statement Credit', 349),
    credit('4', 'Payment', 850),
    credit('3', 'Example store', 670),
    credit('0', 'Studio Inc Payment', 65000),
    sample({ account: '0', name: 'Store Credit Card', amount: -1500 }),
    credit('5', 'Cash Deposit', 1500),
    credit('0', 'Payroll', 500),
    sample({ account: '1', name: 'Late payment fee', amount: -2000 }),
  ]
  const result = resolveRows(saved, defaults(), accounts)
  assert.deepEqual(
    result.map((r) => r.amount),
    saved.map((r) => r.amount),
  )
  assert.deepEqual(
    result.map((r) => r.kind),
    [
      'transfer',
      'transfer',
      'transfer',
      'refund',
      'transfer',
      'refund',
      'income',
      'transfer',
      'income',
      'income',
      'expense',
    ],
  )
  assert.equal(result[0].pairedId, result[1].id)
  assert.equal(result[1].pairedId, result[0].id)
  assert.equal(result[7].pairedId, undefined)
  assert.equal(totals(result).income, 67000)
  assert.equal(totals(result).spending, 981)
  assert.equal(saved[1].kind, 'income')
  assert.equal(
    resolveRows([saved[0], saved[1]], defaults(), [accounts[0], { ...accounts[1], creditCard: false }])[1]
      .kind,
    'income',
  )
  const rule = {
    ...defaults(),
    rules: [{ merchant: 'Payment', kind: 'income' as const, category: 'Income' }],
  }
  assert.equal(resolveRows(saved, rule, accounts)[1].kind, 'income')
  assert.equal(resolveRows([saved[0], { ...saved[1], manual: true }], defaults(), accounts)[1].kind, 'income')
  assert.equal(resolveRows([credit('0', 'Payment', 450)], defaults(), accounts)[0].kind, 'income')
  assert.equal(
    resolveRows([credit('1', 'Payment', 450)], defaults(), [{ ...accounts[1], creditCard: false }])[0].kind,
    'income',
  )
  assert.equal(
    resolveRows([credit('0', 'Payment', 450)], defaults(), [{ ...accounts[0], creditCard: true }])[0].kind,
    'transfer',
  )
})
test('use the full description to distinguish payroll, card payments and reversals', () => {
  assert.equal(classify('Payment', -17999, '', '', 'AMEX EPAYMENT ACH PMT').kind, 'transfer')
  assert.equal(classify('American Express', 3200, '', '', 'AMEX PAYROLL').kind, 'income')
  assert.equal(classify('Market', 1200, '', '', 'DIRECT DEPOSIT PAYROLL').kind, 'income')
  assert.equal(classify('Credit card payment reversal', 17999).kind, 'refund')
  assert.equal(classify('Amex payment fee', -550).kind, 'expense')
  const d = ledger([sample({ amount: 600, kind: 'income', category: 'Income' })])
  editLedger(d, { ids: [d.rows[0].id], patch: { category: 'Transfers' } })
  assert.equal(totals(d.rows).income, 0)
})
test('mortgage bank descriptions remain housing expenses even opposite a transfer, with edits respected', () => {
  const debit = sample({ name: 'Example MORTG', category: 'Other', amount: -123456 })
  const other = sample({ account: 'other', amount: 123456, kind: 'transfer', category: 'Transfers' })
  const resolved = resolveRows([debit, other], defaults(), [])
  assert.equal(resolved[0].category, 'Housing')
  assert.equal(resolved[0].kind, 'expense')
  assert.equal(resolved[0].pairedId, undefined)
  assert.equal(totals(resolved).spending, 123456)
  assert.equal(classify('Generic bank', -23456, '', '', 'HOME MTG ACH').bankHint, 'mortgage')
  assert.equal(applyRule({ ...debit, manual: true }, defaults()).category, 'Other')
})
test('statement checks respect account, sign, duplicate occurrences and posted month', () => {
  const a = sample({ name: 'Workshop', account: 'a' })
  const b = sample({ name: 'Generic bank', account: 'a', amount: -333 })
  const report = compareStatement(
    [a, { ...a }, { ...b, name: 'Name changed' }, sample({ amount: -222 }), sample({ date: '2026-03-01' })],
    [a, b, { ...a, account: 'b' }, sample({ amount: 222, account: 'a' }), { ...a, pending: true }],
    'a',
    '2026-02',
  )
  assert.equal(report.count, 4)
  assert.equal(report.matched, 1)
  assert.equal(report.review.length, 1)
  assert.equal(report.missing.length, 2)
  assert.equal(report.extra.length, 1)
})
