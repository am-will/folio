import { defaults, type Ledger, type Kind, type Row } from './types.ts'
import { monthsTo, daysIn, pad, iso, shift } from './math.ts'
export function demo(today = iso()): Ledger {
  const month = Number(today.slice(-2)) < 24 ? shift(today, -1) : today.slice(0, 7)
  const last = month === today.slice(0, 7) ? Number(today.slice(-2)) : daysIn(month)
  const rows: Row[] = []
  let seed = 497
  const random = () => {
    seed = (seed * 48271) % 2147483647
    return seed / 2147483647
  }
  const pick = (list: string[]) => list[Math.floor(random() * list.length)]
  for (const [i, m] of monthsTo(month, 15).entries()) {
    const limit = i === 14 ? last : daysIn(m)
    let n = 0
    function add(
      day: number,
      name: string,
      value: number,
      category: string,
      account = 'sapphire',
      kind: Kind = 'expense',
    ) {
      if (day > limit) return
      rows.push({
        id: 'sample-' + m + '-' + n++,
        date: m + '-' + pad(day),
        name,
        category,
        amount: Math.round(value * 100) * (kind === 'expense' ? -1 : 1),
        kind,
        account,
      })
    }
    const earnings = [
      7621, 8150, 8095, 7650, 8037, 8450, 8180, 8250, 8720, 8490, 8340, 8980, 8680, 8230, 9060,
    ]
    const rent = 862.5
    add(1, 'Northstar Studio', 3575, 'Income', 'checking', 'income')
    add(15, 'Northstar Studio', 3575, 'Income', 'checking', 'income')
    add(21, 'Freelance deposit', earnings[i] - 7150, 'Income', 'checking', 'income')
    // A biweekly housing payment, adjusted when the posting date falls on a weekend.
    for (const day of i === 14 ? [8, 22] : i === 13 ? [4, 18] : [6, 20])
      add(day, 'Cedar Heights', rent, 'Housing', 'checking')
    add(8, 'Verizon', 69.99, 'Bills & utilities', 'checking')
    add(12, 'Apple iCloud', 9.99, 'Subscriptions')
    add(21, 'Netflix', i === 14 ? 22.99 : 17.99, 'Subscriptions')
    add(3, 'Figma', 15, 'Subscriptions')
    add(7, 'Equinox', 120, 'Health', 'gold')
    add(17, 'PG&E', 84 + random() * 69, 'Bills & utilities', 'checking')
    add(26, 'Notion', 10, 'Subscriptions', 'gold')
    add(i === 14 ? last - 1 : 28, 'Spotify', 11.99, 'Subscriptions')
    add(9, 'Credit card payment', -1573.38, 'Transfers', 'checking', 'transfer')
    add(10, 'Payment thank you', 1573.38, 'Transfers', 'sapphire', 'transfer')
    if (i % 3 === 0) add(19, i % 2 ? 'Airbnb' : 'Lakeside Lodge', 238 + random() * 276, 'Travel', 'gold')
    if (i === 14) {
      add(13, 'Uber', 24.81, 'Transport')
      add(13, 'Uber', 24.81, 'Transport')
    }
    if (i === 13) add(17, 'DoorDash', 185.68, 'Dining', 'gold')
    if (i === 11) add(16, 'Delta Air Lines', 426.1, 'Travel', 'gold')
    const mult = [1, 1, 0.86, 1.2, 0.91, 1.08, 1.23, 0.93, 1.1, 1.22, 1, 1.1, 0.96, 1, 0.96][i]
    for (let d = 1; d <= Math.min(limit - (i === 14 ? 1 : 0), 29); d++) {
      if ([2, 6, 10, 15, 18, 22, 26].includes(d))
        add(
          d,
          pick(['Whole Foods', 'Trader Joe’s', 'Safeway']),
          mult * (45 + random() * 86),
          'Groceries',
          'gold',
        )
      if (random() > 0.34)
        add(
          d,
          pick([
            'Sweetgreen',
            'Starbucks',
            'Chipotle',
            'Blue Bottle Coffee',
            'Uber Eats',
            'DoorDash',
            'Nopa',
          ]),
          mult * (8 + random() * 43) * (i === 13 ? 1.2 : 1),
          'Dining',
          'gold',
        )
      if ([1, 3, 9, 12, 16, 20, 23, 27].includes(d))
        add(
          d,
          pick(['Target', 'Apple', 'Nike', 'Amazon', 'Everlane', 'Uniqlo']),
          mult * (23 + random() * 105),
          'Shopping',
        )
      if (d % 3 === 0 || random() > 0.77)
        add(d, pick(['Uber', 'Lyft', 'Shell', 'BART']), mult * (12 + random() * 37), 'Transport', 'gold')
      if ([11, 18, 24].includes(d))
        add(
          d,
          pick(['AMC Theatres', 'City Lights Books', 'Golden Gate Park']),
          23 + random() * 69,
          'Shopping',
        )
    }
    if (i === 14) {
      add(last - 1, 'Apple', 29.99, 'Shopping')
      add(last, 'Uber', 24.58, 'Transport', 'gold')
      add(last, 'Whole Foods', 86.42, 'Groceries', 'gold')
      add(last, 'Starbucks', 7.85, 'Dining', 'sapphire')
    }
  }
  const preferences = defaults()
  Object.assign(preferences, {
    institutionCount: 2,
    monthlySavings: 250000,
    savingsGoal: 3000000,
    goalName: 'Home down payment',
    savedAlready: 1845000,
    budgets: {
      Housing: 180000,
      Groceries: 75000,
      Dining: 50000,
      Shopping: 70000,
      Transport: 42000,
      Subscriptions: 23000,
      'Bills & utilities': 30000,
      Health: 16000,
      Travel: 25000,
    },
  })
  return {
    preferences,
    rows: rows.reverse().sort((a, b) => b.date.localeCompare(a.date)),
    reports: [],
    accounts: [
      {
        id: 'checking',
        name: 'Total Checking',
        bank: 'Chase',
        mask: '3842',
        currency: 'USD',
        source: 'Demo',
      },
      {
        id: 'sapphire',
        name: 'Sapphire Preferred',
        bank: 'Chase',
        mask: '9241',
        currency: 'USD',
        source: 'Demo',
      },
      {
        id: 'gold',
        name: 'Gold Card',
        bank: 'American Express',
        mask: '8064',
        currency: 'USD',
        source: 'Demo',
      },
    ],
  }
}
