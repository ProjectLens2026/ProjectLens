const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

async function run() {
  const code = fs.readFileSync(path.join(__dirname, '../src/lib/filtersData.js'))
  const { filtersData } = await import('data:text/javascript;base64,' + code.toString('base64'))
  const tracker = {
    dd: '2027-03-14 08:00',
    rows: [
      {
        code: 'A',
        t: {
          task_id: 1,
          task_code: 'A',
          task_name: 'Release',
          task_type: 'TT_Mile',
          status_code: 'TK_Complete',
          act_start_date: '2027-03-13 08:00',
        },
        phase: 'North',
        event: '2027-03-13',
        succs: [
          { id: '2', type: 'FS', lag: 8 },
          { id: '2', type: 'SS', lag: 0 },
        ],
      },
      {
        code: 'A',
        t: {
          task_id: 2,
          task_code: 'A',
          task_name: 'Pour',
          task_type: 'TT_Task',
          status_code: 'TK_Active',
          act_start_date: '2027-03-13T23:30:00-08:00',
          reend_date: '2027-03-17 14:00',
          clndr_id: '5',
          total_float_hr_cnt: '-15',
          wbs_path: ['Viaduct', 'North', 'Structural'],
        },
        phase: 'North',
        preds: [
          { id: 1, type: 'PR_FS', lag: '8' },
          { id: 1, type: 'SS', lag: 0 },
        ],
        succs: [{ task: { task_id: 3 }, type: 'FS', lag: '-2' }],
      },
      {
        code: 'F',
        t: {
          task_id: 3,
          task_name: 'Acceptance',
          task_type: 'TT_FinMile',
          status_code: 'TK_NotStart',
          early_end_date: '2027-03-16',
          total_float_hr_cnt: '0',
          wbs_name: 'External checks',
        },
        finish: '2027-03-17',
        start: '2027-03-17',
        phase: 'South',
        preds: [{ id: '2', type: 'FS', lag: -2 }],
      },
    ],
  }
  const project = { projectId: 'P-123', name: 'Civic works' }
  const version = { versionLabel: 'Revision 03', dataDate: '2027-03-13' }
  const analysis = {
    traceTasks: {
      1: { task_id: '1', longest_path_flag: 'N', float_path: '0', float_path_order: 0 },
      2: { task_id: '2', driving_path_flag: 'Y', float_path: '3', float_path_order: 1 },
      3: { task_id: '3', critical: true },
    },
    calendars: [{ clndr_id: 5, day_hr_cnt: '10' }],
    traceRelationships: [
      { pred_task_id: '1', task_id: '2', pred_type: 'PR_FS', lag_hr_cnt: '8', driving_flag: 'Y' },
      { pred_task_id: '1', task_id: '2', pred_type: 'PR_SS', lag_hr_cnt: 0, driving_flag: 'N' },
    ],
  }
  const original = { tracker, analysis, project, version }
  const before = JSON.stringify(original)
  const { rows, edges, warnings, dataDate, projectTitle, versionLabel } = filtersData(original)
  assert.equal(before, JSON.stringify(original), 'read only')
  assert.equal(dataDate, '2027-03-14')
  assert.equal(projectTitle, 'P-123')
  assert.equal(versionLabel, 'Revision 03')
  assert.equal(rows.length, 3)
  assert.deepEqual(rows[0], {
    id: '1',
    code: 'A',
    name: 'Release',
    group: 'North',
    wbs: '',
    start: '2027-03-13',
    finish: '',
    status: 'Completed',
    tf: null,
    milestone: true,
    longest: false,
    floatPath: null,
    floatOrder: null,
  })
  assert.deepEqual(rows[1], {
    id: '2',
    code: 'A',
    name: 'Pour',
    group: 'North',
    wbs: 'Viaduct / North / Structural',
    start: '2027-03-13',
    finish: '2027-03-17',
    status: 'In progress',
    tf: -1.5,
    milestone: false,
    longest: true,
    floatPath: 3,
    floatOrder: 1,
  })
  assert.deepEqual(rows[2], {
    id: '3',
    code: 'F',
    name: 'Acceptance',
    group: 'South',
    wbs: 'External checks',
    start: '',
    finish: '2027-03-17',
    status: 'Not started',
    tf: 0,
    milestone: true,
    longest: null,
    floatPath: null,
    floatOrder: null,
  })
  assert.deepEqual(edges, [
    { from: '1', to: '2', type: 'FS', lag: 8, driving: true },
    { from: '1', to: '2', type: 'SS', lag: 0, driving: false },
    { from: '2', to: '3', type: 'FS', lag: -2, driving: null },
  ])
  assert.deepEqual(warnings, [])

  const sparse = filtersData({
    analysis: {
      dataDate: '2027-02-29',
      traceTasks: [
        {
          task_id: 'a',
          task_code: 'A',
          task_type: 'TT_Task',
          early_start_date: '2027-05-05',
          early_end_date: '2027-05-06',
          total_float_hr_cnt: 8,
        },
        { task_id: 'b', task_code: 'B', task_type: 'TT_Task', early_end_date: '2027-02-29', total_float_hr_cnt: '' },
        {
          task_id: 'c',
          task_code: 'C',
          task_type: 'TT_Task',
          total_float_hr_cnt: 'N/A',
          float_path: 'NaN',
          float_path_order: -1,
        },
      ],
      traceRelationships: [
        { pred_task_id: 'a', task_id: 'b', pred_type: 'PR_FF' },
        { pred_task_id: 'x', task_id: 'b' },
        { pred_task_id: 'b', task_id: 'b' },
      ],
    },
  })
  assert.deepEqual(
    sparse.rows.map((r) => r.tf),
    [null, null, null],
  )
  assert.equal(sparse.rows[2].floatOrder, null)
  assert.equal(sparse.rows[2].status, 'Unknown')
  assert.match(sparse.warnings.join(' '), /unknown status/)
  assert.equal(sparse.rows[2].group, '')
  assert.equal(sparse.dataDate, '')
  assert.equal(sparse.rows[1].finish, '')
  assert.deepEqual(sparse.edges, [{ from: 'a', to: 'b', type: 'FF', lag: null, driving: null }])
  assert.match(sparse.warnings.join(' '), /hours per day/)
  assert.match(sparse.warnings.join(' '), /missing or reversed dates/)
  assert.match(sparse.warnings.join(' '), /external/)

  const ambiguous = filtersData({
    tracker: {
      rows: [
        { t: { task_id: '7', task_code: 'A' }, tf: -22 },
        { t: { task_id: 7, task_code: 'B' }, floatDays: 0 },
        { t: { task_id: '8', task_code: '__proto__' }, float: 2, preds: [{ id: 7, lag: 0, type: 'FS' }] },
        { t: { task_code: 'Lost' } },
        { t: { task_id: '@row-0' } },
      ],
    },
  })
  assert.equal(ambiguous.rows.length, 5)
  assert.equal(new Set(ambiguous.rows.map((r) => r.id)).size, 5)
  assert.deepEqual(
    ambiguous.rows.map((r) => r.tf),
    [-22, 0, 2, null, null],
  )
  assert.equal(ambiguous.edges.length, 0)
  assert.match(ambiguous.warnings.join(' '), /duplicate internal IDs/)
  const conflict = filtersData({
    tracker: {
      rows: [
        { t: { task_id: '1' }, succs: [{ id: '2', type: 'FS', lag: 0, driving: true }] },
        { t: { task_id: '2' }, preds: [{ id: '1', type: 'FS', lag: 0, driving: false }] },
      ],
    },
  })
  assert.equal(conflict.edges.length, 1)
  assert.equal(conflict.edges[0].driving, null)
  assert.match(conflict.warnings.join(' '), /Conflicting/)
  const incomplete = filtersData({
    tracker: {
      rows: [
        { t: { task_id: '1' }, succs: [{ id: '2', type: 'FS', lag: 0 }] },
        { t: { task_id: '2' }, preds: [{ id: '1', type: 'FS', lag: 0 }] },
      ],
    },
    analysis: { traceRelationships: [{ pred_task_id: 1, task_id: 2, pred_type: 'PR_FS', driving_flag: 'Y' }] },
  })
  assert.deepEqual(incomplete.edges, [{ from: '1', to: '2', type: 'FS', lag: 0, driving: true }])
  const big = Array.from({ length: 12000 }, (_, i) => ({
    t: { task_id: i, status_code: 'TK_NotStart' },
    start: '2028-02-29',
    finish: '2028-03-01',
    preds: i ? [{ id: i - 1, type: 'SS', lag: 0 }] : [],
    succs: i === 11999 ? [] : [{ id: i + 1, type: 'SS', lag: 0 }],
  }))
  const all = filtersData({ tracker: { rows: big } })
  assert.equal(all.rows.length, 12000)
  assert.equal(all.edges.length, 11999)
  assert.equal(all.rows[0].start, '2028-02-29')
  assert.equal(all.rows[0].id, '0')
  assert.deepEqual(all.warnings, [])
  assert.deepEqual(filtersData({}).rows, [])
  console.log(
    'PASS Filters data: dates, milestones, signed float, task IDs, parallel links, incomplete evidence and 12,000 activities',
  )
}
run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
