'use strict'
const assert=require('node:assert/strict'), fs=require('node:fs'), ts=require('typescript')
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{
  compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}
}).outputText,file)
const {activityAdvice:check}=require('../src/lib/advisoryActivities')
const task=(id,extra={})=>({task_id:id,task_code:'A'+id,task_name:'Install walls',task_type:'TT_Task',status_code:'TK_NotStart',...extra})
const schedule=(...tasks)=>({dataDate:'2026-12-18',traceTasks:Object.fromEntries(tasks.map(t=>[t.task_id,t])),traceRelationships:[]})
const findings=(now,before,group)=>check(now,before).filter(f=>f.group===group)
assert.deepEqual(check({}),[])
assert.deepEqual(check(schedule(task('1',{target_drtn_hr_cnt:'160',total_float_hr_cnt:'352',early_start_date:'2026-12-18'}))),[])
assert.deepEqual(check(schedule(task('1',{target_drtn_hr_cnt:'',total_float_hr_cnt:'N/A',remain_drtn_hr_cnt:'0'}))),[])
const today=schedule(
  task('1',{total_float_hr_cnt:'-16',wbs_path:['Site','Construction','Walls'],early_end_date:'2027-01-22'}),
  task('2',{total_float_hr_cnt:'353',remain_drtn_hr_cnt:'168'}),
  task('3',{target_drtn_hr_cnt:'176',remain_drtn_hr_cnt:'168',act_start_date:'2026-12-19'}),
  task('4',{status_code:'TK_Complete',act_end_date:'2026-12-20',total_float_hr_cnt:'-16'}),
  task('5',{early_start_date:'2026-12-07',early_end_date:'2026-12-16'}),
  task('6',{early_start_date:'2026-12-09',restart_date:'2026-12-22'}),
  task('7',{status_code:'TK_Active',early_start_date:'2026-12-05'}),
  task('8',{task_type:'TT_LOE',target_drtn_hr_cnt:'480',total_float_hr_cnt:'-24'})
)
const old=schedule(task('53',{task_code:'A3',target_drtn_hr_cnt:'264'}))
const before=JSON.stringify(today)
assert.equal(check(today,old).filter(a=>a.title.includes('changed')).length,1)
assert.equal(findings(today,old,'duration').length,3)
assert.equal(findings(today,old,'float').length,2)
assert.equal(findings(today,old,'float')[0].section,'Construction')
assert.match(findings(today,old,'float')[0].evidence,/-16 h.*Jan 22, 2027/)
assert.deepEqual(findings(today,old,'dates').map(t=>t.code),['A3','A4','A5'])
assert.equal(findings({...today,projectSettings:{last_recalc_date:''}},old,'dates').length,0)
assert.equal(JSON.stringify(today),before)
const late=task('1',{task_code:'DEL-10',task_name:'Fabrication and delivery of pumps',early_end_date:'2027-03-01',target_drtn_hr_cnt:'350',clndr_id:'cal'})
const procurement=schedule(late,task('2',{early_start_date:'2027-03-01'}),task('3',{early_start_date:'2027-02-28'}))
procurement.calendars={cal:{day_hr_cnt:'10'}}
procurement.traceRelationships=[
  {pred_task_id:'1',task_id:'2',pred_type:'PR_FS'},
  {pred_task_id:'1',task_id:'3',pred_type:'PR_SS'}
]
const earlier=schedule(task('99',{task_code:'DEL-10',early_end_date:'2027-02-27'}))
const item=findings(procurement,earlier,'procurement')[0]
assert.match(item.evidence,/2 calendar days later/)
assert.match(item.basis,/35 working-day/)
assert.deepEqual(item.links.map(x=>x.code),['A2'])
assert.equal(item.id,'1')
const duplicate=task('100',{task_code:'DEL-10',early_end_date:'2027-02-26'})
for (const [a,b] of [[schedule(late,duplicate),earlier],[schedule(late),schedule(duplicate,earlier.traceTasks['99'])]]){
  assert.deepEqual(findings(a,b,'procurement'),[])
}
assert.equal(findings({...schedule(late),calendars:procurement.calendars},undefined,'procurement')[0].title,'Long-lead item')
assert.equal(findings({...schedule({...late,target_drtn_hr_cnt:'349'}),calendars:procurement.calendars},undefined,'procurement').length,0)
assert.deepEqual(findings(schedule({...late,status_code:'TK_Complete'}),earlier,'procurement'),[])
const xml=(...items)=>({...schedule(...items),sourceFormat:'MS_PROJECT_XML',projectSettings:{minutes_per_day:'600'}})
const xmlNow=xml({...late,task_id:'MSP-TASK-12',task_code:'2.1',target_drtn_hr_cnt:'0',remain_drtn_hr_cnt:'0',total_float_hr_cnt:'9990'})
const xmlBefore=xml({...late,task_id:'MSP-TASK-12',task_code:'1.1',early_end_date:'2027-03-02'})
const xmlRows=check(xmlNow,xmlBefore)
assert.deepEqual(xmlRows.map(r=>r.group),['procurement'])
assert.match(xmlRows[0].evidence,/1 calendar day earlier/)
assert.match(xmlRows[0].basis,/Unique task UID/)
assert.deepEqual(check(xmlNow,schedule({...late,task_code:'2.1',early_end_date:'2027-03-02'})),[])
console.log('Activity recommendations passed')
