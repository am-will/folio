import { useState } from 'react'
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowDownRight,
  ArrowRight,
  ChevronRight,
  ChevronLeft,
  Plus,
  Wallet,
  Landmark,
} from 'lucide-react'
import {
  fmt,
  breakdown,
  change,
  totals,
  monthsTo,
  isSpend,
  posted,
  recurring,
  monthName,
} from '../shared/finance'
import { MonthHistory } from './month-history'
import { AddEntry } from './manual'
import { useApp } from './context'
import { CategoryBadge, IconButton, LinkBtn, Section, Star, Table, cx, Merchant } from './ui'
import { Spark, Trend, Donut, categoryData, CustomGraph } from './charts'

export function SummaryCards() {
  const { period, month, rows, money, open } = useApp()
  const history = monthsTo(month, 12).map((m) => totals(rows.filter((r) => r.date.startsWith(m))))
  return (
    <div className="summary-grid">
      {(
        [
          { k: 'income', name: 'Income', color: 'var(--line)', icon: ArrowDownLeft },
          { k: 'spending', name: 'Spending', color: '#ff9255', icon: ArrowUpRight },
          { k: 'net', name: 'Net cash flow', color: '#8181f4', icon: Wallet },
        ] as const
      ).map(({ k, name, color, icon: Icon }) => {
        const value = period.now[k],
          delta = change(value, period.then[k])
        const good = k === 'spending' ? (delta ?? 0) < 0 : (delta ?? 0) > 0
        const list = posted(period.current).filter((r) =>
          k === 'income' ? r.kind === 'income' : k === 'spending' ? isSpend(r) : true,
        )
        return (
          <button
            className="card summary"
            key={k}
            onClick={() =>
              open({ type: 'transactions', rows: list, title: name + ' · ' + monthName(month, true) })
            }
          >
            <span className="summary-name">
              <span style={{ background: `color-mix(in srgb, ${color} 13%, transparent)`, color }}>
                <Icon size={17} strokeWidth={2.3} />
              </span>
              {name}
            </span>
            <strong className={cx('amount', money(value).length > 11 && 'small-value')}>
              {money(value)}
            </strong>
            <span className="comparison">
              {delta !== null ? (
                <>
                  <span className={cx('delta', good ? 'positive' : delta === 0 ? '' : 'negative')}>
                    {delta >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
                    {Math.abs(delta).toFixed(1)}%
                  </span>
                  vs {fmt(period.prev, { month: 'long' })}
                </>
              ) : (
                <>No prior comparison</>
              )}
            </span>
            <Spark color={color} values={history.map((d) => d[k])} />
          </button>
        )
      })}
    </div>
  )
}
export function FeatureInsight() {
  const { insights, open, go } = useApp()
  const [idx, setIdx] = useState(0)
  const slides = insights.slice(0, 5)
  const current = slides[idx % slides.length]
  const move = (dir: number) => setIdx((i) => (i + dir + slides.length) % slides.length)
  return (
    <section className="feature card">
      <div className="between">
        <button className="feature-label" onClick={() => go('Insights')}>
          <Star size={19} />
          Folio insights
        </button>
        {slides.length > 1 && (
          <div className="row">
            <IconButton icon={ChevronLeft} label="Previous insight" onClick={() => move(-1)} size={16} />
            <IconButton icon={ChevronRight} label="Next insight" onClick={() => move(1)} size={16} />
          </div>
        )}
      </div>
      <div className="feature-copy" key={current?.id} aria-live="polite">
        <h2>{current ? current.title + '.' : 'You’re all caught up.'}</h2>
        <button
          className="feature-action"
          onClick={() => (current ? open({ type: 'insight', insight: current }) : go('Insights'))}
        >
          {current ? 'See details' : 'Your insights'}
          <ArrowRight size={15} />
        </button>
      </div>
      {slides.length > 1 && (
        <div className="dots">
          {slides.map((c, i) => (
            <button
              key={c.id}
              aria-label={'Insight ' + (i + 1)}
              aria-pressed={c === current}
              onClick={() => setIdx(i)}
            />
          ))}
        </div>
      )}
    </section>
  )
}
export function Overview() {
  const { s, p, period, rows, go, open, month, money } = useApp()
  const cats = categoryData(period.current, p.categories)
  const bills = recurring(rows, period.currentEnd, p, s.entries)
    .filter((r) => r.included && r.active && r.next > period.currentEnd)
    .slice(0, 4)
  if (!rows.length)
    return (
      <section className="card welcome">
        <div>
          <span className="feature-label">
            <Star /> Welcome to Folio
          </span>
          <h1>Bring your accounts together</h1>
          <p>
            Connect a bank with read-only access or import transactions from a CSV. Your dashboard will work
            even without an AI model.
          </p>
          <div className="row wrap">
            <button
              className="btn primary"
              onClick={() => (s.simplefin.connected ? go('Accounts') : open({ type: 'simplefin' }))}
            >
              <Landmark size={17} />
              {s.simplefin.connected ? 'Manage accounts' : 'Connect with SimpleFIN'}
            </button>
            <button className="btn" onClick={() => open({ type: 'csv' })}>
              Import CSV
            </button>
            <AddEntry />
          </div>
        </div>
      </section>
    )
  return (
    <>
      <MonthHistory key={month} />
      <SummaryCards />
      <div className="dashboard-grid">
        <Trend />
        <FeatureInsight key={month} />
        <Section
          className="recents"
          title="Recent transactions"
          action={
            <div className="row">
              <AddEntry compact />
              <LinkBtn onClick={() => go('Transactions')} />
            </div>
          }
        >
          <Table rows={period.current.slice(0, 5)} compact />
        </Section>
        <Section
          className="spend-cat"
          title="Spending by category"
          action={
            <IconButton
              icon={ArrowUpRight}
              label="View categories"
              className="circle"
              onClick={() => go('Categories')}
            />
          }
        >
          <Donut items={cats} />
          <button className="foot-link" onClick={() => go('Categories')}>
            View all categories <ChevronRight size={15} />
          </button>
        </Section>
        {p.charts.map((c) => (
          <Section
            key={c.id}
            title={c.title}
            action={
              <IconButton
                icon={ArrowUpRight}
                label="Edit chart"
                onClick={() => open({ type: 'chart', chart: c })}
              />
            }
            className="custom-home"
          >
            <CustomGraph spec={c} />
          </Section>
        ))}
        {Object.keys(p.budgets).length > 0 && (
          <Section title="Budget progress" action={<LinkBtn onClick={() => go('Budgets')} />}>
            <div className="stack-sm">
              {breakdown(period.current)
                .filter((c) => p.budgets[c.label] > 0)
                .slice(0, 4)
                .map((c) => (
                  <button
                    key={c.label}
                    className="budget-preview"
                    onClick={() => open({ type: 'transactions', title: c.label, rows: c.list })}
                  >
                    <CategoryBadge name={c.label} />
                    <span>{c.label}</span>
                    <progress max={p.budgets[c.label]} value={Math.max(0, c.value)} />
                    <b>
                      {money(c.value, true)}{' '}
                      <span className="muted">/ {money(p.budgets[c.label], true)}</span>
                    </b>
                  </button>
                ))}
            </div>
          </Section>
        )}
        {bills.length > 0 && (
          <Section title="Upcoming bills" action={<LinkBtn onClick={() => go('Recurring')} />}>
            {bills.map((c) => (
              <button
                key={c.key}
                className="bill-row"
                onClick={() =>
                  c.entry
                    ? open({ type: 'entry', id: c.entry.id })
                    : open({ type: 'transactions', title: c.name, rows: c.list })
                }
              >
                <Merchant name={c.name} category={c.last.category} />
                <b>{c.name}</b>
                <span>{fmt(c.next)}</span>
                <strong>{money(c.amount)}</strong>
              </button>
            ))}
          </Section>
        )}
      </div>
      <button className="customize" onClick={() => open({ type: 'chart' })}>
        <Plus size={16} />
        Add a chart
      </button>
    </>
  )
}
