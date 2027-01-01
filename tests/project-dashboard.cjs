const fs=require('node:fs'),ts=require('typescript'),assert=require('node:assert/strict')
require.extensions['.ts']=(mod,p)=>mod._compile(ts.transpileModule(fs.readFileSync(p,'utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}
}).outputText,p)
const {rollup,criticalRule,dayOffset,movement,dashboardSections,ageLabel,dashboardWindow,sectionHealth}=require('../src/lib/projectDashboard')
const {buildTracker,referenceData,trackerTasks}=require('../src/lib/projectTracker')
const {detectPhases}=require('../src/lib/trackerPhase')
const {wbsTree}=require('../src/lib/trackerWbs')
const {trackerNetwork}=require('../src/lib/trackerLogic')
const {parseXER,analyzeXER}=require('../src/lib/xerParser')
function board(a,b){
 const tasks=trackerTasks(a),plan=detectPhases(tasks),tree=wbsTree(a,tasks)
 const {rows,absent}=buildTracker({analysis:a,tasks,network:trackerNetwork(a),plan,baseline:referenceData(b)})
 return {rows,absent,index:dashboardSections(tree,rows)}
}
const t=(id,attrs={})=>({task_id:id,task_code:id,task_name:'Check '+id,wbs_path:['Rail expansion','Zone 3','Systems'],task_type:'TT_Task',
  status_code:'TK_NotStart',total_float_hr_cnt:'-16',early_start_date:'2028-02-28',early_end_date:'2028-02-29',clndr_id:'x',...attrs})
const a={
  dataDate:'2028-02-25',calendars:{x:{day_hr_cnt:'10'}},projectSettings:{critical_path_type:'CT_TotFloat',critical_drtn_hr_cnt:'0'},
  traceTasks:{
   p:t('p',{status_code:'TK_Complete',act_end_date:'2028-02-22'}),
   a:t('a',{driving_path_flag:'Y'}),
   b:t('b',{task_type:'TT_FinMile',early_start_date:'2028-02-29'}),
   c:t('c',{task_type:'TT_Mile',early_start_date:'2028-02-29',total_float_hr_cnt:'0'}),
   d:t('d',{total_float_hr_cnt:'',wbs_path:['Rail expansion','Zone 4']}),
   e:t('e',{early_start_date:'2028-03-01',early_end_date:'2028-03-01',total_float_hr_cnt:'10'})
  },
  traceRelationships:[{task_id:'a',pred_task_id:'p',pred_type:'PR_FS',lag_hr_cnt:'0'},{task_id:'b',pred_task_id:'a',pred_type:'PR_FS',lag_hr_cnt:'0'}]
}
const b={traceTasks:{old:t('old',{task_code:'a',early_end_date:'2028-02-22'}),dz:t('dz',{task_code:'d'}),dupe:t('dupe',{task_code:'d'})}}
const {rows,index}=board(a,b)
const result=rollup(rows,index,a,'2028-02-29','2028-02-29')
assert.equal(result.completed.length,1)
assert.equal(result.critical.length,3)
assert.equal(result.active.length,4)
assert.equal(result.windowCritical.length,3)
assert.equal(result.focus.length,3)
assert.equal(result.starts.length,1)
assert.equal(result.finishes.length,3)
assert.equal(result.atRisk.length,1)
assert.deepEqual(result.verify.map(r=>r.code),['A'])
assert.deepEqual(result.missing.map(r=>r.code).sort(),['C','D','E'])
assert.equal(result.unknownFloat.length,1)
assert.equal(rows.find(r=>r.code==='A').tf,-1.6)
assert.equal(result.next[0].finishes,1)
assert.equal(result.next[0].date,'2028-03-01')
assert.equal(rollup(rows,index,a,'2028-02-29','2028-03-06').next[6].date,'2028-03-06')
assert.equal(dayOffset('2028-12-31',1),'2029-01-01')
assert.equal(dayOffset('2028-02-28',1),'2028-02-29')
assert.match(ageLabel('2028-02-27','2028-02-29'),/2 days old/)
assert.equal(movement(rows,'bl').later.length,1)
assert.equal(movement(rows,'bl').excluded.length,1)
assert.equal(movement(rows,'ls').matches.length,0)
assert.equal(rows.filter(criticalRule({projectSettings:{critical_path_type:'CT_LongestPath'}}).check).length,1)
assert.equal(rows.filter(criticalRule({projectSettings:{critical_drtn_hr_cnt:'10'}}).check).length,4)
assert.equal(rollup(rows,index,{},'2028-02-27','2028-02-27').relationships,false)
const now='2028-02-29'
for(const [period,start,end,days] of [
 ['today',now,now,0],['tomorrow','2028-03-01','2028-03-01',0],['custom','2028-04-03','2028-04-03',0],
 ['week',now,'2028-03-07',7],['fortnight',now,'2028-03-14',14],['threeWeeks',now,'2028-03-21',21]
])assert.deepEqual(dashboardWindow(period,now,'2028-04-03'),{start,end,days})
const specimen=board({...a,traceTasks:{...a.traceTasks,
  z:t('z',{total_float_hr_cnt:'50'}), y:t('y',{total_float_hr_cnt:'50.01'}),
  h:t('h',{total_float_hr_cnt:'0.001'}), f:t('f',{total_float_hr_cnt:'not a float'}),
  s:t('s',{early_start_date:'2028-02-20',early_end_date:'2028-03-03'}),
  l:t('l',{early_start_date:'',early_end_date:''}),
  g:t('g',{total_float_hr_cnt:'250',wbs_path:['Rail expansion','Zone 4']}),
  x:t('x',{status_code:'TK_Complete',wbs_path:['Rail expansion','Closed']})
}})
const groups=sectionHealth(specimen.rows,specimen.index,now,now)
const codes=rs=>rs.map(r=>r.code).sort()
assert.deepEqual(codes(groups.flatMap(g=>g.critical)),['A','B','C','L','S'])
assert.deepEqual(codes(groups.flatMap(g=>g.period)),['A','B','C','S'])
assert.deepEqual(codes(groups.flatMap(g=>g.near)),['E','H','Z'])
assert.deepEqual(codes(groups.flatMap(g=>g.noncritical)),['G','Y'])
assert.deepEqual(codes(groups.flatMap(g=>g.unknown)),['D','F'])
assert.deepEqual(codes(rollup(specimen.rows,specimen.index,a,now,now).focus),['A','B','C'])
assert.ok(groups.some(g=>!g.critical.length&&g.open.length))
assert.deepEqual(codes(sectionHealth(specimen.rows,specimen.index,now,now,10).flatMap(g=>g.near)),['E','H','Y','Z'])
assert.equal(sectionHealth([],index,now,now).length,0)
function reconcile(groups,list){
  assert.deepEqual(codes(groups.flatMap(g=>g.open)),codes(list.filter(r=>!r.complete)))
  for(const g of groups){
    assert.ok(g.open.length)
    assert.deepEqual(codes(g.open),codes([...g.critical,...g.near,...g.noncritical,...g.unknown]))
    assert.ok(g.period.every(r=>g.critical.includes(r)))
  }
}
reconcile(groups,specimen.rows)
for(const file of process.argv.slice(2)){
 const data=analyzeXER(parseXER(fs.readFileSync(file,'latin1'))),info=board(data)
 const s=rollup(info.rows,info.index,data,data.dataDate.slice(0,10),data.dataDate.slice(0,10))
 const health=sectionHealth(info.rows,info.index,'2026-12-31','2026-12-31')
 reconcile(health,info.rows)
 const daily=rollup(info.rows,info.index,data,'2026-12-31','2026-12-31')
 if(daily.rule.label==='Open activities with zero or negative total float'){
    assert.deepEqual(codes(health.flatMap(g=>g.critical)),codes(daily.critical))
    assert.deepEqual(codes(health.flatMap(g=>g.period)),codes(daily.windowCritical))
 }
 assert.ok(info.rows.length>0)
 assert.equal(s.groups.reduce((n,g)=>n+g.all.length,0),s.critical.length)
 assert.equal(s.groups.reduce((n,g)=>n+g.period.length,0),s.windowCritical.length)
 assert.ok(s.focus.every(r=>r.event||r.start))
 console.log('Schedule checked',info.rows.length,'activities and',info.index.labels.size,'WBS sections')
}
console.log('PASS dashboard indicators, date windows, milestones, comparisons, critical definitions, link availability and WBS totals')
