import type { ExportColumn } from './filterColumnExport'
import type { Output } from './filtersModel'
export type Cell = string | number | null
export type ValueRow = Record<string, Cell>
export type ValueMap = Map<string, ValueRow>
export type Column = ExportColumn & { group: string; short: string; hint?: string }
export type Layout = {
  keys: string[]
  widths: Record<string, number>
  freeze: boolean
  report?: 'planned' | 'variance'
  allActivities?: true
}
export type NamedLayout = { name: string; layout: Layout }
export type ColumnRule = { key: string; op: string; value: string; end: string }
export type ColumnQuery = { rules: ColumnRule[]; sort?: { key: string; desc: boolean } }
export const clearColumns = (): ColumnQuery => ({ rules: [] })
const make =
  (group: string) =>
  (key: string, label: string, width: number, kind: Column['kind'] = 'text', short = label, hint?: string): Column => ({
    key,
    label,
    width,
    kind,
    short,
    group,
    hint,
    variance: group === 'Variance',
  })
const a = make('Activity'),
  d = make('Duration'),
  dt = make('Dates'),
  tf = make('Float'),
  prog = make('Progress'),
  l = make('Logic'),
  v = make('Variance')
function refs(prev: boolean) {
  const title = prev ? 'Previous update' : 'Baseline',
    col = make(title),
    key = prev ? 'prev' : 'bl',
    abbr = prev ? 'Previous' : 'Baseline'
  return [
    col(key + 'Start', title + ' start', 144, 'date', abbr + ' start'),
    col(key + 'Finish', title + ' finish', 146, 'date', abbr + ' finish'),
    col(
      key + 'Duration',
      title + ' original duration (wd)',
      166,
      'number',
      abbr + ' duration',
      'Original duration in working days',
    ),
    col(key + 'Float', title + ' total float (wd)', 142, 'number', abbr + ' float', 'Total float in working days'),
  ]
}
function variances(prev: boolean) {
  const title = prev ? 'Previous update' : 'Baseline',
    key = prev ? 'prev' : 'bl',
    ref = prev ? 'Prev' : 'BL'
  return ['Start', 'Finish', 'Duration', 'Float'].map((x, i) =>
    v(
      key + x + 'Var',
      title + ' ' + x.toLowerCase() + ' variance (' + (i < 2 ? 'cd' : 'wd') + ')',
      i === 2 ? 141 : 121,
      'number',
      ref + ' ' + x.toLowerCase() + ' Δ',
      i < 2
        ? title + ' ' + x.toLowerCase() + ' minus current in calendar days. Negative means later.'
        : i === 2
          ? title + ' original duration minus current in working days. Negative means longer.'
          : 'Current total float minus ' + title.toLowerCase() + ' in working days. Negative means float was lost.',
    ),
  )
}
export const catalog: Column[] = [
  a('code', 'Activity ID', 115),
  a('name', 'Activity name', 234),
  a('status', 'Status', 128),
  a('wbs', 'WBS', 206),
  a('group', 'Group / phase', 154),
  a('calendar', 'Calendar', 155),
  d('original', 'Original duration (wd)', 144, 'number', 'Original dur.'),
  d('remaining', 'Remaining duration (wd)', 151, 'number', 'Remaining dur.'),
  d('actual', 'Actual duration (wd)', 133, 'number', 'Actual dur.'),
  d('atCompletion', 'At completion duration (wd)', 165, 'number', 'At completion'),
  dt('start', 'Start', 96, 'date'),
  dt('finish', 'Finish', 96, 'date'),
  dt('earlyStart', 'Early Start', 121, 'date'),
  dt('earlyFinish', 'Early Finish', 122, 'date'),
  dt('lateStart', 'Late Start', 120, 'date'),
  dt('lateFinish', 'Late Finish', 120, 'date'),
  dt('actualStart', 'Actual start', 129, 'date'),
  dt('actualFinish', 'Actual finish', 134, 'date'),
  tf('tf', 'Total float (wd)', 119, 'number', 'Total float'),
  tf('freeFloat', 'Free float (wd)', 116, 'number', 'Free float'),
  ...refs(false),
  ...refs(true),
  ...variances(false),
  ...variances(true),
  prog('activityPct', 'Activity % complete', 129, 'percent', 'Activity %'),
  prog('physicalPct', 'Physical % complete', 129, 'percent', 'Physical %'),
  l('preds', 'Predecessors', 188),
  l('succs', 'Successors', 188),
  l('constraints', 'Constraints', 217),
  l('floatPath', 'Float path', 119, 'integer'),
  l('floatOrder', 'Float path order', 142, 'integer', 'Path order'),
  prog('startOutcome', 'Start outcome', 147),
  prog('finishOutcome', 'Finish outcome', 147),
]
export const byKey = new Map(catalog.map((c) => [c.key, c]))
export const identity = (k: string) => k === 'code' || k === 'name'
export const layouts = [
  ['All Activities', 'code name start finish original remaining tf'],
  ['Standard', 'code name start finish tf'],
  [
    'Critical Path Review',
    'code name start finish tf freeFloat remaining floatPath floatOrder preds succs constraints',
  ],
  [
    'Forensic Analysis',
    'code name status original remaining actual atCompletion blDuration blDurationVar prevDuration prevDurationVar blStart prevStart start blStartVar prevStartVar blFinish prevFinish finish blFinishVar prevFinishVar blFloat prevFloat tf blFloatVar prevFloatVar freeFloat constraints preds succs',
  ],
  [
    'Progress Review',
    'code name status original actual remaining atCompletion activityPct physicalPct actualStart actualFinish start finish tf',
  ],
  [
    'Baseline vs. Update',
    'code name blStart start blStartVar blFinish finish blFinishVar blDuration original blDurationVar blFloat tf blFloatVar',
  ],
  ['Planned vs. Achieved', 'code name blStart actualStart startOutcome blFinish actualFinish finishOutcome status'],
  [
    'Variance',
    'code name blStartVar blFinishVar blDurationVar blFloatVar prevStartVar prevFinishVar prevDurationVar prevFloatVar',
  ],
].map(
  ([name, keys]): NamedLayout => ({
    name,
    layout: {
      keys: keys.split(' '),
      widths: {},
      freeze: true,
      ...(name === 'All Activities' ? { allActivities: true as const } : {}),
      ...(name === 'Planned vs. Achieved'
        ? { report: 'planned' as const }
        : name === 'Variance'
          ? { report: 'variance' as const }
          : {}),
    },
  }),
)
export const standardIndex = layouts.findIndex((l) => l.name === 'Standard')
const defaultLayout = layouts[standardIndex].layout
export const standard = (table = false): Layout =>
  table ? { ...defaultLayout, keys: 'code name wbs group start finish tf status'.split(' ') } : defaultLayout
export function colWidth(key: string, width: number) {
  const col = byKey.get(key)
  return Math.max(
    col?.kind === 'date' ? 89 : 76,
    Math.min(580, Math.round(Number.isFinite(width) ? width : col?.width || 120)),
  )
}
export function cleanLayout(input: unknown): Layout | null {
  if (!input || typeof input !== 'object') return null
  const b = input as Layout
  if (!Array.isArray(b.keys)) return null
  const keys = Array.from(new Set(b.keys.filter((k) => byKey.has(k))))
  if (!keys.length) return null
  const widths: Record<string, number> = {}
  for (const c of catalog) {
    const w = b.widths?.[c.key]
    if (Number.isFinite(w)) widths[c.key] = colWidth(c.key, w)
  }
  const freeze = b.freeze === true
  return {
    keys: freeze ? [...keys.filter(identity), ...keys.filter((k) => !identity(k))] : keys,
    widths,
    freeze,
    ...(b.allActivities === true && !b.report ? { allActivities: true as const } : {}),
    ...(b.report === 'planned' || b.report === 'variance' ? { report: b.report } : {}),
  }
}
export function layoutColumns(layout: Layout): Column[] {
  return layout.keys.map((key) => {
    const c = byKey.get(key)!
    return { ...c, width: layout.widths[key] ?? c.width }
  })
}
export function frozenCount(layout: Layout) {
  return layout.freeze ? layout.keys.filter(identity).length : 0
}
export function reposition(layout: Layout, from: string, to: string) {
  const keys = layout.keys.slice(),
    i = keys.indexOf(from),
    j = keys.indexOf(to)
  if (i < 0 || j < 0 || i === j || (layout.freeze && identity(from) !== identity(to))) return layout
  keys.splice(i, 1)
  keys.splice(j, 0, from)
  return { ...layout, keys }
}
const blank = (v: Cell | undefined) => v == null || v === ''
export function operators(col: Column) {
  const base =
    col.kind === 'date'
      ? ['On or before', 'On or after', 'Equals', 'Between']
      : col.kind === 'text'
        ? ['Contains', 'Does not contain', 'Equals', 'Does not equal', 'Starts with', 'Ends with']
        : ['Equals', 'Does not equal', '≤', '≥', '<', '>', 'Between']
  return [...base, 'Is blank', 'Is not blank']
}
export const noValue = (op: string) => op === 'Is blank' || op === 'Is not blank'
export function validRule(rule: ColumnRule) {
  const col = byKey.get(rule?.key)
  if (!col || !operators(col).includes(rule.op)) return false
  if (noValue(rule.op)) return true
  const valid = (x: string) =>
    typeof x === 'string' &&
    !!x.trim() &&
    (col.kind === 'text' ||
      (col.kind === 'date'
        ? /^\d{4}-\d{2}-\d{2}$/.test(x) &&
          Number.isFinite(Date.parse(x)) &&
          new Date(x + 'T00:00:00Z').toISOString().slice(0, 10) === x
        : Number.isFinite(+x)))
  return (
    valid(rule.value) &&
    (rule.op !== 'Between' ||
      (valid(rule.end) && (col.kind === 'date' ? rule.end >= rule.value : +rule.end >= +rule.value)))
  )
}
export function cleanQuery(input: unknown, layout: Layout): ColumnQuery {
  const q = input as ColumnQuery | undefined
  const rules = Array.isArray(q?.rules) ? q.rules.filter((r) => validRule(r) && layout.keys.includes(r.key)) : []
  const sort = q?.sort && layout.keys.includes(q.sort.key) ? { key: q.sort.key, desc: q.sort.desc === true } : undefined
  return { rules, sort }
}
export function matches(v: Cell | undefined, r: ColumnRule) {
  if (noValue(r.op)) return r.op === 'Is blank' ? blank(v) : !blank(v)
  if (blank(v)) return false
  const conv = (n: Cell | undefined) => (typeof v === 'number' ? Number(n) : String(n).trim().toLowerCase())
  const a = conv(v),
    b = conv(r.value)
  switch (r.op) {
    case 'Contains':
      return String(a).includes(String(b))
    case 'Does not contain':
      return !String(a).includes(String(b))
    case 'Equals':
      return a === b
    case 'Does not equal':
      return a !== b
    case 'Starts with':
      return String(a).startsWith(String(b))
    case 'Ends with':
      return String(a).endsWith(String(b))
    case 'On or before':
    case '≤':
      return a <= b
    case 'On or after':
    case '≥':
      return a >= b
    case '<':
      return a < b
    case '>':
      return a > b
    case 'Between':
      return a >= b && a <= conv(r.end)
    default:
      return false
  }
}
const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
export function visibleOutput(input: Output, values: ValueMap, q: ColumnQuery): Output {
  const { rules, sort } = q
  if (!sort && !rules.length) return input
  const ids = new Set<string>()
  const groups = input.groups
    .map((g) => {
      const rows = g.rows.filter((t) => rules.every((rule) => matches(values.get(t.id)?.[rule.key], rule)))
      if (sort)
        rows.sort((a, b) => {
          const x = values.get(a.id)?.[sort.key],
            y = values.get(b.id)?.[sort.key]
          if (blank(x) || blank(y)) return Number(blank(x)) - Number(blank(y))
          const cmp = typeof x === 'number' && typeof y === 'number' ? x - y : natural.compare(String(x), String(y))
          return sort.desc ? -cmp : cmp
        })
      rows.forEach((t) => ids.add(t.id))
      // The original path order is the only basis for rendering dependency connectors.
      const shorter = rows.length !== g.rows.length
      return { ...g, linked: g.linked && !sort && !shorter, tf: shorter ? undefined : g.tf, rows }
    })
    .filter((g) => g.rows.length > 0)
  const desc = input.trace
    ? input.desc.replace(/\d+ paths?$/, groups.length + ' ' + (groups.length === 1 ? 'path' : 'paths'))
    : input.desc
  return { ...input, count: ids.size, groups, desc }
}
const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
export function showValue(v: Cell | undefined, c: Column) {
  if (blank(v)) return '—'
  if (c.kind === 'date' && typeof v === 'string')
    return v.slice(8, 10) + ' ' + months[+v.slice(5, 7) - 1] + ' ' + v.slice(2, 4)
  if (typeof v === 'number') {
    const signed = c.variance || c.key === 'tf' || c.key === 'freeFloat' || /Float$/.test(c.key)
    return (signed && v > 0 ? '+' : '') + decimal.format(v).replace('-', '−') + (c.kind === 'percent' ? '%' : '')
  }
  return String(v)
}
export function exportRows(input: Output, values: ValueMap) {
  return input.groups.flatMap((g) => g.rows.map((t) => values.get(t.id) || {}))
}
