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
const { planReport } = load('filterPlanned.ts')
const d = (n) => '2027-03-' + String(n).padStart(2, '0')
const range = { from: d(12), to: d(18), ref: 'baseline', event: 'Both', show: 'All' }
const rows = new Map([
  ['A', { blStart: d(12), actualStart: d(10), blFinish: d(15), actualFinish: d(15), status: 'Completed' }],
  ['B', { blStart: d(15), prevStart: d(12), blFinish: d(18), status: 'Not started' }],
  ['C', { blStart: d(16), actualStart: d(13), blFinish: d(22), actualFinish: d(15), status: 'Completed' }],
  ['D', { blStart: d(11), actualStart: d(12), prevStart: d(13), prevFinish: d(24), status: 'In progress' }],
  ['E', { blFinish: d(12), status: 'Completed' }],
  ['F', { blStart: d(12), status: 'In progress' }],
  ['G', { blFinish: d(15), status: 'In progress' }],
  ['H', { blStart: d(11), blFinish: d(30), status: 'In progress' }],
  ['I', { prevFinish: d(18), actualFinish: d(15), status: 'Completed' }],
])
const run = (r = {}, dd = d(15), items = rows) => planReport(items, { ...range, ...r }, dd)
const full = run()
assert.equal(full.cutoff, d(15))
assert.equal(full.rows.size, 8)
assert.equal(full.rows.get('A').startOutcome, 'Achieved')
assert.equal(full.rows.get('A').finishOutcome, 'Achieved')
assert.equal(full.rows.get('B').finishOutcome, 'Upcoming')
assert.equal(full.rows.get('C').finishOutcome, 'Off plan')
assert.equal(full.rows.get('D').finishOutcome, null)
assert.equal(full.rows.get('E').finishOutcome, 'Verify')
assert.equal(full.rows.get('F').startOutcome, 'Verify')
assert.equal(full.rows.get('G').finishOutcome, 'Missed')
assert.equal(full.rows.get('I').finishOutcome, 'Verify')
assert.deepEqual(full.starts, { planned: 4, achieved: 2, missed: 1, upcoming: 0, verify: 1, actual: 2, offPlan: 1 })
assert.deepEqual(full.finishes, { planned: 4, achieved: 1, missed: 1, upcoming: 1, verify: 2, actual: 3, offPlan: 1 })
assert.match(full.warning, /missing/)
assert.equal(rows.get('A').startOutcome, undefined)
const missed = run({ event: 'Finishes', show: 'Missed' })
assert.deepEqual([...missed.rows.keys()], ['G'])
assert.deepEqual(missed.starts, full.starts)
assert.deepEqual(missed.finishes, full.finishes)
assert.deepEqual([...run({ show: 'Achieved', event: 'Starts' }).rows.keys()], ['A', 'C'])
assert.deepEqual([...run({ show: 'Off plan' }).rows.keys()], ['C', 'D'])
assert.deepEqual([...run({ show: 'Verify' }).rows.keys()], ['E', 'F', 'I'])
assert.deepEqual([...run({ show: 'Upcoming' }).rows.keys()], ['B'])
const other = run({ ref: 'previous' })
assert.equal(other.starts.planned, 2)
assert.equal(other.finishes.planned, 1)
assert.equal(other.rows.get('I').finishOutcome, 'Achieved')
assert.equal(other.rows.get('D').startOutcome, 'Achieved')
const single = (r, dd = d(20), a = {}) => run(a, dd, new Map([['id', r]]))
const late = single({ blFinish: d(18), actualFinish: d(20), status: 'Completed' })
assert.equal(late.cutoff, d(18))
assert.equal(late.finishes.missed, 1)
assert.equal(late.finishes.actual, 0)
assert.equal(late.finishes.verify, 0)
const future = single({ blFinish: d(13), actualFinish: d(16) }, d(15))
assert.equal(future.finishes.verify, 1)
assert.equal(future.finishes.actual, 0)
assert.match(future.warning, /after/)
assert.equal(single({ blStart: d(18), actualStart: d(18) }, d(20), { from: d(18) }).starts.achieved, 1)
assert.equal(single({ blStart: d(18), actualStart: 'bad' }).starts.verify, 1)
assert.equal(single({ blStart: d(13), status: 'Unknown' }).starts.verify, 1)
assert.equal(single({ blStart: d(12) }, d(10)).starts.upcoming, 1)
assert.equal(single({ blFinish: d(18), actualFinish: d(14) }, d(10)).finishes.actual, 0)
assert.equal(single({ blStart: d(13) }, d(20), { from: d(14) }).rows.size, 0)
for (const dd of ['', null, '2027-02-29', '03/12/27']) {
  const unknown = run({}, dd)
  assert.equal(unknown.cutoff, '')
  assert.equal(unknown.starts.planned, 4)
  assert.equal(unknown.starts.achieved + unknown.starts.missed + unknown.starts.actual, 0)
  assert.match(unknown.warning, /data date/)
}
for (const opts of [{ from: '' }, { from: d(19) }, { to: '2027-03-32' }, { from: '2027-02-29' }, { to: '03/18/27' }]) {
  const invalid = run(opts)
  assert.equal(invalid.rows.size, 0)
  assert.equal(invalid.starts.planned, 0)
  assert.ok(invalid.warning)
}
const leap = '2028-02-29'
assert.equal(single({ blStart: leap, actualStart: leap }, leap, { from: leap, to: leap }).starts.achieved, 1)
const noSource = single({ actualFinish: d(16), status: 'Completed' })
assert.match(noSource.warning, /No usable baseline dates/)
assert.equal(noSource.finishes.actual, 1)
assert.equal(noSource.finishes.verify, 1)
assert.equal(noSource.finishes.offPlan, 0)
assert.equal(noSource.rows.get('id').finishOutcome, 'Verify')
const noPrevious = single({ actualStart: d(13), blStart: d(15) }, d(17), { ref: 'previous' })
assert.match(noPrevious.warning, /No usable previous update dates/)
assert.equal(noPrevious.starts.verify, 1)
assert.equal(noPrevious.starts.actual, 1)
assert.equal(noPrevious.starts.offPlan, 0)
const engine = load('filtersData.js')
const { columnValues } = load('filterColumnValues.ts', { './filtersData': engine })
const task = (id, code) => ({ task_code: code, task_id: String(id), act_start_date: d(14) })
const comp = {
  analysis: { traceTasks: [task(1, 'A'), task(2, 'B'), task(3, 'B'), task(4, 'C'), task(5, 'D')] },
  baseline: {
    analysis: {
      traceTasks: [
        task(10, 'A'),
        task(11, 'A'),
        task(12, 'B'),
        { task_id: '13', task_code: 'C', early_start_date: d(9) },
      ],
    },
  },
}
const links = columnValues(comp, engine.filtersData(comp))
assert.match(links.warnings.join(' '), /ambiguous/)
const checked = run({}, d(15), links.rows)
assert.equal(checked.starts.actual, 5)
assert.equal(checked.starts.verify, 4)
assert.equal(checked.starts.offPlan, 1)
assert.match(checked.warning, /no unique reference date/)
for (const id of ['1', '2', '3', '5']) assert.equal(checked.rows.get(id).startOutcome, 'Verify')
assert.equal(checked.rows.get('4').startOutcome, 'Off plan')
const only = {
  analysis: { traceTasks: [{ task_id: '1', task_code: 'A', act_start_date: d(14) }] },
  baseline: {
    analysis: {
      traceTasks: [
        { task_id: '11', task_code: 'A', early_start_date: d(12) },
        { task_id: '21', task_code: 'Removed', act_start_date: d(13), early_end_date: d(18) },
      ],
    },
  },
}
const both = columnValues(only, engine.filtersData(only))
const fullPlan = new Map(both.rows)
both.baselineOnly.forEach(({ row }, id) => fullPlan.set(id, row))
const withRemoved = run({}, d(15), fullPlan)
assert.equal(withRemoved.starts.planned, 2)
assert.equal(withRemoved.starts.achieved, 1)
assert.equal(withRemoved.starts.actual, 1)
assert.equal(withRemoved.starts.verify, 1)
assert.equal(withRemoved.starts.missed, 0)
assert.equal(withRemoved.finishes.upcoming, 1)
assert.match(withRemoved.warning, /Reference only/)
const [removed] = both.baselineOnly.keys()
assert.equal(withRemoved.rows.get(removed).startOutcome, 'Verify')
assert.equal(withRemoved.rows.get(removed).finishOutcome, 'Upcoming')
assert.equal(run({ show: 'Verify' }, d(18), fullPlan).rows.get(removed).finishOutcome, 'Verify')
assert.equal(run({ show: 'Missed' }, d(18), fullPlan).rows.size, 0)
console.log(
  'PASS planned vs. achieved, independent start and finish cohorts, cutoff, off-plan actuals, verification, range validation, detail filters, ambiguous IDs and reference-only activities',
)

for (const [event, col] of [
  ['Starts', 'starts'],
  ['Finishes', 'finishes'],
]) {
  for (const [show, key] of [
    ['Planned', 'planned'],
    ['Actual in period', 'actual'],
    ['Achieved', 'achieved'],
    ['Missed', 'missed'],
    ['Off plan', 'offPlan'],
    ['Verify', 'verify'],
  ]) {
    const detail = planReport(rows, { ...range, event, show }, d(18))
    assert.equal(detail.rows.size, detail[col][key], event + ' ' + show)
  }
}
