// Read the selected ProjectTracker data only. P6 task_id joins relationships.
// A visible activity code can repeat and is never used as a network key.
const asText = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '')
const first = (...values) => values.map(asText).find(Boolean) || ''
const list = (v) => (Array.isArray(v) ? v : v instanceof Map ? Array.from(v.values()) : Object.values(v || {}))
function number(v) {
  const s = asText(v)
  if (!s || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s)) return null
  return Number.isFinite(Number(s)) ? Number(s) : null
}
function positiveInt(v) {
  const n = number(v)
  return n > 0 && Number.isSafeInteger(n) ? n : null
}
function flag(v) {
  if (v === true || v === false) return v
  const s = asText(v).toLowerCase()
  if (['1', 'y', 'yes', 'true'].includes(s)) return true
  if (['0', 'n', 'no', 'false'].includes(s)) return false
  return null
}
// Dates in XER are schedule days, not instants. Never shift at UTC midnight.
function day(...values) {
  for (const v of values) {
    const d = asText(v).match(/^(\d{4}-\d\d-\d\d)(?:$|[T ])/)
    if (!d || d[1].startsWith('0000')) continue
    const utc = new Date(d[1] + 'T00:00:00Z')
    if (Number.isFinite(utc.getTime()) && utc.toISOString().slice(0, 10) === d[1]) return d[1]
  }
  return ''
}
const pathText = (v) => (Array.isArray(v) ? v.map(asText).filter(Boolean).join(' / ') : asText(v))

function statusFor(r, t) {
  if (r.complete === true || r.status === 'Completed' || t.status_code === 'TK_Complete') return 'Completed'
  if (r.status === 'In progress' || t.status_code === 'TK_Active') return 'In progress'
  if (r.status === 'Not started' || t.status_code === 'TK_NotStart') return 'Not started'
  return day(t.act_end_date) ? 'Completed' : day(t.act_start_date) ? 'In progress' : 'Unknown'
}

function scheduleDates(r, t, status) {
  const isStart = t.task_type === 'TT_Mile'
  const isFinish = t.task_type === 'TT_FinMile'
  const milestone = isStart || isFinish || r.milestone === true
  const start = day(
    r.start,
    t.act_start_date,
    (status === 'Not started' || status === 'Unknown') && t.restart_date,
    (status === 'Not started' || status === 'Unknown') && t.early_start_date,
  )
  const finish = day(
    r.finish,
    t.act_end_date,
    status !== 'Completed' && t.reend_date,
    status !== 'Completed' && t.early_end_date,
  )
  if (isStart) return { milestone, start: day(start, r.event, finish), finish: '' }
  if (isFinish) return { milestone, start: '', finish: day(finish, r.event, start) }
  return { milestone, start, finish: milestone && !start && !finish ? day(r.event) : finish }
}

function calendarHours(calendars) {
  const result = new Map()
  const entries = calendars instanceof Map ? calendars.entries() : Object.entries(calendars || {})
  for (const [key, c] of entries) {
    const id = first(c?.clndr_id, c?.id, !Array.isArray(calendars) && key)
    const hours = number(c?.day_hr_cnt) ?? number(c?.hoursPerDay) ?? number(c?.dayHours)
    if (id && hours > 0 && hours <= 24) result.set(id, hours)
  }
  return result
}

function workingFloat(r, t, calendars) {
  // Prefer the tracker’s working-day result. Do not turn a missing float into zero.
  const days = number(r.floatDays) ?? number(r.tf) ?? number(r.float) ?? number(r.totalFloatDays)
  if (days !== null) return days
  const hours = number(t.total_float_hr_cnt)
  if (hours === 0) return 0
  const divisor = calendars.get(asText(t.clndr_id)) ?? number(r.hoursPerDay) ?? number(t.day_hr_cnt)
  return hours !== null && divisor > 0 && divisor <= 24 ? hours / divisor : null
}

function relationships(records, source, known, warnings) {
  // A relationship can appear as a TASKPRED record, a predecessor, and a
  // successor. Merge these projections, retaining parallel relationship types.
  const links = new Map(),
    missing = new Set(),
    conflicts = new Set()
  function merge(edge, driving) {
    if (driving === null || conflicts.has(edge)) return
    if (edge.driving !== null && edge.driving !== driving) {
      conflicts.add(edge)
      edge.driving = null
    } else edge.driving = driving
  }
  function add(from, to, rel) {
    if (!known.has(from) || !known.has(to) || from === to) {
      missing.add(JSON.stringify([from, to]))
      return
    }
    const type = first(rel.pred_type, rel.type).toUpperCase().replace(/^PR_/, '')
    const lag = number(rel.lag_hr_cnt) ?? number(rel.lagHours) ?? number(rel.lag)
    const driving = flag(rel.driving_flag) ?? flag(rel.driving) ?? flag(rel.isDriving) ?? flag(rel.drivingFlag)
    const key = JSON.stringify([from, to])
    let pair = links.get(key)
    if (!pair) {
      pair = []
      links.set(key, pair)
    }
    // Avoid duplicating rows when one representation omits the lag or type.
    // Only enrich a partial link if there is a unique compatible relationship.
    let item = pair.find((e) => e.type === type && e.lag === lag)
    if (!item) {
      const compatible = pair.filter(
        (e) => (!e.type || !type || e.type === type) && (e.lag === null || lag === null || e.lag === lag),
      )
      if (compatible.length > 1) return
      if (compatible.length === 1) {
        item = compatible[0]
        item.type = item.type || type
        item.lag = item.lag ?? lag
      }
    }
    if (item) merge(item, driving)
    else pair.push({ from, to, type, lag, driving })
  }
  for (const rel of list(source).flat()) {
    if (!rel) continue
    const from = first(rel.pred_task_id, rel.from, rel.predId, rel.predTaskId)
    const to = first(rel.task_id, rel.to, rel.succId, rel.succTaskId)
    if (from && to) add(from, to, rel)
  }
  for (const { r, id } of records) {
    for (const e of r.preds || []) if (e) add(first(e.task?.task_id, e.id), id, e)
    for (const e of r.succs || []) if (e) add(id, first(e.task?.task_id, e.id), e)
  }
  if (missing.size) warnings.push(missing.size + ' unresolved, external or self-referencing links excluded.')
  if (conflicts.size) warnings.push('Conflicting driving indicators marked unknown.')
  return Array.from(links.values()).flat()
}

export function filtersData(p) {
  const analysis = p.analysis || p.version?.analysis || {}
  const tracker = p.tracker || {}
  const tasks = new Map()
  for (const t of list(analysis.traceTasks)) {
    const key = asText(t?.task_id)
    if (key) tasks.set(key, t)
  }
  const source = Array.isArray(tracker.rows) ? tracker.rows : list(analysis.traceTasks).map((t) => ({ t }))
  const records = [],
    ids = new Map(),
    warnings = []
  for (const r of source) {
    if (!r) continue
    const id = asText(r.t?.task_id)
    records.push({ r, id })
    if (id) ids.set(id, (ids.get(id) || 0) + 1)
  }
  const calendar = calendarHours(analysis.calendars)
  const known = new Set()
  let isolated = 0,
    noHours = 0,
    assumed = 0,
    invalid = 0,
    unknown = 0
  const rows = records.map(({ r, id }, index) => {
    const unique = id && ids.get(id) === 1
    const t = unique && tasks.has(id) && tasks.get(id) !== r.t ? { ...tasks.get(id), ...r.t } : r.t || {}
    if (unique) known.add(id)
    else {
      // Retain the row for ordinary filters, never guess its connected tasks.
      isolated++
      id = '@row-' + index
      while (ids.has(id)) id = '@' + id
    }
    const status = statusFor(r, t)
    if (status === 'Unknown') unknown++
    const dates = scheduleDates(r, t, status)
    if ((!dates.start && !dates.finish) || (dates.start && dates.finish && dates.start > dates.finish)) invalid++
    const tf = workingFloat(r, t, calendar)
    if (tf === null && number(t.total_float_hr_cnt) !== null) noHours++
    if (tf !== null && r.assumedHours === true) assumed++
    return {
      id,
      code: first(t.task_code, r.code),
      name: first(t.task_name, r.name),
      group: first(r.phase, r.group),
      wbs: first(pathText(r.wbs), pathText(t.wbs_path), t.wbs_name),
      ...dates,
      tf,
      status,
      longest: flag(t.driving_path_flag) ?? flag(t.longest_path_flag) ?? flag(t.longestPath) ?? flag(r.longest),
      floatPath: positiveInt(t.float_path) ?? positiveInt(t.floatPath) ?? positiveInt(r.floatPath),
      floatOrder: positiveInt(t.float_path_order) ?? positiveInt(t.floatPathOrder) ?? positiveInt(r.floatOrder),
    }
  })
  if (isolated) warnings.push(isolated + ' rows with missing or duplicate internal IDs excluded from tracing.')
  if (noHours) warnings.push(noHours + ' float values unavailable because working hours per day are missing.')
  if (assumed) warnings.push(assumed + ' float conversions use estimated working hours from Project Tracker.')
  if (unknown) warnings.push(unknown + ' activities have unknown status.')
  if (invalid) warnings.push(invalid + ' activities have missing or reversed dates.')
  const edges = relationships(records, analysis.traceRelationships, known, warnings)
  if (rows.length > 1 && !edges.length) warnings.push('No usable relationships in this version.')
  return {
    rows,
    edges,
    warnings,
    dataDate: day(tracker.dd, analysis.sourceDataDate, analysis.dataDate, p.version?.dataDate),
    projectTitle: first(p.project?.projectId, p.project?.name),
    versionLabel: first(p.version?.versionLabel, p.version?.fileName),
  }
}
