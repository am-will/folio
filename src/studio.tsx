import { useState, type FormEvent } from 'react'
import {
  ArrowRight,
  ChevronRight,
  Clock3,
  ChartPie,
  ChartSpline,
  ChartColumn,
  FileText,
  Lightbulb,
  SlidersHorizontal,
  Pencil,
  Plus,
  Trash2,
  Download,
  ArrowUpRight,
} from 'lucide-react'
import { useApp } from './context'
import { defaultChart, type ChartSpec, type Schedule, type Insight } from '../shared/types'
import { monthName, fmt, chartData, iso, makeReport } from '../shared/finance'
import {
  Section,
  IconButton,
  Sheet,
  cx,
  Segmented,
  Empty,
  Field,
  Submit,
  Switch,
  Star,
  download,
  Table,
} from './ui'
import { CustomGraph } from './charts'

import { csvCell } from '../shared/csv'
import { Presets } from './setup'

const builtins: ChartSpec[] = [
  { ...defaultChart(), title: 'Monthly spending' },
  { ...defaultChart(), title: 'Income trend', metric: 'income', type: 'line', months: 12 },
  { ...defaultChart(), title: 'Spending by category', type: 'donut', group: 'category', months: 1 },
  { ...defaultChart(), title: 'Top merchants by spending', group: 'merchant', months: 1 },
  { ...defaultChart(), title: 'Net cash flow', metric: 'net', months: 12 },
  { ...defaultChart(), title: 'Daily purchases', group: 'day', months: 1 },
]
export function ChartStudio() {
  const { p, open } = useApp()
  const [view, set] = useState(p.charts.length ? 'Saved' : 'Templates')
  return (
    <>
      <div className="between wrap">
        <Segmented
          value={view}
          options={[
            ['Templates', 'Templates'],
            ['Saved', 'Saved · ' + p.charts.length],
          ]}
          onChange={set}
        />
        <button className="btn primary" onClick={() => open({ type: 'chart' })}>
          <Plus size={16} />
          Create chart
        </button>
      </div>
      <div className="two-col">
        {(view === 'Templates' ? builtins : p.charts).map((c, i) => (
          <Section
            title={c.title}
            key={i}
            action={
              <IconButton
                icon={c.id ? Pencil : ArrowUpRight}
                className="circle"
                label={(c.id ? 'Edit ' : 'Open ') + c.title}
                onClick={() => open({ type: 'chart', chart: c })}
              />
            }
          >
            <CustomGraph spec={c} />
            <button className="foot-link" onClick={() => open({ type: 'chart', chart: c })}>
              {c.id ? 'Edit or export' : 'Customize chart'} <ChevronRight size={14} />
            </button>
          </Section>
        ))}
      </div>
      {view === 'Saved' && !p.charts.length && (
        <section className="card">
          <Empty
            icon={ChartColumn}
            title="No saved charts"
            body="Choose a template or create a new chart to pin it to Overview."
          >
            <button className="btn" onClick={() => set('Templates')}>
              Choose template
            </button>
          </Empty>
        </section>
      )}
    </>
  )
}
export function ChartPanel({ chart }: { chart?: ChartSpec }) {
  const { p, s, save, close, rows, month, money, open, toast } = useApp()
  const [c, set] = useState<ChartSpec>(chart || defaultChart())
  const [custom, rename] = useState(!!chart)
  const patch = (v: Partial<ChartSpec>) => {
    const next = { ...c, ...v }
    if ('months' in v || (v.group === 'day' && c.start?.slice(0, 7) !== c.end?.slice(0, 7))) {
      delete next.start
      delete next.end
    }
    if (!custom && !v.title)
      next.title =
        { spending: 'Spending', income: 'Income', net: 'Net cash flow' }[next.metric] + ' by ' + next.group
    if (next.group === 'day') next.months = 1
    set(next)
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const charts = c.id
      ? p.charts.map((v) => (v.id === c.id ? c : v))
      : [...p.charts, { ...c, id: crypto.randomUUID() }]
    if (await save({ charts }, 'Chart pinned to Overview')) close()
  }
  const data = chartData(rows, month, c)
  return (
    <Sheet title={c.id ? 'Edit chart' : 'Create chart'} wide>
      <form className="stack" onSubmit={submit}>
        <Field label="Chart name">
          <input
            value={c.title}
            required
            maxLength={70}
            onChange={(e) => {
              rename(true)
              set({ ...c, title: e.target.value })
            }}
          />
        </Field>
        <div className="between wrap">
          <Segmented
            value={c.type}
            options={[
              [
                'bar',
                <>
                  <ChartColumn size={15} />
                  Bars
                </>,
              ],
              [
                'line',
                <>
                  <ChartSpline size={15} />
                  Line
                </>,
              ],
              [
                'donut',
                <>
                  <ChartPie size={15} />
                  Ring
                </>,
              ],
            ]}
            onChange={(v) => patch({ type: v as ChartSpec['type'] })}
          />
          <div className="row wrap">
            <button
              type="button"
              className="link"
              disabled={!data.some((d) => d.list.length && (c.type !== 'donut' || d.value > 0))}
              onClick={async () => {
                try {
                  const { chartPng } = await import('./exportChart')
                  download('Folio-chart-' + month + '.png', await chartPng(c, month, data, p), 'image/png')
                } catch {
                  toast('Unable to save this chart. Try exporting the data instead.', true)
                }
              }}
            >
              <Download size={14} />
              Save PNG
            </button>
            <button
              type="button"
              className="link"
              disabled={!data.length}
              onClick={() =>
                download(
                  'Folio-chart.csv',
                  [
                    'Group,Amount,Currency',
                    ...data.map((d) => [csvCell(d.label), (d.value / 100).toFixed(2), p.currency].join(',')),
                  ].join('\r\n'),
                )
              }
            >
              <Download size={14} />
              Export data
            </button>
          </div>
        </div>
        {c.start && c.end && (
          <div className="between wrap callout">
            <span>
              Fixed range · {c.start} – {c.end}
            </span>
            <button type="button" className="link" onClick={() => patch({ months: c.months })}>
              Use rolling period
            </button>
          </div>
        )}
        <CustomGraph spec={c} />
        <div className="form-grid">
          <Field label="Measure">
            <select
              value={c.metric}
              onChange={(e) => patch({ metric: e.target.value as ChartSpec['metric'] })}
            >
              <option value="spending">Spending after refunds</option>
              <option value="income">Income</option>
              <option value="net">Net cash flow</option>
            </select>
          </Field>
          <Field label="Group by">
            <select value={c.group} onChange={(e) => patch({ group: e.target.value as ChartSpec['group'] })}>
              {['month', 'day', 'merchant', 'category'].map((g) => (
                <option value={g} key={g}>
                  {g[0].toUpperCase() + g.slice(1)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Period">
            <select
              disabled={c.group === 'day' || !!c.start}
              value={c.months}
              onChange={(e) => patch({ months: +e.target.value })}
            >
              {[...new Set([1, 3, 6, 12, 24, c.months])].map((n) => (
                <option value={n} key={n}>
                  {c.start && c.end
                    ? 'Fixed date range'
                    : n === 1
                      ? monthName(month)
                      : n + ' months ending ' + monthName(month, true)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Category">
            <select value={c.category} onChange={(e) => patch({ category: e.target.value })}>
              <option value="">All categories</option>
              {p.categories.map((c) => (
                <option key={c.name}>{c.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Merchant contains">
            <input
              placeholder="Any merchant"
              maxLength={180}
              value={c.merchant || ''}
              onChange={(e) => patch({ merchant: e.target.value })}
            />
          </Field>
          <Field label="Account">
            <select value={c.account} onChange={(e) => patch({ account: e.target.value })}>
              <option value="">All accounts</option>
              {s.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <details>
          <summary>View values · {data.length}</summary>
          {data.map((d) => (
            <button
              type="button"
              key={d.label}
              className="data-line"
              onClick={() => open({ type: 'transactions', title: d.label, rows: d.list })}
            >
              <span>{d.label}</span>
              <b>{money(d.value)}</b>
              <ChevronRight size={15} />
            </button>
          ))}
        </details>
        <div className="actions">
          {c.id && (
            <button
              type="button"
              className="btn danger"
              onClick={async () => {
                if (await save({ charts: p.charts.filter((x) => x.id !== c.id) }, 'Chart removed')) close()
              }}
            >
              Remove chart
            </button>
          )}
          <Submit>{c.id ? 'Save changes' : 'Pin to Overview'}</Submit>
        </div>
      </form>
    </Sheet>
  )
}

export function Insights() {
  const { p, save, open, insights } = useApp()
  const [adjust, toggle] = useState(false),
    [goals, select] = useState(p.goals)
  return (
    <>
      <div className="between">
        <p>{insights.length} findings from your posted transactions</p>
        <button className="btn" onClick={() => toggle(!adjust)}>
          <SlidersHorizontal size={15} />
          Personalize
        </button>
      </div>
      {adjust && (
        <Section title="Choose your focus">
          <Presets selected={goals} set={select} />
          <div className="actions spaced">
            <button
              className="btn"
              onClick={async () => save({ dismissed: [] }, 'Dismissed insights restored')}
            >
              Restore dismissed
            </button>
            <button
              className="btn primary"
              disabled={!goals.length}
              onClick={async () => {
                if (await save({ goals }, 'Insights updated')) toggle(false)
              }}
            >
              Apply
            </button>
          </div>
        </Section>
      )}
      <div className="two-col">
        {insights.map((c) => (
          <button
            className="card insight-card"
            key={c.id}
            onClick={() => open({ type: 'insight', insight: c })}
          >
            <span className="feature-label">
              <Star />
              {c.type}
            </span>
            <h2>{c.title}</h2>
            <p>{c.detail}</p>
            <span className="between">
              <small>{c.ids.length ? c.ids.length + ' related transactions' : 'Your savings goal'}</small>
              <ArrowRight size={17} />
            </span>
          </button>
        ))}
      </div>
      {!insights.length && (
        <section className="card">
          <Empty
            title="No new insights"
            body="Try another period or personalize the checks above."
            icon={Lightbulb}
          />
        </section>
      )}
    </>
  )
}
export function InsightPanel({ item }: { item: Insight }) {
  const { p, rows, save, close, go, ask } = useApp()
  const ids = new Set(item.ids),
    list = rows.filter((r) => ids.has(r.id))
  return (
    <Sheet title={item.type} wide>
      <div className="stack">
        <div className="insight-lead">
          <h1>{item.title}</h1>
          <p>{item.detail}</p>
        </div>
        <div className="row wrap">
          <button
            className="btn primary"
            onClick={() =>
              ask('Explain this finding and what drove it. ' + item.title + '. ' + item.detail, true)
            }
          >
            <Star size={17} />
            Ask Folio
          </button>
          <button
            className="btn"
            onClick={() =>
              go(
                item.goal === 'subscriptions' || item.goal === 'forecast'
                  ? 'Recurring'
                  : item.goal === 'goal'
                    ? 'Goals'
                    : 'Budgets',
              )
            }
          >
            {item.goal === 'subscriptions' || item.goal === 'forecast'
              ? 'Review recurring'
              : item.goal === 'goal'
                ? 'View goal'
                : 'Review budget'}
          </button>
          <button
            className="link"
            onClick={async () => {
              if (await save({ dismissed: [...p.dismissed, item.id] }, 'Insight dismissed')) close()
            }}
          >
            Dismiss
          </button>
        </div>
        {list.length > 0 && (
          <>
            <h3>Supporting transactions · {list.length}</h3>
            <Table rows={list} compact />
          </>
        )}
      </div>
    </Sheet>
  )
}
export const reportTypes = {
  summary: 'Cash flow summary',
  recurring: 'Subscription audit',
  spending: 'Spending breakdown',
  alerts: 'Charges to review',
}
export function Reports() {
  const { s, open, month, period, act, rows } = useApp()
  const [selected, set] = useState('')
  const report = makeReport({ ...s, rows }, 'summary', month + '-01', period.currentEnd, 'Monthly review')
  const current = s.reports.find((r) => r.id === selected) || report
  const text = current.title + '\n' + current.start + ' – ' + current.end + '\n\n' + current.lines.join('\n')
  const ids = new Set(current.ids)
  return (
    <div className="dashboard-grid">
      <Section
        title={current.title}
        action={
          <IconButton
            icon={Download}
            label="Export report"
            onClick={() => download('Folio-' + current.end + '.txt', text, 'text/plain')}
          />
        }
      >
        <p>
          {fmt(current.start)} – {fmt(current.end, { day: 'numeric', month: 'long', year: 'numeric' })}
        </p>
        <div className="report-lines">
          {current.lines.map((l, i) => (
            <div key={i}>{l}</div>
          ))}
        </div>
        <div className="row wrap">
          <button
            className="btn"
            onClick={() =>
              open({ type: 'transactions', title: current.title, rows: rows.filter((r) => ids.has(r.id)) })
            }
          >
            View transactions <ChevronRight size={15} />
          </button>
          {current !== report && !current.id.startsWith('auto-') && (
            <button
              className="link red"
              onClick={async () => {
                if (await act('deleteReport', { id: current.id }, 'Report deleted')) set('')
              }}
            >
              Delete report
            </button>
          )}
        </div>
      </Section>
      <Section
        title="Reports"
        action={
          <button className="btn primary" onClick={() => open({ type: 'report' })}>
            <Plus size={16} />
            New
          </button>
        }
      >
        <div className="stack-sm">
          <button className={cx('choice', !selected && 'chosen')} onClick={() => set('')}>
            <FileText size={16} />
            Monthly review <small>Live</small>
          </button>
          {s.reports.map((r) => (
            <button
              className={cx('choice', selected === r.id && 'chosen')}
              key={r.id}
              onClick={() => set(r.id)}
            >
              <span className="labeled">
                <b>{r.title}</b>
                <small>
                  {r.start} – {r.end}
                </small>
              </span>
            </button>
          ))}
          {!s.reports.length && (
            <small>Create a report for any date range or set a recurring review in Automations.</small>
          )}
        </div>
      </Section>
    </div>
  )
}
export function ReportPanel({ schedule = false }: { schedule?: boolean }) {
  const { period, month, act, close, p, save } = useApp()
  const [type, pick] = useState<Schedule['report']>('summary'),
    [title, rename] = useState(''),
    [start, from] = useState(month + '-01'),
    [end, to] = useState(period.currentEnd)
  const [cadence, set] = useState<Schedule['cadence']>('weekly'),
    [day, when] = useState(1),
    [hour, time] = useState(9)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const name = title.trim() || reportTypes[type]
    if (schedule) {
      if (
        await save(
          {
            schedules: [
              ...p.schedules,
              { title: name, id: crypto.randomUUID(), report: type, cadence, day, hour, enabled: true },
            ],
          },
          'Schedule saved',
        )
      )
        close()
    } else if (await act('report', { type, title: name, start, end }, 'Report saved')) close()
  }
  return (
    <Sheet title={schedule ? 'Schedule a report' : 'Create report'}>
      <form className="stack" onSubmit={submit}>
        <Field label="Analysis">
          <select value={type} onChange={(e) => pick(e.target.value as Schedule['report'])}>
            {Object.entries(reportTypes).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Report name">
          <input
            maxLength={80}
            placeholder={reportTypes[type]}
            value={title}
            onChange={(e) => rename(e.target.value)}
          />
        </Field>
        {schedule ? (
          <>
            <Field label="Repeat">
              <select
                value={cadence}
                onChange={(e) => {
                  set(e.target.value as Schedule['cadence'])
                  when(1)
                }}
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </Field>
            <div className="form-grid">
              {cadence !== 'daily' && (
                <Field label="Day">
                  <select value={day} onChange={(e) => when(+e.target.value)}>
                    {cadence === 'weekly'
                      ? weekdays.map((s, i) => (
                          <option value={i} key={s}>
                            {s}
                          </option>
                        ))
                      : Array.from({ length: 28 }, (_, i) => <option key={i}>{i + 1}</option>)}
                  </select>
                </Field>
              )}
              <Field label="Local time">
                <select value={hour} onChange={(e) => time(+e.target.value)}>
                  {Array.from({ length: 24 }, (_, n) => (
                    <option key={n} value={n}>
                      {String(n).padStart(2, '0')}:00
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <small>
              Folio saves the latest completed period while your tab is open and unlocked, or catches up next
              time. No email or external delivery.
            </small>
          </>
        ) : (
          <div className="form-grid">
            <Field label="Start">
              <input type="date" required value={start} onChange={(e) => from(e.target.value)} />
            </Field>
            <Field label="End">
              <input
                type="date"
                required
                min={start}
                max={iso()}
                value={end}
                onChange={(e) => to(e.target.value)}
              />
            </Field>
          </div>
        )}
        <Submit>{schedule ? 'Save schedule' : 'Create report'}</Submit>
      </form>
    </Sheet>
  )
}
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export function Automations() {
  const { open, p, save, go } = useApp()
  return (
    <>
      <Section
        title="Scheduled reports"
        action={
          <button className="btn primary" onClick={() => open({ type: 'schedule' })}>
            <Plus size={16} />
            Add schedule
          </button>
        }
      >
        <p>
          Reports run locally while Folio is open and unlocked. Missed runs catch up with the latest complete
          period when you return.
        </p>
        {p.schedules.map((item) => (
          <div className="setting-line" key={item.id}>
            <Clock3 />
            <Switch
              label={item.title}
              hint={
                (item.cadence === 'weekly'
                  ? weekdays[item.day]
                  : item.cadence === 'monthly'
                    ? 'Day ' + item.day + ' of each month'
                    : 'Daily') +
                ' at ' +
                String(item.hour).padStart(2, '0') +
                ':00'
              }
              checked={item.enabled}
              onChange={(enabled) =>
                save({ schedules: p.schedules.map((s) => (s.id === item.id ? { ...s, enabled } : s)) })
              }
            />
            <IconButton
              icon={Trash2}
              label={'Delete ' + item.title}
              onClick={() =>
                save({ schedules: p.schedules.filter((s) => s.id !== item.id) }, 'Schedule removed')
              }
            />
          </div>
        ))}
        {!p.schedules.length && (
          <Empty
            icon={Clock3}
            title="Start a regular review"
            body="Try a weekly cash flow summary or a monthly subscription audit."
          />
        )}
        <button className="foot-link" onClick={() => go('Reports')}>
          See reports <ChevronRight size={15} />
        </button>
      </Section>
      <Section title="Category automation">
        <div className="between wrap">
          <p>Automatically categorize payments from the same merchant.</p>
          <button className="btn" onClick={() => open({ type: 'rules' })}>
            Merchant rules · {p.rules.length}
          </button>
        </div>
      </Section>
    </>
  )
}
