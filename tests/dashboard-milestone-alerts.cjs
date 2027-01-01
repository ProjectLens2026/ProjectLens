// Run with node tests/dashboard-milestone-alerts.cjs
const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript')
require.extensions['.ts']=(mod,path)=>mod._compile(ts.transpileModule(fs.readFileSync(path,'utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}
}).outputText,path)
const {milestoneAlerts,milestoneRisks,alertReason,unlinkedDates}=require('../src/lib/dashboardMilestoneAlerts')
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

// Original dates in the window must never put a later submission in the daily list.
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
assert.deepEqual(ids(alerts.all),['D','B','A','E','C','F'])
assert.deepEqual(ids(alerts.critical),['D','B'])
assert.deepEqual(ids(alerts.mapped),['D','A','E'])
assert.deepEqual(ids(alerts.contractPast),['D'])
assert.deepEqual(ids(alerts.pastDue),[])
assert.deepEqual(ids(alerts.later),['D','B','A','E','C'])
for(const list of [alerts.today,alerts.next7,alerts.next14,alerts.next21])assert.deepEqual(list,[])
assert.deepEqual(byCode.A.currentIn,{0:false,7:false,14:false,21:false})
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
assert.equal(compare.missing[0].currentIn[0],false)
assert.deepEqual(ids(compare.today),[])
assert.deepEqual(ids(compare.mapped),['MAPPED','NO-DATE'])
const first=compare.all.find(m=>m.row.code==='START')
assert.equal(first.current,'2029-01-07')
assert.equal(first.deltaBaseline,-6)
for(const item of compare.all.filter(m=>['END','CHANGED','AMB','NEW'].includes(m.row.code))){
  assert.equal(item.baseline,'')
  assert.equal(item.deltaBaseline,null)
  assert.equal(item.later,false)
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

const one=board([task('001','2028-03-20')],[task('001','2028-02-28')],[],[mapped('001','2028-03-14')])
const alert=milestoneAlerts(one,'2028-02-28',critical).all[0]
assert.equal(alertReason(alert,'2028-02-28'),'Due in 21 days')
assert.equal(alertReason(alert,'2028-03-01'),'Due in 19 days')
assert.equal(alertReason(alert,'2028-03-20'),'Due today')
assert.equal(alertReason(alert,'2028-03-21'),'1 day past due')
assert.equal(alertReason(compare.missing[0],'2029-01-01'),'Check date')
const unlinkedTargets=unlinkedDates({
  originalContractCompletion:'2028-04-01',currentFinalCompletion:'2028-04-10',substantialCompletion:'2028-03-01',
  contractMilestones:[mapped('001','2028-03-14'),{name:'Opening',date:'2028-03-01',currentDate:'2028-03-19'}]
},one)
assert.deepEqual(unlinkedTargets.map(v=>v.name),['Substantial completion','Opening','Final completion'])
assert.equal(unlinkedTargets[2].date,'2028-04-10')
console.log('PASS alert sources, separate contract dates and authorized revisions')

// Three milestones that used to be due today are a variance, not today's work.
const today='2026-12-31'
const schedule=board([task('NOW',today),task('A','2027-03-29'),task('B','2027-03-30'),task('C','2027-04-02')],
  [],['A','B','C'].map(id=>task(id,today)))
const day=milestoneAlerts(schedule,today,critical)
assert.deepEqual(ids(day.today),['NOW'])
assert.deepEqual(ids(day.next21),['NOW'])
assert.deepEqual(ids(day.later),['A','B','C'])
assert.equal(day.later[0].deltaPrevious,-88)

// Risk evidence is actionable upstream work, independent of the milestone window.
const {trackerNetwork}=require('../src/lib/trackerLogic')
const work=(code,start,finish,extra={})=>task(code,finish,{task_type:'TT_Task',
  driving_path_flag:'Y',early_start_date:start,...extra})
const testRisks=(tasks,edges,horizon=7,asOf=today)=>{
  const analysis={traceTasks:Object.fromEntries(tasks.map(r=>[r.task_id,r])),
    traceRelationships:edges.map(([pred_task_id,task_id,pred_type='FS',driving_flag='Y'])=>({
      pred_task_id,task_id,pred_type,driving_flag,lag_hr_cnt:'0'}))}
  const rows=buildTracker({analysis,tasks,network:trackerNetwork(analysis),plan:{label:'Project',names:['Whole project']}}).rows
  const alerts=milestoneAlerts(rows,asOf,critical)
  return milestoneRisks(alerts.all,rows,asOf,horizon,critical)
}
const future=task('TARGET','2027-03-15')
const critical7=work('SOURCE','2027-01-07','2027-02-01')
const path=[['SOURCE','TARGET']]
const direct=(s,days=7,asOf=today,goal=future)=>testRisks([s,goal],path,days,asOf).get('TARGET')
assert.equal(direct(critical7).confirmed,true)
assert.equal(direct(critical7).event,'Start')
assert.equal(direct(critical7).date,'2027-01-07')
assert.equal(direct(critical7,7,'bad date'),undefined)
assert.equal(direct(critical7,7,today,task('TARGET','2026-12-30')),undefined)
assert.equal(direct(critical7,7,today,task('TARGET','')),undefined)
assert.equal(direct(critical7,7,today,task('TARGET',today,{status_code:'TK_Complete'})),undefined)
assert.equal(direct(work('SOURCE','2027-01-08','2027-02-10')),undefined)
assert.ok(direct(work('SOURCE','2027-01-08','2027-02-10'),14))
assert.equal(direct(work('SOURCE',today,'2027-02-10',{driving_path_flag:'N'})),undefined)
assert.equal(direct(work('SOURCE','2026-12-29','2027-02-10',{driving_path_flag:'N'})).event,'Start')
for(const extra of [{status_code:'TK_Complete'},{status_code:'TK_Active'},{act_start_date:'2026-12-31'},{act_end_date:'2026-12-31'}])
  assert.equal(direct(work('SOURCE','2026-12-29','2027-02-10',extra)),undefined)
const active=work('SOURCE','2026-12-30',today,{act_start_date:'2026-12-30',status_code:'TK_Active'})
assert.equal(direct(active).event,'Finish')
assert.equal(testRisks([active,future],[['SOURCE','TARGET','SS']]).size,0)
for(const flag of ['N',''])assert.equal(testRisks([critical7,future],[['SOURCE','TARGET','FS',flag]]).size,0)
const bridge=work('BRIDGE','2027-02-02','2027-03-14')
const chain=[['SOURCE','BRIDGE'],['BRIDGE','TARGET'],['BRIDGE','SOURCE']]
assert.equal(testRisks([critical7,bridge,future],chain).get('TARGET').row.code,'SOURCE')
assert.equal(testRisks([critical7,bridge,future],[['SOURCE','BRIDGE','FF'],['BRIDGE','TARGET','SS']]).size,0)
assert.equal(testRisks([critical7,{...bridge,status_code:'TK_Complete'},future],chain).size,0)
const [firstRow,secondRow,thirdRow]=board([critical7,bridge,future])
const link=(row,status)=>({status,type:'FS',task:row.t,id:row.t.task_id,lag:0,gap:0})
firstRow.succs.push(link(secondRow,'Driving'))
secondRow.succs.push(link(thirdRow,'Potential'))
const risk=()=>milestoneRisks(milestoneAlerts([thirdRow],today,critical).all,[firstRow,secondRow,thirdRow],today,7,critical)
assert.equal(risk().get('TARGET').confirmed,false)
firstRow.succs.push(link(thirdRow,'Driving'))
assert.equal(risk().get('TARGET').confirmed,true)
console.log('PASS current-only daily list and dated, open, evidence-based upstream risks')
