import { useMemo, useState, type FormEvent } from 'react'
import {
  ArrowRight,
  Check,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Plus,
  Repeat2,
  Search,
  Settings2,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react'
import { remoteModel } from './network'
import { MonthHistory } from './month-history'
import { manualAccount } from '../shared/entries'
import { EntrySheet, AddEntry } from './manual'
import { useApp, type Page } from './context'
import type { Row, Kind } from '../shared/types'
import { colors } from '../shared/types'
import { parseCsv, convert, compareStatement, type Mapping } from '../shared/csv'
import { clean, fmt, monthName, totals, validKind, isSpend } from '../shared/finance'
import {
  Table,
  Merchant,
  CategoryBadge,
  IconButton,
  download,
  Section,
  Field,
  Switch,
  Submit,
  Sheet,
  Star,
  cx,
  categoryIcons,
  Segmented,
} from './ui'
import { Donut, categoryData } from './charts'
export const kinds: Kind[] = ['expense', 'income', 'refund', 'transfer']
function matches(r: Row, text: string) {
  const value = text.trim().replace(/[$,\s]/g, '')
  if (
    /^[+-]?\d+(?:\.\d{1,2})?$/.test(value) &&
    Math.round(Number(value) * 100) === (/^[+-]/.test(value) ? r.amount : Math.abs(r.amount))
  )
    return true
  if (r.classification === 'mortgage' && 'mortgage'.includes(clean(text))) return true
  if (r.account === manualAccount && 'manual entries'.includes(clean(text))) return true
  return clean([r.name, r.category, r.note, r.date, r.kind, (r.amount / 100).toFixed(2)].join(' ')).includes(
    clean(text),
  )
}
export function Transactions() {
  const { rows, period, month, p, s, open, money, exportData } = useApp()
  const [q, set] = useState(''),
    [view, pick] = useState('Month'),
    [filters, show] = useState(true),
    [category, group] = useState(''),
    [account, bank] = useState(''),
    [kind, type] = useState(''),
    [sort, order] = useState('Newest'),
    [status, filter] = useState('')
  const manualFilter = ':manual-source:'
  const [from, start] = useState(''),
    [to, end] = useState('')
  const data = useMemo(() => {
    const list = (view === 'Month' ? period.current : rows).filter(
      (r) =>
        (!q || matches(r, q)) &&
        (category === manualFilter ? r.account === manualAccount : !category || r.category === category) &&
        (!account || r.account === account) &&
        (!kind || r.kind === kind) &&
        (view !== 'Custom' || ((!from || r.date >= from) && (!to || r.date <= to))) &&
        (!status ||
          (status === 'Pending'
            ? r.pending
            : status === 'Posted'
              ? !r.pending
              : status === 'Reviewed'
                ? r.reviewed
                : !r.reviewed)),
    )
    if (sort === 'Oldest') list.reverse()
    if (sort === 'Largest') list.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
    if (sort === 'Merchant') list.sort((a, b) => a.name.localeCompare(b.name))
    return list
  }, [q, rows, month, view, category, account, kind, sort, status, from, to])
  const otherMatches = q.trim() && !data.length ? rows.filter((r) => matches(r, q)).length : 0
  const sum = totals(data),
    active = [category, account, kind, status].filter(Boolean).length
  return (
    <section className="card">
      <div className="between wrap">
        <Segmented
          value={view}
          onChange={pick}
          options={[
            ['Month', monthName(month, true)],
            ['All', 'All time'],
            ['Custom', 'Custom'],
          ]}
        />
        <div className="row wrap">
          <button className="btn" onClick={() => open({ type: s.demo ? 'setup' : 'csv' })}>
            <Upload size={15} />
            Import
          </button>
          <button
            disabled={!data.length}
            className="btn"
            onClick={() => download('Folio-transactions-' + month + '.csv', exportData(data))}
          >
            <Download size={15} />
            Export
          </button>
          <AddEntry />
        </div>
      </div>
      <div className="between wrap spaced">
        <small>Select a transaction to change its category or set a rule for that merchant.</small>
      </div>
      {view === 'Month' && <MonthHistory key={month} />}
      {view === 'Custom' && (
        <div className="form-grid spaced">
          <Field label="From">
            <input type="date" value={from} onChange={(e) => start(e.target.value)} />
          </Field>
          <Field label="To">
            <input type="date" value={to} onChange={(e) => end(e.target.value)} />
          </Field>
        </div>
      )}
      <div className="filters spaced">
        <label className="searchbox">
          <Search size={17} />
          <input
            aria-label="Search transactions"
            type="search"
            value={q}
            placeholder="Search transactions"
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <button className={cx('btn', filters && 'tint')} onClick={() => show(!filters)}>
          <SlidersHorizontal size={15} />
          Filters {active || ''}
        </button>
        <select
          className="btn"
          value={sort}
          onChange={(e) => order(e.target.value)}
          aria-label="Sort transactions"
        >
          {['Newest', 'Oldest', 'Largest', 'Merchant'].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </div>
      {filters && (
        <div className="filters spaced inset">
          <select
            aria-label="Filter by category"
            value={category}
            onChange={(e) => {
              group(e.target.value)
              if (e.target.value === manualFilter) bank('')
            }}
          >
            <option value="">All categories</option>
            <option value={manualFilter}>Manual entries</option>
            {p.categories.map((c) => (
              <option key={c.name}>{c.name}</option>
            ))}
          </select>
          <select
            aria-label="Filter by account"
            value={account}
            onChange={(e) => {
              bank(e.target.value)
              if (category === manualFilter) group('')
            }}
          >
            <option value="">All accounts</option>
            {!s.accounts.some((a) => a.id === manualAccount) && (
              <option value={manualAccount}>Manual entries</option>
            )}
            {s.accounts.map((a) => (
              <option value={a.id} key={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <select aria-label="Transaction type" value={kind} onChange={(e) => type(e.target.value)}>
            <option value="">All types</option>
            {kinds.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <select aria-label="Status" value={status} onChange={(e) => filter(e.target.value)}>
            <option value="">Any status</option>
            {['Pending', 'Posted', 'Reviewed', 'Unreviewed'].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <button
            className="link"
            onClick={() => {
              set('')
              group('')
              bank('')
              type('')
              filter('')
            }}
          >
            Reset
          </button>
        </div>
      )}
      <div className="between wrap summary-text">
        <small>
          {data.length.toLocaleString()} {data.length === 1 ? 'transaction' : 'transactions'}
        </small>
        <small>
          Posted income <b>{money(sum.income)}</b> · Spending <b>{money(sum.spending)}</b>
        </small>
      </div>
      {otherMatches > 0 && (
        <button
          className="btn tint"
          onClick={() => {
            pick('All')
            bank('')
            group('')
            type('')
            filter('')
          }}
        >
          Show {otherMatches} {otherMatches === 1 ? 'match' : 'matches'} across all dates and accounts
        </button>
      )}
      {q.trim() && !data.length && !otherMatches && (
        <div className="callout warning">
          No matching record in saved history across any date or account. A missing row doesn’t establish
          whether the bank posted a payment.
        </div>
      )}
      <Table key={view + month + category + q + sort} rows={data} />
    </section>
  )
}
function classificationReason(r: Row) {
  if (r.manual) return 'A saved choice on this transaction takes priority over automatic categories.'
  if (r.classification === 'rule') return 'Your saved merchant rule matches this name and amount direction.'
  if (r.classification === 'mortgage')
    return 'The bank name or description indicates a mortgage debit. Folio includes the payment in Housing spending.'
  if (r.classification === 'card')
    return r.amount > 0
      ? 'A payment received on the card reduces the balance owed. Folio counts it as a transfer.'
      : 'Folio recognized a payment to a credit card. The original purchases count toward spending.'
  if (r.classification === 'credit')
    return 'Folio treats card credits and refunds as reductions in spending. They’re excluded from income.'
  if (r.classification === 'pair')
    return 'Folio matched an opposite transfer of the same amount on another account within four days.'
  if (r.classification === 'deposit') return 'The transaction name or bank description indicates a deposit.'
  if (r.classification === 'model') return 'Your local model identified a likely subscription.'
  if (r.kind === 'income')
    return 'Folio counted this positive amount as income because it found no transfer or refund match.'
  if (r.kind === 'refund') return 'This credit offsets spending in its category.'
  if (r.kind === 'transfer') return 'Folio identified this as a transfer during import.'
  return r.category === 'Other'
    ? 'No more specific spending category matched.'
    : 'Folio assigned a spending category during import.'
}
export function TransactionPanel({ id }: { id: string }) {
  const { rows } = useApp()
  const row = rows.find((r) => r.id === id)
  if (row?.entryId) return <EntrySheet id={row.entryId} day={row.date} />
  return row ? (
    <RowEditor id={id} />
  ) : (
    <Sheet title="Transaction updated">
      <p>This record changed during a sync. Close the panel to review the latest records.</p>
    </Sheet>
  )
}
function RowEditor({ id }: { id: string }) {
  const { s, rows, p, open, close, act, money, toast, run } = useApp()
  const row = rows.find((r) => r.id === id)!
  const [category, group] = useState(row.category),
    [kind, pick] = useState(row.kind),
    [note, write] = useState(row.note || ''),
    [reviewed, review] = useState(!!row.reviewed)
  const [rule, enable] = useState(false),
    [loading, wait] = useState(false)
  const account = s.accounts.find((a) => a.id === row.account)
  const paired = row.pairedId ? rows.find((r) => r.id === row.pairedId) : undefined
  const counterpart = s.accounts.find((a) => a.id === paired?.account)
  function selectCategory(value: string) {
    group(value)
    if (value === 'Transfers') pick('transfer')
    else if (value === 'Income' && row.amount > 0) pick('income')
    else if (kind === 'transfer') pick(row.amount > 0 ? 'refund' : 'expense')
  }
  const related = rows.filter((r) => clean(r.name) === clean(row.name))
  const recurring = clean(row.name)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (
      await act('edit', { ids: [id], patch: { category, kind, note, reviewed }, rule }, 'Local changes saved')
    )
      close()
  }
  const suggest = async () => {
    try {
      wait(true)
      const r = await run('suggest', { name: row.name })
      selectCategory(r.category)
      toast('Suggested ' + r.category + '. Save to apply.')
    } catch (e: any) {
      toast(e.message, true)
    } finally {
      wait(false)
    }
  }
  return (
    <Sheet title="Transaction details">
      <form className="stack" onSubmit={submit}>
        <div className="transaction-hero">
          <Merchant name={row.name} category={category} />
          <h2>{row.name}</h2>
          <strong>{money(row.amount)}</strong>
          <small>
            {fmt(row.date, { month: 'long', day: 'numeric', year: 'numeric' })} ·{' '}
            {row.pending ? 'Pending' : 'Posted'}
          </small>
        </div>
        <div className="setting-line inset">
          <Merchant name={account?.bank || ''} />
          <div>
            <b>{account?.name}</b>
            <small>
              {account?.bank} {account?.mask && '•• ' + account.mask}
            </small>
          </div>
        </div>
        <div className="labeled">
          <b>
            {account?.source} ·{' '}
            {row.manual
              ? 'Saved category'
              : row.classification === 'rule'
                ? 'Merchant rule'
                : row.classification === 'model'
                  ? 'Local model'
                  : 'Folio classification'}
          </b>
          <small>{classificationReason(row)}</small>
          {paired && (
            <button
              type="button"
              className="link"
              onClick={() =>
                open({ type: 'transactions', title: 'Both sides of the transfer', rows: [row, paired] })
              }
            >
              Matched with {counterpart?.name} · {money(paired.amount)} <ArrowRight size={14} />
            </button>
          )}
        </div>
        <div className="form-grid">
          <Field label="Category">
            <select value={category} onChange={(e) => selectCategory(e.target.value)}>
              {p.categories
                .filter((c) => c.name !== 'Income' || row.amount > 0)
                .map((c) => (
                  <option key={c.name}>{c.name}</option>
                ))}
            </select>
          </Field>
          <Field label="Type">
            <select
              value={kind}
              onChange={(e) => {
                const selected = e.target.value as Kind
                pick(selected)
                if (selected === 'transfer') group('Transfers')
                else if (selected === 'income') group('Income')
                else if (['Income', 'Transfers'].includes(category)) group('Other')
              }}
            >
              {kinds
                .filter((k) => validKind(k, row.amount))
                .map((k) => (
                  <option key={k}>{k}</option>
                ))}
            </select>
          </Field>
        </div>
        <div className="between">
          <button type="button" className="link" onClick={() => open({ type: 'category' })}>
            <Plus size={15} />
            New category
          </button>
          <button
            type="button"
            className="link"
            disabled={loading}
            onClick={() => (s.model.chat ? suggest() : open({ type: 'model' }))}
          >
            <Star size={14} />
            {loading ? 'Classifying…' : s.model.chat ? 'Suggest category' : 'Set up AI'}
          </button>
        </div>
        {kind === 'transfer' && <small>Transfers are excluded from income and spending.</small>}
        <Field label="Personal note">
          <textarea
            rows={2}
            maxLength={1000}
            value={note}
            onChange={(e) => write(e.target.value)}
            placeholder="Add a note…"
          />
        </Field>
        <Switch label="Mark as reviewed" checked={reviewed} onChange={review} />
        <Switch
          label="Create a merchant rule"
          hint={
            'Apply this type and category to matching ' + row.name + ' transactions, except manual edits.'
          }
          checked={rule}
          onChange={enable}
        />
        <small>Edits apply only in Folio. Your bank records stay unchanged.</small>
        <Submit>Save changes</Submit>
        <button
          className="btn"
          type="button"
          onClick={() => open({ type: 'transactions', title: row.name, rows: related })}
        >
          All {related.length} transactions <ArrowRight size={16} />
        </button>
        {kind === 'expense' && (
          <button
            type="button"
            className="link center"
            onClick={async () => {
              if (
                await act(
                  'preferences',
                  { patch: { recurring: { ...p.recurring, [recurring]: 'include' } } },
                  'Marked as recurring',
                )
              )
                close()
            }}
          >
            <Repeat2 size={16} />
            Mark as recurring
          </button>
        )}
      </form>
    </Sheet>
  )
}
export function TransactionList({ title, rows }: { title: string; rows: Row[] }) {
  const { rows: all, exportData, money } = useApp()
  const ids = new Set(rows.map((r) => r.id))
  const data = all.filter((r) => ids.has(r.id))
  const t = totals(data)
  return (
    <Sheet title={title} wide>
      <div className="between wrap">
        <small>
          {data.length} transactions · Net cash flow {money(t.net)}
        </small>
        <button
          className="btn"
          disabled={!data.length}
          onClick={() => download('Folio-selection.csv', exportData(data))}
        >
          <Download size={15} />
          Export
        </button>
      </div>
      <div className="spaced">
        <Table rows={data} />
      </div>
    </Sheet>
  )
}
export function Categories() {
  const { period, p, money, open, s, act, busy, scanStatus } = useApp()
  const [display, set] = useState('Spending')
  const current = period.current
  const groups = p.categories
    .map((c) => {
      const list = current.filter(
        (r) => r.category === c.name && (display === 'Spending' ? isSpend(r) : true),
      )
      const t = totals(list)
      return { ...c, list, value: display === 'Spending' ? t.spending : t.net }
    })
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
  return (
    <>
      <Section
        title="Spending mix"
        action={
          <button className="btn" onClick={() => open({ type: 'rules' })}>
            <Settings2 size={15} />
            Rules · {p.rules.length}
          </button>
        }
      >
        <Donut large items={categoryData(current, p.categories, 10)} />
        {!s.demo && (
          <div className="inset spaced">
            {s.model.chat && !remoteModel(s.model) ? (
              <Switch
                label="Find subscriptions with my local model"
                checked={!!s.localSubscriptions}
                disabled={busy}
                onChange={(enabled) => void act('localSubscriptions', { enabled })}
                hint={
                  'Checks merchant names and payment frequency automatically while unlocked. Your edits and rules take priority.' +
                  (s.localSubscriptions ? ' ' + (scanStatus || 'Checking merchants…') : '')
                }
              />
            ) : (
              <div className="between wrap">
                <small>
                  Folio recognizes common subscriptions offline. Choose a local model to check more merchants.
                </small>
                <button className="link" onClick={() => open({ type: 'model' })}>
                  Model settings
                </button>
              </div>
            )}
          </div>
        )}
      </Section>
      <Section
        title="Categories"
        action={
          <button className="btn primary" onClick={() => open({ type: 'category' })}>
            <Plus size={15} />
            New category
          </button>
        }
      >
        <Segmented
          options={[
            ['Spending', 'Spending'],
            ['All', 'All activity'],
          ]}
          value={display}
          onChange={set}
        />
        <div className="category-grid spaced">
          {groups.map((c) => (
            <button
              className="category-tile"
              key={c.name}
              onClick={() => open({ type: 'transactions', rows: c.list, title: c.name })}
            >
              <CategoryBadge name={c.name} big />
              <span className="labeled">
                <b>{c.name}</b>
                <small>{c.list.length} transactions</small>
              </span>
              <strong>{money(c.value)}</strong>
              <ChevronRight size={14} />
            </button>
          ))}
        </div>
      </Section>
    </>
  )
}
export function NewCategory() {
  const { p, save, close, toast } = useApp()
  const [name, set] = useState(''),
    [color, pick] = useState(colors[0]),
    [icon, select] = useState('tag')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim() || p.categories.some((c) => clean(c.name) === clean(name)))
      return toast('Choose a unique category name.', true)
    if (await save({ categories: [...p.categories, { name: name.trim(), color, icon }] }, 'Category created'))
      close()
  }
  return (
    <Sheet title="New category">
      <form className="stack" onSubmit={submit}>
        <Field label="Name">
          <input
            required
            maxLength={48}
            autoFocus
            placeholder="e.g. Pets"
            value={name}
            onChange={(e) => set(e.target.value)}
          />
        </Field>
        <b>Color</b>
        <div className="swatches">
          {colors.map((c) => (
            <button
              type="button"
              key={c}
              aria-label={c}
              aria-pressed={color === c}
              style={{ background: c }}
              onClick={() => pick(c)}
            >
              {color === c && <Check size={17} />}
            </button>
          ))}
        </div>
        <b>Icon</b>
        <div className="swatches icons">
          {Object.entries(categoryIcons).map(([key, Icon]) => (
            <button
              type="button"
              key={key}
              aria-label={key}
              aria-pressed={key === icon}
              style={key === icon ? { background: color, color: 'white' } : {}}
              onClick={() => select(key)}
            >
              <Icon size={18} />
            </button>
          ))}
        </div>
        <Submit>Create category</Submit>
      </form>
    </Sheet>
  )
}
export function Rules() {
  const { p, save, rows } = useApp()
  const [name, set] = useState(''),
    [category, pick] = useState('Other'),
    [kind, type] = useState<Kind>('expense')
  return (
    <Sheet title="Merchant rules">
      <div className="stack">
        <p>Rules match exact merchant names, ignoring case and extra spaces. Manual edits take priority.</p>
        <form
          className="stack-sm inset"
          onSubmit={async (e) => {
            e.preventDefault()
            if (
              await save(
                {
                  rules: [
                    { merchant: name, category, kind },
                    ...p.rules.filter((r) => clean(r.merchant) !== clean(name)),
                  ],
                },
                'Rule saved',
              )
            )
              set('')
          }}
        >
          <Field label="Merchant">
            <input
              list="merchant-names"
              placeholder="Merchant name"
              value={name}
              onChange={(e) => set(e.target.value)}
              required
            />
          </Field>
          <datalist id="merchant-names">
            {[...new Set(rows.map((r) => r.name))].slice(0, 1000).map((n) => (
              <option key={n}>{n}</option>
            ))}
          </datalist>
          <div className="form-grid">
            <Field label="Category">
              <select value={category} onChange={(e) => pick(e.target.value)}>
                {p.categories.map((c) => (
                  <option key={c.name}>{c.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Type">
              <select value={kind} onChange={(e) => type(e.target.value as Kind)}>
                {kinds.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </Field>
          </div>
          <Submit>Save rule</Submit>
        </form>
        {p.rules.map((r) => (
          <div className="setting-line" key={r.merchant}>
            <CategoryBadge name={r.category} big />
            <div>
              <b>{r.merchant}</b>
              <small>
                {r.category} · {r.kind}
              </small>
            </div>
            <IconButton
              label={'Remove rule for ' + r.merchant}
              icon={Trash2}
              onClick={() => save({ rules: p.rules.filter((rule) => rule !== r) }, 'Rule removed')}
            />
          </div>
        ))}
      </div>
    </Sheet>
  )
}
export function SearchPanel() {
  const { rows, go, ask } = useApp()
  const [q, set] = useState('')
  const pages: Page[] = [
    'Overview',
    'Transactions',
    'Budgets',
    'Recurring',
    'Insights',
    'Chart studio',
    'Goals',
    'Categories',
    'Accounts',
    'Reports',
    'Settings',
    'Automations',
  ]
  const results = rows.filter((r) => matches(r, q)).slice(0, 12)
  return (
    <Sheet title="Search Folio" wide>
      <div className="stack">
        <label className="searchbox">
          <Search size={17} />
          <input
            type="search"
            autoFocus
            placeholder="Find a merchant, category, amount or page…"
            value={q}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        {q && (
          <button className="btn" onClick={() => ask(q)}>
            <Star size={16} />
            Ask Folio about this
          </button>
        )}
        <div className="row wrap">
          {pages
            .filter((p) => clean(p).includes(clean(q)))
            .map((p) => (
              <button className="btn" key={p} onClick={() => go(p)}>
                {p}
                <ChevronRight size={14} />
              </button>
            ))}
        </div>
        <h3>{q ? 'Matching transactions' : 'Recent activity'}</h3>
        <Table rows={results} compact />
      </div>
    </Sheet>
  )
}

function StatementResult({ rows, account }: { rows: Row[]; account: string }) {
  const { rows: saved, money, month, p } = useApp()
  const [limit, more] = useState(30)
  const report = useMemo(() => compareStatement(rows, saved, account, month), [rows, saved, account, month])
  const differences = [
    ...report.missing.map((r) => ({ r, label: 'CSV only' })),
    ...report.extra.map((r) => ({ r, label: 'Folio only' })),
    ...report.review.map(({ row: r, candidate }) => ({
      r,
      label: 'Same amount and date · ' + candidate.name,
    })),
  ]
  if (!report.count)
    return (
      <p className="callout warning">
        The CSV has no rows dated {monthName(month)}. Check the month and date column.
      </p>
    )
  return (
    <div className="stack">
      <h2>
        {report.count} statement rows · {report.matched} exact matches
      </h2>
      <p>
        {report.missing.length} CSV only · {report.extra.length} Folio only · {report.review.length} different
        names
      </p>
      <small>
        Compares posted date, signed amount and name, including transfers. Check nearby dates for shifted
        postings. The CSV stays in this tab and no rows are added.
      </small>
      {differences.slice(0, limit).map(({ r, label }, i) => (
        <div className="between" key={i}>
          <span className="labeled">
            <b>{p.streamer ? 'Description hidden' : r.name}</b>
            <small>
              {fmt(r.date)} · {label}
            </small>
          </span>
          <b>{money(r.amount)}</b>
        </div>
      ))}
      {differences.length > limit && (
        <button type="button" className="link" onClick={() => more(limit + 30)}>
          Show more differences
        </button>
      )}
    </div>
  )
}
export function CsvImport({ compareAccount = '' }: { compareAccount?: string }) {
  const { s, p, act, go, toast, money, setMonth, month } = useApp()
  const [text, set] = useState(''),
    [file, label] = useState(''),
    [name, rename] = useState(''),
    [account, choose] = useState('')
  const [mapping, update] = useState<Mapping | null>(null)
  const [err, error] = useState('')
  const parsed = useMemo(() => (text ? parseCsv(text) : null), [text])
  const result = useMemo(
    () => (parsed && mapping ? convert(parsed.lines, mapping, account || 'preview', s) : null),
    [parsed, mapping, account, s],
  )
  async function load(file?: File) {
    if (!file) return
    error('')
    set('')
    update(null)
    try {
      if (file.size > 8000000) throw Error('Choose a CSV smaller than 8 MB.')
      const content = await file.text(),
        r = parseCsv(content)
      label(file.name)
      rename(file.name.replace(/\.csv$/i, '').slice(0, 80))
      update(r.mapping)
      set(content)
    } catch (e: any) {
      error(e.message)
    }
  }
  const select = (k: Exclude<keyof Mapping, 'format' | 'decimal' | 'invert'>, title: string) => (
    <Field label={title}>
      <select value={mapping![k]} onChange={(e) => update({ ...mapping!, [k]: Number(e.target.value) })}>
        <option value={-1}>{k === 'amount' ? 'Separate debit and credit' : 'Choose column'}</option>
        {parsed!.header.map((n, i) => (
          <option key={i} value={i}>
            {n || 'Column ' + (i + 1)}
          </option>
        ))}
      </select>
    </Field>
  )
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (compareAccount) return
    const res = await act('import', { text, name, account, mapping })
    if (res) {
      if (res.month && res.month <= s.today.slice(0, 7)) setMonth(res.month)
      go('Transactions')
      toast(`Imported ${res.added} transactions · ${res.duplicates} duplicates skipped`)
    }
  }
  return (
    <Sheet title={compareAccount ? 'Compare statement · ' + monthName(month) : 'Import transactions'} wide>
      <form className="stack" onSubmit={submit}>
        {compareAccount && (
          <p>
            Choose a bank CSV of posted transactions for{' '}
            <b>{s.accounts.find((a) => a.id === compareAccount)?.name}</b>. This comparison won’t change your
            records.
          </p>
        )}
        <label
          className="dropzone"
          onDrop={(e) => {
            e.preventDefault()
            load(e.dataTransfer.files[0])
          }}
          onDragOver={(e) => e.preventDefault()}
        >
          <FileSpreadsheet size={28} />
          <b>{file && p.streamer ? 'CSV selected' : file || 'Choose a CSV or drop it here'}</b>
          <small>One account per file · {p.currency} · Stays in this browser</small>
          <input
            type="file"
            accept=".csv,text/csv"
            aria-label="Choose CSV"
            onChange={(e) => load(e.target.files?.[0])}
          />
        </label>
        {err && (
          <p className="red" role="alert">
            {err}
          </p>
        )}
        {mapping && parsed && result ? (
          <>
            {!compareAccount && (
              <div className="form-grid">
                <Field label="Destination">
                  <select value={account} onChange={(e) => choose(e.target.value)}>
                    <option value="">New account</option>
                    {s.accounts
                      .filter((a) => a.source === 'CSV')
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                  </select>
                </Field>
                {!account && (
                  <Field label="Account name">
                    <input required value={name} maxLength={80} onChange={(e) => rename(e.target.value)} />
                  </Field>
                )}
              </div>
            )}
            <div className="form-grid">
              {select('name', 'Merchant')}
              {select('date', 'Date')}
              <Field label="Date format">
                <select
                  value={mapping.format}
                  onChange={(e) => update({ ...mapping, format: e.target.value as Mapping['format'] })}
                >
                  <option value="MDY">MM/DD/YYYY or ISO</option>
                  <option value="DMY">DD/MM/YYYY or ISO</option>
                </select>
              </Field>
              {select('amount', 'Amount')}
              {mapping.amount < 0 && (
                <>
                  {select('debit', 'Debit')}
                  {select('credit', 'Credit')}
                </>
              )}
            </div>
            <details>
              <summary>Optional columns</summary>
              <div className="form-grid spaced">
                {select('type', 'Type')}
                {select('category', 'Category')}
                {select('external', 'Transaction ID')}
                <Field label="Decimal separator">
                  <select
                    value={mapping.decimal}
                    onChange={(e) => update({ ...mapping, decimal: e.target.value as Mapping['decimal'] })}
                  >
                    <option value=".">Period · 1,234.56</option>
                    <option value=",">Comma · 1.234,56</option>
                  </select>
                </Field>
              </div>
            </details>
            <Switch
              label="Reverse amount signs"
              hint="Purchases should be negative. Deposits should be positive."
              checked={mapping.invert}
              onChange={(invert) => update({ ...mapping, invert })}
            />
            {!compareAccount && (
              <div className="between">
                <h2>Preview · {result.rows.length} new</h2>
                <small>{result.duplicates} duplicates skipped</small>
              </div>
            )}
            {result.errors.length > 0 && (
              <p className="callout warning" role="alert">
                Check mapped columns, date format and decimal separator. Invalid data on rows{' '}
                {result.errors.slice(0, 6).join(', ')}
                {result.errors.length > 6 ? '…' : ''}.
              </p>
            )}
            {compareAccount ? (
              result.errors.length ? null : result.duplicates ? (
                <div className="callout warning">
                  Repeated transaction IDs. Check the file or clear the transaction ID column to compare each
                  occurrence.
                </div>
              ) : (
                <StatementResult account={compareAccount} rows={result.rows} />
              )
            ) : (
              <>
                {result.rows.slice(0, 4).map((r) => (
                  <div key={r.id} className="between">
                    <small>{fmt(r.date)}</small>
                    <b className="truncate">{r.name}</b>
                    <span className="amount">{money(r.amount)}</span>
                  </div>
                ))}
                <small>
                  Use posted transactions only. For overlapping files, choose the original destination
                  account. Without transaction IDs, matching uses date, merchant, amount and occurrence count.
                </small>
                <Submit disabled={!result.rows.length || result.errors.length > 0}>
                  Import {result.rows.length} transactions
                </Submit>
              </>
            )}
          </>
        ) : (
          <div className="callout">
            Include a header row with a date, merchant description and either a signed amount or debit and
            credit columns.
          </div>
        )}
      </form>
    </Sheet>
  )
}
