import type { Metric } from './advisoryTypes'
import { analysisDataDate, sourceDay } from './sourceScheduleDate'

// Descriptive coverage of the fourteen topics. No rescheduling or scoring.
// Keep actual row counts separate from the representative drill-down IDs.
type Row = Record<string, any>
const text = (v: unknown) => String(v ?? '').trim()
const id = (t: Row) => text(t.task_id)
const hours = (v: unknown) => text(v) && Number.isFinite(Number(v)) ? Number(v) : null
const xml = (a: any) => (a?.sourceFormat || a?.projectSettings?.source_format) === 'MS_PROJECT_XML'
const rows = (a: any): Row[] => Object.values<Row>(a?.traceTasks || a?.tasks || {}).filter(t => t && id(t))
const detail = (t: Row) => /^(?:TT_Task|TT_Rsrc|TT_Resource)$/i.test(text(t.task_type))
const active = (t: Row) => ['TK_Active', 'TK_NotStart'].includes(t.status_code)
const representative = (tasks: Row[]) => Array.from(new Set(tasks.map(id))).slice(0, 12)
const unavailable = (label: string, basis: string, suggestion: string): Metric =>
  ({ label, value: 'Not evaluated', basis, suggestion, ids: [] })

function count(label: string, hits: Row[], pool: number, basis: string, suggestion: string, excluded = 0): Metric {
  const note = excluded ? ' ' + excluded + ' excluded for incomplete or ambiguous data.' : ''
  if (!pool) return unavailable(label, basis + ' No eligible records.' + note, suggestion)
  return {
    label, value: hits.length + ' / ' + pool + ' · ' + (100 * hits.length / pool).toFixed(1) + '%',
    basis: basis + note, suggestion, ids: representative(hits),
  }
}

function baselineChecks(current: any, baseline: any, tasks: Row[], dd: string): [Metric, Metric] {
  const missed = 'Missed tasks'
  const index = 'Baseline execution index'
  const review = 'Review missed baseline finishes and recovery dates.'
  const action = 'Check remaining work and any changes in scope before interpreting the ratio.'
  const skip = (why: string): [Metric, Metric] => [
    unavailable(missed, why, review), unavailable(index, why, action),
  ]
  const original = rows(baseline)
  if (!original.length || !tasks.length) return skip('Select a baseline and update with activity details.')
  if (baseline === current || !dd || !analysisDataDate(baseline) || analysisDataDate(baseline) >= dd)
    return skip('A baseline with an earlier source data date and a dated update are required.')
  if (xml(current) !== xml(baseline)) return skip('The two files use different activity identifiers.')
  const key = (t: Row) => xml(current) ? id(t) : text(t.task_code)
  function unique(list: Row[]) {
    const seen = new Map<string, Row | null>()
    for (const t of list) if (key(t)) seen.set(key(t), seen.has(key(t)) ? null : t)
    return seen
  }
  const before = unique(original), now = unique(tasks)
  const due: Row[] = [], late: Row[] = [], complete: Row[] = [], outstanding: Row[] = []
  let matched = 0
  const scope = original.filter(detail)
  for (const t of scope) {
    const u = now.get(key(t))
    const planned = sourceDay(t.early_end_date)
    if (!before.get(key(t)) || !u || !detail(u) || !planned) continue
    const actual = sourceDay(u.act_end_date)
    const finished = u.status_code === 'TK_Complete'
    if (finished ? !actual || actual > dd : !active(u) || !!text(u.act_end_date)) continue
    matched++
    if (finished) complete.push(u)
    if (planned > dd) continue
    due.push(u)
    if (!finished) outstanding.push(u)
    if (!finished || actual > planned) late.push(u)
  }
  const basis = ' Matched ' + matched + ' of ' + scope.length + ' baseline detail tasks by unique ' +
    (xml(current) ? 'Project UID' : 'activity code') + '. Added, unmatched and invalid records excluded.'
  if (!due.length) return skip('No comparable baseline finishes due through ' + dd + '.' + basis)
  return [
    count(missed, late, due.length,
      'Late actual finishes or work still open among baseline early finishes due through ' + dd + '.' + basis, review),
    {
      label: index, value: (complete.length / due.length).toFixed(2),
      basis: complete.length + ' completed through ' + dd + ', including early completions, divided by ' +
        due.length + ' due by that date.' + basis,
      suggestion: action, ids: representative(outstanding),
    },
  ]
}

export function advisoryMetrics(current: any, baseline?: any): Metric[] {
  const out: Metric[] = []
  const all = rows(current)
  const work = all.filter(detail)
  const remaining = work.filter(active)
  const openIds = new Set(remaining.map(id))
  const known = new Set(all.map(id))
  const ms = xml(current)
  const dd = analysisDataDate(current)
  const raw = current?.traceRelationships ?? current?.relationships
  const tables = current?.tablesPresent
  const hasNetwork = all.length > 0 && Array.isArray(raw) &&
    (!Array.isArray(tables) || !tables.length || tables.includes('TASKPRED'))
  const rels: Row[] = hasNetwork ? raw.filter((r: Row) => r && id(r) && text(r.pred_task_id)) : []
  const pred = new Set(rels.map(id)), succ = new Set(rels.map(r => text(r.pred_task_id)))
  const internal = rels.filter(r => {
    const p = text(r.pred_task_id)
    return known.has(id(r)) && known.has(p) && (openIds.has(id(r)) || openIds.has(p)) &&
      !(r.proj_id && r.pred_proj_id && r.proj_id !== r.pred_proj_id)
  })
  const missing = 'The imported activity network is unavailable.'
  const scope = 'Internal links touching unfinished detail tasks.'
  const links = (label: string, pool: Row[], test: (r: Row) => boolean, basis: string, suggestion: string) =>
    hasNetwork ? count(label, pool.filter(test), pool.length, basis, suggestion, internal.length - pool.length)
      : unavailable(label, missing, suggestion)

  const logic = 'Check approved endpoints and external work before adding a link.'
  out.push(hasNetwork ? count('Missing logic', remaining.filter(t => !pred.has(id(t)) || !succ.has(id(t))), remaining.length,
    'Missing a predecessor or successor, counted once per unfinished detail task. Milestones, level of effort and summaries excluded.' +
      (ms ? ' XML cross-project links are unavailable.' : ' Recorded external links count.'), logic)
    : unavailable('Missing logic', missing, logic))
  const knownLag = internal.filter(r => hours(r.lag_hr_cnt) !== null)
  const lagBasis = scope + ' Recorded lag hours.' + (ms ? ' XML imports default missing lags to zero.' : '')
  out.push(links('Leads', knownLag, r => Number(r.lag_hr_cnt) < 0, 'Negative lag. ' + lagBasis,
    'Confirm why work can overlap and whether a measurable handoff better represents it.'))
  out.push(links('Lags', knownLag, r => Number(r.lag_hr_cnt) > 0, 'Positive lag. ' + lagBasis,
    'Confirm required waiting periods and show measurable work as activities.'))
  const type = (r: Row) => text(r.pred_type).toUpperCase().replace(/^PR_/, '')
  out.push(links('Relationship types', internal.filter(r => ['FS', 'SS', 'FF', 'SF'].includes(type(r))),
    r => type(r) !== 'FS', 'Non-finish-to-start relationships. ' + scope +
      (ms ? ' XML imports default unknown types to finish-to-start.' : ''),
    'Verify each overlap against the approved work plan.'))
  const incomplete = (label: string, pool: Row[], test: (t: Row) => boolean, basis: string, suggestion: string) =>
    count(label, pool.filter(test), pool.length, basis, suggestion, remaining.length - pool.length)
  const constrained = remaining.filter(t => t.cstr_type != null || t.cstr_type2 != null)
  out.push(incomplete('Hard constraints', constrained,
    t => [t.cstr_type, t.cstr_type2].some(v => /^CS_(MSON|MEON|MANDSTART|MANDFIN)$/i.test(text(v))),
    'Mandatory start or finish only, including secondary constraints on unfinished detail tasks.',
    'Verify the imposed dates and identify the work that controls each date.'))

  const dayHours = (t: Row) => hours(current?.calendars?.[t.clndr_id]?.day_hr_cnt) ?? 0
  // The XML adapter substitutes 999 days for absent noncritical slack and 0 for absent critical slack.
  const xmlHours = (hours(current?.projectSettings?.minutes_per_day) ?? 480) / 60
  const floats = remaining.filter(t => {
    const f = hours(t.total_float_hr_cnt)
    return f !== null && !(ms && (f === 0 || f === 999 * xmlHours || f === 999 * dayHours(t)))
  })
  const xmlNote = ms ? ' XML zero and 999-day slack values may be placeholders and are excluded.' : ''
  out.push(incomplete('High total float', floats.filter(t => dayHours(t) > 0),
    t => Number(t.total_float_hr_cnt) > 44 * dayHours(t),
    'Unfinished detail tasks above 44 working days using calendar hours per day.' + xmlNote,
    'Trace successors to turnover and check for missing handoffs.'))
  out.push(incomplete('Negative total float', floats, t => Number(t.total_float_hr_cnt) < 0,
    'Unfinished detail tasks with total float below zero hours.' + xmlNote,
    'Trace the controlling dates and confirm what can recover time.'))
  const durations = remaining.filter(t => {
    const h = hours(t.remain_drtn_hr_cnt)
    return h !== null && h >= 0 && dayHours(t) > 0 && !(ms && h === 0)
  })
  out.push(incomplete('High duration', durations, t => Number(t.remain_drtn_hr_cnt) > 44 * dayHours(t),
    'Remaining duration above 44 working days on unfinished detail tasks using calendar hours per day.' +
      (ms ? ' XML zero durations may be placeholders and are excluded.' : ''),
    'Confirm the duration basis or split the work into measurable steps.'))

  const dates = work.filter(t => {
    if (t.act_start_date == null || t.act_end_date == null) return false
    if (t.status_code === 'TK_Complete') return !!sourceDay(t.act_start_date) && !!sourceDay(t.act_end_date)
    return active(t) && !!sourceDay(t.early_end_date) && !!sourceDay(t.status_code === 'TK_Active' ? t.act_start_date : t.early_start_date)
  })
  const reconcile = 'Check progress records against the data date and retain verified actuals.'
  out.push(dd ? count('Invalid dates', dates.filter(t =>
    sourceDay(t.act_start_date) > dd || sourceDay(t.act_end_date) > dd ||
    (t.status_code === 'TK_NotStart' && sourceDay(t.early_start_date) < dd) ||
    (active(t) && sourceDay(t.early_end_date) < dd)), dates.length,
    'Detail tasks with an actual after ' + dd + ' or an unfinished start or finish forecast before that day. Counted once per task.',
    reconcile, work.length - dates.length) : unavailable('Invalid dates', 'The schedule has no source data date.', reconcile))
  out.push(unavailable('Resources', Array.isArray(tables) && tables.includes('TASKRSRC')
    ? 'The assignment table was present, but individual assignments were not retained.'
    : 'Activity-level resource assignments are unavailable.',
    'Check labor and equipment assignments in the source schedule.'))
  const [missed, bei] = baselineChecks(current, baseline, all, dd)
  out.push(missed)
  out.push(unavailable('Critical path test', 'The import contains no controlled delay and recalculation test.',
    'Run a delay test on a copy of the schedule and check movement of the completion milestone.'))
  out.push(unavailable('Critical path length index', 'Verified remaining critical path length and corresponding finish float on the same calendar basis are required.',
    'Confirm the completion target and recalculate the path and float before computing this index.'))
  out.push(bei)
  return out
}
