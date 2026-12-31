import { useState, type FormEvent } from 'react'
import { Plus, ChevronRight, CalendarDays, Repeat2, ArrowDownLeft, ArrowUpRight } from 'lucide-react'
import { useApp } from './context'
import { Field, Sheet, Segmented, Submit, Section, Merchant, IconButton } from './ui'
import { type Entry } from '../shared/types'
import { classify, fmt, clean } from '../shared/math'
import { datesBetween, frequencies, nextDate, halfMonthDate } from '../shared/entries'

export function AddEntry({ compact = false, repeat = false }: { compact?: boolean; repeat?: boolean }) {
  const { open } = useApp()
  const add = () => open({ type: 'entry', repeat })
  if (compact) return <IconButton icon={Plus} label="Add transaction" onClick={add} />
  return (
    <button className="btn primary" onClick={add}>
      <Plus size={16} />
      {repeat ? 'Add recurring' : 'Add transaction'}
    </button>
  )
}
export function EntrySheet({ id, repeat, day }: { id?: string; repeat?: boolean; day?: string }) {
  const { s, p, act, close, open, busy, money, setMonth, go, toast, rows } = useApp()
  const source = s.entries?.find((e) => e.id === id)
  const single = !!(day && source && source.frequency !== 'once')
  const [kind, setKind] = useState<Entry['kind']>(source?.kind || 'expense')
  const [name, setName] = useState(source?.name || '')
  const [amount, setAmount] = useState(source ? String(source.amount / 100) : '')
  const [category, pick] = useState(source?.category || '')
  const [frequency, setFrequency] = useState<Entry['frequency']>(
    single ? 'once' : source?.frequency || (repeat ? 'monthly' : 'once'),
  )
  const [start, setDate] = useState(day || source?.start || s.today)
  const [end, setEnd] = useState(single ? '' : source?.end || '')
  const [note, setNote] = useState(source?.note || '')
  const [confirm, setConfirm] = useState<'remove' | 'stop' | ''>('')
  if (id && !source)
    return <Sheet title="Entry unavailable">Close this panel and reopen your transactions.</Sheet>
  const recurring = frequency !== 'once'
  const series = !!source && !single && source.frequency !== 'once'
  const suggested = kind === 'income' ? 'Income' : classify(name, -1).category
  const label =
    category || (['Income', 'Transfers'].includes(suggested) && kind === 'expense' ? 'Other' : suggested)
  const cents = Math.round(Number(amount) * 100)
  const values = {
    name: name.trim(),
    amount: cents,
    kind,
    category: label,
    start,
    frequency,
    end: recurring ? end : '',
    note,
  }
  const twice = frequency === 'semimonthly'
  const draft = { ...values, id: id || '', skipped: single ? [] : source?.skipped || [] }
  const dateOK = start >= '1900-01-01' && start <= '2199-12-31' && start.length === 10
  const first = twice && dateOK ? halfMonthDate(start) : start
  const valid = !!(name.trim() && cents > 0 && dateOK && (!values.end || values.end >= first))
  const posted = dateOK ? datesBetween(draft, start, s.today) : []
  const next = dateOK ? nextDate(draft, s.today) : ''
  const match =
    !id &&
    cents > 0 &&
    rows.some(
      (r) =>
        r.amount === (kind === 'income' ? cents : -cents) &&
        clean(r.name) === clean(name) &&
        posted.includes(r.date),
    )
  const save = async (action: 'remove' | 'stop' | 'save') => {
    const result = await act('entry', {
      entry: { action, id, day: single ? day : undefined, values: action === 'save' ? values : undefined },
    })
    if (!result) return
    if (action === 'save' && posted.length) setMonth(posted.at(-1)!.slice(0, 7))
    if (action === 'save' && !posted.length) go('Recurring')
    else if (series && day === undefined) go('Recurring')
    else close()
    toast(
      action === 'remove'
        ? 'Entry deleted'
        : action === 'stop'
          ? 'Future entries stopped'
          : posted.length
            ? 'Transaction saved'
            : 'Scheduled in Recurring',
    )
  }
  if (confirm)
    return (
      <Sheet
        title={
          confirm === 'stop' ? 'Stop repeating?' : series ? 'Delete the whole series?' : 'Delete this entry?'
        }
      >
        <div className="stack">
          <p>
            {source?.name} · {money(source!.amount)}
          </p>
          <p>
            {confirm === 'stop'
              ? 'All payments through today will stay in your history.'
              : series
                ? 'All past and future entries in this series will be removed. Individually edited payments stay separate.'
                : 'This removes only this payment from Folio.'}
          </p>
          <div className="actions">
            <button className="btn" onClick={() => setConfirm('')}>
              Cancel
            </button>
            <button className="btn danger" disabled={busy} onClick={() => save(confirm)}>
              {confirm === 'stop' ? 'Stop repeating' : 'Delete'}
            </button>
          </div>
        </div>
      </Sheet>
    )
  return (
    <Sheet
      title={
        single
          ? 'Edit this payment'
          : series
            ? 'Edit series'
            : id
              ? 'Edit transaction'
              : repeat
                ? 'Add recurring'
                : 'Add transaction'
      }
    >
      <form
        className="stack manual-entry"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          if (valid) void save('save')
        }}
      >
        {single && (
          <div className="between wrap">
            <small>Changes apply only to this payment.</small>
            <button className="link" type="button" onClick={() => open({ type: 'entry', id })}>
              Edit series <ChevronRight size={14} />
            </button>
          </div>
        )}
        <Segmented<Entry['kind']>
          options={[
            ['expense', 'Expense'],
            ['income', 'Income'],
          ]}
          value={kind}
          onChange={(v) => {
            if (v !== kind) {
              setKind(v)
              pick('')
            }
          }}
        />
        <Field label={kind === 'income' ? 'Income source' : 'Payee'}>
          <input
            autoFocus
            required
            maxLength={180}
            value={name}
            placeholder={kind === 'income' ? 'e.g. Freelance project' : 'e.g. Spotify'}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <div className="form-grid">
          <Field label={'Amount (' + p.currency + ')'}>
            <input
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0.01"
              max="1000000000"
              required
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <Field label="Category">
            <select value={label} onChange={(e) => pick(e.target.value)}>
              {p.categories
                .filter((c) => c.name !== 'Transfers' && (kind === 'income' || c.name !== 'Income'))
                .map((c) => (
                  <option key={c.name}>{c.name}</option>
                ))}
            </select>
          </Field>
          <Field label={twice ? 'Start date' : recurring ? 'First payment' : 'Date'}>
            <input
              type="date"
              required
              min="1900-01-01"
              max="2199-12-31"
              value={start}
              onChange={(e) => setDate(e.target.value)}
            />
          </Field>
          {!single && (
            <Field label="Repeat">
              <select value={frequency} onChange={(e) => setFrequency(e.target.value as Entry['frequency'])}>
                {Object.entries(frequencies).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {recurring && (
            <Field label="End date (optional)">
              <input
                type="date"
                min={first}
                max="2199-12-31"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
            </Field>
          )}
        </div>
        {twice && (
          <div className="callout">
            <CalendarDays size={18} />
            <span>
              On the 15th and last day of each month.{' '}
              {dateOK && (
                <>First payment on {fmt(first, { month: 'short', day: 'numeric', year: 'numeric' })}.</>
              )}{' '}
              {cents > 0 && <b>{money(cents * 2)} per full month.</b>}
            </span>
          </div>
        )}
        <Field label="Note (optional)">
          <input
            value={note}
            maxLength={1000}
            placeholder="Add a note…"
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
        <div className="inset setting-line">
          {kind === 'income' ? <ArrowDownLeft /> : <ArrowUpRight />}
          <div>
            <b>
              {kind === 'income' ? '+' : '−'}
              {money(cents || 0)} · {frequencies[frequency]}
            </b>
            <small>
              {recurring
                ? posted.length +
                  (posted.length === 1 ? ' payment through today. ' : ' payments through today. ')
                : ''}
              {next ? 'Next on ' + fmt(next, { month: 'short', day: 'numeric', year: 'numeric' }) + '. ' : ''}
              {series
                ? 'Saving updates the full series, including past payments.'
                : 'Only in Folio. No money moves.'}
            </small>
          </div>
        </div>
        {match && (
          <div className="callout warning">
            A matching payment already exists. Saving will count it again.
          </div>
        )}
        {s.demo && <small>Demo entries disappear when you leave this sample workspace.</small>}
        <Submit disabled={!valid}>
          {id ? (series ? 'Save series' : 'Save changes') : kind === 'income' ? 'Add income' : 'Add expense'}
        </Submit>
        {source && (
          <div className="between wrap">
            <button type="button" className="link red" onClick={() => setConfirm('remove')}>
              {series ? 'Delete series' : single ? 'Delete this payment' : 'Delete entry'}
            </button>
            {series && source.start <= s.today && nextDate(source, s.today) && (
              <button type="button" className="link" onClick={() => setConfirm('stop')}>
                Stop repeating
              </button>
            )}
          </div>
        )}
      </form>
    </Sheet>
  )
}
export function ScheduledEntries() {
  const { s, money, open } = useApp()
  const list = (s.entries || [])
    .map((e) => ({ e, next: nextDate(e, s.today) }))
    .filter(({ e, next }) => next || e.frequency !== 'once')
    .sort((a, b) => (a.next || 'z').localeCompare(b.next || 'z'))
  const [history, show] = useState(false)
  const active = list.filter((item) => item.next)
  return (
    <Section title="Your scheduled entries" action={<AddEntry repeat />}>
      {!active.length && (
        <p>
          Add a paycheck, cash expense or bill. Each payment counts on its due date, even if Folio was closed.
        </p>
      )}
      {(history ? list : active).map(({ e, next }) => (
        <button
          className="setting-line planned-entry"
          key={e.id}
          onClick={() => open({ type: 'entry', id: e.id })}
        >
          <Merchant name={e.name} category={e.category} />
          <span className="labeled">
            <b>{e.name}</b>
            <small>
              {e.frequency === 'semimonthly' ? '15th & month-end' : frequencies[e.frequency]} ·{' '}
              {next ? 'Next ' + fmt(next, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Ended'}
            </small>
          </span>
          <strong className={e.kind === 'income' ? 'green' : ''}>
            {e.kind === 'income' ? '+' : '−'}
            {money(e.amount)}
          </strong>
          {e.frequency === 'once' ? <CalendarDays size={16} /> : <Repeat2 size={16} />}
        </button>
      ))}
      {list.length > active.length && (
        <button className="link" onClick={() => show(!history)}>
          {history ? 'Hide ended series' : 'Show ended series'}
        </button>
      )}
    </Section>
  )
}
