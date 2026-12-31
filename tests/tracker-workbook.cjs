// Run with Node. Optional positional arguments are a baseline XER and an update XER.
const fs = require('node:fs')
const assert = require('node:assert/strict')
const ts = require('typescript')
require.extensions['.ts'] = (mod,p) => mod._compile(ts.transpileModule(fs.readFileSync(p,'utf8'), {
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}
}).outputText,p)
const {wbsTree}=require('../src/lib/trackerWbs')
const {trackerNetwork}=require('../src/lib/trackerLogic')
const {buildTracker,trackerTasks,referenceData}=require('../src/lib/projectTracker')
const {trackerSheets}=require('../src/lib/trackerWorkbook')
const {createOverviewXlsx}=require('../src/lib/overviewXlsx')
const {parseXER,analyzeXER}=require('../src/lib/xerParser')
const field=(sheet,index,title)=>{
  const column=sheet.headers.indexOf(title)
  assert.notEqual(column,-1,'Missing '+title)
  return sheet.rows[index][column]
}
const serial=day=>({value:Date.parse(day)/86400000+25569,format:'date'})
const plan={label:'Wing',names:['WBS','Changes','Trace']}
const make=(analysis,bl,ls)=>{
  const tasks=trackerTasks(analysis)
  const tree=wbsTree(analysis,tasks)
  const track=buildTracker({analysis,tasks,plan,network:trackerNetwork(analysis),baseline:referenceData(bl),previous:referenceData(ls)})
  return {tree,...track}
}
const task=(id,code,wbs,start,finish,extra={})=>({
  task_id:id,task_code:code,task_name:'=SUM(A1)',task_type:'TT_Task',wbs_id:wbs,clndr_id:'1',status_code:'TK_NotStart',
  early_start_date:start,early_end_date:finish,target_drtn_hr_cnt:'24',...extra
})
const source=(...ts)=>({
  traceTasks:Object.fromEntries(ts.map(t=>[t.task_id,t])),dataDate:'2027-04-01',calendars:{1:{day_hr_cnt:'8'}}
})
const n=(wbs_id,parent_wbs_id,wbs_name,wbs_short_name,seq_num=1)=>({wbs_id,parent_wbs_id,wbs_name,wbs_short_name,seq_num})
const path=['Site','Construction','Floor A','West','Plant','Equipment','Electrical']
const active=source(
  task('a','A','7','2027-04-10','2027-04-20',{wbs_path:path}),
  task('b','B','6','2027-04-12','2027-04-15',{wbs_path:path.slice(0,6)}),
  task('c','C','8','2027-04-01','2027-09-01'),
  task('m','M','7','2027-04-18','',{task_type:'TT_Mile'}),
  task('d','D','9','2027-05-10','2027-06-20'),
)
active.wbsNodes={
  1:n('1','','Site','S'),2:n('2','1','Construction','C'),3:n('3','2','Floor A','A'),
  4:n('4','3','West','W'),5:n('5','4','Plant','P'),6:n('6','5','Equipment','E'),
  7:n('7','6','Electrical','EL',3),8:n('8','6','Mechanical','ME',1),
  9:n('9','1','Electrical','EL',2),10:n('10','6','No work','NW',2),
}
const base=source(
  task('z','A','22','2027-04-08','2027-04-13',{wbs_path:['Original','Other'],target_drtn_hr_cnt:'16'}),
  task('b','B','6','2027-04-08','2027-04-14',{wbs_path:['Original',...path.slice(1,6)]}),
  task('m','M','7','2027-04-17','',{task_type:'TT_Mile'}),
  task('f','F','6','2027-03-01','2028-01-01'),
)
const previous=source(task('prev','A','7','2027-04-11','2027-04-22',{wbs_path:path}))
const {rows,tree,absent}=make(active,base,previous)
const trace={name:'Trace',headers:['ID'],rows:[['A']],notes:[]}
const exportView=(items,reference,scope)=>trackerSheets(items,plan,absent,['Input dates from source'],[],{
  tree,reference,scope,extraSheets:[trace],
})
const sheets=exportView(rows,'bl')
const wbs=sheets.find(s=>s.name==='WBS'),changes=sheets.find(s=>s.name==='Changes')
assert.deepEqual(sheets.slice(0,4).map(s=>s.name),['Overview','WBS','Changes','Trace'])
assert.ok(['WBS (2)','Changes (2)','Trace (2)'].every(name=>sheets.some(s=>s.name===name)))
assert.equal(new Set(sheets.map(s=>s.name.toLowerCase())).size,sheets.length)
assert.deepEqual(wbs.rows.map((_,i)=>field(wbs,i,'WBS ID')),['1','2','3','4','5','6','8','10','7','9'])
assert.equal(field(wbs,0,'Total activities'),5)
assert.equal(field(wbs,5,'Direct activities'),1)
assert.equal(field(wbs,5,'Total activities'),4)
assert.equal(field(wbs,7,'Total activities'),0)
assert.equal(field(wbs,5,'Matched IDs'),3)
assert.equal(field(wbs,5,'Changed WBS paths'),1)
assert.equal(field(wbs,5,'Start pairs'),3)
assert.equal(field(wbs,5,'Finish pairs'),2)
assert.equal(field(wbs,5,'Start Δ (CD)'),-2)
assert.equal(field(wbs,5,'Finish Δ (CD)'),-6)
assert.deepEqual(field(wbs,5,'Earliest start'),serial('2027-04-01'))
assert.deepEqual(field(wbs,5,'Latest finish'),serial('2027-09-01'))
assert.deepEqual(field(wbs,5,'Baseline paired finish'),serial('2027-04-14'))
assert.deepEqual(field(wbs,5,'Current paired finish'),serial('2027-04-20'))
assert.equal(field(wbs,8,'WBS code path'),'S / C / A / W / P / E / EL')
assert.equal(field(wbs,8,'Level 7'),'Electrical')
assert.equal(field(wbs,9,'Level 7'),null)
assert.equal(field(changes,0,'Level 7'),'Electrical')
assert.equal(field(changes,0,'Baseline WBS'),'Original / Other')
assert.equal(field(changes,0,'Baseline start Δ (CD)'),-2)
assert.equal(field(changes,0,'Baseline finish Δ (CD)'),-7)
assert.equal(field(changes,0,'Previous finish Δ (CD)'),2)
assert.equal(field(changes,0,'Baseline duration change (WD)'),1)
assert.equal(field(changes,2,'Baseline match'),'New ID')
assert.equal(field(changes,2,'Baseline finish Δ (CD)'),null)
assert.equal(field(changes,3,'Baseline finish Δ (CD)'),null)
assert.equal(field(changes,3,'Baseline start Δ (CD)'),-1)
const subset=exportView(rows.slice(0,1),'ls','6')
const subWbs=subset.find(s=>s.name==='WBS')
assert.equal(subWbs.rows.length,4)
assert.equal(field(subWbs,0,'WBS ID'),'6')
assert.equal(field(subWbs,0,'Total activities'),1)
assert.equal(field(subWbs,0,'Finish Δ (CD)'),2)
assert.equal(field(subWbs,1,'Finish Δ (CD)'),null)
assert.equal(field(subset.find(s=>s.name==='Absent'),0,'Activity ID'),'F')
assert.throws(()=>exportView(rows,'bl','7'),/outside/)
assert.throws(()=>exportView(rows,'bl','UNKNOWN'),/Choose a WBS/)
const standard=trackerSheets(rows,plan,absent,[])
assert.equal(standard[1].name,'WBS')
const raw=Buffer.from(createOverviewXlsx(sheets))
assert.equal(raw.slice(0,2).toString(),'PK')
assert.ok(raw.includes(Buffer.from('=SUM(A1)')))
assert.ok(!raw.includes(Buffer.from('<f>')))
console.log('PASS WBS order, levels, scoped totals, paired dates, milestones, changes, reserved names and Excel output')
if (process.argv.length>=4) {
  const load=p=>analyzeXER(parseXER(fs.readFileSync(p,'latin1')))
  const real=make(load(process.argv[3]),load(process.argv[2]))
  const book=trackerSheets(real.rows,plan,real.absent,[],[],{tree:real.tree,reference:'bl'})
  const hierarchy=book.find(s=>s.name==='WBS')
  assert.equal(hierarchy.rows.length,real.tree.order.length)
  for (let i=0;i<real.tree.order.length;i++) {
    const node=real.tree.nodes.get(real.tree.order[i])
    assert.equal(field(hierarchy,i,'Total activities'),node.total)
    assert.equal(field(hierarchy,i,'Direct activities'),node.direct.length)
  }
  const activitySheet=book.find(s=>s.name==='Changes')
  assert.equal(activitySheet.rows.length,real.rows.length)
  assert.ok(activitySheet.headers.includes('Level '+real.tree.depth))
  const bytes=createOverviewXlsx(book)
  console.log('Verified',hierarchy.rows.length,'nodes and',real.rows.length,'activities in',bytes.length,'bytes')
}
