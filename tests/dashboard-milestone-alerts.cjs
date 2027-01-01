// Run with node tests/dashboard-milestone-alerts.cjs
const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript')
require.extensions['.ts']=(mod,path)=>mod._compile(ts.transpileModule(fs.readFileSync(path,'utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}
}).outputText,path)
const {milestoneAlerts}=require('../src/lib/dashboardMilestoneAlerts')
const {buildTracker,referenceData}=require('../src/lib/projectTracker')
const {criticalRule}=require('../src/lib/projectDashboard')
const task=(id,date,extra={})=>({
  task_id:id,task_code:id,task_name:'Site event '+id,task_type:'TT_FinMile',status_code:'TK_NotStart',
  early_end_date:date,total_float_hr_cnt:'16',driving_path_flag:'N',...extra,
})
const reference=tasks=>referenceData({traceTasks:Object.fromEntries(tasks.map((v,i)=>[i,v]))})
const board=(tasks,baseline=[],previous=[],contract=[])=>buildTracker({
  tasks,analysis:{dataDate:'2028-01-01'},network:new Map(),plan:{label:'Project',names:['Whole project']},
  baseline:reference(baseline),previous:reference(previous),contract,
}).rows
const mapped=(id,date)=>({mappedActivityCode:id,date})
const critical=criticalRule({projectSettings:{critical_path_type:'CT_LongestPath'}}).check
const ids=items=>items.map(m=>m.row.code)
const empty=milestoneAlerts([],'2028-02-29',critical)
for(const values of Object.values(empty))assert.deepEqual(values,[])

// Inclusive windows, leap day, local-clock change, and completed/ordinary work.
const dated=board([
  task('Y','2028-02-27'),task('T','2028-02-28'),task('D1','2028-02-29'),task('D7','2028-03-06'),
  task('D8','2028-03-07'),task('D14','2028-03-13'),task('D15','2028-03-14'),
  task('D21','2028-03-20'),task('D22','2028-03-21'),
  task('FINISHED','2028-02-28',{status_code:'TK_Complete'}),
  task('WORK','2028-02-28',{task_type:'TT_Task'}),
])
const result=milestoneAlerts(dated,'2028-02-28',critical)
assert.equal(result.all.length,9)
assert.deepEqual(ids(result.pastDue),['Y'])
assert.deepEqual(ids(result.today),['T'])
assert.deepEqual(ids(result.next7),['T','D1','D7'])
assert.deepEqual(ids(result.next14),['T','D1','D7','D8','D14'])
assert.deepEqual(ids(result.next21),['T','D1','D7','D8','D14','D15','D21'])
assert.ok(result.all.every(m=>m.deltaBaseline===null && m.deltaPrevious===null && m.deltaContract===null))
assert.equal(result.later.length,0)

// The same event can be due on several reference dates; one alert per row.
const moved=board([
  task('A','2029-01-31'),task('B','2029-01-31',{driving_path_flag:'Y'}),
  task('C','2029-01-31'),task('D','2029-01-31',{driving_path_flag:'Y'}),
  task('E','2029-01-31'),task('F','2029-01-31'),
], [task('A','2028-12-31'),task('B','2029-01-07'),task('D','2029-01-31'),task('F','2029-02-04')],
   [task('A','2029-01-03'),task('C','2029-01-14'),task('D','2029-01-31')],
   [{...mapped('a','2028-12-01'),currentDate:'2028-12-31'},mapped('D','2028-12-30'),mapped('E','2029-01-21')])
// Ignore stale calculated differences and use the event dates directly.
moved[0].bl.deltaEvent=1111
moved[0].ls.deltaEvent=null
const alerts=milestoneAlerts(Object.freeze(moved),'2028-12-31',critical)
const byCode=Object.fromEntries(alerts.all.map(m=>[m.row.code,m]))
assert.deepEqual(ids(alerts.all),['D','A','E','B','C','F'])
assert.deepEqual(ids(alerts.critical),['D','B'])
assert.deepEqual(ids(alerts.mapped),['D','A','E'])
assert.deepEqual(ids(alerts.contractPast),['D'])
assert.deepEqual(ids(alerts.pastDue),[])
assert.deepEqual(ids(alerts.later),['D','A','E','B','C'])
assert.deepEqual(ids(alerts.today),['A'])
assert.deepEqual(ids(alerts.next7),['A','B'])
assert.deepEqual(ids(alerts.next14),['A','B','C'])
assert.deepEqual(ids(alerts.next21),['A','E','B','C'])
assert.deepEqual(byCode.A.currentIn,{0:false,7:false,14:false,21:false})
assert.deepEqual(byCode.A.referenceIn,{0:true,7:true,14:true,21:true})
assert.equal(byCode.A.deltaContract,-31)
assert.equal(byCode.A.deltaBaseline,-31)
assert.equal(byCode.A.deltaPrevious,-28)
assert.equal(byCode.D.deltaPrevious,0)
assert.equal(byCode.F.deltaBaseline,4)
assert.equal(byCode.F.deltaPrevious,null)
assert.equal(byCode.F.previous,'')
assert.equal(moved[0].code,'A')

// Start milestones must use the start side, not the finish. A previously
// ordinary task with a comparable finish is still a different activity type.
const start=(id,date)=>task(id,'2029-01-01',{task_type:'TT_Mile',early_start_date:date})
const different=board([
  start('START','2029-01-07'),task('END','2029-01-08'),task('CHANGED','2029-01-10'),
  task('AMB','2029-01-15'),task('NEW','2029-01-20'),task('NO-DATE','2029-02-29'),
  task('MAPPED','2029-01-31',{task_type:'TT_Task'}),
],[
  {...start('START','2029-01-01'),task_type:'TT_StartMile'},
  start('END','2029-01-01'),task('CHANGED','2029-01-01',{task_type:'TT_Task'}),
  task('AMB','2029-01-01'),task('AMB','2029-01-02',{task_id:'also'}),
  task('NO-DATE','2029-01-01'),
],[],[mapped('NO-DATE','2028-12-31'),mapped('MAPPED','2029-01-02'),
  mapped('AMB','2029-01-01'),mapped('AMB','2029-01-02')])
const compare=milestoneAlerts(different,'2029-01-01',critical)
assert.equal(compare.all.length,7)
assert.ok(compare.all.every(m=>m.previous==='' && m.deltaPrevious===null))
assert.deepEqual(ids(compare.missing),['NO-DATE'])
assert.equal(compare.missing[0].deltaBaseline,null)
assert.equal(compare.missing[0].deltaContract,null)
assert.equal(compare.missing[0].contractPast,true)
assert.equal(compare.missing[0].later,false)
assert.equal(compare.missing[0].referenceIn[0],true)
assert.deepEqual(ids(compare.today),['NO-DATE','START'])
assert.deepEqual(ids(compare.mapped),['NO-DATE','MAPPED'])
const first=compare.all.find(m=>m.row.code==='START')
assert.equal(first.current,'2029-01-07')
assert.equal(first.deltaBaseline,-6)
for(const item of compare.all.filter(m=>['END','CHANGED','AMB','NEW'].includes(m.row.code))){
  assert.equal(item.baseline,'')
  assert.equal(item.deltaBaseline,null)
  assert.equal(item.later,false)
  assert.equal(item.referenceIn[21],false)
}
const duplicates=board([task('X','2029-01-02'),task('X','2029-01-02',{task_id:'other'})],
  [task('X','2029-01-01')],[task('X','2029-01-01')],[mapped('X','2029-01-01')])
const unlinked=milestoneAlerts(duplicates,'2029-01-01',critical)
assert.equal(unlinked.all.length,2)
assert.equal(unlinked.mapped.length+unlinked.today.length+unlinked.later.length,0)
const invalid=milestoneAlerts(moved,'bad date',critical)
assert.equal(invalid.pastDue.length+invalid.today.length+invalid.next21.length+invalid.contractPast.length,0)
assert.equal(invalid.later.length,alerts.later.length)
console.log('PASS dashboard milestone alerts, inclusive windows, independent references, matched dates, priority and missing forecasts')

const {unlinkedDates,alertReason}=require('../src/lib/dashboardMilestoneAlerts')
const one=board([task('001','2028-03-20')],[task('001','2028-02-28')],[],[mapped('001','2028-03-14')])
const alert=milestoneAlerts(one,'2028-02-28',critical).all[0]
assert.equal(alertReason(alert,'2028-02-28',7),'Baseline today')
assert.equal(alertReason(alert,'2028-03-01',21),'Contract in 13 days')
const unlinkedTargets=unlinkedDates({
  originalContractCompletion:'2028-04-01',currentFinalCompletion:'2028-04-10',substantialCompletion:'2028-03-01',
  contractMilestones:[mapped('001','2028-03-14'),{name:'Opening',date:'2028-03-01',currentDate:'2028-03-19'}]
},one)
assert.deepEqual(unlinkedTargets.map(v=>v.name),['Substantial completion','Opening','Final completion'])
assert.equal(unlinkedTargets[2].date,'2028-04-10')
console.log('PASS alert sources, separate contract dates and authorized revisions')
