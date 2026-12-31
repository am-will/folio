import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, ChevronRight, Flag, Plus, Pencil, Repeat2, X, Undo2 } from 'lucide-react'
import { ScheduledEntries } from './manual'
import { useApp } from './context'
import {
  plan,
  typical,
  sum,
  breakdown,
  rate,
  fmt,
  monthName,
  recurring,
  nextFortnight,
  shift,
} from '../shared/finance'
import {
  Field,
  IconButton,
  Sheet,
  Dollars,
  CategoryBadge,
  Submit,
  Segmented,
  Merchant,
  Empty,
  Section,
  cx,
} from './ui'
import { Graph } from './charts'
export function Metrics({ data }: { data: [string, string, string?][] }) {
  return (
    <div className="summary-grid">
      {data.map(([label, value, hint]) => (
        <section key={label} className="card metric">
          <span>{label}</span>
          <strong className="amount">{value}</strong>
          {hint && <small>{hint}</small>}
        </section>
      ))}
    </div>
  )
}
export function Budgets() {
  const { rows, month, p, period, money, open, ask } = useApp()
  const configured = Object.keys(p.budgets).length > 0
  const targets = configured ? p.budgets : plan(rows, month, 'Automatic', 0)
  const byCat = breakdown(period.current),
    planned = Object.keys(targets)
      .map((name) => {
        const category = byCat.find((c) => c.label === name)
        return { name, amount: category?.value || 0, target: targets[name], list: category?.list || [] }
      })
      .sort((a, b) => b.target - a.target)
  const total = sum(planned, (c) => c.target),
    spent = sum(planned, (c) => c.amount)
  const extra = byCat.filter((c) => !(c.label in targets))
  const edit = () => open({ type: 'budget' })
  return (
    <>
      <Metrics
        data={[
          [
            configured ? 'Monthly budget' : 'Suggested budget',
            money(total),
            'Across ' + planned.length + ' categories',
          ],
          ['Spent', money(spent), rate(spent, total).toFixed(0) + '% of target'],
          [spent > total ? 'Over budget' : 'Remaining', money(Math.abs(total - spent)), monthName(month)],
        ]}
      />
      <Section
        title={configured ? p.budgetMethod + ' budget' : 'Suggested monthly limits'}
        action={
          <button className="btn primary" onClick={edit}>
            <Pencil size={15} />
            {configured ? 'Edit budget' : 'Create budget'}
          </button>
        }
      >
        {!configured && (
          <p className="callout">
            Review these suggested targets based on your available history. They won’t become your budget
            until you save.
          </p>
        )}
        {planned.map((c) => (
          <button
            className="limit"
            key={c.name}
            onClick={() => open({ type: 'transactions', rows: c.list, title: c.name })}
          >
            <CategoryBadge name={c.name} big />
            <span className="labeled">
              <b>{c.name}</b>
              <small>
                {money(c.amount)} of {money(c.target)}
              </small>
            </span>
            <progress
              className={cx(c.amount > c.target && 'over')}
              max={c.target || 1}
              value={Math.max(0, c.amount)}
            />
            <strong className={cx(c.amount > c.target && 'red')}>
              {money(Math.abs(c.target - c.amount))} {c.amount > c.target ? 'over' : 'left'}
            </strong>
            <ChevronRight size={15} />
          </button>
        ))}
        {!planned.length && (
          <Empty
            title="Set your monthly limits"
            body="Start with a custom plan, or add transactions to get suggestions."
          />
        )}
        {extra.length > 0 && (
          <div className="callout spaced">
            {money(sum(extra, (c) => c.value))} across {extra.length} unbudgeted categories is outside the
            totals above.
          </div>
        )}
        <button className="foot-link" onClick={() => ask('How am I doing against my budget?', true)}>
          Review with Folio <ArrowRight size={14} />
        </button>
      </Section>
    </>
  )
}
const methods: Record<string, string> = {
  Automatic: 'Use average net spending per category for up to three prior months with activity.',
  '50/30/20': 'Allocate 50% of typical income to needs, 30% to wants and reserve 20% for savings.',
  'Zero-based': 'Divide income after your savings target across categories proportional to spending.',
  'Flexible spending':
    'Keep essentials steady and divide all remaining income among flexible purchases, before savings.',
  'Savings first':
    'Set savings aside first. Fund essentials, then cap wants at typical spending. Check any shortfall before saving.',
  Custom: 'Enter monthly limits manually. Leave a category blank to exclude it.',
}
export function BudgetPanel() {
  const { rows, p, month, save, close, money, toast } = useApp()
  const base = typical(rows, month)
  const [method, choose] = useState(base.categories.length ? p.budgetMethod : 'Custom')
  const [target, set] = useState(p.monthlySavings)
  const [values, edit] = useState<Record<string, number>>(
    Object.keys(p.budgets).length ? p.budgets : plan(rows, month, method, target),
  )
  const total = sum(Object.values(values), (n) => n),
    expected = base.income - total
  const change = (name: string, n = target) => {
    choose(name)
    if (name === '50/30/20') set(Math.round(base.income * 0.2))
    if (name !== 'Custom') edit(plan(rows, month, name, n))
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const budgets = Object.fromEntries(Object.entries(values).filter(([, v]) => v > 0))
    if (!Object.keys(budgets).length) return toast('Enter a limit for at least one category.', true)
    if (await save({ budgets, budgetMethod: method, monthlySavings: target }, 'Budget saved')) close()
  }
  return (
    <Sheet title="Monthly budget">
      <form className="stack" onSubmit={submit}>
        <Field label="Budget method" hint={methods[method]}>
          <select value={method} onChange={(e) => change(e.target.value)}>
            {Object.keys(methods).map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </Field>
        <Dollars
          label="Monthly savings target"
          value={target}
          set={(n) => {
            set(n)
            if (['Savings first', 'Zero-based'].includes(method)) change(method, n)
          }}
        />
        <div className="inset stack-sm">
          <div className="between">
            Typical income<b>{money(base.income)}</b>
          </div>
          <div className="between">
            Planned spending<b>{money(total)}</b>
          </div>
          <div className="between">
            Left for savings<b className={expected < target ? 'red' : 'green'}>{money(expected)}</b>
          </div>
          {expected < target && (
            <small>Planned spending and savings exceed typical income by {money(target - expected)}.</small>
          )}
          <small>
            {base.months
              ? `Based on ${base.months} prior months with activity.`
              : 'Using the selected month until prior history is available.'}{' '}
            Limits repeat each month.
          </small>
        </div>
        <div>
          {p.categories
            .filter((c) => !['Income', 'Transfers'].includes(c.name))
            .map((c) => (
              <label key={c.name} className="budget-field">
                <CategoryBadge name={c.name} />
                <b>{c.name}</b>
                <input
                  aria-label={c.name}
                  type="number"
                  step=".01"
                  placeholder="No limit"
                  min="0"
                  value={values[c.name] ? values[c.name] / 100 : ''}
                  onChange={(e) => {
                    edit({ ...values, [c.name]: Math.round(Number(e.target.value) * 100) })
                    choose('Custom')
                  }}
                />
              </label>
            ))}
        </div>
        <Submit>Save budget</Submit>
      </form>
    </Sheet>
  )
}
export function Recurring() {
  const { s, rows, period, p, money, open, save } = useApp()
  const detected = recurring(rows, period.currentEnd, p, s.entries)
  const active = detected.filter((c) => c.active && c.included)
  const [view, show] = useState('Active')
  const count = active.filter((c) => c.entry?.frequency !== 'once').length
  const total = sum(active, (c) => c.monthly)
  const next = nextFortnight(active, period.currentEnd)
  const list =
    view === 'Active'
      ? active
      : view === 'Upcoming'
        ? next
        : view === 'Ignored'
          ? detected.filter((c) => !c.included)
          : detected.filter((c) => !c.active && c.included)
  return (
    <>
      <Metrics
        data={[
          [
            'Monthly estimate',
            money(total),
            count + (count === 1 ? ' recurring expense' : ' recurring expenses'),
          ],
          ['Annualized cost', money(total * 12), 'At current prices'],
          ['Next 14 days', money(sum(next, (c) => c.amount)), 'After ' + fmt(period.currentEnd)],
        ]}
      />
      <ScheduledEntries />
      <Section
        title="Detected subscriptions & bills"
        action={
          <button className="btn" onClick={() => open({ type: 'search' })}>
            <Plus size={15} />
            Add from transaction
          </button>
        }
      >
        <Segmented
          options={['Active', 'Upcoming', 'Inactive', 'Ignored'].map((n) => [n, n])}
          value={view}
          onChange={show}
        />
        <div className="spaced">
          {list
            .filter((c) => !c.entry)
            .map((c) => (
              <div className="recurring-item" key={c.key + c.next}>
                <button onClick={() => open({ type: 'transactions', title: c.name, rows: c.list })}>
                  <Merchant name={c.name} category={c.last.category} />
                  <span className="labeled">
                    <b>{c.name}</b>
                    <small>
                      {c.cadence} · {c.list.length} charges
                    </small>
                  </span>
                  <span className="labeled">
                    <b>{c.active ? 'Expected ' + fmt(c.next) : 'Last ' + fmt(c.last.date)}</b>
                    <small>
                      {c.confidence === 'Confirmed'
                        ? 'Confirmed'
                        : c.confidence === 'Possible'
                          ? 'Possible match'
                          : 'High confidence'}
                    </small>
                  </span>
                  <span className="labeled end">
                    <b>{money(c.amount)}</b>
                    {!!c.changed && (
                      <small className={c.changed > 0 ? 'red' : 'green'}>
                        {c.changed > 0 ? '+' : ''}
                        {money(c.changed)}
                      </small>
                    )}
                  </span>
                </button>
                <IconButton
                  label={c.included ? 'Ignore ' + c.name : 'Restore ' + c.name}
                  icon={c.included ? X : Undo2}
                  onClick={() =>
                    save(
                      { recurring: { ...p.recurring, [c.key]: c.included ? 'exclude' : 'include' } },
                      c.included ? 'Moved to ignored' : 'Restored',
                    )
                  }
                />
              </div>
            ))}
          {!list.some((c) => !c.entry) && (
            <Empty
              icon={Repeat2}
              title="No matches yet"
              body="Folio looks for repeat payments at regular intervals. Open a transaction to mark it as recurring."
            />
          )}
        </div>
        <small className="block spaced">
          Expected dates and amounts are estimates based on posted payments. Ignoring an item only affects
          this analysis. It never cancels a subscription.
        </small>
      </Section>
    </>
  )
}
export function Goals() {
  const { p, open, money, rows, s } = useApp()
  const [amount, set] = useState(p.monthlySavings)
  useEffect(() => set(p.monthlySavings), [p.monthlySavings])
  const needed = Math.max(0, p.savingsGoal - p.savedAlready),
    months = amount ? Math.ceil(needed / amount) : 0
  const typicalFlow = typical(rows, s.today.slice(0, 7))
  const max = Math.max(500000, p.monthlySavings * 2, typicalFlow.income)
  const points = Array.from({ length: 13 }, (_, i) => ({
    label: monthName(shift(s.today, i), true),
    short: fmt(shift(s.today, i), { month: 'short' }),
    value: p.savedAlready + i * amount,
    list: [],
    alt: i === 0 ? p.savingsGoal : p.savingsGoal,
  }))
  return (
    <>
      <Section
        title={p.savingsGoal ? p.goalName : 'Your savings goal'}
        action={
          <button className="btn primary" onClick={() => open({ type: 'goal' })}>
            <Pencil size={15} />
            {p.savingsGoal ? 'Edit goal' : 'Set a goal'}
          </button>
        }
      >
        {p.savingsGoal ? (
          <div className="stack">
            <div className="between wrap">
              <h1>
                {money(p.savedAlready)} <small>of {money(p.savingsGoal)}</small>
              </h1>
              <b className="green">{Math.round(rate(p.savedAlready, p.savingsGoal))}% funded</b>
            </div>
            <progress max={p.savingsGoal} value={p.savedAlready} />
            <small>Progress is entered manually. No funds will move.</small>
          </div>
        ) : (
          <Empty
            icon={Flag}
            title="Start with a target"
            body="Choose a goal amount and enter your starting savings to explore timelines."
          />
        )}
      </Section>
      {!!p.savingsGoal && (
        <Section title="What if I save more?">
          <div className="stack">
            <div className="between">
              <b>{money(amount)} per month</b>
              <span className="green">
                {!needed
                  ? 'Goal reached'
                  : !months
                    ? 'Choose a contribution'
                    : months > 1200
                      ? 'Over 100 years'
                      : monthName(shift(s.today, months))}
              </span>
            </div>
            <input
              className="slider"
              aria-label="Simulated monthly savings"
              type="range"
              min={0}
              step={1000}
              max={max}
              value={amount}
              onChange={(e) => set(Number(e.target.value))}
            />
            <div className="legend">
              <span>
                <i />
                Projected savings
              </span>
              <span>
                <i />
                Target
              </span>
            </div>
            <Graph items={points} legend="Savings" altLegend="Target" />
            <small>
              Next 12 months, assuming fixed contributions without interest, taxes or withdrawals. The slider
              does not change your budget.
            </small>
          </div>
        </Section>
      )}
    </>
  )
}
export function GoalPanel() {
  const { p, close, save } = useApp()
  const [name, set] = useState(p.goalName),
    [target, goal] = useState(p.savingsGoal),
    [saved, amount] = useState(p.savedAlready),
    [monthly, pay] = useState(p.monthlySavings)
  return (
    <Sheet title="Savings goal">
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          if (
            await save(
              { goalName: name, savingsGoal: target, savedAlready: saved, monthlySavings: monthly },
              'Savings goal saved',
            )
          )
            close()
        }}
      >
        <Field label="Goal name">
          <input required value={name} onChange={(e) => set(e.target.value)} maxLength={80} />
        </Field>
        <Dollars label="Target" value={target} set={goal} />
        <Dollars label="Already saved" value={saved} set={amount} />
        <Dollars
          label="Monthly contribution"
          value={monthly}
          set={pay}
          hint="Also sets your monthly savings target in Budgets."
        />
        <Submit disabled={!target}>Save goal</Submit>
      </form>
    </Sheet>
  )
}
