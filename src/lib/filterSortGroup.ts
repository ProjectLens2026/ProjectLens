import { catalog, showValue, type Column, type ValueMap, type ValueRow, type Cell } from './filterColumns'
import { day, iso, pretty, period, today, type Task, type Group, type Output } from './filtersModel'
import type { Dimension, Band } from './filterDimensions'

export type Direction = 'asc' | 'desc' | 'native'
export type Period = 'Day' | 'Week' | 'Month' | 'Quarter' | 'Year'
export type SortRule = { key: string; order: Direction }
export type GroupRule = SortRule & { level: number; parents: boolean; period: Period; sign: boolean }
export type FinishDate =
  | { kind: 'thisWeek' }
  | { kind: 'date' | 'week'; from: string }
  | { kind: 'range'; from: string; to: string }
export type Arrangement = {
  finishDates?: FinishDate[]
  branch?: string[]
  hiddenWbs?: { rule: GroupRule; index: number }
  mode: 'default' | 'list' | 'groups'
  whole: boolean
  groups: GroupRule[]
  sorts: SortRule[]
  exportPath: boolean
}
export type Field = { key: string; label: string; family: string; kind: string; dim?: Dimension; column?: Column }
export type Fields = Map<string, Field>
export type RowGroup = Group & {
  depth?: number
  size?: number
  span?: { start: string; finish: string }
  parentKey?: string
  heading?: string
}
export const periods: Period[] = ['Day', 'Week', 'Month', 'Quarter', 'Year']
export const basic = (): Arrangement => ({ mode: 'default', whole: false, groups: [], sorts: [], exportPath: false })
export const floatKey = (key: string) => ['tf', 'freeFloat', 'blFloat', 'prevFloat'].includes(key)
export function makeGroup(key: string): GroupRule {
  return {
    key,
    order: key === 'wbs' || key.startsWith('code:') ? 'native' : 'asc',
    level: 0,
    parents: true,
    period: 'Day',
    sign: false,
  }
}
export function makeFields(wbs: Dimension, codes: Dimension[], planned: boolean, shown: Column[] = []): Fields {
  const fields: Fields = new Map()
  for (const c of catalog) {
    if (c.key.endsWith('Outcome') && !planned) continue
    const override = shown.find((v) => v.key === c.key)
    const label = override?.label || c.label
    fields.set(c.key, { key: c.key, label, family: c.group, kind: c.kind, column: c })
  }
  fields.set('type', { key: 'type', label: 'Activity type', family: 'Activity', kind: 'text' })
  fields.set('longest', { key: 'longest', label: 'On longest path', family: 'Logic', kind: 'text' })
  for (const d of [wbs, ...codes]) {
    fields.set(d.key, {
      key: d.key,
      label: d.key === 'wbs' ? 'WBS' : d.label,
      family: d.key === 'wbs' ? 'Activity' : 'Assigned activity codes',
      kind: 'tree',
      dim: d,
    })
  }
  return fields
}
const good = (x: unknown): x is string => typeof x === 'string' && !!x.trim() && x.length <= 1024

const validDate = (s: string) =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && s >= '0001-01-01' && iso(day(s)) === s
export function finishBounds(rule: FinishDate, localDate: string) {
  if (!rule) return null
  const from = rule.kind === 'thisWeek' ? localDate : rule.from
  if (!validDate(from)) return null
  if (rule.kind === 'date') return { from, to: from }
  if (rule.kind === 'range') return validDate(rule.to) && rule.to >= from ? { from, to: rule.to } : null
  if (rule.kind !== 'week' && rule.kind !== 'thisWeek') return null
  const start = day(from)
  const monday = start - ((new Date(start * 86400000).getUTCDay() + 6) % 7)
  const ends = iso(monday + 6)
  return validDate(ends) ? { from: iso(monday), to: ends } : null
}
export function branchOptions(wbs: Dimension): Map<string, string> {
  const branches = new Map<string, string>()
  wbs.paths.forEach((path) => {
    const ids: string[] = [],
      labels: string[] = []
    for (const band of path) {
      ids.push(band.id)
      labels.push(band.label)
      const key = JSON.stringify(ids)
      if (!branches.has(key)) branches.set(key, labels.join(' / '))
    }
  })
  const entries = Array.from(branches.entries())
  return new Map<string, string>(entries.sort(([, a], [, b]) => collator.compare(a, b)))
}

export function readOrder(raw: unknown): Arrangement {
  const a = raw as Partial<Arrangement> | undefined
  if (!a) return basic()
  const clean = (rules?: SortRule[]) => {
    const seen = new Set<string>()
    if (!Array.isArray(rules)) return []
    return rules
      .filter((v) => {
        if (!good(v?.key) || seen.has(v.key)) return false
        seen.add(v.key)
        return true
      })
      .map((item): GroupRule => {
        const v = item as GroupRule
        return {
          key: v.key,
          order: v.order === 'desc' || v.order === 'native' ? v.order : 'asc',
          level: Number.isInteger(v.level) && v.level > 0 ? v.level : 0,
          parents: v.parents !== false,
          period: periods.includes(v.period) ? v.period : 'Day',
          sign: !!v.sign,
        }
      })
  }
  const groups = clean(a.groups).slice(0, 20),
    mode = a.mode === 'groups' && groups.length ? 'groups' : a.mode === 'list' ? 'list' : 'default'
  const branch = Array.isArray(a.branch) && a.branch.length && a.branch.every(good) ? a.branch.slice() : undefined
  const finishDates: FinishDate[] = []
  if (Array.isArray(a.finishDates)) {
    for (const f of a.finishDates) {
      if (f?.kind === 'thisWeek') {
        if (!finishDates.some((d) => d.kind === 'thisWeek')) finishDates.push({ kind: 'thisWeek' })
      } else if (finishBounds(f, ''))
        finishDates.push(
          f.kind === 'range' ? { kind: 'range', from: f.from, to: f.to } : { kind: f.kind, from: f.from },
        )
    }
  }
  const hidden = a.hiddenWbs
  const cached =
    hidden?.rule?.key === 'wbs' &&
    Number.isInteger(hidden.index) &&
    hidden.index >= 0 &&
    !groups.some((g) => g.key === 'wbs')
      ? { index: hidden.index, rule: clean([hidden.rule])[0] }
      : undefined
  return {
    ...(branch ? { branch } : {}),
    ...(finishDates.length ? { finishDates } : {}),
    ...(cached ? { hiddenWbs: cached } : {}),
    mode,
    groups: mode === 'groups' ? groups : [],
    sorts: clean(a.sorts).map(({ key, order }) => ({ key, order })),
    whole: a.whole === true,
    exportPath: a.exportPath === true,
  }
}
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const missing = (a: unknown) => a == null || a === '' || (typeof a === 'number' && !Number.isFinite(a))
function compare(a: Cell | undefined, b: Cell | undefined, order: Direction) {
  if (missing(a) || missing(b)) return Number(missing(a)) - Number(missing(b))
  const cmp = typeof a === 'number' && typeof b === 'number' ? a - b : collator.compare(String(a), String(b))
  return order === 'desc' ? -cmp : cmp
}
function treeOrder(a: Band, b: Band, order: Direction) {
  if (order === 'native') {
    if (a.order != null || b.order != null) {
      const bySequence = compare(a.order, b.order, 'asc')
      if (bySequence) return bySequence
    }
    return 0
  }
  return compare(a.label, b.label, order)
}
function value(t: Task, field: Field, cells: ValueMap) {
  if (field.key === 'type') return t.milestone ? 'Milestone' : 'Activity'
  if (field.key === 'longest') return t.longest == null ? null : t.longest ? 'Yes' : 'No'
  return cells.get(t.id)?.[field.key]
}
function sorter(rules: SortRule[], fields: Fields, cells: ValueMap) {
  const resolved = rules
    .filter((r) => fields.has(r.key))
    .map((r) => {
      const field = fields.get(r.key)!
      const position = new Map<string, number>()
      if (field.dim && r.order === 'native')
        field.dim.paths.forEach((path) => {
          for (let i = 0; i < path.length; i++) {
            const id = JSON.stringify([i, path[i - 1]?.id || '', path[i].id])
            if (!position.has(id)) position.set(id, position.size)
          }
        })
      return { ...r, field, position }
    })
  return (a: Task, b: Task) => {
    for (const r of resolved) {
      const dim = r.field.dim
      if (dim) {
        const ap = dim.paths.get(a.id) || [],
          bp = dim.paths.get(b.id) || []
        if (!ap.length || !bp.length) {
          if (ap.length !== bp.length) return ap.length ? -1 : 1
          continue
        }
        for (let i = 0; i < Math.min(ap.length, bp.length); i++) {
          if (ap[i].id === bp[i].id) continue
          const rank = (path: Band[]) => r.position.get(JSON.stringify([i, path[i - 1]?.id || '', path[i].id])) || 0
          const v =
            treeOrder(ap[i], bp[i], r.order) ||
            (r.order === 'native' ? rank(ap) - rank(bp) : 0) ||
            compare(ap[i].label, bp[i].label, r.order) ||
            compare(ap[i].id, bp[i].id, r.order)
          if (v) return v
        }
        if (ap.length !== bp.length) return (ap.length - bp.length) * (r.order === 'desc' ? -1 : 1)
      } else {
        const v = compare(value(a, r.field, cells), value(b, r.field, cells), r.order)
        if (v) return v
      }
    }
    return 0
  }
}
type Part = Band & { v?: Cell; blank?: boolean; level?: number; branch?: Band[] }
function calendarBand(date: string, p: Period): Part {
  const start = day(date)
  if (!Number.isFinite(start)) return { id: date, label: date, v: date }
  let id = date,
    label = pretty(date, true)
  if (p === 'Year') label = id = date.slice(0, 4)
  if (p === 'Quarter') label = id = date.slice(0, 4) + ' Q' + Math.ceil(+date.slice(5, 7) / 3)
  if (p === 'Month') {
    id = date.slice(0, 7)
    label = pretty(date, true).slice(3)
  }
  if (p === 'Week') {
    const monday = start - ((new Date(start * 86400000).getUTCDay() + 6) % 7)
    id = iso(monday)
    label = pretty(id, true) + ' – ' + pretty(iso(monday + 6), true)
  }
  return { id, label, v: id }
}
function parts(r: GroupRule, f: Field, t: Task, cells: ValueMap): Part[] {
  const empty: Part = { id: '', label: 'Unassigned', blank: true }
  if (f.dim) {
    const path = f.dim.paths.get(t.id)
    if (!path?.length) return [empty]
    const n = r.level ? Math.min(r.level, path.length) : path.length
    const branch = path.slice(0, n)
    if (!r.parents)
      return [
        {
          ...branch[n - 1],
          id: JSON.stringify(branch.map((b) => b.id)),
          label: branch.map((b) => b.label).join(' / '),
          level: n,
          branch: r.order === 'native' ? branch : undefined,
        },
      ]
    return branch.map((b, i) => ({ ...b, level: i + 1 }))
  }
  const v = value(t, f, cells)
  if (missing(v)) return [{ ...empty, label: f.kind === 'text' ? 'Unassigned' : 'No value' }]
  if (f.kind === 'date') return [calendarBand(String(v), r.period)]
  if (r.sign && floatKey(f.key) && typeof v === 'number') {
    const sign = Math.sign(v)
    return [
      { id: String(sign), label: sign < 0 ? 'Negative float' : sign > 0 ? 'Positive float' : 'Zero float', v: sign },
    ]
  }
  const label = f.column ? showValue(v, f.column) : String(v)
  return [{ id: String(v), label, v }]
}
type Node = {
  children: Map<string, Node>
  rows: Task[]
  count: number
  start: string
  finish: string
  part: Part
  idx: number
  key: string
  rank?: number[]
}
function node(key: string, part: Part, idx: number): Node {
  return { children: new Map(), rows: [], count: 0, start: '', finish: '', idx, part, key }
}
function accumulate(n: Node, t: Task) {
  n.count++
  const a = t.start || t.finish,
    b = t.finish || t.start
  if (a && (!n.start || a < n.start)) n.start = a
  if (b > n.finish) n.finish = b
}
export function unavailable(a: Arrangement, fields: Fields) {
  return Array.from(new Set([...a.groups, ...a.sorts].filter((r) => !fields.has(r.key)).map((r) => r.key)))
}

// Finish selections form a union. Restrict that union to the chosen WBS
// subtree and the existing filter result before deriving any group totals.
export function restrictRows(
  source: Output,
  wbs: Dimension | undefined,
  settings: Arrangement,
  localDate: string,
): Output {
  const { branch, finishDates = [] } = settings
  if (!branch?.length && !finishDates.length) return source
  const bounds = finishDates.map((d) => finishBounds(d, localDate))
  function matches(t: Task) {
    if (branch?.length) {
      const path = wbs?.paths.get(t.id)
      if (!path || !branch.every((id, i) => path[i]?.id === id)) return false
    }
    return !bounds.length || (!!t.finish && bounds.some((b) => b && t.finish >= b.from && t.finish <= b.to))
  }
  const found = new Map<string, Task>()
  let shortened = false
  const groups = source.groups
    .map((g) => {
      const rows = g.rows.filter(matches)
      for (const t of rows) found.set(t.id, t)
      if (rows.length === g.rows.length) return g
      if (g.linked && rows.length) shortened = true
      return { ...g, rows, linked: false, tf: undefined }
    })
    .filter((g) => g.rows.length)
  const notice = [source.notice]
  if (shortened) notice.push('Only matching activities are visible. Links on partial paths are hidden.')
  if (branch?.length && !found.size && (!wbs || !branchOptions(wbs).has(JSON.stringify(branch))))
    notice.push('The saved WBS branch is unavailable. Select another branch or clear the WBS filter.')
  const desc = source.trace
    ? source.desc.replace(/\d+ paths?$/, groups.length + (groups.length === 1 ? ' path' : ' paths'))
    : source.desc
  return {
    ...source,
    ...period(Array.from(found.values())),
    groups,
    desc,
    notice: notice.filter(Boolean).join(' '),
    count: found.size,
  }
}
export function arrange(
  input: Output,
  values: ValueMap,
  fields: Fields,
  settings: Arrangement,
  localDate = today(),
): Output {
  const source = restrictRows(input, fields.get('wbs')?.dim, settings, localDate)

  const { mode, sorts, groups } = settings
  const absent = unavailable(settings, fields)
  const valid = groups.filter((g) => fields.has(g.key))
  const sortBy = sorts.filter((s) => fields.has(s.key))
  const sortRows = sorter(sortBy, fields, values)
  const notes = [source.notice]
  if (absent.length) notes.push('Some saved fields are unavailable in this version. Review Sort and Group.')
  if (valid.some((r) => r.level > (fields.get(r.key)?.dim?.levels ?? Infinity)))
    notes.push('A saved depth exceeds this version’s hierarchy. All available levels are shown.')
  if (mode === 'default' || (mode === 'groups' && !valid.length)) {
    if (!sortBy.length && !absent.length) return source
    if (source.trace && sortBy.length)
      notes.push('Sorting hides dependency lines. Clear sort fields to restore path order.')
    return {
      ...source,
      notice: notes.filter(Boolean).join(' '),
      groups: sortBy.length
        ? source.groups.map((g) => ({ ...g, linked: false, rows: g.rows.slice().sort(sortRows) }))
        : source.groups,
    }
  }
  // Overlapping traces can contain the same activity. Keep just one copy per
  // internal task ID for any explicit project-style list or grouping.
  const unique = new Map<string, Task>()
  for (const g of source.groups) for (const t of g.rows) if (!unique.has(t.id)) unique.set(t.id, t)
  const rows = Array.from(unique.values())
  if (source.trace) notes.push('Each activity appears once. Restore default grouping to see the original paths.')
  const output: Output = {
    ...source,
    groups: [],
    count: rows.length,
    trace: false,
    notice: notes.filter(Boolean).join(' '),
  }
  if (mode === 'list') {
    if (sortBy.length) rows.sort(sortRows)
    if (rows.length) output.groups.push({ key: 'flat', label: '', name: '', rows })
    return output
  }
  const root = node('', { id: '', label: '' }, -1)
  let id = 0
  for (const t of rows) {
    let n = root
    for (let i = 0; i < valid.length; i++) {
      const r = valid[i],
        f = fields.get(r.key)!
      for (const part of parts(r, f, t, values)) {
        const k = JSON.stringify([i, !!part.blank, part.id])
        let child = n.children.get(k)
        if (!child) {
          child = node('sg' + ++id, part, i)
          n.children.set(k, child)
        }
        accumulate(child, t)
        n = child
      }
    }
    n.rows.push(t)
  }
  // Hidden headings still determine native order. Sequence numbers apply
  // within siblings only, with first appearance breaking ties at each level.
  function rankBranches(children: Node[]) {
    const positions = new Map<string, number>()
    for (const n of children) {
      if (!n.part.branch) continue
      let prefix = n.idx
      const path: number[] = []
      for (const b of n.part.branch) {
        const key = JSON.stringify([prefix, b.id])
        // Reserve the first indices for the grouping rules themselves.
        if (!positions.has(key)) positions.set(key, positions.size + valid.length)
        prefix = positions.get(key)!
        path.push(b.order ?? Infinity, prefix)
      }
      n.rank = path
    }
  }
  const compareNodes = (a: Node, b: Node) => {
    if (a.idx !== b.idx) return a.idx - b.idx
    if (a.part.blank || b.part.blank) return Number(!!a.part.blank) - Number(!!b.part.blank)
    const r = valid[a.idx]
    const ap = a.rank,
      bp = b.rank
    if (ap && bp) {
      for (let i = 0; i < Math.min(ap.length, bp.length); i++) if (ap[i] !== bp[i]) return ap[i] < bp[i] ? -1 : 1
      return ap.length - bp.length
    }
    return fields.get(r.key)?.dim ? treeOrder(a.part, b.part, r.order) : compare(a.part.v, b.part.v, r.order)
  }
  // Emit pre-order bands, storing direct activities only. Dates and counts on
  // each band describe its entire subtree. Export order matches the open view.
  const stack: { n: Node; depth: number; parentKey: string }[] = []
  function push(parent: Node, depth: number) {
    const children = Array.from(parent.children.values())
    if (children.length > 1 && children.some((n) => n.part.branch)) rankBranches(children)
    children.sort(compareNodes)
    for (let i = children.length - 1; i >= 0; i--) stack.push({ n: children[i], depth, parentKey: parent.key })
  }
  push(root, 0)
  while (stack.length) {
    const { n, depth, parentKey } = stack.pop()!
    const r = valid[n.idx],
      f = fields.get(r.key)!
    if (sortBy.length) n.rows.sort(sortRows)
    const label = f.dim
      ? f.label + (n.part.level && (f.key === 'wbs' || f.dim.levels > 1) ? ' · L' + n.part.level : '')
      : f.column?.short || f.label
    const band: RowGroup = {
      key: n.key,
      label,
      name: n.part.label,
      rows: n.rows,
      size: n.count,
      depth,
      parentKey,
      span: { start: n.start, finish: n.finish },
    }
    output.groups.push(band)
    push(n, depth + 1)
  }
  return output
}
export function groupedExport(output: Output, values: ValueMap, cols: Column[], settings: Arrangement) {
  const include =
    settings.mode === 'groups' && settings.exportPath && output.groups.some((g) => (g as RowGroup).depth != null)
  const columns = include
    ? [
        ...cols,
        {
          key: '$group',
          label: 'Group path',
          short: 'Group path',
          group: 'Grouping',
          width: 340,
          kind: 'text' as const,
        },
      ]
    : cols
  const rows: ValueRow[] = [],
    path: string[] = []
  for (const g of output.groups as RowGroup[]) {
    if (include) {
      path.length = g.depth || 0
      path.push(g.label + ' · ' + g.name)
    }
    const label = include ? path.join(' / ') : ''
    for (const t of g.rows) {
      const row = values.get(t.id) || {}
      rows.push(include ? { ...row, $group: label } : row)
    }
  }
  return { columns, rows }
}
