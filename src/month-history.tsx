import { useState } from 'react'
import { ChevronDown, RefreshCw, FileSpreadsheet } from 'lucide-react'
import { fmt, endOf, groupBy, monthName } from '../shared/math'
import { useApp } from './context'
import { cx } from './ui'

export function MonthHistory() {
  const { s, month, period, act, busy, open } = useApp()
  const [expanded, expand] = useState(false)
  const [loading, setLoading] = useState(false)
  const feed = s.simplefin
  if (!feed.connected || !feed.selected.length || month > s.today.slice(0, 7)) return null
  const saved = groupBy(
    period.current.filter((r) => !r.pending),
    (r) => r.account,
  )
  const check = feed.lastCheck?.month === month ? feed.lastCheck : undefined
  const selected = feed.selected.map((id) => {
    const rows = saved.get(id) || []
    const account = s.accounts.find((a) => a.id === id)
    const stat = check?.accounts.find((a) => a.id === id)
    return { id, rows, account, stat, first: rows.at(-1)?.date, last: rows[0]?.date }
  })
  const gaps = selected.filter((a) => !a.first || a.first > month + '-07' || (check && !a.stat))
  const through = month === s.today.slice(0, 7) ? s.today : endOf(month)
  const range = fmt(month + '-01') + ' – ' + fmt(through, { month: 'short', day: 'numeric', year: 'numeric' })
  const sync = async () => {
    setLoading(true)
    expand(true)
    try {
      await act('simpleCheck', { month })
    } finally {
      setLoading(false)
    }
  }
  const span = (first?: string, last?: string) =>
    !first || !last ? 'No posted records' : first === last ? fmt(first) : fmt(first) + ' – ' + fmt(last)
  return (
    <div className={cx('month-history', gaps.length > 0 && 'sparse')}>
      <div className="between wrap">
        <button className="labeled" aria-expanded={expanded} onClick={() => expand(!expanded)}>
          <b className="row">
            <ChevronDown size={15} /> {range} ·{' '}
            {check?.failed
              ? 'Sync failed'
              : gaps.length
                ? 'History may be incomplete'
                : 'Statement not verified'}
          </b>
          <small>
            {loading
              ? 'Requesting every selected SimpleFIN account…'
              : check && !check.failed
                ? 'SimpleFIN returned ' +
                  check.accounts.reduce((n, a) => n + a.total, 0) +
                  ' posted transactions · ' +
                  check.added +
                  ' new · ' +
                  new Date(check.at).toLocaleString()
                : 'Totals use saved transactions only. Review coverage by account.'}
          </small>
        </button>
        <button disabled={busy} className="btn" onClick={sync}>
          <RefreshCw size={15} className={cx(loading && 'spin')} />
          {loading ? 'Syncing…' : month === s.today.slice(0, 7) ? 'Sync month to date' : 'Sync full month'}
        </button>
      </div>
      {check?.warning && (
        <div role="alert" className="callout warning">
          {s.preferences.streamer ? 'SimpleFIN reported a problem. Check Accounts.' : check.warning}
        </div>
      )}
      {expanded && (
        <div className="spaced">
          <small>
            One request covers all selected accounts for {monthName(month)}. Compare posted withdrawals and
            deposits with your bank CSV to check for missing records.
          </small>
          {selected.map(({ id, rows, account, stat, first, last }) => (
            <div key={id} className="setting-line wrap">
              <button
                className="labeled"
                onClick={() =>
                  open({
                    type: 'transactions',
                    title: (account?.name || 'Account') + ' · ' + monthName(month, true),
                    rows,
                  })
                }
              >
                <b>
                  {account?.name || 'Selected account'} · {rows.length} saved
                </b>
                <small>
                  {span(first, last)} · {rows.filter((r) => r.amount < 0).length} withdrawals ·{' '}
                  {rows.filter((r) => r.amount > 0).length} deposits or credits
                </small>
                {check && !check.failed && (
                  <small>
                    {stat
                      ? 'SimpleFIN returned ' +
                        stat.total +
                        ' posted (' +
                        stat.debits +
                        ' out, ' +
                        stat.credits +
                        ' in) · ' +
                        span(stat.first, stat.last) +
                        (stat.pending ? ' · ' + stat.pending + ' unposted' : '') +
                        (stat.outside ? ' · ' + stat.outside + ' outside range' : '')
                      : 'Account missing from SimpleFIN response'}
                  </small>
                )}
              </button>
              {account && (
                <button className="link" onClick={() => open({ type: 'compare', account: id })}>
                  <FileSpreadsheet size={15} />
                  Compare CSV
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
