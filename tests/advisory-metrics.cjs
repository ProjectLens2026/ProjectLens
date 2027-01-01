const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const ts = require('typescript')
function load(name, imports = {}) {
  const source = fs.readFileSync(path.join(__dirname, '../src/lib', name + '.ts'), 'utf8')
  const compiled = ts.transpileModule(source, {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
    reportDiagnostics: true,
  })
  assert.deepEqual(compiled.diagnostics, [])
  const out = {}
  Function('exports', 'require', compiled.outputText)(out, id => {
    assert.ok(Object.hasOwn(imports, id), id)
    return imports[id]
  })
  return out
}
const {advisoryMetrics: run} = load('advisoryMetrics', {'./sourceScheduleDate': load('sourceScheduleDate')})
const task = (id, extra = {}) => ({
  task_id: id, task_code: id, task_type:'TT_Task', status_code:'TK_NotStart',
  total_float_hr_cnt:'4', remain_drtn_hr_cnt:'2', clndr_id:'A', cstr_type:'',
  early_start_date:'2027-01-10', early_end_date:'2027-01-12',
  act_start_date:'', act_end_date:'', ...extra,
})
const done = (id, date) => task(id, {status_code:'TK_Complete', act_start_date:'2027-01-01', act_end_date:date})
const link = (from,to,lag,type='FS') => ({pred_task_id:from, task_id:to, lag_hr_cnt:lag, pred_type:'PR_'+type})
const update = {
  dataDate:'2027-01-10', calendars:{A:{day_hr_cnt:'10'}},
  traceTasks:{
    a:task('a',{total_float_hr_cnt:'-8', early_start_date:'2027-01-09', remain_drtn_hr_cnt:'441'}),
    b:task('b',{total_float_hr_cnt:'440', remain_drtn_hr_cnt:'440', cstr_type2:'CS_MSON'}),
    c:task('c',{total_float_hr_cnt:'441'}), d:done('d','2027-01-11'),
    e:task('e',{total_float_hr_cnt:'', remain_drtn_hr_cnt:'', act_start_date:'2027-01-01', status_code:'TK_Active'}),
    f:task('f',{task_type:'TT_LOE'}), g:task('g',{task_type:'TT_Mile'}), h:task('h',{task_type:'TT_WBS'}),
  },
  traceRelationships:[
    link('g','a',0),link('a','b',-8,'SS'),link('b','c',8), link('c','d','','FF'),
    link('x','a',-1),link('f','g',-12),
  ],
}
const original = JSON.stringify(update)
const metrics = run(update)
assert.equal(JSON.stringify(update),original)
assert.equal(metrics.length,14)
assert.deepEqual(metrics.slice(0,9).map(m=>m.value.split(' · ')[0]),
  ['1 / 4','1 / 3','1 / 3','2 / 4','1 / 4','1 / 3','1 / 3','1 / 3','2 / 5'])
assert.deepEqual(metrics[0].ids,['e'])
assert.deepEqual(metrics[5].ids,['c'])
assert.deepEqual(metrics[8].ids,['a','d'])
assert.ok(metrics.slice(9).every(m=>m.value==='Not evaluated'))
assert.ok(metrics.every(m=>!/[;:]/.test(m.label+m.basis+m.suggestion)))
assert.ok(run(null).every(m=>m.value==='Not evaluated'))
assert.ok(run({...update,tablesPresent:['TASK']}).slice(0,4).every(m=>m.value==='Not evaluated'))
assert.match(run({...update,tablesPresent:['TASK','TASKPRED','TASKRSRC']})[9].basis,/not retained/)
assert.equal(run({...update,projectSettings:{last_recalc_date:''}})[8].value,'Not evaluated')
assert.equal(run({...update,calendars:{}})[5].value,'Not evaluated')
assert.equal(run({...update,calendars:{}})[6].value,'1 / 3 · 33.3%')
const parsedXml = {...update,sourceFormat:'MS_PROJECT_XML',projectSettings:{minutes_per_day:600},
  traceTasks:{a:task('a',{total_float_hr_cnt:'9990',remain_drtn_hr_cnt:'0',cstr_type:'CS_MANDFIN'}),b:task('b',{total_float_hr_cnt:'0'})}}
assert.equal(run(parsedXml)[5].value,'Not evaluated')
assert.equal(run(parsedXml)[7].value,'0 / 1 · 0.0%')
assert.equal(run(parsedXml)[4].value,'1 / 2 · 50.0%')
const bl = {dataDate:'2026-12-01',traceTasks:{
  j:task('01',{task_code:'A',early_end_date:'2027-01-05'}),k:task('02',{task_code:'B',early_end_date:'2027-01-10'}),
  l:task('03',{task_code:'C'}), m:task('04',{task_code:'D',early_end_date:'2027-01-01'}),
}}
const cu = {dataDate:'2027-01-10',traceTasks:{
  A:done('A','2027-01-06'),B:task('B'),C:done('C','2027-01-09'),New:done('New','2027-01-08'),
}}
const comparison = run(cu,bl)
assert.deepEqual(comparison[10].ids,['A','B'])
assert.equal(comparison[10].value,'2 / 2 · 100.0%')
assert.equal(comparison[13].value,'1.00')
assert.deepEqual(comparison[13].ids,['B'])
assert.match(comparison[13].basis,/Matched 3 of 4/)
assert.equal(run(cu,{...bl,dataDate:cu.dataDate})[13].value,'Not evaluated')
const dup = run({...cu,traceTasks:{...cu.traceTasks,dupe:task('dupe',{task_code:'A'})}},bl)
assert.deepEqual(dup[10].ids,['B'])
assert.equal(dup[13].value,'1.00')
assert.equal(run(parsedXml,bl)[13].value,'Not evaluated')
const many = Array.from({length:360}, (_,i)=>task('id'+i,{total_float_hr_cnt:'-7'}))
const sample=run({...update,traceTasks:many})[6]
assert.equal(sample.ids.length,12)
assert.equal(sample.value,'360 / 360 · 100.0%')
console.log('PASS advisory coverage, distinct logic, internal links, working time, XML placeholders, baseline scope and unavailable checks')
