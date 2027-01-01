import { filtersData } from './filtersData'
import type { Data, Task } from './filtersModel'

type Raw = Record<string, unknown>
type Cell = string | number | null
type Cells = Record<string, Cell>
type Role = 'baseline' | 'previous'
type References = Partial<Record<Role, unknown>>
type Calendar = { name: string; hours: number | null }
type RecordRow = { r: Raw; t: Raw }
type View = { records: RecordRow[]; calendars: Map<string, Calendar>; version: Raw; label: string }
type Metrics = { start: string | null; finish: string | null; duration: number | null; float: number | null }
type Unmatched = Map<string, { task: Task; row: Cells }>
type Reference = { label: string; values: Map<string, Metrics>; only: Unmatched }
const raw = (v: unknown): Raw => (v && typeof v === 'object' ? (v as Raw) : {})
const list = (v: unknown): unknown[] =>
  v instanceof Map ? Array.from(v.values()) : Array.isArray(v) ? v : Object.values(raw(v))
function text(...values: unknown[]): string {
  for (const v of values)
    if (typeof v === 'string' || typeof v === 'number') {
      const s = String(v).trim()
      if (s) return s
    }
  return ''
}
function num(...values: unknown[]): number | null {
  for (const v of values) {
    const s = text(v)
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s) && Number.isFinite(+s)) return +s
  }
  return null
}
// Use the calendar date recorded by the source. Shifting a timestamp to browser time
// would silently change variance at midnight or during a DST transition.
function date(...values: unknown[]): string | null {
  for (const v of values) {
    const d = /^(\d{4}-\d\d-\d\d)(?:$|[T ])/.exec(text(v))?.[1]
    if (!d || d.startsWith('0000')) continue
    const stamp = Date.parse(d + 'T00:00:00Z')
    if (Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === d) return d
  }
  return null
}
const delta = (a: number | null, b: number | null) => (a === null || b === null ? null : Number((a - b).toFixed(8)))
const days = (a: string | null, b: string | null) => (a && b ? (Date.parse(a) - Date.parse(b)) / 86400000 : null)
function hoursPerDay(...candidates: unknown[]): number | null {
  const h = num(...candidates)
  return h !== null && h > 0 && h <= 24 ? h : null
}
function calendarMap(source: unknown) {
  const result = new Map<string, Calendar>()
  const entries = source instanceof Map ? Array.from(source.entries()) : Object.entries(raw(source))
  for (const [key, item] of entries) {
    const c = raw(item),
      id = text(c.clndr_id, c.id, Array.isArray(source) ? '' : key)
    if (!id) continue
    const cal = {
      name: text(c.clndr_name, c.name, c.calendarName, item),
      hours: hoursPerDay(c.day_hr_cnt, c.hoursPerDay, c.dayHours),
    }
    const prev = result.get(id)
    result.set(id, prev && (cal.hours !== prev.hours || cal.name !== prev.name) ? { name: '', hours: null } : cal)
  }
  return result
}
function record(item: unknown): RecordRow {
  const r = raw(item)
  return { r, t: raw(r.t ?? r.task ?? item) }
}
// Read only the selected version's recorded early and late dates. A tracker
// can expose a smaller task projection than the accompanying XER tables.
function networkDates(p: Raw) {
  const analysis = raw(p.analysis ?? raw(p.version).analysis ?? p)
  const tables = [analysis.traceTasks, analysis.tasks]
  for (const source of [analysis, raw(analysis.xer), raw(analysis.raw)]) {
    tables.push(source.TASK, raw(source.tables).TASK)
  }
  const indexes = Array.from(new Set(tables.filter(Boolean))).map((table) => {
    const byId = new Map<string, Raw | null>()
    for (const row of list(raw(table).rows ?? raw(table).records ?? table)) {
      const { t } = record(row)
      const id = text(t.task_id)
      if (id) byId.set(id, byId.has(id) ? null : t)
    }
    return byId
  })
  return (task: Task, row: Raw) => {
    const { t } = record(row)
    const project = text(t.proj_id, row.proj_id, analysis.proj_id, raw(analysis.project).proj_id)
    const records = t === row ? [t] : [t, row]
    // Duplicate internal IDs have synthetic row keys. Keep the row's own
    // values but never attach another task's dates by visible activity code.
    if (task.id === text(t.task_id)) {
      for (const byId of indexes) {
        const extra = byId.get(task.id)
        if (!extra || extra === t || (project && text(extra.proj_id) && text(extra.proj_id) !== project)) continue
        if (task.code && text(extra.task_code) && text(extra.task_code) !== task.code) continue
        records.push(extra)
      }
    }
    function read(key: string, alias: string, endAlias?: string) {
      for (const r of records) {
        const d = date(r[key], r[alias], r[alias + 'Date'], endAlias && r[endAlias], endAlias && r[endAlias + 'Date'])
        if (d) return d
      }
      return null
    }
    return {
      earlyStart: read('early_start_date', 'earlyStart'),
      earlyFinish: read('early_end_date', 'earlyFinish', 'earlyEnd'),
      lateStart: read('late_start_date', 'lateStart'),
      lateFinish: read('late_end_date', 'lateFinish', 'lateEnd'),
    }
  }
}
function snapshot(input: unknown): View {
  const x = raw(input),
    tracker = raw(x.tracker)
  const version = raw(x.version ?? input),
    analysis = raw(x.analysis ?? version.analysis ?? input)
  const tasks = list(
    analysis.traceTasks ??
      analysis.tasks ??
      analysis.TASK ??
      (Array.isArray(input) || input instanceof Map ? input : null),
  )
  const source = tracker.rows ?? x.rows
  let records: RecordRow[]
  if (source) {
    // Join additional raw task fields ONLY inside the same version.
    const tasksById = new Map<string, Raw | null>()
    for (const item of tasks) {
      const t = raw(item),
        id = text(t.task_id)
      if (id) tasksById.set(id, tasksById.has(id) ? null : t)
    }
    records = list(source)
      .filter(Boolean)
      .map((item) => {
        const { r, t } = record(item),
          extra = tasksById.get(text(t.task_id))
        if (
          !extra ||
          (text(extra.task_code) && text(t.task_code, r.code) && text(extra.task_code) !== text(t.task_code, r.code))
        )
          return { r, t }
        return { r, t: { ...extra, ...t } }
      })
  } else records = tasks.filter(Boolean).map(record)
  const calendars = calendarMap(analysis.calendars ?? analysis.CALENDAR ?? tracker.calendars ?? x.calendars)
  const label = text(
    version.versionLabel,
    version.fileName,
    version.name,
    version.label,
    version.dataDate,
    tracker.dd,
    analysis.sourceDataDate,
    analysis.dataDate,
  )
  return { records, calendars, version, label }
}

function durationData(row: RecordRow, view: View) {
  const { r, t } = row
  const id = text(t.clndr_id, r.calendarId)
  const cal = view.calendars.get(id)
  const local = raw(r.calendar)
  const calendar = text(r.calendarName, t.clndr_name, local.name, local.clndr_name, cal?.name, r.calendar, id)
  const h =
    cal?.hours ??
    hoursPerDay(t.day_hr_cnt, local.day_hr_cnt, local.hoursPerDay, r.assumedHours === true ? null : r.hoursPerDay)
  const work = (inDays: unknown[], inHours: unknown[]) => {
    const d = num(...inDays)
    if (d !== null) return d
    const n = num(...inHours)
    return n === null || n === 0 ? n : h === null ? null : n / h
  }
  const original = work(
    [r.originalDurationDays, r.originalDays, r.originalDuration, r.original, t.originalDurationDays],
    [t.target_drtn_hr_cnt, r.originalDurationHours],
  )
  return { calendar, original, work }
}
function percent(...values: unknown[]) {
  const n = num(...values)
  return n !== null && n >= 0 && n <= 100 ? n : null
}
function progress(row: RecordRow, original: number | null, remaining: number | null) {
  const { t, r } = row
  const physicalPct = percent(r.physicalPct, r.physicalPercentComplete, t.phys_complete_pct)
  let activityPct = percent(r.activityPct, r.activityPercentComplete, t.activity_complete_pct, t.complete_pct)
  const basis = text(t.complete_pct_type, r.percentCompleteType)
  if (activityPct === null) {
    if (basis === 'CP_Phys' || basis === 'Physical') activityPct = physicalPct
    if (basis === 'CP_Drtn' || basis === 'Duration') {
      activityPct = percent(r.durationPercentComplete, t.drtn_complete_pct)
      if (
        activityPct === null &&
        original !== null &&
        original > 0 &&
        remaining !== null &&
        remaining >= 0 &&
        remaining <= original
      )
        activityPct = (100 * (original - remaining)) / original
    }
    if (basis === 'CP_Units' || basis === 'Units') {
      activityPct = percent(r.unitsPercentComplete, t.units_complete_pct)
      const a = num(t.act_work_qty),
        b = num(t.act_equip_qty)
      const c = num(t.remain_work_qty),
        d = num(t.remain_equip_qty)
      if (
        activityPct === null &&
        a !== null &&
        b !== null &&
        c !== null &&
        d !== null &&
        Math.min(a, b, c, d) >= 0 &&
        a + b + c + d > 0
      )
        activityPct = (100 * (a + b)) / (a + b + c + d)
    }
  }
  return { activityPct, physicalPct }
}
function constraints({ r, t }: RecordRow) {
  const out: string[] = []
  for (const suffix of ['', '2']) {
    const key = text(t['cstr_type' + suffix], r['constraintType' + suffix])
    const d = date(t['cstr_date' + suffix], r['constraintDate' + suffix])
    if (key && key !== 'CS_None') out.push([key, d].filter(Boolean).join(' · '))
  }
  return out.join(' / ') || text(r.constraints, r.constraint) || null
}
function embedded(row: RecordRow, task: Task, role: Role): RecordRow | null {
  const { r } = row,
    prefix = role === 'baseline' ? 'bl' : 'prev'
  const linked = record(
    role === 'baseline' ? (r.baseline ?? r.base ?? r.bl) : (r.previous ?? r.prev ?? r.previousUpdate),
  )
  const code = text(linked.t.task_code, linked.r.code)
  if (code && code !== task.code) return null
  const get = (key: string) => r[role + key] ?? r[prefix + key]
  const start = linked.r.start ?? get('Start'),
    finish = linked.r.finish ?? get('Finish')
  const event = linked.r.event ?? get('Date')
  const original = linked.r.original ?? get('OriginalDuration') ?? get('Duration')
  const tf = linked.r.tf ?? get('Float') ?? get('TotalFloat')
  if (!Object.keys(linked.r).length && !text(start, finish, event, original, tf)) return null
  return {
    r: { ...linked.r, code: task.code, start, finish, event, original, tf, milestone: task.milestone },
    t: {
      ...linked.t,
      task_code: task.code,
      task_type: linked.t.task_type ?? (task.milestone ? (task.start ? 'TT_Mile' : 'TT_FinMile') : undefined),
    },
  }
}

function projectCheck(p: Raw, x: Raw, v: Raw) {
  const ids = (s: Raw, version: Raw) =>
    [raw(s.project).id, raw(s.project).projectId, version.projectId, version.project_id]
      .map((z) => text(z))
      .filter(Boolean)
  const owner = ids(p, raw(p.version)),
    candidate = ids(x, v)
  if (!owner.length || !candidate.length) return undefined
  const a = text(raw(p.project).id),
    b = text(raw(x.project).id)
  if (a && b && a !== b) return false
  return candidate.every((z) => owner.includes(z))
}
function hasRows(input: unknown) {
  const x = raw(input),
    v = raw(x.version ?? x),
    a = raw(x.analysis ?? v.analysis ?? x)
  const records = raw(x.tracker).rows ?? x.rows ?? a.traceTasks ?? a.tasks ?? a.TASK
  return list(records).some((item) => {
    const { r, t } = record(item)
    return !!text(t.task_code, r.code)
  })
}

// Do not present unloaded summaries as if schedule data were available. Lists
// explicitly nested on the active project or tracker inherit its scope. Flat
// lists require an explicit project match.
export function referenceOptions(input: unknown): { id: string; label: string; source: unknown }[] {
  const p = raw(input),
    project = raw(p.project),
    current = text(raw(p.version).id)
  const options = new Map<string, { id: string; label: string; source: unknown }>()
  if (!current) return []
  const collections = [project.versions, raw(p.tracker).versions, p.versions, p.loadedVersions]
  for (let index = 0; index < collections.length; index++) {
    const collection = collections[index]
    for (const source of list(collection)) {
      const x = raw(source),
        v = raw(x.version ?? x),
        id = text(v.id)
      if (!id || id === current || options.has(id) || !hasRows(source)) continue
      const scope = projectCheck(p, x, v)
      if (scope === false || (scope === undefined && index >= 2)) continue
      const label = text(v.versionLabel, v.fileName, v.name, v.label, id)
      const dd = date(v.dataDate, raw(x.tracker).dd, raw(v.analysis).sourceDataDate)
      options.set(id, { id, label: dd && !label.includes(dd) ? label + ' · ' + dd : label, source })
    }
  }
  const choices = Array.from(options.values()),
    labels = new Map<string, number>()
  for (const choice of choices) labels.set(choice.label, (labels.get(choice.label) || 0) + 1)
  for (const choice of choices) if (labels.get(choice.label)! > 1) choice.label += ' · ' + choice.id
  return choices
}
function reference(
  role: Role,
  p: Raw,
  overrides: References,
  current: View,
  data: Data,
  codes: Map<string, number>,
  warnings: Set<string>,
): Reference {
  const only: Unmatched = new Map()
  const empty = { label: '', values: new Map<string, Metrics>(), only }
  const name = role === 'baseline' ? 'Baseline' : 'Previous update'
  const tracker = raw(p.tracker),
    short = role === 'baseline' ? 'base' : 'prev'
  const explicit = overrides[role] !== undefined
  if (explicit && overrides[role] === null) return empty
  const sources: unknown[] = explicit
    ? [overrides[role]]
    : [
        p[role],
        p[short],
        p[role + 'Version'],
        p[short + 'Version'],
        p[role + 'Analysis'],
        p[short + 'Analysis'],
        tracker[role],
        tracker[short],
        tracker[role + 'Version'],
        tracker[role + 'Analysis'],
        role === 'previous' ? p.previousUpdate : undefined,
      ]
  // Only resolve versions explicitly selected by the tracker. Upload sorting or
  // filenames cannot prove that a particular submission was the baseline.
  if (!explicit) {
    const refId = text(
      p[role + 'Id'],
      p[short + 'Id'],
      tracker[role + 'Id'],
      tracker[short + 'Id'],
      raw(p[role]).id,
      p[role],
      p[short],
    )
    if (refId) sources.push(referenceOptions(p).find((item) => item.id === refId)?.source)
  }
  let label = '',
    view: View | undefined
  for (const input of sources) {
    if (!input || typeof input !== 'object') continue
    const v = snapshot(input)
    const x = raw(input)
    if (projectCheck(p, x, v.version) === false) {
      warnings.add(name + ' is from a different project. Comparison omitted.')
      return empty
    }
    if (text(v.version.id) && text(v.version.id) === text(current.version.id)) {
      warnings.add(name + ' is the selected version. Comparison omitted.')
      return empty
    }
    label = label || v.label
    if (v.records.length) {
      view = v
      break
    }
    if (v.calendars.size) view = v
  }
  if (!view?.records.length) {
    if (explicit) return empty
    const records: RecordRow[] = []
    data.rows.forEach((task, i) => {
      if (!task.code || !current.records[i]) return
      const item = embedded(current.records[i], task, role)
      if (item) records.push(item)
    })
    if (!records.length) return empty
    view = { records, calendars: view?.calendars || new Map(), label, version: {} }
  }
  // Use the same activity-date and milestone logic as Filters. References carry
  // their own calendars, never a borrowed divisor from the selected version.
  const normalized = filtersData({
    tracker: {
      rows: view.records.map(({ r, t }) => ({
        ...r,
        t,
        preds: [],
        succs: [],
        hoursPerDay: r.assumedHours === true ? undefined : r.hoursPerDay,
      })),
    },
    analysis: { calendars: Array.from(view.calendars, ([clndr_id, c]) => ({ clndr_id, day_hr_cnt: c.hours })) },
  })
  const values = new Map<string, Metrics>(),
    duplicates = new Set<string>()
  const counts = new Map<string, number>(),
    used = new Set(data.rows.map((t) => t.id))
  for (const ref of normalized.rows) if (ref.code) counts.set(ref.code, (counts.get(ref.code) || 0) + 1)
  normalized.rows.forEach((task, i) => {
    const key = task.code
    if (!key) return
    if ((codes.get(key) || 0) > 1 || counts.get(key) !== 1) {
      duplicates.add(key)
      return
    }
    const { original } = durationData(view.records[i], view)
    const metrics: Metrics = {
      start: task.start || null,
      finish: task.finish || null,
      duration: original,
      float: task.tf,
    }
    if (codes.has(key)) {
      values.set(key, metrics)
      return
    }
    // Keep missing activities in the reference cohort only. Do not convert
    // historic progress or dates into current schedule facts or Gantt bars.
    const prefix = '@ref-' + role + '-' + i
    let id = prefix,
      n = 0
    while (used.has(id)) id = prefix + '-' + ++n
    used.add(id)
    const absent: Task = {
      ...task,
      id,
      status: 'Reference only',
      start: '',
      finish: '',
      tf: null,
      longest: null,
      floatPath: null,
      floatOrder: null,
    }
    only.set(id, {
      task: absent,
      row: {
        code: key,
        name: task.name || null,
        group: task.group || null,
        wbs: task.wbs || null,
        status: absent.status,
        calendar: null,
        start: null,
        finish: null,
        earlyStart: null,
        earlyFinish: null,
        lateStart: null,
        lateFinish: null,
        actualStart: null,
        actualFinish: null,
        original: null,
        remaining: null,
        actual: null,
        atCompletion: null,
        activityPct: null,
        physicalPct: null,
        tf: null,
        freeFloat: null,
        preds: null,
        succs: null,
        constraints: null,
        floatPath: null,
        floatOrder: null,
        ...comparison('bl', role === 'baseline' ? metrics : undefined, absent, null),
        ...comparison('prev', role === 'previous' ? metrics : undefined, absent, null),
      },
    })
  })
  if (duplicates.size)
    warnings.add(name + ' has ' + duplicates.size + ' ambiguous activity ID(s). Comparison omitted for those IDs.')
  return { label: label || name, values, only }
}
function comparison(prefix: 'bl' | 'prev', ref: Metrics | undefined, task: Task, orig: number | null): Cells {
  const a = ref?.start ?? null,
    b = ref?.finish ?? null,
    d = ref?.duration ?? null,
    f = ref?.float ?? null
  return {
    [prefix + 'Start']: a,
    [prefix + 'Finish']: b,
    [prefix + 'Duration']: d,
    [prefix + 'Float']: f,
    [prefix + 'StartVar']: days(a, task.start),
    [prefix + 'FinishVar']: days(b, task.finish),
    [prefix + 'DurationVar']: delta(d, orig),
    [prefix + 'FloatVar']: delta(task.tf, f),
  }
}

export function columnValues(
  input: unknown,
  data: Data,
  refs: References = {},
): {
  rows: Map<string, Cells>
  baselineOnly: Unmatched
  previousOnly: Unmatched
  baseline: string
  previous: string
  warnings: string[]
} {
  const p = raw(input),
    current = snapshot(input)
  const readDates = networkDates(p)
  const rows = new Map<string, Cells>(),
    warnings = new Set<string>()
  const codes = new Map<string, number>(),
    byId = new Map<string, Task>()
  for (const task of data.rows) {
    byId.set(task.id, task)
    if (task.code) codes.set(task.code, (codes.get(task.code) || 0) + 1)
  }
  const bl = reference('baseline', p, refs, current, data, codes, warnings)
  const prev = reference('previous', p, refs, current, data, codes, warnings)
  const preds = new Map<string, string[]>(),
    succs = new Map<string, string[]>()
  for (const e of data.edges) {
    for (const back of [true, false]) {
      const map = back ? preds : succs,
        id = back ? e.to : e.from
      const other = byId.get(back ? e.from : e.to)
      if (!other) continue
      const list = map.get(id) || []
      const lag = e.lag ? (e.lag > 0 ? '+' : '') + e.lag + 'h' : ''
      list.push([other.code || other.name, e.type, lag].filter(Boolean).join(' '))
      map.set(id, list)
    }
  }
  data.rows.forEach((task, i) => {
    // Current rows are the full, unfiltered output of filtersData, in source order.
    const source = current.records[i],
      same =
        source && (!text(source.t.task_code, source.r.code) || text(source.t.task_code, source.r.code) === task.code)
    const item = same ? source : record(null),
      { r, t } = item
    const { calendar, original, work } = durationData(item, current)
    const remaining = work(
      [r.remainingDurationDays, r.remainingDays, r.remainingDuration, r.remaining],
      [t.remain_drtn_hr_cnt, r.remainingDurationHours],
    )
    const actual = work(
      [r.actualDurationDays, r.actualDays, r.actualDuration, r.actual],
      [t.act_drtn_hr_cnt, t.actual_drtn_hr_cnt, r.actualDurationHours],
    )
    const reported = work(
      [r.atCompletionDurationDays, r.atCompletionDays, r.atCompletionDuration, r.atCompletion],
      [t.at_completion_drtn_hr_cnt, r.atCompletionDurationHours],
    )
    // Never substitute calendar span or original minus remaining for actual work.
    const atCompletion =
      reported ??
      (actual !== null && remaining !== null
        ? actual + remaining
        : task.status === 'Not started' && actual === null
          ? remaining
          : task.status === 'Completed' && remaining === null
            ? actual
            : null)
    const freeFloat = work([r.freeFloatDays, r.freeFloat, r.ff], [t.free_float_hr_cnt])
    rows.set(task.id, {
      code: task.code || null,
      name: task.name || null,
      status: task.status,
      group: task.group || null,
      wbs: task.wbs || null,
      calendar: calendar || null,
      original,
      remaining,
      actual,
      atCompletion,
      start: task.start || null,
      finish: task.finish || null,
      ...readDates(task, r),
      actualStart: t.task_type === 'TT_FinMile' ? null : date(t.act_start_date, r.actualStart),
      actualFinish: t.task_type === 'TT_Mile' ? null : date(t.act_end_date, r.actualFinish),
      tf: task.tf,
      freeFloat,
      ...progress(item, original, remaining),
      ...comparison('bl', bl.values.get(task.code), task, original),
      ...comparison('prev', prev.values.get(task.code), task, original),
      preds: preds.get(task.id)?.join(', ') || null,
      succs: succs.get(task.id)?.join(', ') || null,
      constraints: constraints(item),
      floatPath: task.floatPath,
      floatOrder: task.floatOrder,
    })
  })
  return {
    rows,
    baselineOnly: bl.only,
    previousOnly: prev.only,
    baseline: bl.label,
    previous: prev.label,
    warnings: Array.from(warnings),
  }
}
