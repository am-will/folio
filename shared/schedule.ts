import type { Ledger, Schedule } from './types.ts'
import { date, iso, shift, plus, endOf, makeReport } from './finance.ts'

export function windowFor(schedule: Schedule, now = new Date()) {
  const { cadence, day, hour } = schedule
  const today = iso(now)
  const anchor = now.getHours() < hour ? plus(today, -1) : today
  let start: string, end: string
  if (cadence === 'monthly') {
    const reportMonth = shift(anchor, date(anchor).getDate() >= day ? -1 : -2)
    start = reportMonth + '-01'
    end = endOf(reportMonth)
  } else if (cadence === 'weekly') {
    end = plus(anchor, -1 - ((date(anchor).getDay() + 7 - day) % 7))
    start = plus(end, -6)
  } else start = end = plus(anchor, -1)
  return { start, end, id: 'auto-' + schedule.id + '-' + end }
}
export function runReports(data: Ledger, now = new Date()) {
  let count = 0
  for (const schedule of data.preferences.schedules.filter((s) => s.enabled)) {
    const { id, start, end } = windowFor(schedule, now)
    if (data.reports.some((r) => r.id === id)) continue
    data.reports.unshift({ ...makeReport(data, schedule.report, start, end, schedule.title), id })
    count++
  }
  data.reports = data.reports.slice(0, 200)
  return count
}
