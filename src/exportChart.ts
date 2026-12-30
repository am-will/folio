import { colors, type Preferences, type ChartSpec } from '../shared/types.ts'
import { money, monthName, shift, sum } from '../shared/math.ts'
import { visiblePoints, type Datum } from './charts.tsx'

// Create a standalone, high-resolution graphic. The export contains only the
// displayed aggregates and labels. Account numbers and item metadata stay out.
export async function chartPng(spec: ChartSpec, month: string, data: Datum[], preferences: Preferences) {
  const w = 1040,
    h = 640
  const canvas = document.createElement('canvas')
  canvas.width = w * 2
  canvas.height = h * 2
  const ctx = canvas.getContext('2d')!
  ctx.scale(2, 2)
  const text = (
    s: string,
    x: number,
    y: number,
    size = 16,
    color = '#617084',
    weight = 500,
    max = 920,
    align: CanvasTextAlign = 'left',
  ) => {
    ctx.fillStyle = color
    ctx.font = weight + ' ' + size + 'px Inter, sans-serif'
    ctx.textAlign = align
    let t = s
    while (t.length && ctx.measureText(t + (t.length !== s.length ? '…' : '')).width > max) t = t.slice(0, -1)
    ctx.fillText(t + (t.length !== s.length ? '…' : ''), x, y)
  }
  await document.fonts.ready
  const groups = visiblePoints(data, spec)
  const cash = (n: number) => money(n, preferences.currency)
  const total = sum(groups, (d) => d.value)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = '#e2f6ef'
  ctx.fillRect(0, 0, w, 144)
  text(spec.title || 'Untitled chart', 50, 67, 32, '#12382e', 600, 704)
  text('Folio', w - 50, 67, 28, '#007654', 700, 160, 'right')
  const period =
    spec.start && spec.end
      ? spec.start + ' – ' + spec.end
      : (spec.months > 1 && spec.group !== 'day'
          ? monthName(shift(month, 1 - spec.months), true) + ' – '
          : '') + monthName(month, true)
  text(
    [
      period,
      preferences.currency,
      spec.metric === 'net'
        ? 'Net cash flow'
        : spec.metric === 'income'
          ? 'Income'
          : 'Spending after refunds',
      spec.category,
      spec.merchant,
      spec.account && 'Filtered account',
    ]
      .filter(Boolean)
      .join('   ·   '),
    50,
    109,
    17,
    '#316a5a',
  )
  const getColor = (d: Datum, i: number) =>
    d.color ||
    preferences.categories.find((c) => spec.group === 'category' && c.name === d.label)?.color ||
    colors[i % colors.length]
  if (spec.type === 'donut') {
    let angle = -Math.PI / 2
    const cx = 267,
      cy = 362
    groups.forEach((d, i) => {
      const length = (Math.PI * 2 * d.value) / total
      ctx.strokeStyle = getColor(d, i)
      ctx.lineWidth = 47
      ctx.beginPath()
      ctx.arc(cx, cy, 144, angle, angle + length - Math.min(0.018, length * 0.08))
      ctx.stroke()
      angle += length
      const y = cy + (i + 0.5 - groups.length / 2) * 36
      ctx.beginPath()
      ctx.fillStyle = getColor(d, i)
      ctx.arc(515, y, 6, 0, Math.PI * 2)
      ctx.fill()
      text(d.label, 536, y + 6, 17, '#384050', 500, 247)
      text(cash(d.value), 978, y + 6, 17, '#191d24', 600, 182, 'right')
    })
    text('Total', cx, cy - 10, 17, undefined, 500, 225, 'center')
    text(cash(total), cx, cy + 25, 25, '#1b1f25', 600, 224, 'center')
  } else {
    const bar = spec.type === 'bar',
      n = groups.length
    const high = Math.max(...groups.map((d) => d.value), 0),
      low = Math.min(0, ...groups.map((d) => d.value))
    const span = high - low || 100
    const left = 158,
      right = w - 68
    const dx = (right - left) / Math.max(1, n - (bar ? 0 : 1))
    const X = (i: number) => (n === 1 ? (left + right) / 2 : left + dx * (i + (bar ? 0.5 : 0)))
    const Y = (v: number) => 193 + (305 * (high - v)) / span
    for (let i = 0; i < 5; i++) {
      const amount = high - (i * span) / 4
      const y = Y(amount)
      text(cash(amount), left - 18, y + 5, 14, undefined, 500, 130, 'right')
      ctx.beginPath()
      ctx.strokeStyle = '#dfe5e8'
      ctx.lineWidth = 1
      ctx.moveTo(left, y)
      ctx.lineTo(right, y)
      ctx.stroke()
    }
    const baseline = Y(0)
    ctx.strokeStyle = '#a7b6bb'
    ctx.beginPath()
    ctx.moveTo(left, baseline)
    ctx.lineTo(right, baseline)
    ctx.stroke()
    if (!bar) {
      ctx.strokeStyle = '#00a978'
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.lineJoin = 'round'
      groups.forEach((d, i) => ctx.lineTo(X(i), Y(d.value)))
      ctx.stroke()
    }
    groups.forEach((d, i) => {
      const x = X(i),
        y = Y(d.value)
      ctx.fillStyle = bar && ['merchant', 'category'].includes(spec.group) ? getColor(d, i) : '#00a978'
      ctx.beginPath()
      if (bar) {
        const width = Math.min(74, dx * 0.7)
        ctx.roundRect(x - width / 2, Math.min(y, baseline), width, Math.abs(y - baseline), 5)
      } else ctx.arc(x, y, 5, 0, 2 * Math.PI)
      ctx.fill()
      if (n <= 12 || i % Math.ceil(n / 10) === 0)
        text(d.label, x, 533, 14, undefined, 500, Math.min(135, n <= 12 ? dx - 6 : 76), 'center')
    })
  }
  ctx.fillStyle = '#edf0f2'
  ctx.fillRect(50, h - 66, w - 100, 1)
  text(
    'Posted transactions only   ·   Transfers excluded' +
      (spec.type === 'donut' ? '   ·   Positive groups only' : ''),
    50,
    h - 29,
    14,
  )
  text(
    'Folio   /   ' + new Date().toLocaleDateString('en-US'),
    w - 50,
    h - 29,
    14,
    undefined,
    500,
    230,
    'right',
  )
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not export chart.'))),
      'image/png',
    ),
  )
}
