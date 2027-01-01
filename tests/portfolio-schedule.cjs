'use strict'
const fs = require('node:fs')
const assert = require('node:assert/strict')
const ts = require('typescript')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES5}
}).outputText, path)
const {portfolioSchedule, portfolioMilestones} = require('../src/lib/portfolioSchedule')

const version = (id, schedule_type, data_date, projected_end, extra = {}) => Object.freeze({
  id, project_id:'one', schedule_type, data_date, projected_end, ...extra
})
const base = version('base', 'baseline', '2026-01-01', '2028-02-28')
const rebase = version('rebase', 'rebaseline', '2026-02-01', '2028-03-01')
const prior = version('prior', 'update', '2026-02-28', '2028-03-05', {sequence_number: 3})
const current = version('current', 'update', '2026-02-28', '2028-03-01 08:00', {sequence_number: 4})
const rows = Object.freeze([
  prior, base, rebase, current, current,
  version('manual', 'update', '2026-10-31', '', {manual_date:'2026-10-31'}),
  version('invalid', 'update', '2027-02-29', ''),
  version('archived', 'update', '2026-12-31', '', {archived_at:'2026-12-31'}),
  version('frag', 'fragnet', '2026-12-31', ''),
  version('deleted', 'update', '2026-12-31', '', {deleted_at:'2026-12-31'}),
])
const assigned = portfolioSchedule(rows, 'base')
assert.equal(assigned.current.id, 'current')
assert.equal(assigned.baselineSource, 'assigned')
assert.equal(assigned.baseline.id, 'base')
assert.equal(assigned.previous.id, 'prior')
assert.equal(assigned.vsBaseline, 2)
assert.equal(assigned.vsPrevious, -4)
const historical = portfolioSchedule(rows, null)
assert.equal(historical.baselineSource, 'historical')
assert.equal(historical.baseline.id, 'rebase')
assert.equal(historical.vsBaseline, 0)
for (const ref of [undefined, 'archived', 'deleted', 'frag', 'inaccessible']) {
  const r = portfolioSchedule(rows, ref)
  assert.equal(r.baselineSource, 'unavailable')
  assert.equal(r.baseline, null)
  assert.equal(r.vsBaseline, null)
}
assert.equal(portfolioSchedule([prior, current], 'prior').previous, null)
assert.equal(portfolioSchedule([prior, current], 'current').baselineSource, 'current')
assert.equal(portfolioSchedule([current], null).baselineSource, 'none')
assert.equal(portfolioSchedule([base], null).baselineSource, 'current')
assert.equal(portfolioSchedule([base], 'base').vsBaseline, null)
assert.equal(portfolioSchedule([base, {...current, projected_end:'2027-04-31'}], null).vsBaseline, null)
assert.equal(portfolioSchedule([base, {...current, projected_end:null}], null).vsBaseline, null)
assert.equal(portfolioSchedule([base, current], null).vsPrevious, null)
assert.equal(portfolioSchedule([], null).current, null)
assert.throws(() => portfolioSchedule([base, {...current, project_id:'two'}], null))

const task = (id, date, extra = {}) => ({
  task_id:id, task_code:id, task_name:'Inspection', status_code:'TK_NotStart',
  task_type:'TT_FinMile', early_end_date:date, total_float_hr_cnt:'0', ...extra,
})
const today='2028-02-28'
const t = [
  task('before','2028-02-27'),
  task('first','2030-01-01',{task_type:'TT_Mile',early_start_date:today+' 23:59',driving_path_flag:'Y'}),
  task('last','2028-03-19',{total_float_hr_cnt:'9'}),
  task('later','2028-03-20'),
  task('unknown','2028-02-29',{total_float_hr_cnt:''}),
  task('threshold','2028-03-01',{total_float_hr_cnt:'8',driving_path_flag:'N'}),
  task('complete',today,{status_code:'TK_Complete'}),
  task('activity',today,{task_type:'TT_Task'}),
  task('undated','2028-02-30'),
]
const analysis = {
  projectSettings:{critical_drtn_hr_cnt:'8'},
  totalActivities:t.length,
  traceTasks:Object.fromEntries(t.map(item=>[item.task_id,item])),
  allTasksForPaths:[t[1]], milestones:[t[7]]
}
const milestones=portfolioMilestones(analysis,today)
assert.equal(milestones.next.date, today)
assert.equal(milestones.undated, 1)
assert.deepEqual(milestones.upcoming.map(m=>[m.id,m.critical]),
  [['first',true],['unknown',null],['threshold',true],['last',false]])
const longest=portfolioMilestones({...analysis,projectSettings:{critical_path_type:'CT_LongestPath'}},today)
assert.deepEqual(longest.upcoming.map(m=>m.critical),[true,null,false,null])
const future=portfolioMilestones({traceTasks:{a:t[3]}},today)
assert.equal(future.next.id, 'later')
assert.equal(future.upcoming.length, 0)
assert.equal(portfolioMilestones({traceTasks:{a:t[7]}},today).next, null)
assert.equal(portfolioMilestones({milestones:t},today), null)
assert.equal(portfolioMilestones({...analysis,totalActivities:t.length+1},today), null)
assert.equal(portfolioMilestones(null,today),null)
assert.equal(portfolioMilestones(analysis,'2028-02-30'),null)
console.log('Portfolio schedule checks passed')
