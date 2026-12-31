const assert = require('node:assert/strict')
const { trackerNetwork } = require('./report-test-tools.cjs').loader()('src/lib/trackerLogic.ts')

const days = [1, 2, 3, 4, 5, 6, 7].map(i =>
  '(0||' + i + '()(' + (i === 1 || i === 7 ? '' :
    '(0||0(s|08:00|f|12:00)())(0||1(f|17:00|s|13:00)())') + '))'
).join('')
const calendars = {
  main: { clndr_data: '(0||DaysOfWeek()(' + days + '))(0||Exceptions()((0||0(d|46381)())))' },
  child: { base_clndr_id: 'main', clndr_data: '(0||Exceptions()((0||0(d|46384)((0||0(s|09:00|f|11:00)())))))' }
}
const task = (id, attributes = {}) => ({
  task_id: id, task_code: 'Activity-' + id, clndr_id: 'main', status_code: 'TK_NotStart',
  early_start_date: '2026-12-24 08:00', early_end_date: '2026-12-24 17:00', ...attributes
})
const link = (attributes = {}) => ({
  pred_task_id: 'a', task_id: 'b', pred_type: 'PR_FS', lag_hr_cnt: '0', ...attributes
})
const analysis = (a, b, links, other = {}) => ({
  calendars, traceTasks: { a: task('a', a), b: task('b', { early_start_date: '2026-12-28 08:00', ...b }) },
  traceRelationships: links, ...other
})
function test(expected, hours, a = {}, b = {}, r = {}, other = {}) {
  const data = analysis(a, b, [link(r)], other)
  const graph = trackerNetwork(data)
  const out = graph.get('a').successors[0], incoming = graph.get('b').predecessors[0]
  assert.equal(out.id, 'b')
  assert.equal(incoming.id, 'a')
  for (const entry of [out, incoming]) {
    assert.equal(entry.task.task_id, entry.id)
    assert.equal(entry.status, expected)
    assert.equal(entry.gap, hours)
  }
}

// Thursday finish to Monday start, skipping the Christmas holiday and weekend.
test('Potential', 0)
test('Gap', 4.5, {}, { early_start_date: '2026-12-28 13:30' })
test('Gap', 2, { clndr_id: 'child' }, { clndr_id: 'child', early_start_date: '2026-12-29 08:00' })
test('Gap', 40, {}, { early_start_date: '2027-01-04 08:00' })
test('Overlap', -4, {}, { early_start_date: '2026-12-24 13:00' })
test('Potential', 0, {}, { early_start_date: '2026-12-24 08:00' }, { pred_type: 'PR_SS' })
test('Potential', 0, {}, {}, { pred_type: 'FF' })
test('Gap', 8, {}, {}, { pred_type: 'PR_SF' })
test('Review', 0, {}, { early_start_date: '2026-12-29 08:00' }, { lag_hr_cnt: '8' })
test('Review', 1.5, {}, {}, { lag_hr_cnt: '-1.5' })
test('Review', null, {}, {}, { lag_hr_cnt: undefined })
test('Review', null, {}, {}, { pred_type: 'other' })
test('Review', null, {}, { clndr_id: 'child' })
test('Review', null, {}, {}, {}, { calendars: undefined })
test('Review', null, {}, { early_start_date: '2026-12-28' })
test('Review', null, {}, { early_start_date: '2026-02-30 08:00' })
test('Review', null, { early_end_date: '', target_end_date: '2026-12-24 17:00' }, {}, { aref: '2026-12-24 17:00' })

// A predecessor that already finished contributes a gap up to the data date.
test('Gap', 8, { status_code: 'TK_Complete', act_end_date: '2026-12-23 17:00' })
test('Actual', null, {}, { status_code: 'TK_Complete' })
const active = { status_code: 'TK_Active', act_start_date: '2026-12-07 08:00' }
test('Actual', null, { status_code: 'TK_Complete', act_end_date: '2026-11-23 17:00' }, active)
test('Review', null, {}, active)
test('Potential', 0, {}, active, {}, {
  inProgressActivities: [task('b', { ...active, restart_date: '2026-12-28 08:00' })]
})
test('Review', null, {}, { ...active, restart_date: '2026-12-28 08:00' }, {},
  { scheduleOptions: { sched_progress_override: 'Y' } })
test('Driving', null, {}, { early_start_date: '' }, { driving_flag: 'Y' })
test('Non-driving', 0, {}, {}, { is_driving: false })
test('Gap', 8, { driving_path_flag: 'Y' }, { early_start_date: '2026-12-29 08:00' },
  { aref: '2026-12-29 08:00', arls: '2026-12-29 08:00' })

// Duplicate pairs collapse only when type and lag agree. Preserve unresolved endpoints.
const data = analysis({}, {}, [
  link(), link({ lag_hr_cnt: '0.0' }), link({ pred_type: 'PR_SS' }),
  link({ lag_hr_cnt: '8' }), link({ pred_task_id: 'external' })
])
data.traceTasks.isolated = task('isolated')
const network = trackerNetwork(data)
assert.equal(network.size, 3)
assert.equal(network.get('isolated').successors.length, 0)
assert.equal(network.get('a').successors.length, 3)
assert.equal(network.get('b').predecessors.length, 4)
assert.equal(network.get('a').successors[1].type, 'SS')
assert.equal(network.get('a').successors[2].lag, 8)
const external = network.get('b').predecessors[3]
assert.equal(external.id, 'external')
assert.equal(external.task, undefined)
assert.equal(external.status, 'Review')
assert.equal(trackerNetwork({}).size, 0)
console.log('PASS tracker links, working calendars, remaining work, flags, missing data, parallel and duplicate edges')
