const fs=require('node:fs'),ts=require('typescript'),assert=require('node:assert/strict')
require.extensions['.ts']=(mod,p)=>mod._compile(ts.transpileModule(fs.readFileSync(p,'utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}
}).outputText,p)
const {rollup,criticalRule,dayOffset,movement,dashboardSections,ageLabel}=require('../src/lib/projectDashboard')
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
for(const file of process.argv.slice(2)){
 const data=analyzeXER(parseXER(fs.readFileSync(file,'latin1'))),info=board(data)
 const s=rollup(info.rows,info.index,data,data.dataDate.slice(0,10),data.dataDate.slice(0,10))
 assert.ok(info.rows.length>0)
 assert.equal(s.groups.reduce((n,g)=>n+g.all.length,0),s.critical.length)
 assert.equal(s.groups.reduce((n,g)=>n+g.period.length,0),s.windowCritical.length)
 assert.ok(s.focus.every(r=>r.event||r.start))
 console.log('Schedule checked',info.rows.length,'activities and',info.index.labels.size,'WBS sections')
}
console.log('PASS dashboard indicators, date windows, milestones, comparisons, critical definitions, link availability and WBS totals')
