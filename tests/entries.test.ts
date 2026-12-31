import test from 'node:test'
import assert from 'node:assert/strict'
import { baseModel, defaults, type Ledger, type Row } from '../shared/types.ts'
import { datesBetween, nextDate, withEntries } from '../shared/entries.ts'
import { nextFortnight, recurring, totals, applyRule, classify } from '../shared/finance.ts'
import { changeEntry } from '../src/entries.ts'
import { readWorkspace } from '../src/workspace.ts'
import { streamerAccount, streamerRows } from '../src/streamer.ts'
import { applyChecks, candidates } from '../src/subscriptions.ts'
const d = (): Ledger => ({ preferences: defaults(), rows: [], accounts: [], reports: [] })
const bill = {
  name: 'Club',
  amount: 2399,
  category: 'Subscriptions',
  kind: 'expense',
  frequency: 'monthly',
  start: '2024-01-31',
  end: '',
  note: '',
}
const row: Row = {
  account: 'a',
  id: '1',
  amount: -299,
  kind: 'expense',
  date: '2025-02-15',
  name: 'Magazine',
  category: 'Other',
}

test('income, month end payments, skipped charges and stopping a series keep exact cash flow', () => {
  const x = d(),
    today = '2024-03-31'
  const e = changeEntry(x, { action: 'save', values: bill }, today)!
  assert.deepEqual(datesBetween(e, e.start, today), ['2024-01-31', '2024-02-29', '2024-03-31'])
  assert.equal(nextDate(e, today), '2024-04-30')
  const next = changeEntry(
    x,
    {
      action: 'save',
      values: { ...bill, amount: 60000, kind: 'income', category: 'Income', frequency: 'once' },
    },
    today,
  )!
  assert.equal(totals(withEntries(x, today)).net, 60000 - 3 * 2399)
  changeEntry(x, { action: 'remove', id: e.id, day: '2024-02-29' }, today)
  changeEntry(x, { action: 'stop', id: e.id }, today)
  assert.equal(nextDate(e, today), '')
  assert.equal(totals(withEntries(x, '2026-07-01')).net, 60000 - 2 * 2399)
  assert.throws(() => changeEntry(x, { action: 'remove', id: next.id, day: next.start }, today))
  assert.throws(() => changeEntry(x, { action: 'save', values: { ...bill, amount: 0 } }, today))
  assert.equal(x.accounts.length, 1)
})
test('future payments stay out of actuals and only appear once in the forecast', () => {
  const x = d(),
    today = '2024-02-28'
  const e = changeEntry(
    x,
    { action: 'save', values: { ...bill, frequency: 'weekly', start: '2024-02-29', end: '2024-03-07' } },
    today,
  )!
  assert.equal(withEntries(x, today).length, 0)
  const list = recurring([], today, x.preferences, x.entries)
  assert.deepEqual(
    nextFortnight(list, today).map((r) => r.next),
    ['2024-02-29', '2024-03-07'],
  )
  assert.equal(recurring(withEntries(x, e.end), e.end, x.preferences, x.entries).length, 0)
})
test('legacy Entertainment migrates in rows, rules, budgets and chart filters without duplicate categories', () => {
  const x = d()
  x.preferences.categories.find((c) => c.name === 'Subscriptions')!.name = 'Entertainment'
  x.preferences.categories.push({ name: 'subscriptions', color: '#ffffff', icon: 'tag' })
  x.preferences.budgets = { Entertainment: 5000, subscriptions: 1500 }
  x.preferences.rules = [{ merchant: 'Magazine', kind: 'expense', category: 'Entertainment' }]
  x.preferences.charts = [
    {
      title: 'Subscriptions',
      id: 'chart',
      category: 'Entertainment',
      account: '',
      type: 'line',
      group: 'month',
      months: 6,
      metric: 'spending',
    },
  ]
  const upgraded = readWorkspace({
    ...x,
    rows: [{ ...row, category: 'Entertainment' }],
    accounts: [{ id: 'a', source: 'CSV', name: 'Card', bank: 'Test', mask: '', currency: 'USD' }],
    today: row.date,
    model: baseModel(),
    hasKey: false,
    modelKey: '',
    demo: false,
    rev: 0,
    links: [],
    pair: '',
    connector: '',
    cursors: {},
    plaid: { configured: false, env: 'sandbox', used: 0, country: 'US', pending: false },
  })
  const p = upgraded.preferences
  assert.equal(p.categories.length, 12)
  assert.deepEqual(p.budgets, { Subscriptions: 6500 })
  for (const a of [p.rules[0], p.charts[0], upgraded.rows[0]]) assert.equal(a.category, 'Subscriptions')
  assert.deepEqual(readWorkspace(upgraded), upgraded)
})
test('only uncorrected purchases are classified. Manual labels and rules override suggestions', () => {
  const x = d()
  for (const name of [
    'Netflix.com',
    'SPOTIFY USA',
    'Google *YouTube Premium',
    'DISNEY+',
    'Amazon Prime',
    'ChatGPT Plus',
  ])
    assert.equal(classify(name, -500).category, 'Subscriptions')
  for (const name of ['Rent', 'Utilities', 'Amazon Marketplace', 'Cinema'])
    assert.notEqual(classify(name, -500).category, 'Subscriptions')
  x.rows = [{ ...row }, { ...row, id: '2', manual: true }]
  const batch = candidates(x, row.date)
  applyChecks(batch, [0], x.rows)
  assert.equal(applyRule(x.rows[0], x.preferences).category, 'Subscriptions')
  assert.equal(applyRule(x.rows[1], x.preferences).category, 'Other')
  x.preferences.rules.push({ merchant: 'Magazine', category: 'Shopping', kind: 'expense' })
  assert.equal(applyRule(x.rows[0], x.preferences).category, 'Shopping')
  assert.equal(candidates(x, row.date).length, 0)
})
test('streamer aliases are stable and only affect display values', () => {
  const a = {
    id: 'a',
    name: 'Checking (•• 1234)',
    mask: '1234',
    currency: 'USD',
    source: 'SimpleFIN' as const,
    bank: 'Sample',
  }
  const label = streamerAccount(a).name
  assert(!label.includes('1234'))
  assert.equal(label, streamerAccount(a).name)
  const r = { ...row, name: 'Card ending in 1234' }
  const shown = streamerRows([r], [a])[0]
  assert.equal(shown.name.slice(-4), label.slice(-4))
  assert.equal(r.name, 'Card ending in 1234')
  assert.equal(shown.amount, r.amount)
  assert.equal(a.mask, '1234')
})

test('twice monthly uses the 15th and calendar month-end, including February and partial months', () => {
  const x = d()
  const values = {
    ...bill,
    start: '2024-01-01',
    frequency: 'semimonthly',
    kind: 'income',
    category: 'Income',
  }
  const e = changeEntry(x, { action: 'save', values }, '2024-03-31')!
  assert.equal(datesBetween(e, e.start, '2024-12-31').length, 24)
  assert.deepEqual(datesBetween(e, '2024-01-16', '2024-04-30'), [
    '2024-01-31',
    '2024-02-15',
    '2024-02-29',
    '2024-03-15',
    '2024-03-31',
    '2024-04-15',
    '2024-04-30',
  ])
  assert.equal(nextDate(e, '2025-02-15'), '2025-02-28')
  assert.equal(nextDate(e, '2025-12-31'), '2026-01-15')
  assert.equal(totals(withEntries(x, '2024-02-14')).income, 2 * bill.amount)
  const late = { ...e, start: '2024-02-16', end: '2024-03-15' }
  assert.deepEqual(datesBetween(late, '2024-01-01', '2024-04-30'), ['2024-02-29', '2024-03-15'])
  assert.equal(nextDate(late, '2024-02-29'), '2024-03-15')
  assert.throws(() =>
    changeEntry(x, { action: 'save', values: { ...values, end: '2024-01-14' } }, '2024-01-10'),
  )
})
test('twice-monthly expenses and detected bills show two payments in a short February forecast', () => {
  const x = d(),
    today = '2025-02-14'
  const e = changeEntry(
    x,
    { action: 'save', values: { ...bill, start: '2024-12-01', frequency: 'semimonthly' } },
    today,
  )!
  const rows = withEntries(x, today)
  const generated = recurring(rows, today, x.preferences, x.entries)
  const detected = recurring(
    rows.map((r) => ({ ...r, entryId: undefined })),
    today,
    x.preferences,
  )
  for (const list of [generated, detected]) {
    assert.equal(list.length, 1)
    assert.equal(list[0].monthly, 2 * e.amount)
    assert.deepEqual(
      nextFortnight(list, today).map((r) => r.next),
      ['2025-02-15', '2025-02-28'],
    )
  }
})
