import type { Row, Kind, Ledger } from './types.ts'
import { classify, clean, date, iso, pad, validKind } from './math.ts'
export type Mapping = {
  date: number
  name: number
  amount: number
  debit: number
  credit: number
  category: number
  type: number
  external: number
  format: 'MDY' | 'DMY'
  decimal: '.' | ','
  invert: boolean
}
export function parseCsv(text: string) {
  if (text.length > 8_000_000) throw Error('Import less than 8 MB at a time.')
  const first = text.split(/\r?\n/, 1)[0],
    sep = first.includes('\t') ? '\t' : first.includes(';') ? ';' : ','
  const records: string[][] = []
  let record: string[] = [],
    s = '',
    quote = false
  text = text.replace(/^\uFEFF/, '')
  for (let i = 0; i <= text.length; i++) {
    const c = text[i]
    if (quote) {
      if (c === '"' && text[i + 1] === '"') {
        s += '"'
        i++
      } else if (c === '"') quote = false
      else s += c
    } else if (c === '"' && !s) quote = true
    else if (c === sep) {
      record.push(s.trim())
      s = ''
    } else if (c === '\n' || c === '\r' || i === text.length) {
      record.push(s.trim())
      s = ''
      if (record.some(Boolean)) records.push(record)
      record = []
    } else s += c
    if (records.length > 50001 || record.length > 250)
      throw Error('Too many rows or columns. Split the file first.')
  }
  if (quote || records.length < 2) throw Error('Choose a CSV with a header and at least one complete row.')
  const [header, ...lines] = records
  const find = (re: RegExp) => header.findIndex((c) => re.test(clean(c)))
  const mapping: Mapping = {
    date: find(/^(date|posted|posting date|transaction date|post date|posted date)$/),
    name: find(/^(description|payee|name|narrative|merchant|transaction description|memo)$/),
    amount: find(/^(amount|value|transaction amount|signed amount)$/),
    debit: find(/^(debit|withdrawal|outflow|debit amount)$/),
    credit: find(/^(credit|deposit|inflow|credit amount)$/),
    category: find(/^category$/),
    type: find(/^(type|kind)$/),
    external: find(/^(transaction id|id|reference number)$/),
    format: 'MDY',
    decimal: '.',
    invert: false,
  }
  return { header, lines, mapping }
}
function parseAmount(s: string, decimal: Mapping['decimal']) {
  let value = s
    .replace(/[$€£₹]/g, '')
    .trim()
    .replace(/^\((.*)\)$/, '-$1')
  if (decimal === ',') value = value.replace(/[,.]/g, (ch) => (ch === ',' ? '.' : ','))
  // Never silently reinterpret a decimal separator as thousands.
  if (!/^[+-]?(?:\d+|\d{1,3}(?:[, \u00A0\u202F]\d{3})+)(?:\.\d{1,2})?$/.test(value)) return NaN
  const amount = Number(value.replace(/[,\s]/g, ''))
  return Math.abs(amount) < 10_000_000_000 ? Math.round(amount * 100) : NaN
}
export function convert(lines: string[][], map: Mapping, account: string, data: Ledger) {
  const errors: number[] = [],
    rows: Row[] = [],
    counts = new Map<string, number>(),
    seen = new Set(data.rows.map((r) => r.id))
  let duplicates = 0
  for (const [i, line] of lines.entries()) {
    const name = line[map.name]?.trim(),
      ds = line[map.date]?.split(/[\/.-]/) || []
    let [y, m, d] = ds
    if (y?.length !== 4) {
      y = ds[2]
      m = ds[map.format === 'MDY' ? 0 : 1]
      d = ds[map.format === 'MDY' ? 1 : 0]
      if (y?.length === 2) y = '20' + y
    }
    const stamp = y + '-' + pad(Number(m)) + '-' + pad(Number(d))
    const debit = line[map.debit],
      credit = line[map.credit]
    const debitValue = Math.abs(parseAmount(debit || '0', map.decimal))
    const creditValue = Math.abs(parseAmount(credit || '0', map.decimal))
    const split =
      (!debit && !credit) || (debitValue && creditValue) || map.debit === map.credit
        ? NaN
        : creditValue - debitValue
    const amount =
      (map.amount >= 0 ? parseAmount(line[map.amount] || '', map.decimal) : split) * (map.invert ? -1 : 1)
    if (
      ds.length !== 3 ||
      !name ||
      name.length > 180 ||
      !Number.isSafeInteger(amount) ||
      !/^(\d{4})-\d{2}-\d{2}$/.test(stamp) ||
      iso(date(stamp)) !== stamp
    ) {
      errors.push(i + 2)
      continue
    }
    const ref = line[map.external]
    if (ref?.length > 200) {
      errors.push(i + 2)
      continue
    }
    const base = account + ':' + (ref ? 'ref:' + ref : JSON.stringify([stamp, clean(name), amount]))
    const n = (counts.get(base) || 0) + 1
    counts.set(base, n)
    const id = base + ':' + (ref ? 1 : n)
    if (seen.has(id)) {
      duplicates++
      continue
    }
    const tag = classify(name, amount)
    const type = clean(line[map.type] || '') as Kind
    if (['income', 'expense', 'transfer', 'refund'].includes(type) && validKind(type, amount)) tag.kind = type
    const requested = clean(line[map.category] || '')
    const explicit =
      data.preferences.categories.find((c) => clean(c.name) === requested)?.name ??
      (requested === 'entertainment' ? 'Subscriptions' : undefined)
    tag.category = explicit ?? (tag.kind === 'transfer' ? 'Transfers' : tag.category)
    seen.add(id)
    rows.push({ account, id, name, amount, date: stamp, ...tag, ...(explicit ? { manual: true } : {}) })
  }
  return { errors, rows, duplicates }
}
// Guard against formula execution by spreadsheet apps when opening exported text.
export function csvCell(v: string) {
  return '"' + (/^\s*[=+\-@\t\r]/.test(v) ? "'" : '') + v.replaceAll('"', '""') + '"'
}
export function exportRows(rows: Row[], data: Ledger) {
  return [
    'Date,Merchant,Amount,Category,Kind,Account,Currency,Status,Note',
    ...rows.map((r) =>
      [
        r.date,
        csvCell(r.name),
        (r.amount / 100).toFixed(2),
        csvCell(r.category),
        r.kind,
        csvCell(data.accounts.find((a) => a.id === r.account)?.name || ''),
        data.preferences.currency,
        r.pending ? 'Pending' : 'Posted',
        csvCell(r.note || ''),
      ].join(','),
    ),
  ].join('\r\n')
}

// Compare one signed occurrence at a time. Do not collapse equal payments,
// infer a match from a date alone, or write statement rows into the ledger.
export function compareStatement(statement: Row[], ledger: Row[], account: string, month: string) {
  const supplied = statement.filter((r) => r.date.startsWith(month))
  const saved = ledger.filter((r) => r.account === account && !r.pending && r.date.startsWith(month))
  const key = (r: Row) => r.date + '|' + r.amount
  const exact = (r: Row) => key(r) + '|' + clean(r.name)
  const used = new Set<Row>()
  function match(rows: Row[], fingerprint: (r: Row) => string) {
    const pool = new Map<string, Row[]>()
    for (const r of saved) {
      if (used.has(r)) continue
      const k = fingerprint(r)
      if (!pool.has(k)) pool.set(k, [])
      pool.get(k)!.push(r)
    }
    return rows.flatMap((row) => {
      const candidate = pool.get(fingerprint(row))?.pop()
      if (!candidate) return [row]
      used.add(candidate)
      if (fingerprint === key) review.push({ row, candidate })
      return []
    })
  }
  const review: { row: Row; candidate: Row }[] = []
  const unmatched = match(supplied, exact)
  const missing = match(unmatched, key)
  return {
    count: supplied.length,
    matched: supplied.length - unmatched.length,
    missing,
    review,
    extra: saved.filter((r) => !used.has(r)),
  }
}
