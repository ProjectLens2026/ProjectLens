// Run with node tests/filters-model.cjs in the project checkout. Only the two
// local filter modules are transpiled. No application, database, or API access.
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
  const local = (id) => {
    if (!Object.prototype.hasOwnProperty.call(deps, id)) throw Error('Unexpected module ' + id)
    return deps[id]
  }
  Function('module', 'exports', 'require', outputText)(mod, mod.exports, local)
  return mod.exports
}
const m = load('filtersModel.ts', { './filterPaths': load('filterPaths.js') })
const task = (id, start, finish, tf, rest = {}) => ({
  id,
  code: 'ID-' + id,
  name: 'Item ' + id,
  group: 'North',
  wbs: 'Exterior / Placement',
  start,
  finish,
  tf,
  status: 'Not started',
  milestone: !start !== !finish,
  longest: null,
  floatPath: null,
  floatOrder: null,
  ...rest,
})
const edge = (from, to) => ({ from, to, type: 'FS', lag: 0, driving: true })
const data = {
  rows: [
    task('A', '2027-03-14', '', 0, { name: 'Field release', longest: true, floatPath: 1, floatOrder: 1 }),
    task('B', '2027-03-12', '2027-04-09', -1.5, { name: 'Steel erection', status: 'In progress', longest: false }),
    task('C', '', '2027-03-27', null, { name: 'Field acceptance', group: 'South', wbs: 'Inspections' }),
    task('D', '2027-03-27', '2027-03-28', -5, { name: 'Set pump [01]', longest: true, floatPath: 1, floatOrder: 2 }),
    task('E', '2027-04-03', '2027-04-03', 2, { longest: true, floatPath: 1, floatOrder: 3 }),
    task('F', '', '2027-04-04', 0, { name: 'Complete', longest: true, floatPath: 1, floatOrder: 4 }),
    task('G', '2027-03-14', '2027-03-14', -6, { status: 'Completed' }),
    task('H', '', '', null, { group: '', wbs: '' }),
    task('I', '2027-03-01', '2027-03-13', -2, { code: 'ID-A', floatPath: 3, floatOrder: 1 }),
    task('J', '2027-03-28', '2027-03-30', 1),
  ],
  edges: [edge('A', 'D'), edge('I', 'D'), edge('D', 'E'), edge('E', 'F')],
  dataDate: '2027-03-14',
  projectTitle: 'Small project',
  versionLabel: 'Revision 3',
  warnings: [],
}
const original = JSON.stringify(data),
  defaults = m.defaults(data)
const noData = { ...data, rows: [], edges: [], dataDate: '' }
const evaluate = (mode, settings = {}, source = data, today = '2027-04-04') =>
  m.evaluate(source, { ...m.defaults(source), mode, ...settings }, today)
const rows = (o) => o.groups.flatMap((g) => g.rows)
const ids = (o) =>
  rows(o)
    .map((r) => r.id)
    .sort()
    .join('')
const rule = (key, op, value = '', end = '') => ({ key, op, value, end })
const scoped = { scope: 'Activity or milestone', target: 'D' }
assert.equal(defaults.scope, 'Entire project')
assert.equal(defaults.mode, 1)
assert.equal(defaults.cap, 5)
assert.equal(defaults.origin, 'Data date')
assert.equal(m.defaults(noData).origin, 'Today')
assert.equal(m.modes.length, 7)
assert.deepEqual(m.period([]), { start: '', finish: '' })
assert.deepEqual(m.period([data.rows[0], data.rows[2]]), { start: '2027-03-14', finish: '2027-03-27' })
assert.equal(m.pretty('2024-02-29', true), '29 Feb 2024')
assert.equal(m.iso(m.day('2024-02-28') + 1), '2024-02-29')
assert.equal(m.iso(m.day('2027-12-31') + 1), '2028-01-01')
assert.equal(m.iso(m.day('')), '')
assert.equal(m.clamp(505, 1, 100), 100)
assert.equal(m.clamp(NaN, 1, 100), 1)
for (let i = 0; i < 7; i++) {
  const out = evaluate(i, {}, noData)
  assert.equal(out.count, 0)
  assert.deepEqual(out.groups, [])
  assert.equal(m.csv(noData, out).split('\r\n').length, 1)
}
for (let i = 0; i < 4; i++) {
  const absent = evaluate(i, { ...scoped, target: 'Removed' })
  assert.equal(absent.count, 0)
  assert.match(absent.title, /choose/i)
  for (const dir of ['Forward', 'Backward', 'Both']) {
    const out = evaluate(i, { ...scoped, dir })
    assert.equal(out.trace, true)
    assert(out.groups.length > 0)
    for (const g of out.groups) {
      assert(g.linked)
      assert(g.rows.some((r) => r.id === 'D'))
      if (dir === 'Forward') assert.equal(g.rows[0].id, 'D')
      if (dir === 'Backward') assert.equal(g.rows[g.rows.length - 1].id, 'D')
    }
    if (dir === 'Both') assert(out.groups.length > 1)
  }
}
// Completed work and unknown float never count as open critical tasks.
assert.equal(ids(evaluate(0)), 'ABDFI')
assert.equal(ids(evaluate(0, { threshold: -1.5 })), 'BDI')
assert.equal(ids(evaluate(0, { threshold: 1 })), 'ABDFIJ')
assert.equal(ids(evaluate(0, { query: 'ID-A' })), 'AI')
assert.equal(ids(evaluate(0, { query: 'south' })), '')
assert.equal(ids(evaluate(0, { group: 'South' })), '')
const longest = evaluate(1)
assert.equal(ids(longest), 'ADEF')
assert.match(longest.method, /P6/)
assert.equal(longest.start, '2027-03-14')
assert.equal(longest.finish, '2027-04-04')
const multi = evaluate(2)
assert.equal(multi.groups.length, 2)
assert.equal(multi.count, 5, 'Do not double-count shared activities')
assert.equal(rows(multi).length, 8)
assert.equal(evaluate(2, { cap: 1 }).groups.length, 1)
assert.deepEqual(
  evaluate(3).groups.map((g) => g.label),
  ['Float path 1', 'Float path 3'],
)
assert.deepEqual(
  evaluate(3).groups[0].rows.map((r) => r.id),
  ['A', 'D', 'E', 'F'],
)
assert.equal(ids(evaluate(2, { query: 'item i' })), 'DEFI', 'Keep matching chains intact')
assert.equal(ids(evaluate(2, { query: 'no match' })), '')
// The data date crosses the US daylight-saving transition. Count calendar
// days, including both endpoints and activities spanning the entire window.
const two = evaluate(4),
  three = evaluate(5)
assert.equal(two.start, '2027-03-14')
assert.equal(two.finish, '2027-03-27')
assert.equal(three.finish, '2027-04-03')
assert.equal(ids(two), 'ABCD')
assert.equal(ids(three), 'ABCDEJ')
assert.equal(ids(evaluate(4, { windowMode: 'Starts in window' })), 'AD')
assert.equal(ids(evaluate(4, { windowMode: 'Finishes in window' })), 'C')
assert.equal(ids(evaluate(5, { windowMode: 'Finishes in window' })), 'CDEJ')
assert.equal(ids(evaluate(4, { critical: true })), 'ABD')
assert.equal(ids(evaluate(4, { wbs: 'Inspections' })), 'C')
assert.equal(ids(evaluate(4, { group: 'South' })), 'C')
assert.equal(ids(evaluate(4, { origin: 'Today' })), 'BF')
assert.equal(ids(evaluate(4, { origin: 'Custom date', anchor: '2027-03-28' })), 'BDEFJ')
assert.equal(evaluate(4, { origin: 'Custom date', anchor: '' }).count, 0)
assert.equal(evaluate(5, { origin: 'Custom date', anchor: '2027-12-20' }).finish, '2028-01-09')
assert.equal(evaluate(4, { origin: 'Custom date', anchor: '2028-02-20' }).finish, '2028-03-04')
// Nested source WBS, literal punctuation, case folding, date and numeric
// boundaries, tri-state booleans, duplicate visible IDs and absent metadata.
const match = (...rules) => ids(evaluate(6, { rules }))
assert.equal(match(rule('name', 'Contains', ' [01] ')), 'D')
assert.equal(match(rule('code', 'Equals', 'id-a')), 'AI')
assert.equal(match(rule('name', 'Starts with', 'FIELD')), 'AC')
assert.equal(match(rule('name', 'Ends with', 'release')), 'A')
assert.equal(match(rule('name', 'Does not contain', 'item')), 'ABCDF')
assert.equal(match(rule('group', 'Does not equal', 'NORTH')), 'C')
assert.equal(match(rule('wbs', 'Is blank')), 'H')
assert.equal(match(rule('status', 'Equals', 'in progress')), 'B')
assert.equal(match(rule('type', 'Equals', 'milestone')), 'ACF')
assert.equal(match(rule('longest', 'Equals', 'no')), 'B')
assert.equal(match(rule('longest', 'Is blank')), 'CGHIJ')
assert.equal(match(rule('tf', 'Is blank')), 'CH')
assert.equal(match(rule('tf', '=', '0')), 'AF')
assert.equal(match(rule('tf', 'Between', '-2', '0')), 'ABFI')
assert.equal(match(rule('tf', '>', '1')), 'E')
assert.equal(match(rule('tf', '<', '-5')), 'G')
assert.equal(match(rule('tf', '≥', '1')), 'EJ')
assert.equal(match(rule('tf', '≤', '-1.5')), 'BDGI')
assert.equal(match(rule('floatPath', 'Equals', '1')), 'ADEF')
assert.equal(match(rule('floatOrder', '≥', '3')), 'EF')
assert.equal(match(rule('start', 'On or after', '2027-03-27')), 'DEJ')
assert.equal(match(rule('finish', 'On or before', '2027-03-27')), 'CGI')
assert.equal(match(rule('finish', 'Between', '2027-03-27', '2027-03-28')), 'CD')
const terms = [rule('name', 'Contains', 'field'), rule('tf', '≤', '0')]
assert.equal(match(...terms), 'A')
assert.equal(ids(evaluate(6, { rules: terms, join: 'Any' })), 'ABCDFGI')
const partial = evaluate(6, {
  rules: [rule('code', 'Starts with', ''), rule('tf', 'Between', '1'), terms[0]],
  join: 'Any',
})
assert.equal(ids(partial), 'AC')
assert.match(partial.notice, /incomplete/i)
const reversed = evaluate(6, { rules: [rule('tf', 'Between', '2', '-10')] })
assert.equal(reversed.count, 0)
assert.match(reversed.notice, /range/i)
assert.equal(evaluate(6, { rules: [] }).count, data.rows.length)
assert.deepEqual(m.values(data.rows, 'longest'), ['No', 'Yes'])
for (const k of Object.keys(m.fields)) {
  assert(m.ops(k).includes(m.makeRule(k).op))
  assert(m.ops(k).includes('Is blank'))
}
// CSV exports each path membership and explicitly protects formula-like
// strings from the project and activity fields. Keep numeric float numeric.
const csv = m.csv(data, multi)
assert.equal(csv.charCodeAt(0), 0xfeff)
assert.equal(csv.split('\r\n').length, 9)
assert(csv.includes('"Path 1'))
assert(csv.includes('"Path 2'))
const special = {
  ...data,
  projectTitle: '=1+1',
  versionLabel: '  @External',
  rows: [
    task('test', '2027-01-01', '2027-01-01', -4.25, {
      code: '+123',
      name: 'Pour, "A"\nNorth',
      wbs: '-quoted',
      group: '\t=2',
    }),
  ],
}
const file = m.csv(special, evaluate(6, { rules: [] }, special))
for (const text of ['=1+1', '  @External', '+123', '-quoted', '\t=2']) assert(file.includes('"' + "'" + text + '"'))
assert(file.includes('"Pour, ""A""\nNorth"'))
assert(file.includes('"-4.25"'))
assert.equal(JSON.stringify(data), original)
console.log(
  'PASS all seven filters, scopes, path membership, calendar intervals, custom operators, empty states and CSV safety',
)
