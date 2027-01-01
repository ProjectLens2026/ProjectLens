import { tracePaths } from './filterPaths'

export type Task = {
  id: string
  code: string
  name: string
  start: string
  finish: string
  group: string
  wbs: string
  tf: number | null
  status: string
  milestone: boolean
  longest: boolean | null
  floatPath: number | null
  floatOrder: number | null
}
export type Edge = { from: string; to: string; type: string; lag: number | null; driving: boolean | null }
export type Data = {
  rows: Task[]
  edges: Edge[]
  dataDate: string
  projectTitle: string
  versionLabel: string
  warnings: string[]
}
export type Field = keyof typeof fields
export type Rule = { key: Field; op: string; value: string; end: string }
export type Settings = {
  mode: number
  scope: 'Entire project' | 'Activity or milestone'
  target: string
  dir: 'Backward' | 'Forward' | 'Both'
  cap: number
  query: string
  group: string
  wbs: string
  threshold: number
  origin: string
  anchor: string
  windowMode: string
  critical: boolean
  join: 'All' | 'Any'
  rules: Rule[]
  table: boolean
}
export type Group = { key: string; label: string; name: string; rows: Task[]; tf?: number | null; linked?: boolean }
export type Output = {
  title: string
  desc: string
  method: string
  groups: Group[]
  trace: boolean
  start: string
  finish: string
  count: number
  notice: string
}
export const modes = [
  'Critical path',
  'Longest path',
  'Multiple critical paths',
  'Float paths',
  '2-week lookahead',
  '3-week lookahead',
  'Custom filters',
]
export const fields = {
  name: 'Activity name',
  code: 'Activity ID',
  start: 'Start date',
  finish: 'Finish date',
  tf: 'Total float (wd)',
  status: 'Status',
  wbs: 'WBS',
  group: 'Group / phase',
  type: 'Activity type',
  longest: 'On longest path',
  floatPath: 'Float path number',
  floatOrder: 'Float path order',
}
export const numeric = (k: Field) => k === 'tf' || k === 'floatPath' || k === 'floatOrder'
export const dateField = (k: Field) => k === 'start' || k === 'finish'
export const choice = (k: Field) => ['group', 'wbs', 'status', 'type', 'longest'].includes(k)
export const ops = (k: Field) =>
  numeric(k)
    ? ['≤', '≥', '=', '<', '>', 'Between', 'Is blank']
    : dateField(k)
      ? ['On or before', 'On or after', 'Equals', 'Between', 'Is blank']
      : choice(k)
        ? ['Equals', 'Does not equal', 'Contains', 'Is blank']
        : ['Contains', 'Does not contain', 'Starts with', 'Ends with', 'Equals', 'Does not equal', 'Is blank']
export const makeRule = (key: Field = 'name'): Rule => ({ key, op: ops(key)[0], value: '', end: '' })
export const valueOf = (r: Task, k: Field) =>
  k === 'type'
    ? r.milestone
      ? 'Milestone'
      : 'Activity'
    : k === 'longest'
      ? r.longest == null
        ? ''
        : r.longest
          ? 'Yes'
          : 'No'
      : r[k]
export const day = (s: string) => (s ? Date.parse(s.slice(0, 10) + 'T00:00:00Z') / 86400000 : NaN)
export const iso = (d: number) =>
  Number.isFinite(d) ? new Date(Math.floor(d) * 86400000).toISOString().slice(0, 10) : ''
export const today = () => {
  const d = new Date()
  return new Date(d.getTime() - 60000 * d.getTimezoneOffset()).toISOString().slice(0, 10)
}
export const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
export const pretty = (d: string, long = false) =>
  d ? d.slice(8, 10) + ' ' + months[Number(d.slice(5, 7)) - 1] + ' ' + d.slice(long ? 0 : 2, 4) : '—'
export const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, Number.isFinite(n) ? n : a))
export function defaults(data: Data): Settings {
  return {
    mode: 1,
    scope: 'Entire project',
    target: '',
    dir: 'Backward',
    cap: 5,
    query: '',
    group: '',
    wbs: '',
    threshold: 0,
    origin: data.dataDate ? 'Data date' : 'Today',
    anchor: data.dataDate || today(),
    windowMode: 'Active in window',
    critical: false,
    join: 'All',
    rules: [makeRule()],
    table: false,
  }
}
export const values = (rows: Task[], k: Field) =>
  Array.from(new Set(rows.map((r) => String(valueOf(r, k) ?? '')).filter(Boolean))).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  )
export function meets(r: Task, rule: Rule) {
  const { key, op, value, end } = rule
  const raw = valueOf(r, key)
  if (op === 'Is blank') return raw == null || raw === ''
  if (raw == null || raw === '') return false
  const as = (x: string | number) => (numeric(key) ? Number(x) : String(x).trim().toLowerCase())
  const a = as(raw),
    b = as(value)
  switch (op) {
    case 'Contains':
      return String(a).includes(String(b))
    case 'Does not contain':
      return !String(a).includes(String(b))
    case 'Starts with':
      return String(a).startsWith(String(b))
    case 'Ends with':
      return String(a).endsWith(String(b))
    case 'Does not equal':
      return a !== b
    case 'On or before':
    case '≤':
      return a <= b
    case 'On or after':
    case '≥':
      return a >= b
    case 'Between':
      return a >= b && a <= as(end)
    case '<':
      return a < b
    case '>':
      return a > b
    default:
      return a === b
  }
}
export const match = (r: Task, q: string) =>
  [r.code, r.name, r.wbs, r.group].join(' ').toLowerCase().includes(q.trim().toLowerCase())
export function period(rs: Task[]) {
  let start = '',
    finish = ''
  for (const r of rs) {
    const a = r.start || r.finish,
      b = r.finish || r.start
    if (a && (!start || a < start)) start = a
    if (b > finish) finish = b
  }
  return { start, finish }
}
export function evaluate(data: Data, s: Settings, localDate = today()): Output {
  const { mode, scope, target, dir } = s
  const project = scope === 'Entire project',
    trace = mode < 4 && (!project || mode !== 0)
  const byId = new Map(data.rows.map((r) => [r.id, r]))
  const groups: Group[] = []
  let start = '',
    finish = '',
    title = '',
    desc = '',
    notice = '',
    method = ''
  if (trace) {
    const end = byId.get(target)
    if (!project && !end)
      return {
        title: 'Choose an activity or milestone',
        method,
        desc: 'Search for its name or activity ID above.',
        trace,
        groups,
        start,
        finish,
        count: 0,
        notice: '',
      }
    const res = tracePaths(data, {
      mode,
      scope,
      target,
      dir,
      cap: clamp(Math.floor(s.cap), 1, 100),
      query: s.query.trim(),
    })
    method = res.method || ''
    const prefix = dir === 'Backward' ? 'Paths to ' : dir === 'Forward' ? 'Paths from ' : 'Paths through '
    title = project
      ? mode === 1
        ? 'Longest path'
        : mode === 3
          ? 'Float paths'
          : mode === 2
            ? 'Multiple critical paths'
            : 'Critical path'
      : prefix + (end?.name || end?.code)
    notice = [res.notice, res.limited ? 'The search reached a limit. Refine the scope to inspect other paths.' : '']
      .filter(Boolean)
      .join(' ')
    const pathCount = res.paths.length
    desc = [method, project ? 'Entire project' : end?.code, pathCount + ' ' + (pathCount === 1 ? 'path' : 'paths')]
      .filter(Boolean)
      .join(' · ')
    res.paths.forEach((p, index) => {
      const rows = p.ids.map((id) => byId.get(id)).filter((r): r is Task => !!r)
      if (!rows.length) return
      const label =
        (mode === 3 && p.n != null ? 'Float path ' : 'Path ') + (mode === 3 && p.n != null ? p.n : index + 1)
      groups.push({
        key: 'p' + index,
        label: pathCount > 1 || mode === 2 || mode === 3 ? label : '',
        name: p.name,
        tf: p.tf,
        rows,
        linked: true,
      })
    })
  } else {
    const window = mode === 4 || mode === 5
    let rows = data.rows.filter(
      (r) => (!s.group || r.group === s.group) && (!s.wbs || r.wbs === s.wbs) && (!s.query || match(r, s.query)),
    )
    if (mode === 0) {
      rows = rows.filter((r) => r.status !== 'Completed' && r.tf != null && r.tf <= s.threshold)
      title = 'Critical activities across the project'
      desc = 'Open activities with total float ≤ ' + s.threshold + ' working days. These may belong to different paths.'
    } else if (window) {
      const range = mode === 4 ? 14 : 21
      start = s.origin === 'Today' ? localDate : s.origin === 'Data date' ? data.dataDate : s.anchor
      finish = iso(day(start) + range - 1)
      title = start ? pretty(start, true) + ' – ' + pretty(finish, true) : 'Select a window start'
      desc =
        range +
        ' calendar days, inclusive · ' +
        s.windowMode +
        ' · ' +
        (s.critical ? 'Zero or negative float' : 'Open activities')
      rows = rows.filter((r) => {
        if (!start || r.status === 'Completed' || (s.critical && (r.tf == null || r.tf > 0))) return false
        if (s.windowMode === 'Starts in window') return !!r.start && r.start >= start && r.start <= finish
        if (s.windowMode === 'Finishes in window') return !!r.finish && r.finish >= start && r.finish <= finish
        return (r.start || r.finish) <= finish && (r.finish || r.start) >= start
      })
    } else {
      const rules = s.rules.filter((r) => r.op === 'Is blank' || (r.value.trim() && (r.op !== 'Between' || r.end)))
      if (rules.length !== s.rules.length) notice = 'Incomplete conditions are ignored.'
      if (rules.some((r) => r.op === 'Between' && (numeric(r.key) ? Number(r.value) > Number(r.end) : r.value > r.end)))
        notice = 'A range starts after its end. Check the two values.'
      rows = rows.filter(
        (r) => !rules.length || (s.join === 'All' ? rules.every((t) => meets(r, t)) : rules.some((t) => meets(r, t))),
      )
      title = 'Matching activities'
      desc = rules.length + ' ' + (rules.length === 1 ? 'condition' : 'conditions') + ' · Match ' + s.join.toLowerCase()
    }
    rows.sort(
      (a, b) =>
        (a.start || a.finish || '9999').localeCompare(b.start || b.finish || '9999') || a.code.localeCompare(b.code),
    )
    const map = new Map<string, Group>()
    for (const r of rows) {
      const wbs = mode === 6 ? '' : r.wbs || 'Unassigned WBS'
      let g = map.get(wbs)
      if (!g) {
        g = { label: '', name: wbs, key: 'w' + wbs, rows: [] }
        map.set(wbs, g)
        groups.push(g)
      }
      g.rows.push(r)
    }
  }
  const seen = new Set<string>()
  for (const group of groups) for (const r of group.rows) seen.add(r.id)
  if (!start) {
    const span = period(data.rows.filter((r) => seen.has(r.id)))
    start = span.start
    finish = span.finish
  }
  return { title, desc, trace, groups, start, finish, count: seen.size, method, notice }
}
export function csv(data: Data, output: Output) {
  const quote = (v: unknown) => {
    let text = String(v ?? '')
    if (typeof v === 'string' && /^[\s]*[=+@\-\t\r]/.test(text)) text = "'" + text
    return '"' + text.replace(/"/g, '""') + '"'
  }
  const lines = [
    [
      'Project',
      'Version',
      'Data date',
      'View',
      'Method',
      'Notes',
      'Group / path',
      'Path order',
      'Activity ID',
      'Activity name',
      'WBS',
      'Group',
      'Status',
      'Start',
      'Finish',
      'Total float (working days)',
      'Float path',
      'Float path order',
    ]
      .map(quote)
      .join(','),
  ]
  for (const g of output.groups)
    g.rows.forEach((r, i) =>
      lines.push(
        [
          data.projectTitle,
          data.versionLabel,
          data.dataDate,
          output.title,
          output.method,
          output.notice,
          [g.label, g.name].filter(Boolean).join(' · '),
          output.trace ? i + 1 : '',
          r.code,
          r.name,
          r.wbs,
          r.group,
          r.status,
          r.start,
          r.finish,
          r.tf,
          r.floatPath,
          r.floatOrder,
        ]
          .map(quote)
          .join(','),
      ),
    )
  return '\ufeff' + lines.join('\r\n')
}
