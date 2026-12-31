import type { TrackerRow } from './projectTracker'
import { sourceDay } from './sourceScheduleDate'

export const periods = {
  all: 'All dates', today: 'Today', tomorrow: 'Tomorrow', week: 'This week', nextWeek: 'Next week', throughNextWeek: 'Through next week',
  next7: 'Next 7 days', next14: 'Next 14 days', next30: 'Next 30 days', last20: 'Last 20 days',
  next: 'Next N days', last: 'Last N days', custom: 'Custom dates',
}
export const dateFields = {
  overlap: 'Work in range', start: 'Starts', finish: 'Finishes', actualStart: 'Actual starts',
  actual: 'Actual completions', due: 'Action due', baseline: 'Baseline event',
  previous: 'Previous event', target: 'Contract date',
}
export type DateFilter = {
  period: keyof typeof periods
  field: keyof typeof dateFields
  anchor: 'today' | 'dataDate'
  days: string
  from: string
  to: string
}
export const allDates: DateFilter = {
  period: 'all', field: 'overlap', anchor: 'today', days: '14', from: '', to: '',
}

// Read today's date on the user's local clock. Use UTC for calendar arithmetic
// only, so a change in daylight saving time never shortens a date window.
function localDay() {
  const now = new Date()
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')
}
function shift(day: string, offset: number) {
  const d = new Date(day + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + offset)
  return d.getUTCFullYear() > 0 && d.getUTCFullYear() <= 9999 ? d.toISOString().slice(0, 10) : ''
}
export function dateWindow(filter: DateFilter, dataDate: string) {
  const {period, from, to} = filter
  const invalid = (error: string) => ({from: '', to: '', error})
  if (period === 'all') return {from: '', to: '', error: ''}
  if (period === 'custom') {
    if (!from || !to || sourceDay(from) !== from || sourceDay(to) !== to) return invalid('Choose a valid start and end date.')
    if (from > to) return invalid('The end date must be on or after the start date.')
    return {from, to, error: ''}
  }
  const anchor = filter.anchor === 'dataDate' ? sourceDay(dataDate) : localDay()
  if (!anchor) return invalid('This schedule has no valid data date. Choose today or custom dates.')
  let first = 0, last = 0
  if (period === 'tomorrow') first = last = 1
  else if (period === 'week' || period === 'nextWeek' || period === 'throughNextWeek') {
    const weekday = new Date(anchor + 'T00:00:00Z').getUTCDay()
    first = (period === 'week' ? 0 : 7) - ((weekday + 6) % 7)
    last = first + 6
    if(period === 'throughNextWeek') first = 0
  } else if (period !== 'today') {
    const n = period === 'last' || period === 'next' ? Number(filter.days) : Number(period.slice(4))
    if (!Number.isSafeInteger(n) || n <= 0) return invalid('Enter a positive whole number of days.')
    if (period.startsWith('last')) first = 1 - n
    else last = n - 1
  }
  const start = shift(anchor, first), end = shift(anchor, last)
  if (!start || !end) return invalid('Choose a shorter range within supported calendar years.')
  return {from: start, to: end, error: ''}
}

export function describeDates(filter: DateFilter, dataDate: string): string {
  if (filter.period === 'all') return periods.all
  const {from, to, error} = dateWindow(filter, dataDate)
  if (error) return error
  const range = from === to ? from : from + ' to ' + to
  const anchor = filter.period === 'custom' ? '' : filter.anchor === 'dataDate'
    ? ' · Data date ' + sourceDay(dataDate) : ' · Today ' + localDay()
  return dateFields[filter.field] + ' · ' + range + anchor
}

export function matchDates(filter: DateFilter, dataDate: string): (r: TrackerRow) => boolean {
  if (filter.period === 'all') return () => true
  const {from, to, error} = dateWindow(filter, dataDate)
  if (error) return () => false
  const within = (day?: string) => !!day && day >= from && day <= to
  switch (filter.field) {
    case 'start': return r => within(r.start)
    case 'finish': return r => within(r.finish)
    case 'actualStart': return r => within(sourceDay(r.t.act_start_date))
    case 'actual': return r => r.complete && within(sourceDay(
      (r.t.task_type === 'TT_Mile' || r.t.task_type === 'TT_StartMile') ? r.t.act_start_date : r.t.act_end_date))
    case 'due': return r => within(sourceDay(r.action?.due))
    case 'baseline': return r => within(r.base)
    case 'previous': return r => within(r.prior)
    case 'target': return r => within(r.target)
    default: return r => {
      // A one-sided milestone occurs on its one known date. Undated work
      // remains visible in All dates without matching a specific interval.
      const start = r.start || r.finish || r.event
      const finish = r.finish || r.start || r.event
      return !!start && !!finish && start <= to && finish >= from
    }
  }
}
