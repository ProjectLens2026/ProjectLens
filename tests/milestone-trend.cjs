// node tests/milestone-trend.cjs. All schedules are synthetic.
const fs=require('node:fs'),ts=require('typescript'),assert=require('node:assert/strict')
require.extensions['.ts']=(mod,p)=>mod._compile(ts.transpileModule(fs.readFileSync(p,'utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}
}).outputText,p)
const {trendRows,trendSnapshot,updateSequence}=require('../src/lib/milestoneTrend')
const day=n=>new Date(Date.UTC(2028,1,28+n)).toISOString().slice(0,10)
const version=(id,n,extra={})=>({
  id,scheduleType:'update',dataDate:day(n),sequenceNumber:n,uploadedAt:day(n)+'T10:00:00Z',...extra
})
const base=version('source',0,{scheduleType:'baseline'})
const updates=Array.from({length:10},(_,i)=>version('issue'+(i+1),i+1))
updates[0].dataDate=base.dataDate
updates[2].dataDate=updates[1].dataDate
updates[3].dataDate=updates[1].dataDate
updates[3].sequenceNumber=updates[2].sequenceNumber
delete updates[4].scheduleType
const submissions=[base, ...updates.slice().reverse(),version('archived',6,{archivedAt:'y'}),
  version('deleted',7,{deletedAt:'y'}),version('earlier',-1),
  version('revised',3,{scheduleType:'rebaseline'}),version('study',5,{scheduleType:'fragnet'})]
const ordered=updateSequence(submissions,base)
assert.deepEqual(ordered,updates,'Chronology includes same-date revisions and legacy submissions')
assert.equal(submissions[1].id,'issue10','Input is not reordered')
assert.deepEqual(updateSequence(submissions,updates[2]),updates.slice(3),'Exclude earlier same-day revisions')
assert.deepEqual(updateSequence([updates[5],updates[4],updates[6]].map(v=>v===updates[5]?{...v,dataDate:''}:v),base)
  .map(v=>v.id),['issue5','issue6','issue7'])

const olderFormat=version('legacy',4,{dataDate:updates[2].dataDate,sequenceNumber:undefined,scheduleType:undefined})
assert.deepEqual(updateSequence([olderFormat,updates[2]],updates[2]),[olderFormat])

const task=(id,code,n,extra={})=>({
  task_id:String(id),task_code:code,task_name:'Release - Pier11',task_type:'TT_FinMile',
  early_start_date:day(-3),early_end_date:day(n),status_code:'TK_NotStart',
  wbs_path:['Port rehabilitation','Pier11'],clndr_id:'A',...extra
})
const settings={groups:{'FIN-1':{phase:'Shoreline',type:'Dock handover'}}}
const schedule=(tasks)=>({
  calendars:{A:{day_hr_cnt:'10'}},traceTasks:Object.fromEntries(tasks.map(t=>[t.task_id,t])),
  traceRelationships:[],dataDate:day(0)
})
const snap=(...tasks)=>trendSnapshot(schedule(tasks),settings)
const snapshots=[base,...ordered].map((_,i)=>snap(
  task(i,i%2?'fin–1':'FIN-1',i,{task_name:'Updated title '+i,...(i===10?{act_end_date:day(8)+' 15:23'}:{})}),
  task(i+100,'S-2',80,{task_type:i%2?'TT_Mile':'TT_StartMile',early_start_date:day(0),restart_date:day(-i)}),
  task(i+200,'P-1',1,{task_type:'TT_Task'})
))
assert.ok(!JSON.stringify(snapshots).includes('traceTasks'))
assert.ok(!JSON.stringify(snapshots).includes('wbs_path'))
const result=trendRows(snapshots)
assert.equal(result.length,2)
const finish=result.find(row=>row.key==='p6:FIN-1')
assert.equal(finish.phase,'Shoreline')
assert.equal(finish.type,'Dock handover')
assert.equal(finish.name,'Updated title 10')
assert.equal(finish.points.length,11)
assert.deepEqual(finish.points.map(p=>p.delta),[0,-1,-2,-3,-4,-5,-6,-7,-8,-9,-8])
assert.deepEqual(finish.points.map(p=>p.change),[null,-1,-1,-1,-1,-1,-1,-1,-1,-1,1])
assert.equal(finish.points[10].actual,true)
assert.equal(finish.points[9].actual,false)
assert.equal(finish.points[10].issue,'')
const start=result.find(row=>row.key==='p6:S-2')
assert.equal(start.kind,'Start')
assert.equal(start.type,'Release')
assert.equal(start.phase,'Pier11')
assert.equal(start.points[10].delta,10)
assert.equal(start.points[10].change,1)

const first=snap(task(1,'ID-A',0))
const last=snap(task(3,'ID-A',4))
const empty=snap()
for(const middle of [
  null,empty,snap(task(2,'ID-A',2,{early_end_date:'2028-02-30'})),
  snap(task(2,'ID-A',2),task(4,'id-a',3)),snap(task(2,'ID-A',2),task(5,'ID-A',3,{task_type:'TT_Task'})),
  snap(task(2,'ID-A',2,{task_type:'TT_Task'}))
]) {
  const points=trendRows([first,middle,last]).find(row=>row.key==='p6:ID-A').points
  assert.equal(points[1].date,'')
  assert.ok(points[1].issue)
  assert.equal(points[1].delta,null)
  assert.equal(points[1].change,null)
  assert.equal(points[2].delta,-4)
  assert.equal(points[2].change,null,'Never bridge an unavailable adjacent submission')
}
for(const missing of [null,empty,snap(task(1,'ID-A',1),task(2,'ID-A',0))]) {
  const points=trendRows([missing,first,last]).find(row=>row.key==='p6:ID-A').points
  assert.equal(points[0].delta,null)
  assert.equal(points[2].delta,null)
  assert.equal(points[2].change,-4)
}
const switchKind=snap(task(2,'ID-A',2,{task_type:'TT_StartMile',act_start_date:day(2)}))
const split=trendRows([first,switchKind])
assert.equal(split.length,2)
assert.equal(split.find(m=>m.kind==='Start').key,'p6:ID-A')
for(const m of split) {
  assert.equal(m.points[1].delta,null)
  assert.equal(m.points[1].change,null)
}
const removedAndAdded=trendRows([first,snap(task(1,'ID-B',3))])
assert.equal(removedAndAdded.length,2)
assert.ok(removedAndAdded.every(m=>m.points[1].delta===null))
assert.ok(removedAndAdded.find(m=>m.id==='ID-A').points[1].issue)
const duplicates=trendRows([snap(task(9,'D-1',0),task(10,'D-2',2))])
assert.equal(duplicates.length,2)
assert.equal(new Set(duplicates.map(m=>m.type)).size,2)
assert.equal(trendRows([snap(task(1,'',1)),snap(task(1,'',2))]).length,2)
assert.deepEqual(trendRows([null,empty]),[])
console.log('PASS ten updates, same-day revisions, baseline and adjacent movement, missing submissions, duplicate IDs, changed event types, added/removed milestones')
