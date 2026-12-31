import type { Calendar, Relationship, TraceTask, XERAnalysis } from './xerParser'

export type TrackerLink = {
  task?: TraceTask
  id: string
  type: string
  lag: number
  status: string
  gap: number | null
}

type Neighbors = { predecessors: TrackerLink[]; successors: TrackerLink[] }
type Stamp = { day: number; seconds: number }
type Shifts = [number, number][]
type WorkCalendar = { week: Shifts[]; exceptions: Map<number, Shifts> }

// P6 timestamps are local wall-clock times. Use UTC only to get a day number.
// A date without its clock time cannot establish zero working-time separation.
function timestamp(value?: string): Stamp | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)(?::(\d\d))?$/.exec(value?.trim() || '')
  if (!m || +m[4] > 23 || +m[5] > 59 || +(m[6] || 0) > 59) return null
  const date = Date.UTC(+m[1], +m[2] - 1, +m[3])
  if (new Date(date).toISOString().slice(0, 10) !== m[0].slice(0, 10)) return null
  return { day: date / 86400000, seconds: +m[4] * 3600 + +m[5] * 60 + +(m[6] || 0) }
}

// Read the immediate children of a nested P6 calendar section. An empty day
// is significant: it overrides the usual weekly shifts on an exception date.
function blocks(source: string, section: string): string[] | null {
  const header = section + '()('
  const index = source.indexOf(header)
  if (index < 0) return []
  const entries: string[] = []
  let depth = 0, start = 0
  for (let i = index + header.length; i < source.length; i++) {
    if (source[i] === '(' && ++depth === 1) start = i
    if (source[i] !== ')') continue
    if (!depth) return entries
    if (--depth === 0) entries.push(source.slice(start, i + 1))
  }
  return null
}

function shifts(block: string): Shifts | null {
  const spans: Shifts = []
  const pattern = /\(([sf])\|(\d{1,2}):(\d\d)\|([sf])\|(\d{1,2}):(\d\d)\)/g
  let m: RegExpExecArray | null
  while ((m = pattern.exec(block))) {
    if (m[1] === m[4] || +m[3] > 59 || +m[6] > 59) return null
    let a = +m[2] * 3600 + +m[3] * 60, b = +m[5] * 3600 + +m[6] * 60
    if (m[1] === 'f') [a, b] = [b, a]
    if (a >= b || b > 86400) return null
    spans.push([a, b])
  }
  if (spans.length * 2 !== (block.match(/[sf]\|/g) || []).length) return null
  spans.sort((a, b) => a[0] - b[0])
  return spans.some(([a], i) => i > 0 && a < spans[i - 1][1]) ? null : spans
}

function calendarReader(records: Record<string, Calendar>) {
  const cache = new Map<string, WorkCalendar | null>()
  function read(id: string): WorkCalendar | null {
    if (cache.has(id)) return cache.get(id) || null
    cache.set(id, null) // also catches circular inheritance
    const row = records[id]
    if (!row?.clndr_data) return null
    const base = row.base_clndr_id ? read(row.base_clndr_id) : null
    if (row.base_clndr_id && !base) return null
    const src = row.clndr_data.replace(/[\s\x7f]+/g, '')
    const days = blocks(src, 'DaysOfWeek'), dates = blocks(src, 'Exceptions')
    if (!days || !dates) return null
    const week: Shifts[] = base ? base.week.slice() : []
    const exceptions = new Map<number, Shifts>(base?.exceptions)
    for (const entry of days) {
      const m = /^\(\d+\|\|([1-7])\(/.exec(entry)
      const spans = shifts(entry)
      if (!m || !spans) return null
      week[+m[1] - 1] = spans
    }
    if (week.filter(Boolean).length !== 7 || !week.some(day => day.length)) return null
    for (const entry of dates) {
      const m = /\(d\|(\d+)\)/.exec(entry)
      const spans = shifts(entry)
      if (!m || !spans) return null
      exceptions.set(+m[1] - 25569, spans) // P6 day serial to Unix day
    }
    const calendar = { week, exceptions }
    cache.set(id, calendar)
    return calendar
  }
  return read
}

function workingSeconds(calendar: WorkCalendar, a: Stamp, b: Stamp): number {
  if (a.day > b.day || (a.day === b.day && a.seconds > b.seconds)) return -workingSeconds(calendar, b, a)
  const regular = (d: number) => calendar.week[((d + 4) % 7 + 7) % 7]
  const onDay = (d: number) => calendar.exceptions.get(d) || regular(d)
  const sum = (s: Shifts, lo = 0, hi = 86400) =>
    s.reduce((t, [start, finish]) => t + Math.max(0, Math.min(finish, hi) - Math.max(start, lo)), 0)
  if (a.day === b.day) return sum(onDay(a.day), a.seconds, b.seconds)
  let total = sum(onDay(a.day), a.seconds) + sum(onDay(b.day), 0, b.seconds)
  const weeks = Math.floor((b.day - a.day - 1) / 7)
  if (weeks) total += weeks * calendar.week.reduce((t, spans) => t + sum(spans), 0)
  for (let d = a.day + 1 + 7 * weeks; d < b.day; d++) total += sum(regular(d))
  calendar.exceptions.forEach((spans, d) => {
    if (d > a.day && d < b.day) total += sum(spans) - sum(regular(d))
  })
  return total
}

// Only a relationship-specific flag is authoritative. The TASK driving path,
// total float and cached TASKPRED aref/arls fields cannot establish this.
function explicitStatus(row: Relationship): string {
  const r = row as Relationship & Record<string, unknown>
  const flag = String(r.driving_flag ?? r.driving ?? r.is_driving ?? r.is_driving_flag ?? '').trim().toLowerCase()
  if (['y', 'yes', '1', 'true', 'driving'].includes(flag)) return 'Driving'
  if (['n', 'no', '0', 'false', 'non-driving'].includes(flag)) return 'Non-driving'
  return ''
}

type Edge = { from: string; to: string; type: string; lag: number; flag: string }

function classify(p: TraceTask | undefined, s: TraceTask | undefined, edge: Edge,
                  calendar: ReturnType<typeof calendarReader>, retained: boolean): [string, number | null] {
  const { type, lag, flag } = edge
  const review: [string, null] = [flag || 'Review', null]
  if (!p || !s || !/^[FS][FS]$/.test(type)) return review
  const fromFinish = type[0] === 'F', toFinish = type[1] === 'F'
  const sourceActual = fromFinish ? p.act_end_date : p.act_start_date
  const active = s.status_code === 'TK_Active' || !!s.act_start_date
  const restart = active && !toFinish && !sourceActual && p.status_code !== 'TK_Complete'
  if (s.status_code === 'TK_Complete' || s.act_end_date || (active && !toFinish && !restart))
    return [flag || 'Actual', null]
  if ((restart && !retained) || !p.clndr_id || p.clndr_id !== s.clndr_id || !Number.isFinite(lag)) return review
  const cal = calendar(p.clndr_id)
  if (!cal || (p.status_code === 'TK_Complete' && !sourceActual)) return review
  const a = timestamp(sourceActual || (fromFinish ? p.reend_date || p.early_end_date : p.early_start_date || p.restart_date))
  const b = timestamp(toFinish ? s.reend_date || s.early_end_date
    : restart ? s.restart_date : s.restart_date || s.early_start_date)
  if (!a || !b) return review
  // Keep gaps back to the actual event even when the data date limits work.
  const gap = Math.round((workingSeconds(cal, a, b) / 3600 - lag) * 1e6) / 1e6
  return [flag || (lag !== 0 ? 'Review' : gap === 0 ? 'Potential' : gap > 0 ? 'Gap' : 'Overlap'), gap]
}

/** Direct relationships only. Lag and gap are signed working hours. */
export function trackerNetwork(analysis: XERAnalysis): Map<string, Neighbors> {
  const tasks = new Map<string, TraceTask>()
  // Legacy trace nodes omit remaining dates that are still available in the
  // saved full task records. Keep the trace WBS fields when combining them.
  for (const batch of [analysis.allTasksForPaths, analysis.notStartedActivities,
    analysis.finishedActivities, analysis.inProgressActivities, Object.values(analysis.traceTasks || {})]) {
    for (const t of batch || []) {
      if (!t?.task_id) continue
      const previous = tasks.get(t.task_id)
      tasks.set(t.task_id, previous ? { ...t, restart_date: t.restart_date || previous.restart_date,
        reend_date: t.reend_date || previous.reend_date } : t)
    }
  }
  const network = new Map<string, Neighbors>()
  tasks.forEach((_, id) => network.set(id, { predecessors: [], successors: [] }))
  const calendar = calendarReader(analysis.calendars || {})
  const retained = analysis.scheduleOptions?.sched_retained_logic !== 'N' &&
    analysis.scheduleOptions?.sched_progress_override !== 'Y'
  const unique = new Map<string, Edge>()
  for (const row of analysis.traceRelationships || []) {
    const from = row.pred_task_id, to = row.task_id
    if (!from || !to) continue
    const type = String(row.pred_type || '').trim().toUpperCase().replace(/^PR_/, '')
    const rawLag = String(row.lag_hr_cnt ?? '').trim()
    const lag = rawLag ? Number(rawLag) : NaN
    const flag = explicitStatus(row)
    const key = JSON.stringify([from, to, type, Number.isFinite(lag) ? lag : rawLag])
    const prior = unique.get(key)
    if (!prior) unique.set(key, { from, to, type, lag, flag })
    else if (flag) prior.flag = prior.flag && prior.flag !== flag ? 'Review' : flag
  }
  unique.forEach(edge => {
    const { from, to, type, lag } = edge
    const p = tasks.get(from), s = tasks.get(to)
    const [status, gap] = classify(p, s, edge, calendar, retained)
    network.get(from)?.successors.push({ task: s, id: to, type, lag, status, gap })
    network.get(to)?.predecessors.push({ task: p, id: from, type, lag, status, gap })
  })
  return network
}
