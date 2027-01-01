// Run with node tests/filter-sort-group.cjs. Uses project-independent sample rows only.
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const ts = require('typescript')
const load = (name, deps = {}) => {
  const source = fs.readFileSync(path.join(__dirname, '../src/lib', name), 'utf8')
  const { outputText, diagnostics } = ts.transpileModule(source, {
    fileName: name,
    reportDiagnostics: true,
    compilerOptions: { allowJs: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  })
  assert.deepEqual(diagnostics?.map((d) => d.messageText) || [], [])
  const mod = { exports: {} }
  function local(id) {
    if (!Object.prototype.hasOwnProperty.call(deps, id)) throw Error('Unexpected module ' + id)
    return deps[id]
  }
  Function('module', 'exports', 'require', outputText)(mod, mod.exports, local)
  return mod.exports
}
const columns = load('filterColumns.ts')
const dates = load('filtersModel.ts', { './filterPaths': load('filterPaths.js') })
const m = load('filterSortGroup.ts', { './filterColumns': columns, './filtersModel': dates })
const row = (id, start, finish, tf, floatPath, code = id) =>
  Object.freeze({
    id,
    name: 'Task ' + id,
    code,
    start,
    finish,
    tf,
    floatPath,
    floatOrder: null,
    group: '',
    wbs: '',
    status: 'Open',
    milestone: !!finish !== !!start,
    longest: id === 'r' ? true : id === 'z' ? false : null,
  })
const r = row('r', '2026-12-31', '', null, 10)
const a = row('a', '2027-01-02', '2027-01-03', -1.5, 2, 'X')
const b = row('b', '2027-01-03', '2027-01-06', 0, 2)
const c = row('c', '', '2027-01-04', 2, 10, 'X')
const d = row('d', '2026-12-23', '2026-12-31', -1.5, null)
const e = row('e', '2027-01-05', '2027-01-07', -14, 2)
const z = row('z', '', '', null, null)
const all = [a, b, r, c, z, d, e]
const cells = new Map(all.map((t) => [t.id, Object.freeze({ ...t })]))
const source = {
  title: 'Logic',
  desc: '2 paths',
  start: '2026-12-23',
  finish: '2027-01-07',
  trace: true,
  notice: 'Keep evidence.',
  count: 7,
  groups: [
    { key: 'p1', label: 'Path 1', name: 'A', rows: [a, b, r, c], linked: true },
    { key: 'p2', label: 'Path 2', name: 'B', rows: [z, d, e, c], linked: true },
  ],
}
const band = (id, label, order) => Object.freeze({ id, label, order })
const root = band('r', 'Root', 1),
  late = band('a', 'A work', 20),
  early = band('z', 'Z work', 10)
const child1 = band('b1', 'Bay 10', 2),
  child2 = band('b2', 'Bay 2', 1)
const wbs = {
  key: 'wbs',
  label: 'WBS',
  levels: 3,
  paths: new Map([
    ['a', [root, late, child1]],
    ['b', [root, late, child2]],
    ['r', [root]],
    ['c', [root, early, child1]],
    ['d', [root, early]],
    ['e', [root, late, child1]],
  ]),
}
const trade = {
  key: 'code:trade',
  label: 'Trade',
  levels: 1,
  paths: new Map([
    ['a', [band('z', 'Welding')]],
    ['b', [band('a', 'Inspection')]],
    ['e', [band('z', 'Welding')]],
  ]),
}
const fields = m.makeFields(wbs, [trade], false)
const group = (key, changes = {}) => ({ ...m.makeGroup(key), ...changes })
const sort = (key, order = 'asc') => ({ key, order })
const groupBy = (...groups) => ({ ...m.basic(), mode: 'groups', groups, exportPath: true })
const flat = (...sorts) => ({ ...m.basic(), mode: 'list', sorts })
const view = (settings, scope = source) => m.arrange(scope, cells, fields, settings)
const ids = (out) => out.groups.flatMap((g) => g.rows.map((t) => t.id))
const names = (out) => out.groups.map((g) => g.name)
const snapshot = () => JSON.stringify([source, [...cells], [...wbs.paths], [...trade.paths]])
const before = snapshot()
assert.equal(fields.get('code:trade').label, 'Trade')
assert.equal(fields.get('wbs').kind, 'tree')
assert.equal(fields.has('startOutcome'), false)
assert(m.makeFields(wbs, [], true).has('startOutcome'))
assert(
  m.makeFields(wbs, [], false, [{ ...columns.byKey.get('blStart'), label: 'Reference start' }]).get('blStart').label ===
    'Reference start',
)

// An untouched trace keeps every path. An explicit list or grouped view
// counts an internal id once, even if two different activities share a code.
assert.deepEqual(view(m.basic()), source)
assert.deepEqual(
  ids(view(flat())),
  all.map((t) => t.id),
)
assert.equal(view(flat()).trace, false)
assert.equal(view(flat()).count, 7)
assert.equal(view(flat()).groups.length, 1)
assert.deepEqual(view(flat(), { ...source, groups: [], count: 0 }).groups, [])
const sortedTrace = view({ ...m.basic(), sorts: [sort('tf')] })
assert.equal(sortedTrace.trace, true)
assert(sortedTrace.groups.every((g) => !g.linked))
assert.deepEqual(ids(sortedTrace), ['a', 'b', 'c', 'r', 'e', 'd', 'c', 'z'])
assert(sortedTrace.notice.includes(source.notice))
const byTime = flat(sort('tf', 'asc'), sort('finish', 'desc'))
assert.deepEqual(ids(view(byTime)), ['e', 'a', 'd', 'b', 'c', 'r', 'z'])
assert.deepEqual(ids(view(flat(sort('tf', 'desc')))), ['c', 'b', 'a', 'd', 'e', 'r', 'z'])
assert.deepEqual(ids(view(flat(sort('floatPath'), sort('tf')))), ['e', 'a', 'b', 'c', 'r', 'd', 'z'])
assert.deepEqual(ids(view(flat(sort('finish', 'desc')))), ['e', 'b', 'c', 'a', 'd', 'r', 'z'])

// Direct parent assignments remain visible. Counts and extent include
// descendants, while printed rows and export records occur only once.
const allLevels = groupBy(group('wbs')),
  tree = view(allLevels)
assert.deepEqual(names(tree), ['Root', 'Z work', 'Bay 10', 'A work', 'Bay 2', 'Bay 10', 'Unassigned'])
assert.deepEqual(ids(tree), ['r', 'd', 'c', 'b', 'a', 'e', 'z'])
assert.deepEqual(
  tree.groups.map((g) => g.depth),
  [0, 1, 2, 1, 2, 2, 0],
)
assert.deepEqual(
  tree.groups.map((g) => g.size),
  [6, 2, 1, 3, 1, 2, 1],
)
assert.deepEqual(tree.groups[0].span, { start: '2026-12-23', finish: '2027-01-07' })
assert.deepEqual(tree.groups[6].span, { start: '', finish: '' })
assert.equal(tree.groups[2].parentKey, tree.groups[1].key)
assert.equal(tree.groups[5].parentKey, tree.groups[3].key)
assert.equal(new Set(tree.groups.map((g) => g.key)).size, tree.groups.length)
assert.deepEqual(names(view(groupBy(group('wbs', { level: 1 })))), ['Root', 'Unassigned'])
assert.deepEqual(names(view(groupBy(group('wbs', { level: 2, order: 'asc' })))), [
  'Root',
  'A work',
  'Z work',
  'Unassigned',
])
assert.deepEqual(names(view(groupBy(group('wbs', { level: 2, parents: false })))), [
  'Root',
  'Root / Z work',
  'Root / A work',
  'Unassigned',
])
assert.deepEqual(names(view(groupBy(group('wbs', { parents: false, level: 1 })))), ['Root', 'Unassigned'])
// Hiding parent headings keeps their native ordering. Child sequence numbers
// restart under each parent, and activities assigned directly to a parent
// still precede that parent's descendants.
const leafBands = view(groupBy(group('wbs', { parents: false })))
assert.deepEqual(names(leafBands), [
  'Root',
  'Root / Z work',
  'Root / Z work / Bay 10',
  'Root / A work / Bay 2',
  'Root / A work / Bay 10',
  'Unassigned',
])
assert.deepEqual(ids(leafBands), ids(tree))
const unsequenced = {
  ...wbs,
  paths: new Map([
    ['a', [band('z', 'Z'), child1]],
    ['b', [band('a', 'A'), child2]],
    ['r', [band('z', 'Z'), child2]],
  ]),
}
const noSeqFields = m.makeFields(unsequenced, [], false)
const noSeq = m.arrange(source, cells, noSeqFields, groupBy(group('wbs', { parents: false })))
assert.deepEqual(names(noSeq), ['Z / Bay 2', 'Z / Bay 10', 'A / Bay 2', 'Unassigned'])
assert.deepEqual(ids(view({ ...allLevels, sorts: [sort('tf')] })), ['r', 'd', 'c', 'b', 'e', 'a', 'z'])
assert.deepEqual(ids(view(flat(sort('wbs', 'native')))), ['r', 'd', 'c', 'b', 'a', 'e', 'z'])
assert.deepEqual(names(view(groupBy(group('code:trade')))), ['Welding', 'Inspection', 'Unassigned'])
assert.deepEqual(names(view(groupBy(group('code:trade', { order: 'asc' })))), ['Inspection', 'Welding', 'Unassigned'])
const hierarchy = view(groupBy(group('wbs', { level: 2 }), group('code:trade')))
assert.equal(new Set(ids(hierarchy)).size, 7)
assert.equal(ids(hierarchy).length, 7)
assert.equal(hierarchy.groups.find((g) => g.name === 'Welding').size, 2)
assert(hierarchy.groups.some((g) => g.name === 'Welding' && g.depth === 2))

// Weeks are inclusive Monday through Sunday, independent of browser timezone.
const byWeek = view(groupBy(group('finish', { period: 'Week' })))
assert.deepEqual(names(byWeek), ['28 Dec 2026 – 03 Jan 2027', '04 Jan 2027 – 10 Jan 2027', 'No value'])
assert.deepEqual(
  byWeek.groups.map((g) => g.size),
  [2, 3, 2],
)
for (const [period, expected] of [
  ['Month', ['Dec 2026', 'Jan 2027', 'No value']],
  ['Quarter', ['2026 Q4', '2027 Q1', 'No value']],
  ['Year', ['2026', '2027', 'No value']],
])
  assert.deepEqual(names(view(groupBy(group('finish', { period })))), expected)
const byFloat = view(groupBy(group('tf', { sign: true })))
assert.deepEqual(names(byFloat), ['Negative float', 'Zero float', 'Positive float', 'No value'])
assert.deepEqual(
  byFloat.groups.map((g) => g.size),
  [3, 1, 1, 2],
)
assert.deepEqual(names(view(groupBy(group('tf', { order: 'desc' })))), ['+2', '0', '−1.5', '−14', 'No value'])
assert.deepEqual(names(view(groupBy(group('floatPath')))), ['2', '10', 'No value'])
assert.deepEqual(names(view(groupBy(group('type')))), ['Activity', 'Milestone'])
assert.deepEqual(names(view(groupBy(group('longest')))), ['No', 'Yes', 'Unassigned'])
const mix = view({ ...groupBy(group('floatPath'), group('finish', { period: 'Week' })), sorts: [sort('tf')] })
assert.deepEqual(
  mix.groups.filter((g) => g.depth === 0).map((g) => g.size),
  [3, 2, 2],
)
assert.deepEqual(ids(mix), ['a', 'e', 'b', 'c', 'r', 'd', 'z'])

// Saved data sanitization, missing fields and partial fallback.
assert.deepEqual(m.readOrder(null), m.basic())
const restored = m.readOrder({
  mode: 'groups',
  groups: [null, {}, group('wbs', { level: -1, period: 'bad' }), group('wbs')],
  sorts: [null, sort('tf', 'bad'), sort('tf', 'desc')],
})
assert.equal(restored.groups.length, 1)
assert.equal(restored.groups[0].level, 0)
assert.equal(restored.groups[0].period, 'Day')
assert.deepEqual(restored.sorts, [sort('tf')])
assert.equal(
  m.readOrder({ mode: 'groups', groups: Array.from({ length: 30 }, (_, i) => group('k' + i)) }).groups.length,
  20,
)
const stale = { ...groupBy(group('code:removed')), sorts: [sort('code:removed')] }
assert.deepEqual(m.unavailable(stale, fields), ['code:removed'])
assert.deepEqual(view(stale).groups, source.groups)
assert.match(view(stale).notice, /unavailable/i)
assert.deepEqual(names(view(groupBy(group('code:removed'), group('tf', { sign: true })))), names(byFloat))
const tooDeep = view(groupBy(group('wbs', { level: 90 })))
assert.deepEqual(names(tooDeep), names(tree))
assert.match(tooDeep.notice, /level|depth/i)

// Excel and CSV share the exact selected column order and row sequence.
const cols = [columns.byKey.get('name'), columns.byKey.get('code')]
const report = m.groupedExport(tree, cells, cols, allLevels)
assert.deepEqual(
  report.columns.map((c) => c.key),
  ['name', 'code', '$group'],
)
assert.deepEqual(
  report.rows.map((r) => r.id),
  ids(tree),
)
assert(
  report.rows[2].$group.includes('Root') &&
    report.rows[2].$group.includes('Z work') &&
    report.rows[2].$group.includes('Bay 10'),
)
assert(!report.rows[4].$group.includes('Z work'))
assert(report.rows[4].$group.includes('A work'))
assert(!report.rows[6].$group.includes('Root'))
const plain = m.groupedExport(tree, cells, cols, { ...allLevels, exportPath: false })
assert.deepEqual(plain.columns, cols)
assert(plain.rows.every((row) => !('$group' in row)))
assert.equal(m.groupedExport(source, cells, cols, m.basic()).rows.length, 8)
assert.equal(snapshot(), before)
assert.deepEqual(view(allLevels), tree)
// Native code order without imported sequence numbers follows first
// appearance, including when assignments are interleaved in the source.
assert.deepEqual(ids(view(flat(sort('code:trade', 'native')))), ['a', 'e', 'b', 'r', 'c', 'z', 'd'])
console.log(
  'PASS Sort and Group, WBS levels, codes, date intervals, float, stable multi-sort, trace integrity, stale layouts and exports',
)

// A moving week follows the viewer's calendar. A picked week stays put.
const sunday = '2027-01-03'
const monday = '2027-01-04'
const thisWeek = { kind: 'thisWeek' }
const fixedWeek = { kind: 'week', from: sunday }
const firstWeek = { from: '2026-12-28', to: sunday }
const range = (from, to) => ({ kind: 'range', from, to })
const on = (from) => ({ kind: 'date', from })
assert.deepEqual(m.finishBounds(thisWeek, sunday), firstWeek)
assert.deepEqual(m.finishBounds(fixedWeek, monday), firstWeek)
assert.deepEqual(m.finishBounds(thisWeek, monday), { from: monday, to: '2027-01-10' })
assert.deepEqual(m.finishBounds({ kind: 'week', from: '2027-03-14' }, monday), {
  from: '2027-03-08',
  to: '2027-03-14',
})
assert.deepEqual(m.finishBounds(on('2028-02-29'), monday), { from: '2028-02-29', to: '2028-02-29' })
for (const invalid of [on(''), on('2027-02-29'), range(monday, sunday), range(sunday, '')]) {
  assert.equal(m.finishBounds(invalid, sunday), null)
}
const dated = (settings, localDate = sunday, input = source) => m.arrange(input, cells, fields, settings, localDate)
const rolling = m.readOrder({ ...flat(sort('finish')), finishDates: [thisWeek] })
assert.deepEqual(ids(dated(rolling)), ['d', 'a'])
assert.deepEqual(ids(dated(rolling, monday)), ['c', 'b', 'e'])
assert.deepEqual(ids(dated({ ...rolling, finishDates: [fixedWeek] }, monday)), ['d', 'a'])
// Include both endpoints, finish-only milestones and no start-only or undated rows.
assert.deepEqual(ids(dated({ ...rolling, finishDates: [range(sunday, monday)] })), ['a', 'c'])
const union = { ...rolling, finishDates: [thisWeek, range(sunday, monday), on('2027-01-07')] }
assert.deepEqual(ids(dated(union)), ['d', 'a', 'c', 'e'])
assert.equal(dated(union).count, 4)

// The WBS scope is independent of the visible headings. Apply it to the
// existing column-filtered result, keeping the saved sort and group order.
const narrowed = columns.visibleOutput(source, cells, { rules: [{ key: 'tf', op: '<', value: '0', end: '' }] })
const weekly = group('finish', { period: 'Week' })
const scoped = m.readOrder(
  JSON.parse(
    JSON.stringify({
      ...groupBy(weekly, group('wbs', { level: 2 }), group('code:trade')),
      branch: ['r', 'a'],
      sorts: [sort('tf'), sort('finish')],
      finishDates: [thisWeek, on('2027-01-06'), on('2027-01-07')],
    }),
  ),
)
const result = dated(scoped, sunday, narrowed)
assert.deepEqual(ids(result), ['a', 'e'])
assert.equal(result.count, 2)
assert.deepEqual(
  result.groups.filter((g) => g.depth === 0).map((g) => g.size),
  [1, 1],
)
assert(names(result).includes('A work') && names(result).includes('Welding'))
const noHeadings = { ...scoped, groups: scoped.groups.filter((g) => g.key !== 'wbs') }
const noTree = dated(noHeadings, sunday, narrowed)
assert.deepEqual(ids(noTree), ids(result))
assert(!names(noTree).includes('A work') && names(noTree).includes('Welding'))
const exported = m.groupedExport(noTree, cells, cols, noHeadings)
assert.deepEqual(
  exported.rows.map((r) => r.id),
  ids(result),
)
assert(exported.rows.every((v) => v.$group.includes('Finish') && !v.$group.includes('WBS')))

// The same child ID appears in two different branches. Match all ancestors.
assert.deepEqual(ids(view({ ...flat(), branch: ['r', 'z'] })), ['c', 'd'])
assert.deepEqual(ids(view({ ...flat(), branch: ['r', 'a', 'b1'] })), ['a', 'e'])
assert.equal(view({ ...flat(), branch: ['r', 'removed'] }).count, 0)
const trace = dated({ ...m.basic(), finishDates: [on(monday)] })
assert.deepEqual(ids(trace), ['c', 'c'])
assert.equal(trace.count, 1)
assert(trace.groups.every((g) => !g.linked))
assert.deepEqual(ids(dated({ ...m.basic(), finishDates: [on('2027-01-01')] })), [])
assert.equal(snapshot(), before)
console.log('PASS Combined finish dates, WBS scope, saved preferences, filtered paths and exports')
