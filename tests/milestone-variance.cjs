// node tests/milestone-variance.cjs. Synthetic schedules only.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (mod, p) => mod._compile(ts.transpileModule(fs.readFileSync(p, 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020}
}).outputText, p)
const {
  register, varianceRows, validColumns, resolveSelection, variance, summaryText, activeSchedules, defaultBase, date, num
} = require('../src/lib/milestoneVariance')

const task = (id, code, name, kind, attrs={}) => ({
  task_id: id, task_code: code, task_name: name, task_type: kind,
  wbs_path: ['Harbour improvements', 'Pier11'], clndr_id: 'work',
  early_start_date: '2028-02-05', early_end_date: '2028-04-05',
  total_float_hr_cnt: '-15', status_code: 'TK_NotStart', ...attrs
})
const analysis = (...tasks) => ({
  dataDate: '2028-02-08', calendars: {work:{day_hr_cnt:'10'}},
  traceTasks: Object.fromEntries(tasks.map(t=>[t.task_id,t]))
})
const current = analysis(
  task('201','P-1','Open to crews - Pier11','TT_Mile', {
    act_start_date:'2028-03-01 06:45',restart_date:'2028-02-20',status_code:'TK_Complete'
  }),
  task('202','P-2','Open to crews - Pier12','TT_StartMile', {
    wbs_path:['Harbour improvements','Pier12'],restart_date:'2028-03-02 07:00'
  }),
  task('203','P-3','Waterproofing accepted - Pier11','TT_FinMile', {reend_date:'2028-03-04'}),
  task('204','P-4','Waterproofing accepted - Pier11','TT_Task',{target_drtn_hr_cnt:'0'}),
  task('205','P-5','Inspection','TT_FinMile', {act_end_date:'2028-04-04',status_code:'TK_Complete'}),
  task('206','P-6','Site returned','TT_FinMile', {early_end_date:''})
)
const baseline = analysis(
  task('101','P-1','Previous name','TT_StartMile', {early_start_date:'2028-02-28'}),
  task('102','P-2','Open to crews - Pier12','TT_Mile',{early_start_date:'2028-03-03'}),
  task('103','P-3','Waterproofing accepted - Pier11','TT_FinMile',{early_end_date:'2028-03-03'}),
  task('105','P-5','Inspection','TT_FinMile',{early_end_date:'2028-04-04'})
)
const rows = varianceRows(current, baseline)
const reg = register(rows)
const event = (reg,code) => reg.all.find(m=>m.id===code)
assert.equal(reg.all.length,5,'Only native P6 milestone activity types are detected')
assert.deepEqual(reg.groups.get('Open to crews').map(m=>m.phase).sort(),['Pier11','Pier12'])
const a=event(reg,'P-1'), b=event(reg,'P-2'), c=event(reg,'P-3')
assert.equal(a.kind,'Start')
assert.equal(a.current,'2028-03-01')
assert.equal(a.baseline,'2028-02-28','Start types are equivalent and matched by activity code')
assert.equal(variance(a),-2,'Leap day is included')
assert.equal(summaryText(a),'2 days late')
assert.equal(a.tf,-1.5,'Working-day float stays separate from calendar-day variance')
assert.equal(b.current,'2028-03-02')
assert.equal(variance(b),1)
assert.equal(summaryText(b),'1 day early')
assert.equal(c.kind,'Finish')
assert.equal(c.current,'2028-03-04')
assert.equal(variance(c),-1)
assert.equal(summaryText(event(reg,'P-5')),'On time')
assert.ok(event(reg,'P-6').issue)
assert.equal(variance(event(reg,'P-6')),null)
assert.equal(variance(event(register(varianceRows(current)),'P-1')),null)
const newOnly=analysis(task('777','U-78','Inspection','TT_FinMile'))
const newEvent=register(varianceRows(newOnly,baseline)).all[0]
assert.equal(newEvent.row.bl.match,'New ID','Same name with a new ID cannot match')
assert.equal(variance(newEvent),null)
assert.deepEqual(validColumns(undefined,register([])),[])
assert.deepEqual(validColumns(['Missing'],reg),reg.suggested)
assert.deepEqual(validColumns(['Missing',c.type,c.type,b.type],reg),[c.type,b.type])
const phaseTypes=Array.from({length:18},(_,n)=>'Handover '+(n+1))
const fullPhase=register(varianceRows(analysis(...phaseTypes.map((type,n)=>
  task(String(n+1),'H-'+n,type+' - Pier11','TT_FinMile')))))
assert.equal(fullPhase.groups.size,phaseTypes.length)
assert.deepEqual(validColumns(undefined,fullPhase),fullPhase.families.slice(0,3),'Initially suggest three types')
const allTypes=phaseTypes.slice().reverse()
assert.deepEqual(validColumns(allTypes,fullPhase),allTypes,'Keep the entire phase in the chosen order')
const custom=allTypes.slice(2,9)
assert.deepEqual(validColumns([custom[0],'Removed',...custom,custom[2]],fullPhase),custom,
  'Skip missing and repeated labels without truncating a custom selection')

// Each phase has all six types, but the reviewer chose a different three in each.
const checks=['Access','Power','Inspection','Training','Testing','Closeout']
const pierTasks=[10,2].flatMap(pier=>
  checks.map((name,j)=>task(String(pier*10+j),'P'+pier+'-'+j,name+' - Pier'+pier,'TT_FinMile',{
    wbs_path:['Harbour improvements','Pier'+pier],
    early_end_date:'2028-04-'+[26,22,28,12,16,14][j]
  })))
const sharedTypes=register(varianceRows(analysis(...pierTasks)))
const picks=['P10-1','P2-2','P10-5','P2-0','P10-3','P2-4'].map(id=>event(sharedTypes,id).key)
const chosen=resolveSelection(sharedTypes,{columns:checks,eventKeys:[...picks,picks[0],'p6:REMOVED']})
assert.deepEqual(chosen.selected.map(m=>m.id),['P2-4','P2-0','P2-2','P10-3','P10-5','P10-1'],
  'Order exact events by phase number and then by event date without including matching types elsewhere')
assert.deepEqual(resolveSelection(sharedTypes,{eventKeys:picks}).selected,chosen.selected)
for(const eventKeys of [[],['p6:REMOVED']]){
  assert.deepEqual(resolveSelection(sharedTypes,{columns:checks,eventKeys}).selected,[],
    'An empty or unmatched event selection must never select other milestones')
}
const legacy=resolveSelection(sharedTypes,{columns:['Power','Access']})
assert.deepEqual(legacy.columns,['Power','Access'])
assert.deepEqual(legacy.selected.map(m=>m.id).sort(),['P10-0','P10-1','P2-0','P2-1'],
  'Existing type selections still include all matching phases')

// P6 often repeats a phase at a title boundary without any separator.
const phaseTask=(n,name,code='G-'+n)=>task(code,code,name,'TT_FinMile',{
  wbs_path:['Harbour improvements','Milestones','Phase '+n+' milestones']
})
const phaseRows=varianceRows(analysis(
  phaseTask(2,'Phase 2 Permit granted'),
  phaseTask(3,'Phase 03 Permit granted'),
  phaseTask(4,'Permit granted Phase 4'),
  phaseTask(10,'Phase 10 Permit granted'),
  phaseTask(2,'Phase 2 Site access','G-2A'),
  phaseTask(3,'Phase 3 Site access','G-3A')
))
const phased=register(phaseRows)
assert.equal(phased.groups.size,2)
assert.deepEqual(resolveSelection(phased,{columns:['Permit granted']}).selected.map(m=>m.phase),
  ['Phase 2','Phase 3','Phase 4','Phase 10'])
assert.equal(event(phased,'G-3').name,'Phase 03 Permit granted','Raw P6 name is unchanged')
const original={columns:['Phase 03 Permit granted','Phase 2 Site access','Permit granted Phase 4']}
const converted=resolveSelection(phased,original,false)
assert.deepEqual(converted.selected.map(m=>m.id),['G-2A','G-3','G-4'])
assert.deepEqual(converted.columns,['Site access','Permit granted'])
assert.deepEqual(resolveSelection(phased,{eventKeys:converted.eventKeys}).selected,converted.selected)
assert.equal(original.eventKeys,undefined,'A view must not change saved project settings')
assert.deepEqual(resolveSelection(phased,{columns:['Phase 20 Permit granted']}).selected,[],
  'A phase missing from this submission must not fall back to other phases')
assert.deepEqual(resolveSelection(phased,{}).columns,phased.suggested)
assert.deepEqual(resolveSelection(phased,{columns:['Missing']},false).selected,[])
assert.deepEqual(resolveSelection(phased,{},false).selected,[])
assert.deepEqual(resolveSelection(phased,{...original,eventKeys:[]},false).selected,[])
const renamed=register(phaseRows,{groups:{'G-3':{phase:'Phase 3',type:'Phase 3 My own title'}}})
assert.equal(event(renamed,'G-3').type,'Phase 3 My own title','Keep explicit display choices')
const duplicateRows=varianceRows(analysis(phaseTask(2,'Phase 2 Access'),phaseTask(2,'Access','G-2B')))
const sameCell=register(duplicateRows)
assert.equal(sameCell.groups.size,2,'Equal normalized names in the same phase cannot overwrite each other')
assert.deepEqual(resolveSelection(sameCell,{columns:['Phase 2 Access']}).selected.map(m=>m.id),['G-2'])
const unphased=varianceRows(analysis(task('701','U-1','Project launch','TT_Mile',{wbs_path:['Contracts']})))
assert.equal(event(register(unphased),'U-1').type,'Project launch')
assert.deepEqual(register(unphased).phases,['Project'])
const manual={...phaseRows[0],phase:'Phase 2'}
for(const label of ['Phase 20 Sign-off','Phase 2B Sign-off','Confirm Phase 2 sign-off','Phase 2']){
  const view=register([{...manual,t:{...manual.t,task_name:label}}])
  assert.equal(view.all[0].type,label,'Only complete phase prefixes or suffixes are stripped')
}

const saved = {groups:{'P-1':{phase:'Custom section',type:'Ready for occupancy'}}}
const customized = register(rows,saved)
assert.equal(event(customized,'P-1').phase,'Custom section')
assert.equal(event(customized,'P-1').type,'Ready for occupancy')
assert.equal(event(customized,'P-1').name,'Open to crews - Pier11')
assert.equal(event(register(rows),'P-1').phase,'Pier11','Project choices do not leak to other views')
const planned=varianceRows(current,undefined,{trackerPlan:{
  label:'District',names:['West bank','East bank'],overrides:{'P-1':'West bank'}
}})
assert.equal(event(register(planned),'P-1').phase,'West bank')
assert.equal(num(null),'—')
assert.equal(num(-7),'−7')
assert.equal(num(4),'+4')
assert.equal(date('2028-02-29',true),'29 Feb 2028')

const conflict = analysis(
  task('301','T-1','Readiness','TT_FinMile'),
  task('302','T-1','Readiness','TT_FinMile'),
  task('303','T-2','Readiness','TT_FinMile'),
  task('304','T-3','Readiness','TT_FinMile'),
  task('305','T-4','Readiness','TT_Mile'),
  task('306','','Readiness','TT_FinMile')
)
const before = analysis(
  task('401','T-2','Readiness','TT_Mile'),
  task('402','T-3','Readiness','TT_FinMile'),
  task('403','T-3','Readiness','TT_FinMile'),
  task('404','T-4','Readiness','TT_Task')
)
const conflicts = register(varianceRows(conflict,before))
assert.equal(conflicts.all.length,6,'All ambiguous IDs remain inspectable')
assert.equal(new Set(conflicts.all.map(m=>m.key)).size,6)
assert.equal(new Set(conflicts.all.map(m=>JSON.stringify([m.phase,m.type]))).size,6)
for (const m of conflicts.all) {
  assert.ok(m.issue)
  assert.equal(variance(m),null)
}

const version=(id,scheduleType,dataDate,extra={})=>({id,scheduleType,dataDate,...extra})
const older=version('base','baseline','2028-01-01'), newer=version('second','rebaseline','2028-02-01')
const active=version('current','update','2028-03-01')
const versions=activeSchedules({versions:[
  older, version('old','baseline','2028-02-12',{archivedAt:'y'}),
  version('cut','update','2028-03-03',{deletedAt:'y'}), active,
  version('study','fragnet','2028-03-02'), newer
]})
assert.deepEqual(versions,[active,newer,older])
assert.equal(defaultBase(versions,active),newer)
assert.equal(defaultBase(versions,active,older.id),older)
assert.equal(defaultBase(versions,active,'old'),newer)
assert.equal(defaultBase(versions,newer,newer.id),older)
assert.equal(defaultBase(versions,older),undefined)
console.log('PASS milestone detection, configurable groups, event dates, missing and ambiguous IDs, comparisons and reference selection')
