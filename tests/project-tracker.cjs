// Run from the project root. Pass the optional source XER paths to test real paired updates.
const fs=require('node:fs'), ts=require('typescript'), assert=require('node:assert/strict')
require.extensions['.ts']=(mod,p)=>mod._compile(ts.transpileModule(fs.readFileSync(p,'utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}
}).outputText,p)
const {parseXER,analyzeXER}=require('../src/lib/xerParser')
const {detectPhases}=require('../src/lib/trackerPhase')
const {trackerNetwork}=require('../src/lib/trackerLogic')
const {buildTracker,trackerTasks,referenceData,metrics,groupRows}=require('../src/lib/projectTracker')
const activity=(task_id,task_code,task_name,extra={})=>({
  task_code,task_id,task_name,status_code:'TK_NotStart',task_type:'TT_Task',clndr_id:'4',
  early_start_date:'2025-01-15',early_end_date:'2025-01-18',wbs_path:['Example','Construction','Floor 2'],...extra
})
const analysis=(...tasks)=>({traceTasks:Object.fromEntries(tasks.map(t=>[t.task_id,t])),dataDate:'2025-01-12',calendars:{'4':{day_hr_cnt:'10'}}})
const t1=activity('01','BUY-01','Owner-furnished chiller delivery',{wbs_path:['Example','Procurement','Floor 2'],total_float_hr_cnt:'-15'})
const t2=activity('02','TEST-42','Ready for turnover',{task_type:'TT_Mile',early_end_date:'',early_start_date:'2025-01-19'})
const t3=activity('03','DONE','Release chiller',{status_code:'TK_Complete',act_end_date:'2025-01-09'})
const a=analysis(t1,t2,t3)
a.traceRelationships=[{task_id:'01',pred_task_id:'03',lag_hr_cnt:'0',pred_type:'PR_FS'}]
const build=(x,settings={})=>{
  const tasks=trackerTasks(x), plan=detectPhases(tasks)
  return {...buildTracker({analysis:x,tasks,plan,network:trackerNetwork(x),...settings}),plan}
}
const old=analysis({...t1,task_id:'911',early_end_date:'2025-01-12'},activity('01','REMOVED','Former ID'))
const plan={label:'Floor',names:['Floor 1','Floor 2'],overrides:{'TEST-42':'Floor 1'}}
const r=build(a,{baseline:referenceData(old),previous:referenceData(analysis({...t1,reend_date:'2025-01-16'})),plan,
  actions:{'BUY-01':{state:'Blocked',owner:'Project team',due:'2025-01-13',note:'Confirm vendor date'}},
  contract:[{mappedActivityCode:'TEST-42',date:'2025-01-12',currentDate:'2025-01-14'}]})
const one=r.rows[0], two=r.rows[1]
assert.equal(one.area,'OFCI')
assert.equal(one.phase,'Floor 2')
assert.equal(one.ready,true)
assert.equal(one.deltaBL,-6)
assert.equal(one.deltaLS,-2)
assert.equal(one.tf,-1.5)
assert.equal(one.action.state,'Blocked')
assert.equal(two.deltaTarget,-5)
assert.equal(two.phase,'Floor 1')
assert.equal(two.added,true)
assert.equal(r.absent[0].task.task_code,'REMOVED')
assert.equal(r.rows[2].event,'2025-01-09')
assert.equal(r.rows[2].tf,null)
assert.equal(r.rows[2].succs[0].task.task_code,'BUY-01')
assert.equal(metrics(r.rows).outstanding,1)
assert.equal(groupRows(r.rows,plan)[0].items.length,1)
const duplicate=build(analysis(t1,{...t1,task_id:'x'}),{baseline:referenceData(old)})
assert.ok(duplicate.rows.every(row=>!row.unique && row.deltaBL===null && !row.added))
assert.equal(build(a,{categories:{'BUY-01':'CFCI'}}).rows[0].area,'CFCI')
assert.equal(build(a).rows[0].deltaBL,null)
assert.equal(build(a,{previous:referenceData(analysis(t1,{...t1,task_id:'other'}))}).rows[0].deltaLS,null)
console.log('Project tracker synthetic checks passed.')
let last
for (const p of process.argv.slice(2)) {
  const a=analyzeXER(parseXER(fs.readFileSync(p,'latin1')))
  const result=build(a,last ? {baseline:referenceData(last)}:{})
  const areas=result.rows.reduce((acc,r)=>{acc[r.area]=(acc[r.area]||0)+1;return acc},{})
  const del=result.rows.filter(x=>x.delivery)
  console.log(p,result.plan.label,result.plan.names.length,metrics(result.rows),areas, 'Delivery risks',metrics(del).negative)
  assert.equal(result.rows.length,Object.keys(a.traceTasks).length)
  assert.equal(Object.values(areas).reduce((sum,n)=>sum+n,0),result.rows.length)
  assert.equal(metrics(del).delivered+metrics(del).outstanding,del.length)
  const byID=new Map(result.rows.map(r=>[r.t.task_id,r]))
  for (const row of result.rows) {
    for (const link of row.succs) {
      if (!byID.has(link.id)) continue
      assert.ok(byID.get(link.id).preds.some(incoming=>incoming.id===row.t.task_id&&
        incoming.type===link.type&&Object.is(incoming.lag,link.lag)&&incoming.status===link.status))
    }
  }
  last=a
}
