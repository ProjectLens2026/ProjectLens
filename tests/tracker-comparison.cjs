// Usage: node tests/tracker-comparison.cjs [baseline.xer update.xer]
const assert = require('node:assert/strict')
const fs = require('node:fs')
const load = require('./report-test-tools.cjs').loader()
const { trackerTasks, referenceData, buildTracker } = load('src/lib/projectTracker.ts')
const task = (code, attrs={}) => ({
  task_id:code, task_code:code, task_name:'Set equipment', task_type:'TT_Task',
  status_code:'TK_NotStart', clndr_id:'A', target_drtn_hr_cnt:'40',
  early_start_date:'2024-02-28 07:00', early_end_date:'2024-03-04 17:00',
  wbs_id:'1234', wbs_path:['Baseline','Construction','Level 2','Electrical / Power'],
  ...attrs,
})
const version = (tasks,dayHours='8') => ({
  calendars:{A:{day_hr_cnt:dayHours}},
  traceTasks:Object.fromEntries(tasks.map(t=>[t.task_id,t])),
})
const compare = (current,baseline,previous) => buildTracker({
  analysis:current, tasks:trackerTasks(current), network:new Map(),
  plan:{label:'Project',names:['All work']},
  baseline:referenceData(baseline), previous:referenceData(previous),
})
const current=version([
  task('BUY-1',{task_id:'changed',status_code:'TK_Complete',act_start_date:'2024-03-01 15:30',
    act_end_date:'2024-03-02 09:00',restart_date:'2024-03-20',reend_date:'2024-03-21',
    wbs_id:'987',wbs_path:['Update 01','Construction','Level 2','Electrical / Power']}),
  task('MOVE',{wbs_path:['Update 01','Construction','Level 3','Electrical / Power'],task_name:'Set equipment revised'}),
  task('SLASH',{wbs_path:['Update 01','Construction','Level 2','Electrical','Power']}),
  task('START',{task_type:'TT_StartMile',status_code:'TK_Complete',act_start_date:'2024-03-02'}),
  task('FINISH',{task_type:'TT_FinMile',reend_date:'2024-03-06'}),
  task('SWITCH',{task_type:'TT_Mile'}),
  task('EMPTY',{early_end_date:'',wbs_path:[],target_drtn_hr_cnt:''}),
  task('DUP-1'),task('DUP-2'),task('dup-2',{task_id:'duplicate'}),
  task('NEW'),task('NO-BL'),task('NO-LS'),
  task('',{task_id:'noCode'}),
  task('NODE',{wbs_path:undefined,wbs_id:'xx'}),
], '10')
current.wbsNodes={xx:{wbs_id:'xx',wbs_name:'Electrical / Power',full_path:['Latest','Construction','Level 2','Electrical / Power']}}
const baseline=version([
  task('buy-1'),task('MOVE'),task('SLASH'),task('START',{task_type:'TT_Mile'}),
  task('FINISH',{task_type:'TT_FinMile'}),task('SWITCH',{task_type:'TT_FinMile'}),
  task('EMPTY'),task('DUP-1'),task(' dup-1 ',{task_id:'dup-1-b'}),task('DUP-2'),
  task('OLD'),task('NO-LS'),task('NODE')
])
const previous=version([
  task('BUY-1',{status_code:'TK_Active',act_start_date:'2024-02-29 07:00',reend_date:'2024-03-05',target_drtn_hr_cnt:'42'}),
  task('NO-BL'),task('PREV-ONLY')
], '12')
const result=compare(current,baseline,previous)
const get=code=>result.rows.find(r=>r.code===code)
const r=get('BUY-1')
assert.equal(r.bl.match,'Matched')
assert.equal(r.bl.task.task_code,'buy-1')
assert.equal(r.bl.status,'Not started')
assert.equal(r.ls.status,'In progress')
assert.equal(r.bl.start,'2024-02-28')
assert.equal(r.ls.start,'2024-02-29')
assert.equal(r.start,'2024-03-01')
assert.equal(r.bl.finish,'2024-03-04')
assert.equal(r.ls.finish,'2024-03-05')
assert.equal(r.finish,'2024-03-02')
assert.equal(r.bl.deltaStart,-2)
assert.equal(r.ls.deltaStart,-1)
assert.equal(r.bl.deltaFinish,2)
assert.equal(r.ls.deltaFinish,3)
assert.equal(r.deltaBL,2)
assert.equal(r.deltaLS,3)
assert.equal(r.duration,4)
assert.equal(r.bl.duration,5)
assert.equal(r.bl.durationChange,-1)
assert.equal(r.ls.duration,3.5)
assert.equal(r.ls.durationChange,0.5)
assert.equal(r.bl.wbsChange,'Same')
assert.equal(get('NODE').bl.wbsChange,'Same')
assert.equal(get('MOVE').bl.wbsChange,'Changed')
assert.equal(get('MOVE').bl.renamed,true)
assert.equal(get('SLASH').bl.wbsChange,'Changed')
assert.equal(get('START').bl.deltaStart,-3)
assert.equal(get('START').bl.deltaFinish,null)
assert.equal(get('START').bl.typeChanged,false)
assert.equal(get('START').deltaBL,-3)
assert.equal(get('FINISH').bl.deltaStart,null)
assert.equal(get('FINISH').deltaBL,-2)
assert.equal(get('SWITCH').bl.typeChanged,true)
assert.equal(get('SWITCH').deltaBL,null)
assert.equal(get('SWITCH').bl.deltaFinish,null)
assert.equal(get('SWITCH').bl.deltaStart,null)
assert.equal(get('EMPTY').bl.durationChange,null)
assert.equal(get('EMPTY').bl.deltaFinish,null)
assert.equal(get('EMPTY').bl.wbsChange,'Unknown')
assert.equal(get('NO-LS').bl.match,'Matched')
assert.equal(get('NO-LS').ls.match,'New ID')
assert.equal(get('NO-LS').added,true)
assert.equal(get('NO-BL').bl.match,'New ID')
assert.equal(get('NO-BL').ls.match,'Matched')
assert.equal(get('NO-BL').added,false)
assert.equal(get('NEW').bl.match,'New ID')
assert.equal(get('NEW').bl.deltaEvent,null)
for(const r of result.rows.filter(r=>r.code.startsWith('DUP')||!r.code)){
  assert.equal(r.bl.match,'Ambiguous')
  assert.equal(r.bl.deltaStart,null)
  assert.equal(r.bl.task,undefined)
}
assert.equal(result.absent.length,2)
assert.ok(result.absent.some(x=>x.from==='Baseline'&&x.task.task_code==='OLD'))
assert.ok(result.absent.some(x=>x.from==='Previous'&&x.task.task_code==='PREV-ONLY'))
assert.equal(compare(current).rows[0].bl.match,'No reference')
assert.equal(compare(current).rows[0].ls.match,'No reference')
assert.equal(referenceData(previous).get('BUY-1').task_name,'Set equipment')
console.log('PASS activity ID comparisons, date endpoints, work calendars, WBS ancestry and ambiguous IDs')

if(process.argv.length===4){
  const {parseXER,analyzeXER}=load('src/lib/xerParser.ts')
  const [bl,cu]=process.argv.slice(2).map(p=>analyzeXER(parseXER(fs.readFileSync(p,'latin1'))))
  const {rows,absent}=compare(cu,bl)
  const counts={matched:0,newIDs:0,ambiguous:0,missing:absent.length,later:0,earlier:0,unchanged:0}
  for(const r of rows){
    if(r.bl.match==='Matched'){
      counts.matched++
      if(r.bl.deltaEvent===0) counts.unchanged++
      if(r.bl.deltaEvent<0) counts.later++
      if(r.bl.deltaEvent>0) counts.earlier++
    }else if(r.bl.match==='New ID') counts.newIDs++
    else counts.ambiguous++
  }
  assert.equal(counts.matched+counts.newIDs+counts.ambiguous,rows.length)
  console.log('Verified paired XERs',counts)
}
