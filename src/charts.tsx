import { useId, useState, useRef, useLayoutEffect, type PointerEvent, type KeyboardEvent } from 'react'
import { BarChart3, ChartNoAxesColumn, ChartSpline, ChevronDown } from 'lucide-react'
import {
  sum,
  rate,
  daysIn,
  fmt,
  monthName,
  shift,
  totals,
  monthsTo,
  posted,
  isSpend,
  pad,
  chartData,
  breakdown,
} from '../shared/finance'
import { colors, type ChartSpec, type Row } from '../shared/types'
import { useApp } from './context'
import { Empty, Segmented, cx } from './ui'

type Point = [number, number]
// Smooth segments with horizontal tangents at local extrema. No invented peaks.
function curve(points: Point[]) {
  if (!points.length) return ''
  let path = 'M' + points[0].join(',')
  const slopes = points.map((p, i) => {
    if (i === 0 || i === points.length - 1) return 0
    const a = p[1] - points[i - 1][1],
      b = points[i + 1][1] - p[1]
    return a * b > 0 ? (2 * a * b) / (a + b) : 0
  })
  points.slice(1).forEach(([x, y], i) => {
    const [x0, y0] = points[i],
      d = (x - x0) / 3
    path += ` C${x0 + d} ${y0 + slopes[i] / 3},${x - d} ${y - slopes[i + 1] / 3},${x} ${y}`
  })
  return path
}
export function Spark({ values, color }: { values: number[]; color: string }) {
  const id = useId(),
    max = Math.max(...values),
    min = Math.min(...values)
  const path = curve(
    values.map((v, i) => [2 + (i * 102) / (values.length - 1), 38 - ((v - min) / (max - min || 1)) * 32]),
  )
  return (
    <svg className="spark" viewBox="0 0 106 48" aria-label="Monthly history, last 12 months">
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor={color} stopOpacity=".22" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path fill={'url(#' + id + ')'} d={path + ' L104 48 H2Z'} />
      <path
        className="draw"
        pathLength="1"
        d={path}
        fill="none"
        stroke={color}
        strokeWidth="2.25"
        strokeLinecap="round"
      />
    </svg>
  )
}
function useWidth() {
  const ref = useRef<HTMLDivElement>(null),
    [width, set] = useState(600)
  useLayoutEffect(() => {
    if (!ref.current) return
    const ob = new ResizeObserver(([e]) => set(Math.max(200, e.contentRect.width)))
    ob.observe(ref.current)
    return () => ob.disconnect()
  }, [])
  return { ref, width }
}
const stepSize = (v: number) => {
  const log = 10 ** Math.floor(Math.log10(v || 1))
  return ([1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((x) => x * log >= v) || 10) * log
}
export type Datum = {
  label: string
  value: number
  list: Row[]
  color?: string
  alt?: number
  short?: string
  inactive?: boolean
}
export function Graph({
  items,
  bar = false,
  period = false,
  legend = '',
  altLegend = '',
  height = 222,
  onSelect,
}: {
  items: Datum[]
  bar?: boolean
  period?: boolean
  legend?: string
  altLegend?: string
  height?: number
  onSelect?: (d: Datum) => void
}) {
  const { ref, width: w } = useWidth(),
    h = height
  const { money, open } = useApp(),
    id = useId(),
    [index, hover] = useState<number | null>(null)
  if (!items.length || items.every((d) => !d.list.length && !d.alt))
    return (
      <Empty
        icon={BarChart3}
        title="No chart data"
        body="Change the period or filters to include transactions."
      />
    )
  const low = Math.min(0, ...items.map((i) => Math.min(i.value, i.alt || 0)))
  const hi = Math.max(0, ...items.map((i) => Math.max(i.value, i.alt || 0)))
  const step = stepSize(Math.max((hi - low) / 4, 1)),
    max = Math.ceil(hi / step) * step || (!low ? step * 4 : 0),
    min = Math.floor(low / step) * step
  const left = Math.abs(low) > 9999999 ? 66 : 49,
    top = 13,
    right = 13,
    bottom = 30,
    rw = w - left - right,
    rh = h - top - bottom
  const dx = rw / Math.max(items.length - (bar ? 0 : 1), 1)
  const X = (i: number) => left + (i + (bar ? 0.5 : 0)) * dx
  const Y = (v: number) => top + (rh * (max - v)) / (max - min)
  const highlight = index !== null ? items[index] : undefined
  const points: Point[] = items.filter((i) => !i.inactive).map((d, i) => [X(i), Y(d.value)])
  const alt: Point[] = items.filter((i) => i.alt !== undefined).map((d, i) => [X(i), Y(d.alt!)])
  const last = points.at(-1)
  const baseline = Y(0)
  const path = curve(points)
  const keyStep = period ? (w > 460 ? 5 : 7) : Math.max(1, Math.ceil((items.length * 60) / rw))
  const choose = (i: number) => {
    const d = items[i]
    if (!d?.list.length || d.inactive) return
    if (onSelect) onSelect(d)
    else open({ type: 'transactions', rows: d.list, title: d.label })
  }
  const at = (e: PointerEvent<SVGSVGElement>) =>
    Math.max(
      0,
      Math.min(
        items.length - 1,
        Math.round((e.clientX - e.currentTarget.getBoundingClientRect().left - left) / dx - (bar ? 0.5 : 0)),
      ),
    )
  const key = (e: KeyboardEvent) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      hover(Math.min(items.length - 1, Math.max(0, (index ?? 0) + (e.key === 'ArrowLeft' ? -1 : 1))))
    }
    if (e.key === 'Enter' && index !== null) choose(index)
  }
  const formatTick = (v: number) =>
    Math.abs(v) >= 10000000 ? money(v / 1000, true) + 'k' : money(v, v % 100 === 0)
  return (
    <div className="graph" ref={ref} style={{ height: h }}>
      <svg
        width="100%"
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        role="group"
        tabIndex={0}
        aria-label="Interactive chart. Use arrow keys to inspect points and Enter to see transactions."
        onKeyDown={key}
        onBlur={() => hover(null)}
        onPointerMove={(e) => hover(at(e))}
        onPointerLeave={() => hover(null)}
        onPointerDown={(e) => hover(at(e))}
        onClick={(e) => choose(at(e as any))}
      >
        <defs>
          <linearGradient id={id} x2="0" y2="1">
            <stop stopColor="var(--line)" stopOpacity=".24" />
            <stop offset="1" stopColor="var(--line)" stopOpacity=".015" />
          </linearGradient>
        </defs>
        {Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => min + i * step).map((value) => (
          <g key={value}>
            <text x={0} y={Y(value) + 4}>
              {formatTick(value)}
            </text>
            <line
              x1={left}
              y1={Y(value)}
              x2={w - right}
              y2={Y(value)}
              stroke="var(--grid)"
              strokeDasharray={value === 0 ? '' : '3 4'}
            />
          </g>
        ))}
        {items.map((d, i) => {
          const n = items.length - 1
          const show = period
            ? i === 0 || i === n || ((i + 1) % keyStep === 0 && n - i > keyStep / 2)
            : i % keyStep === 0
          return (
            show && (
              <text
                className="x-axis"
                key={i}
                x={X(i)}
                textAnchor={i === n && !bar ? 'end' : i === 0 && !bar ? 'start' : 'middle'}
                y={h - 4}
              >
                {(d.short || d.label).slice(0, 10)}
              </text>
            )
          )
        })}
        {!bar && last && (
          <>
            <path fill={'url(#' + id + ')'} d={path + ` L${last[0]} ${baseline} L${left} ${baseline}Z`} />
            {alt.length > 0 && (
              <path
                fill="none"
                stroke="var(--previous)"
                d={curve(alt)}
                strokeWidth="2.1"
                strokeDasharray="5 6"
                strokeLinecap="round"
              />
            )}
            <path
              className="draw"
              d={path}
              pathLength="1"
              fill="none"
              stroke="var(--line)"
              strokeWidth="3"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <circle cx={last[0]} cy={last[1]} r="8.5" fill="var(--line)" opacity=".14" />
            <circle cx={last[0]} cy={last[1]} r="5" fill="var(--line)" stroke="var(--card)" strokeWidth="2" />
          </>
        )}
        {bar &&
          items.map((d, i) => {
            if (d.inactive) return null
            const width = Math.min(56, dx * 0.72),
              both = d.alt !== undefined,
              bw = both ? width * 0.46 : width
            return (
              <g
                key={i}
                className="rise"
                style={{ transformOrigin: `0px ${baseline}px`, animationDelay: i * 9 + 'ms' }}
                opacity={highlight && i !== index ? 0.6 : 1}
              >
                {both && (
                  <rect
                    x={X(i) - width / 2}
                    y={Math.min(baseline, Y(d.alt!))}
                    width={bw}
                    height={Math.abs(baseline - Y(d.alt!))}
                    rx={Math.min(bw / 3, 5)}
                    fill="var(--previous)"
                  />
                )}
                <rect
                  x={X(i) + width / 2 - bw}
                  y={Math.min(baseline, Y(d.value))}
                  width={bw}
                  height={Math.abs(baseline - Y(d.value))}
                  rx={Math.min(bw / 3, 5)}
                  fill={d.color || 'var(--line)'}
                />
              </g>
            )
          })}
        {highlight && !bar && (
          <g>
            <line
              x1={X(index!)}
              y1={top}
              x2={X(index!)}
              y2={top + rh}
              stroke="var(--sub)"
              strokeDasharray="3 3"
            />
            {!highlight.inactive && (
              <circle
                cx={X(index!)}
                cy={Y(highlight.value)}
                r="5.5"
                fill="var(--line)"
                stroke="var(--card)"
                strokeWidth="2"
              />
            )}
            {highlight.alt !== undefined && (
              <circle
                cx={X(index!)}
                cy={Y(highlight.alt)}
                r="4.5"
                fill="var(--previous)"
                stroke="var(--card)"
                strokeWidth="2"
              />
            )}
          </g>
        )}
      </svg>
      {highlight && (
        <div
          className="tooltip"
          role="status"
          style={{
            left: Math.max(0, Math.min(w - 174, X(index!) + (X(index!) > w / 2 ? -180 : 12))),
            top: 1,
          }}
        >
          <b>{highlight.label}</b>
          {highlight.inactive && <small>Upcoming day</small>}
          {!highlight.inactive && (
            <div className="between">
              {legend || 'Total'}
              <strong>{money(highlight.value)}</strong>
            </div>
          )}
          {highlight.alt !== undefined && (
            <div className="between">
              {altLegend}
              <strong>{money(highlight.alt)}</strong>
            </div>
          )}
          {!highlight.inactive && highlight.list.length > 0 && <small>Open transactions ↗</small>}
        </div>
      )}
    </div>
  )
}

export function Trend() {
  const { month, period, rows, open } = useApp()
  const [bar, setBar] = useState('Line'),
    [range, setRange] = useState('1')
  const [metric, setMetric] = useState<'spending' | 'income' | 'net'>('spending')
  const single = range === '1',
    current = single ? fmt(month, { month: 'long' }) : 'Selected period',
    previous = single ? fmt(period.prev, { month: 'long' }) : 'Prior period'
  const filter = (list: Row[]) =>
    posted(list).filter((r) =>
      metric === 'spending' ? isSpend(r) : metric === 'income' ? r.kind === 'income' : true,
    )
  const currentRows = filter(period.current),
    priorRows = filter(period.previous)
  const items: Datum[] = single
    ? Array.from({ length: daysIn(month) }, (_, i) => {
        const key = month + '-' + pad(i + 1),
          list = currentRows.filter((r) => r.date <= key)
        const prior = period.prev + '-' + pad(i + 1)
        return {
          label: fmt(key),
          short: i === 0 ? fmt(key) : String(i + 1),
          value: totals(list)[metric],
          list,
          alt:
            i < daysIn(period.prev) && prior <= period.previousEnd
              ? totals(priorRows.filter((r) => r.date <= prior))[metric]
              : undefined,
          inactive: i >= period.through,
        }
      })
    : monthsTo(month, +range).map((key) => {
        const list = filter(rows.filter((r) => r.date.startsWith(key)))
        return {
          label: monthName(key, true),
          short: fmt(key, { month: 'short' }),
          value: totals(list)[metric],
          list,
          alt: totals(rows.filter((r) => r.date.startsWith(shift(key, -Number(range)))))[metric],
        }
      })
  return (
    <section className="card trend">
      <div className="between">
        <label className="select-title">
          {metric === 'spending' ? 'Spending' : metric === 'income' ? 'Income' : 'Cash flow'} trend{' '}
          <ChevronDown size={15} />
          <select
            aria-label="Trend metric"
            value={metric}
            onChange={(e) => setMetric(e.target.value as typeof metric)}
          >
            <option value="spending">Spending</option>
            <option value="income">Income</option>
            <option value="net">Net cash flow</option>
          </select>
        </label>
        <div className="row gap-sm">
          <label className="select-inline">
            {single ? 'Monthly' : range + ' months'}
            <ChevronDown size={14} />
            <select aria-label="Trend period" value={range} onChange={(e) => setRange(e.target.value)}>
              <option value="1">Monthly</option>
              <option value="3">3 months</option>
              <option value="6">6 months</option>
              <option value="12">12 months</option>
            </select>
          </label>
          <Segmented
            options={[
              ['Line', <ChartSpline size={16} />],
              ['Bars', <ChartNoAxesColumn size={16} />],
            ]}
            value={bar}
            onChange={setBar}
          />
        </div>
      </div>
      <div className="legend">
        <span>
          <i />
          {current}
        </span>
        <span>
          <i />
          {previous}
        </span>
      </div>
      <Graph
        key={metric + range + bar + month}
        height={224}
        items={items}
        period={single}
        legend={current}
        altLegend={previous}
        bar={bar === 'Bars'}
        onSelect={(d) =>
          open({ type: 'transactions', rows: d.list, title: single ? `Through ${d.label}` : d.label })
        }
      />
    </section>
  )
}
export function Donut({ items, large = false }: { items: Datum[]; large?: boolean }) {
  const { money, open } = useApp()
  const total = sum(items, (d) => Math.max(0, d.value))
  const [index, hover] = useState<number | null>(null)
  if (!total) return <Empty title="No positive values" body="Use bars to see negative amounts." />
  const focus = index !== null ? items[index] : null
  let offset = 0
  return (
    <div className={cx('donut', large && 'large')}>
      <div className="ring">
        <svg viewBox="0 0 160 160" role="group" aria-label="Share of spending">
          {items.map((item, i) => {
            const share = rate(Math.max(0, item.value), total),
              start = offset
            offset += share
            const gap = Math.min(0.7, share * 0.14)
            return (
              share > 0 && (
                <circle
                  key={item.label}
                  tabIndex={0}
                  role="button"
                  aria-label={item.label + ' ' + money(item.value)}
                  fill="none"
                  transform="rotate(-90 80 80)"
                  cx="80"
                  cy="80"
                  r="66"
                  stroke={item.color || colors[i % colors.length]}
                  pathLength="100"
                  strokeWidth={index === i ? 24 : 20}
                  strokeDasharray={`${share - gap} ${100 - share + gap}`}
                  strokeDashoffset={-start - gap / 2}
                  opacity={focus && index !== i ? 0.38 : 1}
                  onPointerEnter={() => hover(i)}
                  onPointerLeave={() => hover(null)}
                  onFocus={() => hover(i)}
                  onBlur={() => hover(null)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') open({ type: 'transactions', rows: item.list, title: item.label })
                  }}
                  onClick={() => open({ type: 'transactions', rows: item.list, title: item.label })}
                />
              )
            )
          })}
        </svg>
        <div>
          <small>{focus?.label || 'Total'}</small>
          <b>{money(focus?.value ?? total, true)}</b>
        </div>
      </div>
      <div className="ring-key">
        {items.map((d, i) => (
          <button
            key={d.label}
            onPointerEnter={() => hover(i)}
            onPointerLeave={() => hover(null)}
            onClick={() => open({ type: 'transactions', rows: d.list, title: d.label })}
          >
            <i style={{ background: d.color || colors[i % colors.length] }} />
            <span className="truncate">{d.label}</span>
            <b>{large ? money(d.value) : Math.round(rate(Math.max(0, d.value), total)) + '%'}</b>
          </button>
        ))}
      </div>
    </div>
  )
}
export function categoryData(rows: Row[], cats: { name: string; color: string }[], limit = 6) {
  const data: Datum[] = breakdown(rows)
    .filter((d) => d.value > 0)
    .map((d) => ({ ...d, color: cats.find((c) => c.name === d.label)?.color }))
  if (data.length <= limit) return data
  const list = data.slice(limit - 1)
  return [
    ...data.slice(0, limit - 1),
    {
      label: 'Remaining',
      list: list.flatMap((d) => d.list),
      value: sum(list, (d) => d.value),
      color: '#bdc7d5',
    },
  ]
}
export function visiblePoints(data: Datum[], spec: ChartSpec) {
  const list = spec.type === 'donut' ? data.filter((d) => d.value > 0) : data
  const limit = spec.type === 'donut' ? 10 : 12
  if (list.length <= limit || (spec.type !== 'donut' && !['merchant', 'category'].includes(spec.group)))
    return list
  const others = list.slice(limit - 1)
  return [
    ...list.slice(0, limit - 1),
    {
      label: 'Remaining',
      value: sum(others, (d) => d.value),
      list: others.flatMap((d) => d.list),
      color: '#aebbc7',
    },
  ]
}
export function CustomGraph({ spec, periodMonth }: { spec: ChartSpec; periodMonth?: string }) {
  const { rows, p, month } = useApp()
  const data: Datum[] = chartData(rows, periodMonth || month, spec).map((d, i) => ({
    ...d,
    color:
      spec.group === 'category'
        ? p.categories.find((c) => c.name === d.label)?.color
        : spec.group === 'merchant'
          ? colors[i % colors.length]
          : undefined,
  }))
  if (!data.length) return <Empty title="No matching data" />
  const points = visiblePoints(data, spec)
  const graph =
    spec.type === 'donut' ? (
      <>
        <Donut large items={points.filter((d) => d.value > 0)} />
        {data.some((d) => d.value < 0) && <small>Ring shares only include positive groups.</small>}
      </>
    ) : (
      <Graph key={spec.type + spec.group} items={points} bar={spec.type === 'bar'} height={270} />
    )
  return (
    <>
      {graph}
      {spec.start && spec.end && (
        <small className="block">
          {spec.start} – {spec.end}
        </small>
      )}
    </>
  )
}
