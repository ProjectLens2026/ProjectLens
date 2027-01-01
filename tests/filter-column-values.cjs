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
const engine = load('filtersData.js')
const { columnValues, referenceOptions } = load('filterColumnValues.ts', { './filtersData': engine })
const schedule = (id, versionLabel, cal, traceTasks) => ({
  id,
  projectId: 'p',
  versionLabel,
  analysis: {
    traceTasks,
    calendars: [{ clndr_id: '5', clndr_name: 'Day crew', day_hr_cnt: cal }],
  },
})
const base = schedule('bl', 'Issued', 8, [
  {
    task_id: '209',
    task_code: 'A',
    clndr_id: '5',
    early_start_date: '2027-03-13',
    early_end_date: '2027-03-20',
    total_float_hr_cnt: 32,
    target_drtn_hr_cnt: 40,
  },
  {
    task_id: '7',
    task_code: 'B',
    clndr_id: '5',
    task_type: 'TT_FinMile',
    early_end_date: '2027-03-24',
    total_float_hr_cnt: 0,
    target_drtn_hr_cnt: 0,
  },
])
const prev = schedule('pu', 'Update 1', 6, [
  {
    task_id: '88',
    task_code: 'A',
    clndr_id: '5',
    early_start_date: '2027-03-17',
    early_end_date: '2027-03-19',
    total_float_hr_cnt: 0,
    target_drtn_hr_cnt: 42,
  },
])
const source = {
  project: { id: 'p', projectId: 'North' },
  version: { id: 'cu', versionLabel: 'Update 2' },
  analysis: {
    calendars: { 5: { name: 'Night crew', hoursPerDay: 10 } },
    traceTasks: [{ task_id: '7', task_code: 'A', free_float_hr_cnt: -5, late_start_date: '2027-03-16 06:00' }],
    tables: { TASK: [{ task_id: '7', task_code: 'A', late_end_date: '2027-03-23T00:05:00+10:00' }] },
  },
  tracker: {
    rows: [
      {
        t: {
          task_id: '7',
          task_code: 'A',
          task_name: 'Inspection',
          task_type: 'TT_Task',
          status_code: 'TK_Active',
          clndr_id: '5',
          act_start_date: '2027-03-15T23:58:00-08:00',
          reend_date: '2027-03-21',
          early_start_date: '2027-03-14T23:59:00-08:00',
          early_end_date: '2027-03-22 16:30',
          target_drtn_hr_cnt: 60,
          act_drtn_hr_cnt: 35,
          remain_drtn_hr_cnt: 45,
          total_float_hr_cnt: -10,
          complete_pct_type: 'CP_Drtn',
          phys_complete_pct: '61.5',
          cstr_type: 'CS_MSO',
          cstr_date: '2027-03-15',
          cstr_type2: 'CS_MEO',
          cstr_date2: '2027-03-21',
          float_path: '12',
          float_path_order: '5',
        },
        phase: 'Area A',
        wbs: 'Phase / Area A',
        succs: [
          { id: '8', type: 'FS', lag: 8 },
          { id: '8', type: 'SS', lag: -2 },
        ],
      },
      {
        t: {
          task_id: '8',
          task_code: 'B',
          task_name: 'Release',
          task_type: 'TT_FinMile',
          status_code: 'TK_NotStart',
          clndr_id: '5',
          target_drtn_hr_cnt: 0,
          remain_drtn_hr_cnt: 0,
          early_end_date: '2027-03-22',
          complete_pct_type: 'CP_Phys',
          phys_complete_pct: '0',
          total_float_hr_cnt: '0',
        },
      },
    ],
  },
  baseline: base,
  previous: prev,
}
const calculate = (p, refs) => columnValues(p, engine.filtersData(p), refs)
const before = JSON.stringify(source)
const first = calculate(source)
assert.equal(before, JSON.stringify(source))
assert.equal(first.baseline, 'Issued')
assert.equal(first.previous, 'Update 1')
assert.deepEqual(first.warnings, [])
assert.deepEqual(first.rows.get('7'), {
  code: 'A',
  name: 'Inspection',
  wbs: 'Phase / Area A',
  group: 'Area A',
  status: 'In progress',
  calendar: 'Night crew',
  original: 6,
  remaining: 4.5,
  actual: 3.5,
  atCompletion: 8,
  start: '2027-03-15',
  finish: '2027-03-21',
  earlyStart: '2027-03-14',
  earlyFinish: '2027-03-22',
  lateStart: '2027-03-16',
  lateFinish: '2027-03-23',
  actualStart: '2027-03-15',
  actualFinish: null,
  tf: -1,
  freeFloat: -0.5,
  blStart: '2027-03-13',
  blFinish: '2027-03-20',
  blDuration: 5,
  blFloat: 4,
  blStartVar: -2,
  blFinishVar: -1,
  blDurationVar: -1,
  blFloatVar: -5,
  prevStart: '2027-03-17',
  prevFinish: '2027-03-19',
  prevDuration: 7,
  prevFloat: 0,
  prevStartVar: 2,
  prevFinishVar: -2,
  prevDurationVar: 1,
  prevFloatVar: -1,
  activityPct: 25,
  physicalPct: 61.5,
  preds: null,
  succs: 'B FS +8h, B SS -2h',
  constraints: 'CS_MSO · 2027-03-15 / CS_MEO · 2027-03-21',
  floatPath: 12,
  floatOrder: 5,
})
const second = first.rows.get('8')
assert.equal(second.start, null)
assert.equal(second.earlyStart, null)
assert.equal(second.earlyFinish, '2027-03-22')
assert.equal(second.lateStart, null)
assert.equal(second.lateFinish, null)
assert.equal(second.blStartVar, null)
assert.equal(second.blFinishVar, 2)
assert.equal(second.prevFloatVar, null)
assert.equal(second.blDurationVar, 0)
assert.equal(second.blFloatVar, 0)
assert.equal(second.activityPct, 0)
assert.equal(second.atCompletion, 0)
assert.equal(second.preds, 'A FS +8h, A SS -2h')
const sparse = {
  tracker: {
    rows: [
      {
        t: {
          task_id: 1,
          task_code: 'T1',
          clndr_id: 5,
          target_drtn_hr_cnt: 24,
          total_float_hr_cnt: 8,
          act_start_date: '2027-01-01',
          act_end_date: '2027-02-01',
        },
        base: { start: '2026-12-31', finish: '2027-02-02', originalDuration: 5, tf: 0 },
        prev: { t: { task_code: 'T1', early_start_date: '2027-01-04' } },
      },
      {
        t: {
          task_id: 2,
          task_code: 'T2',
          task_type: 'TT_Mile',
          act_start_date: '2027-02-28',
          act_end_date: '2027-03-01',
          free_float_hr_cnt: 0,
        },
        baselineDate: '2027-03-01',
      },
      {
        t: { task_id: 3, task_code: 'T3', target_drtn_hr_cnt: 64, remain_drtn_hr_cnt: 32, clndr_id: 2 },
        hoursPerDay: 8,
        assumedHours: true,
        blStart: '2027-02-29',
      },
      {
        t: { task_id: 4, task_code: 'T4', target_drtn_hr_cnt: 64, remain_drtn_hr_cnt: 32, clndr_id: 2 },
        hoursPerDay: 8,
        activityPct: 0,
        atCompletionDuration: 14,
        prev: { t: { task_code: 'T5' }, start: '2027-01-01' },
      },
      {
        t: { task_id: 5, task_code: 'T5', status_code: 'TK_Complete', act_end_date: '2027-01-01' },
        actualDuration: 1.5,
      },
    ],
  },
}
const ss = calculate(sparse)
const dates = (row) => [row.earlyStart, row.earlyFinish, row.lateStart, row.lateFinish]
const blankDates = [null, null, null, null]
assert.deepEqual(dates(ss.rows.get('1')), blankDates, 'No actual or reference dates substituted')
const raw = { task_id: 't', task_code: 'A', proj_id: '101' }
const dated = { ...raw, early_start_date: '2028-02-29', late_end_date: '2028-03-04' }
const fromTable = (tasks, rows = [{ t: raw }]) =>
  calculate({ analysis: { tables: { TASK: { rows: tasks } } }, tracker: { rows } }).rows
assert.deepEqual(dates(calculate({ analysis: { traceTasks: [dated] } }).rows.get('t')), [
  '2028-02-29',
  null,
  null,
  '2028-03-04',
])
assert.deepEqual(dates(fromTable([dated]).get('t')), ['2028-02-29', null, null, '2028-03-04'])
for (const tasks of [
  [dated, dated],
  [{ ...dated, proj_id: '102' }],
  [{ ...dated, task_code: 'B' }],
  [{ ...dated, task_id: 'x' }],
]) {
  assert.deepEqual(dates(fromTable(tasks).get('t')), blankDates)
}
const duplicates = fromTable([dated], [{ t: raw, earlyStart: '2027-01-02' }, { t: raw }])
assert.deepEqual(dates(duplicates.get('@row-0')), ['2027-01-02', null, null, null])
assert.deepEqual(dates(duplicates.get('@row-1')), blankDates)
const prepared = fromTable(
  [],
  [
    {
      t: { ...raw, lateStartDate: '2028-03-02', lateFinish: '2028-03-10' },
      earlyStart: '2028-02-29',
      earlyFinishDate: '2028-03-05',
    },
  ],
)
assert.deepEqual(dates(prepared.get('t')), ['2028-02-29', '2028-03-05', '2028-03-02', '2028-03-10'])
assert.deepEqual(
  dates(
    fromTable([
      {
        ...raw,
        early_start_date: '2027-02-29',
        early_end_date: '0000-01-01',
        late_start_date: 'bad',
        late_end_date: '2027-14-01',
      },
    ]).get('t'),
  ),
  blankDates,
)
for (const k of ['original', 'tf', 'actual', 'atCompletion', 'blDurationVar', 'blFloatVar', 'activityPct'])
  assert.equal(ss.rows.get('1')[k], null, k + ' missing should be blank')
assert.equal(ss.rows.get('1').blStartVar, -1)
assert.equal(ss.rows.get('1').blFinishVar, 1)
assert.equal(ss.rows.get('1').prevStartVar, 3)
assert.equal(ss.rows.get('2').blStartVar, 1)
assert.equal(ss.rows.get('2').actualFinish, null)
assert.equal(ss.rows.get('2').freeFloat, 0)
assert.equal(ss.rows.get('3').original, null)
assert.equal(ss.rows.get('3').blStart, null)
assert.equal(ss.rows.get('4').original, 8)
assert.equal(ss.rows.get('4').atCompletion, 14)
assert.equal(ss.rows.get('4').activityPct, 0)
assert.equal(ss.rows.get('4').prevStart, null)
assert.equal(ss.rows.get('5').atCompletion, 1.5)
assert.equal(calculate(sparse, { baseline: null }).rows.get('1').blStart, null)
const override = calculate(source, { baseline: prev, previous: null })
assert.equal(override.baseline, 'Update 1')
assert.equal(override.previous, '')
assert.equal(override.rows.get('7').blStartVar, 2)
assert.equal(override.rows.get('7').prevStartVar, null)
const dupRef = calculate(source, { baseline: [...base.analysis.traceTasks, base.analysis.traceTasks[0]] })
assert.equal(dupRef.rows.get('7').blStartVar, null)
assert.equal(dupRef.rows.get('8').blFinishVar, 2)
assert.match(dupRef.warnings[0], /ambiguous/)
const dupCurrent = calculate({
  ...source,
  tracker: { rows: [...source.tracker.rows, { t: { task_code: 'A', task_id: '9' } }] },
})
for (const id of ['7', '9']) assert.equal(dupCurrent.rows.get(id).blDuration, null)
const cross = { ...base, id: 'other', projectId: 'unrelated' }
assert.equal(calculate(source, { baseline: cross }).rows.get('7').blStart, null)
assert.equal(calculate(source, { baseline: { ...base, id: 'cu' } }).rows.get('7').blStart, null)
const choices = {
  ...source,
  baseline: null,
  baselineId: 'bl',
  previous: null,
  previousId: 'pu',
  project: { ...source.project, versions: [{ ...prev, projectId: undefined }] },
  versions: [
    base,
    { ...base, id: 'cu' },
    cross,
    { ...base, id: 'unknown', projectId: null },
    { id: 'summary', projectId: 'p' },
  ],
}
assert.deepEqual(
  referenceOptions(choices).map((c) => c.id),
  ['pu', 'bl'],
)
assert.equal(calculate(choices).rows.get('7').blDuration, 5)
assert.equal(calculate(choices).rows.get('7').prevDuration, 7)
assert.deepEqual(referenceOptions({}), [])
const unitTask = {
  task_id: 9,
  task_code: 'Units',
  complete_pct_type: 'CP_Units',
  act_work_qty: 12,
  act_equip_qty: 4,
  remain_work_qty: 8,
  remain_equip_qty: 8,
}
assert.equal(calculate({ analysis: { traceTasks: [unitTask] } }).rows.get('9').activityPct, 50)
assert.equal(
  calculate({ analysis: { traceTasks: [{ ...unitTask, remain_equip_qty: null }] } }).rows.get('9').activityPct,
  null,
)
const repeated = {
  ...source,
  versions: [base, { ...base, id: 'bl2' }, schedule('n', 'No codes', 8, [{ task_id: '0' }])],
}
assert.deepEqual(
  referenceOptions(repeated).map((v) => v.label),
  ['Issued · bl', 'Issued · bl2'],
)
assert.equal(calculate({}).rows.size, 0)
const orphan = {
  task_id: '9',
  task_code: 'Missing',
  task_name: 'Final certificate',
  task_type: 'TT_FinMile',
  status_code: 'TK_Complete',
  act_end_date: '2027-03-21',
  late_end_date: '2027-03-23',
  target_drtn_hr_cnt: 16,
  total_float_hr_cnt: 24,
  clndr_id: '5',
  float_path: '3',
  wbs_name: 'Closeout',
}
const orphans = calculate({
  tracker: { rows: [{ t: { task_id: '@ref-baseline-0', task_code: 'Live' } }] },
  baseline: schedule('old', 'Baseline', 8, [
    orphan,
    { ...orphan, task_code: '' },
    { ...orphan, task_id: '10', task_code: 'Dup' },
    { ...orphan, task_id: '11', task_code: 'Dup' },
  ]),
  previous: { tracker: { rows: [{ phase: 'South', t: orphan }] } },
})
assert.equal(orphans.rows.size, 1)
assert.equal(orphans.baselineOnly.size, 1)
assert.equal(orphans.previousOnly.size, 1)
const [[orphanId, missing]] = orphans.baselineOnly
const [[priorId, prior]] = orphans.previousOnly
assert.equal(new Set([...orphans.rows.keys(), orphanId, priorId]).size, 3)
assert.equal(missing.task.id, orphanId)
assert.equal(missing.task.name, 'Final certificate')
assert.equal(missing.task.milestone, true)
assert.equal(missing.task.status, 'Reference only')
assert.equal(missing.task.start, '')
assert.equal(missing.task.finish, '')
assert.equal(missing.task.tf, null)
assert.equal(missing.row.wbs, 'Closeout')
assert.equal(missing.row.code, 'Missing')
assert.equal(missing.row.status, 'Reference only')
assert.deepEqual(dates(missing.row), blankDates)
assert.equal(missing.row.blStart, null)
assert.equal(missing.row.blFinish, '2027-03-21')
assert.equal(missing.row.blDuration, 2)
assert.equal(missing.row.blFloat, 3)
for (const key of [
  'start',
  'finish',
  'tf',
  'actualFinish',
  'floatPath',
  'blFinishVar',
  'prevFinish',
  'blFloatVar',
  'actual',
  'original',
])
  assert.equal(missing.row[key], null, key)
assert.equal(prior.row.group, 'South')
assert.equal(prior.row.prevFinish, '2027-03-21')
assert.equal(prior.row.blFinish, null)
assert.match(orphans.warnings.join(' '), /ambiguous/)
assert.equal(dupCurrent.baselineOnly.size, 0)
assert.equal(dupRef.baselineOnly.size, 0)
assert.equal(ss.baselineOnly.size, 0)
console.log(
  'PASS Filters column values, early and late dates, signed variances, calendars, percentages, missing evidence, scoped versions and duplicate IDs',
)
