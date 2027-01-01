import type { Data } from './filtersModel'

export type Band = { id: string; label: string; order?: number }
export type Dimension = { key: string; label: string; levels: number; paths: Map<string, Band[]> }
type Row = Record<string, unknown>
type Node = Band & { parent: string; project: string; type: string }
type Index<T> = Map<string, T | null>
type Type = { label: string; project: string; order?: number }

const obj = (x: unknown): Row => (x && typeof x === 'object' ? (x as Row) : {})
const text = (...items: unknown[]) => {
  for (const item of items)
    if (typeof item === 'string' || typeof item === 'number') {
      const s = String(item).trim()
      if (s) return s
    }
  return ''
}
const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase()
const project = (r: Row) => text(r.proj_id, r.projId)
const typeId = (r: Row) => text(r.actv_code_type_id, r.typeId, r.codeTypeId, r.activityCodeTypeId)
const codeId = (r: Row) => text(r.actv_code_id, r.valueId, r.codeId, r.activityCodeId)
const taskId = (r: Row) => text(r.task_id, r.taskId)
const order = (r: Row) => {
  const raw = text(r.seq_num, r.sequence, r.seq, r.order, r.sortOrder)
  return raw && Number.isFinite(+raw) ? +raw : undefined
}
function entries(value: unknown): [string, unknown][] {
  if (Array.isArray(value)) return value.map((item) => ['', item])
  if (value instanceof Map) return Array.from(value, ([k, v]) => [text(k), v])
  return Object.entries(obj(value))
}
function table(value: unknown): [string, unknown][] {
  const v = obj(value)
  return entries(v.rows ?? v.records ?? value)
}
function put<T>(index: Index<T>, key: string, value: T) {
  if (!key) return
  const old = index.get(key)
  if (old === undefined) index.set(key, value)
  else if (old !== null && JSON.stringify(old) !== JSON.stringify(value)) index.set(key, null)
}
function assign(d: Dimension, id: string, path: Band[]) {
  if (!path.length) return
  d.levels = Math.max(d.levels, path.length)
  d.paths.set(id, path)
}
function labelOf(r: Row, code: boolean) {
  return code
    ? text(r.actv_code_name, r.valueName, r.codeName, r.description, r.name, r.label, r.short_name, r.value, r.code)
    : text(r.wbs_name, r.wbsName, r.name, r.label, r.wbs_short_name, r.shortName, r.code)
}
function preparedPath(value: unknown): Band[] {
  // Structured names are atomic, even if the label itself contains a slash.
  const values = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/\s+[/>›»]\s+/) : [value]
  const out: Band[] = []
  for (const part of values) {
    const r = obj(part)
    const label = text(part, labelOf(r, false), labelOf(r, true))
    if (!label) continue
    const id = text(r.wbs_id, r.wbsId, codeId(r), r.id)
    out.push({ id: id || 'label:' + label, label, order: order(r) })
  }
  return out
}
function buildTree(value: unknown, code: boolean) {
  const tree: Index<Node> = new Map()
  const todo = table(value).map(([key, raw]) => ({ key, raw, parent: '' }))
  const seen = new Set<object>()
  for (let i = 0; i < todo.length; i++) {
    const { key, raw, parent } = todo[i],
      row = obj(raw)
    const id = text(code ? codeId(row) : text(row.wbs_id, row.wbsId), row.id, key)
    if (!id) continue
    const parentId =
      !code && text(row.proj_node_flag).toUpperCase() === 'Y'
        ? ''
        : text(
            code ? text(row.parent_actv_code_id, row.parentCodeId) : text(row.parent_wbs_id, row.parentWbsId),
            row.parentId,
            row.parent_id,
            parent,
          )
    const label = text(labelOf(row, code), raw, id)
    put(tree, id, {
      id,
      label,
      order: order(row),
      parent: parentId,
      project: project(row),
      type: code ? typeId(row) : '',
    })
    if (!seen.has(row) && row.children) {
      seen.add(row)
      for (const [key, raw] of entries(row.children))
        if (raw && typeof raw === 'object') todo.push({ key, raw, parent: id })
    }
  }
  return tree
}
const compatible = (owner: string, scope: string) => !owner || !scope || owner === scope || owner === '0'
function pathReader(tree: Index<Node>, label: string, warnings: Set<string>) {
  const cache = new Map<string, Band[]>()
  return (id: string, scope: string, type = '') => {
    const key = JSON.stringify([scope, type, id]),
      saved = cache.get(key)
    if (saved) return saved
    const path: Band[] = [],
      seen = new Set<string>()
    let cursor = id
    while (cursor) {
      const node = tree.get(cursor)
      if (!node && cursor === '0' && path.length && !tree.has('0')) break
      if (!node || seen.has(cursor) || !compatible(node.project, scope) || (node.type && type && node.type !== type)) {
        warnings.add('Some ' + label + ' links are incomplete, ambiguous or circular.')
        path.length = 0
        break
      }
      seen.add(cursor)
      path.push({ id: node.id, label: node.label, order: node.order })
      cursor = node.parent
    }
    path.reverse()
    cache.set(key, path)
    return path
  }
}
// Only selected-version records participate in joins. Visible activity codes
// can repeat. TASKACTV and PROJWBS always use their internal IDs instead.
export function dimensions(source: unknown, data: Data): { wbs: Dimension; codes: Dimension[]; warnings: string[] } {
  const p = obj(source),
    tracker = obj(p.tracker),
    analysis = obj(p.analysis ?? obj(p.version).analysis ?? source)
  const holders = [
    analysis,
    obj(analysis.tables),
    obj(analysis.xer),
    obj(obj(analysis.xer).tables),
    obj(analysis.raw),
    obj(obj(analysis.raw).tables),
    tracker,
    p,
  ]
  function read(...names: string[]) {
    for (const n of names)
      for (const h of holders) {
        const v = h[n]
        if (
          v instanceof Map ? v.size : Array.isArray(v) ? v.length : v && typeof v === 'object' && Object.keys(v).length
        )
          return v
      }
    return undefined
  }
  const warnings = new Set<string>()
  const wbs: Dimension = { key: 'wbs', label: 'WBS', levels: 0, paths: new Map() }
  const tree = buildTree(
    read('PROJWBS', 'projwbs', 'projWbs', 'wbsNodes', 'traceWBS', 'traceWbs', 'wbsById', 'wbsTree', 'wbs'),
    false,
  )
  const wbsPath = pathReader(tree, 'WBS', warnings)
  const rawTypes: Index<Type> = new Map()
  for (const [key, x] of table(read('ACTVTYPE', 'actvtype', 'activityCodeTypes', 'codeTypes'))) {
    const r = obj(x),
      label = text(r.actv_code_type, r.actv_code_type_name, r.typeName, r.name, r.label, x)
    if (label) put(rawTypes, text(typeId(r), r.id, key), { label, project: project(r), order: order(r) })
  }
  const mixed = read('activityCodes')
  const rawCodes = read('ACTVCODE', 'actvcode', 'activityCodeValues', 'codeValues')
  const mixedIsCatalog = table(mixed).some(
    ([key, x]) => typeId(obj(x)) && !taskId(obj(x)) && text(codeId(obj(x)), obj(x).id, key),
  )
  const codes = buildTree(rawCodes ?? (mixedIsCatalog ? mixed : undefined), true)
  const codePath = pathReader(codes, 'activity code', warnings)
  const tasks: Index<Row> = new Map(),
    rows: Index<Row> = new Map()
  for (const [, x] of table(read('traceTasks', 'TASK', 'tasks'))) {
    const r = obj(x),
      id = taskId(r)
    if (id) tasks.set(id, tasks.has(id) ? null : r)
  }
  for (const [, x] of entries(tracker.rows)) {
    const r = obj(x),
      id = text(taskId(obj(r.t)), taskId(r))
    if (id) rows.set(id, rows.has(id) ? null : r)
  }
  const scope = text(analysis.proj_id, analysis.projId, obj(analysis.project).proj_id, tracker.proj_id)
  const scopes = new Map<string, string>()
  const assignments = read(
    'TASKACTV',
    'taskactv',
    'activityCodeAssignments',
    'taskActivityCodes',
    'activityCodesByTask',
    'codesByTask',
  )
  const owners = new Set<string>()
  for (const [, x] of table(assignments)) {
    const id = project(obj(x))
    if (id && id !== '0') owners.add(id)
  }
  const knownByName = new Map<string, string | null>()
  rawTypes.forEach((v, id) => {
    if (v && compatible(v.project, scope)) put(knownByName, norm(v.label), id)
  })
  const dims = new Map<string, Dimension>(),
    invalid = new Map<string, Set<string>>()
  const kinds = new Map<string, number>()
  function code(task: string, record: unknown, field = '') {
    const scope = scopes.get(task)
    if (scope === undefined) return
    if (Array.isArray(record)) {
      for (const item of record) code(task, item, field)
      return
    }
    const r = obj(record)
    if (!compatible(project(r), scope)) return
    if (!scope && owners.size > 1 && project(r)) {
      warnings.add('Some code assignments could not be matched to a single project.')
      return
    }
    const typeObj = obj(r.type ?? r.codeType)
    const leaf = text(codeId(r), codeId(obj(r.value)))
    const ref = leaf ? codes.get(leaf) : undefined
    if (leaf && codes.has(leaf) && !ref) {
      warnings.add('Ambiguous activity code IDs were skipped.')
      return
    }
    let type = text(typeId(r), typeObj.id, ref?.type)
    let name = text(
      r.actv_code_type,
      r.actv_code_type_name,
      r.typeName,
      r.codeTypeName,
      r.activityCodeType,
      typeObj.name,
      r.type,
      r.codeType,
      field,
    )
    if (!type && name) {
      if (knownByName.get(norm(name)) === null) {
        warnings.add('Repeated activity code types require distinct IDs.')
        return
      }
      type = knownByName.get(norm(name)) || ''
    }
    const descriptor = rawTypes.get(type)
    if (descriptor === null || (descriptor && !compatible(descriptor.project, scope))) return
    if (descriptor) name = descriptor.label
    if (!name || (leaf && !ref && !r.valueName && !r.actv_code_name && !r.value)) {
      warnings.add('Some assignments have no resolved activity code type or value.')
      return
    }
    const ambiguous = knownByName.get(norm(name)) === null
    const fieldKey = 'code:' + norm(name).replace(/%/g, '%25').replace(/#/g, '%23') + (ambiguous ? '#' + type : '')
    const label = ambiguous ? name + ' [' + type + ']' : name
    let path: Band[]
    if (ref) {
      path = codePath(leaf, scope, type)
    } else {
      const val =
        r.path ??
        r.valuePath ??
        r.value ??
        text(r.actv_code_name, r.valueName, r.codeName, r.code, r.short_name, r.name, r.label, record)
      path = preparedPath(r.path || r.valuePath || Array.isArray(val) ? val : [val])
      if (path.length && leaf) path[path.length - 1] = { ...path[path.length - 1], id: leaf }
    }
    if (!path.length) return
    let d = dims.get(fieldKey)
    if (!d) {
      d = { key: fieldKey, label, levels: 0, paths: new Map() }
      dims.set(fieldKey, d)
      kinds.set(fieldKey, descriptor?.order ?? Infinity)
      invalid.set(fieldKey, new Set())
    }
    const conflicts = invalid.get(fieldKey)!
    if (conflicts.has(task)) return
    const old = d.paths.get(task)
    if (old) {
      if (old.length === path.length && old.every((band, i) => band.id === path[i].id && band.label === path[i].label))
        return
      // A tracker may repeat the leaf label from a more complete raw code path.
      const a = old[old.length - 1],
        b = path[path.length - 1]
      if (a.label === b.label && a.id.startsWith('label:') !== b.id.startsWith('label:')) {
        if (a.id.startsWith('label:')) assign(d, task, path)
        return
      }
      conflicts.add(task)
      d.paths.delete(task)
      warnings.add('Conflicting assignments for one code type were left unassigned.')
      return
    }
    assign(d, task, path)
  }
  function prepared(id: string, value: unknown) {
    if (value == null) return
    const r = obj(value)
    if (
      Array.isArray(value) ||
      typeId(r) ||
      codeId(r) ||
      r.typeName ||
      r.codeType ||
      (r.type && (r.value != null || r.valueName || r.name || r.path || r.code))
    ) {
      code(id, value)
      return
    }
    for (const [field, part] of entries(value)) if (field) code(id, part, field)
  }
  const dataIds = new Set<string>(),
    duplicates = new Set<string>()
  for (const task of data.rows) {
    if (dataIds.has(task.id)) duplicates.add(task.id)
    dataIds.add(task.id)
  }
  for (const task of data.rows) {
    const id = task.id
    if (!id || duplicates.has(id)) continue
    const r = rows.get(id),
      raw = tasks.get(id),
      t = obj(r?.t)
    if ((!r && !raw) || r === null || raw === null) {
      if (task.wbs) assign(wbs, id, preparedPath(task.wbs))
      continue
    }
    const rawCode = text(raw?.task_code),
      localCode = text(t.task_code, r?.code)
    const owner = text(project(t), project(obj(r)), project(obj(raw)), scope)
    if (
      (task.code && [rawCode, localCode].some((c) => c && c !== task.code)) ||
      !compatible(owner, scope) ||
      !compatible(project(obj(raw)), owner)
    )
      continue
    scopes.set(id, owner)
    const wbsId = text(t.wbs_id, t.wbsId, r?.wbsId, r?.wbs_id, obj(r?.wbs).id, raw?.wbs_id, raw?.wbsId)
    let path = tree.size && wbsId ? wbsPath(wbsId, owner) : []
    if (!path.length) {
      // Prefer explicit path components. A display label itself can include ' / '.
      const options = [r?.wbsPath, r?.wbsLevels, obj(r?.wbs).path, t.wbs_path, t.wbsPath, raw?.wbs_path, r?.wbs]
      for (const part of options) {
        const candidate = preparedPath(part)
        if (candidate.length > path.length) path = candidate
      }
      if (!path.length) path = preparedPath(task.wbs === text(t.wbs_name, raw?.wbs_name) ? [task.wbs] : task.wbs)
    }
    if (path.length) assign(wbs, id, path)
    for (const rec of [obj(r), t, obj(raw)]) {
      prepared(id, rec.activityCodes ?? rec.assignedCodes ?? rec.codes)
    }
  }
  for (const collection of [assignments, mixedIsCatalog ? null : mixed]) {
    for (const [key, x] of table(collection)) {
      const id = taskId(obj(x))
      if (id) code(id, x)
      else if (key && scopes.has(key)) prepared(key, x)
    }
  }
  const all = Array.from(dims.values()).filter((d) => d.paths.size)
  // A rejected conflicting assignment might have been the only deep branch.
  for (const d of all)
    if (invalid.get(d.key)?.size) {
      d.levels = 0
      d.paths.forEach((path) => {
        d.levels = Math.max(d.levels, path.length)
      })
    }
  all.sort(
    (a, b) => kinds.get(a.key)! - kinds.get(b.key)! || a.label.localeCompare(b.label, undefined, { numeric: true }),
  )
  return { wbs, codes: all, warnings: Array.from(warnings) }
}
