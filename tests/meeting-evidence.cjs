// Local render tests. Optional arguments are an earlier and a selected XER.
const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript')
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server')
const path=require('node:path')
for(const ext of ['.ts','.tsx'])require.extensions[ext]=(mod,fileName)=>mod._compile(ts.transpileModule(
  fs.readFileSync(fileName,'utf8').replace(/from '@\//g,"from '../"),{
    fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX}
  }).outputText,fileName)
const {buildTracker,referenceData}=require('../src/lib/projectTracker')
const {trackerNetwork}=require('../src/lib/trackerLogic')
const {parseXER,analyzeXER}=require('../src/lib/xerParser')
const {evidencePath,predecessorChanges,eventChange,movement,linkedHeading}=require('../src/lib/meetingEvidence')
const {meetingFindings}=require('../src/lib/meetingFindings')
const MeetingEvidence=require('../src/components/MeetingEvidence').default
const opts={versionLabel:'Submission six',referenceLabel:'Submission four',comparison:true}
const render=(item,input,more={})=>{
  const html=renderToStaticMarkup(React.createElement(MeetingEvidence,{p:{canEdit:true},item,input,...more}))
  assert.doesNotMatch(html,/Invalid Date|NaN|undefined/)
  return html
}
const task=(id,name,extra={})=>({task_id:id,task_name:name,task_code:id,task_type:'TT_Task',early_start_date:'2027-01-01',
  early_end_date:'2027-01-23',status_code:'TK_NotStart',target_drtn_hr_cnt:'16',total_float_hr_cnt:'0',...extra})
const traceTasks={a:task('a','RFI 50 for Section 1'),b:task('b','Delivery of Doors - Section 1'),
  c:task('c','Delivery of Doors - Section 2'),d:task('d','Opening - Section 2',{task_type:'TT_FinMile'})}
const traceRelationships=['ab','ac','cd'].map(([from,to])=>({pred_task_id:from,task_id:to,pred_type:'PR_FS',lag_hr_cnt:'0'}))
const analysis={traceTasks,traceRelationships}
const tracker=buildTracker({analysis,tasks:Object.values(traceTasks),network:trackerNetwork(analysis),plan:{label:'Section',names:['Section 1','Section 2']},
 baseline:referenceData({traceTasks:{d:{...traceTasks.d,early_end_date:'2027-01-13'}}})})
const [a,b,c,d]=tracker.rows
const sample={row:a,kind:'scope',path:[a,c,d],linked:[b,c],checkIds:['c'],title:'RFI 50',audience:'gc',question:'Why is the second section linked?',detail:'Check both sections.'}
const input={tracker,...opts}
const scope=render(sample,input)
assert.match(scope,/Linked doors deliveries/)
assert.match(scope,/Opening moved 10 calendar days later/)
assert.match(scope,/Section 2/)
assert.match(scope,/>Verify</)
assert.match(scope,/Add to agenda/)
assert.equal(evidencePath(sample).allFS,true)
assert.equal(evidencePath({...sample,path:[a,d]}),undefined)
assert.equal(evidencePath({...sample,path:[a,c,a]}),undefined)
assert.equal(evidencePath({...sample,removed:true}),undefined)
assert.equal(eventChange(d,false),null)
assert.equal(eventChange({...d,bl:{...d.bl,typeChanged:true}},true),null)
assert.equal(movement(-2),'2 d later')
assert.equal(movement(1),'1 d earlier')
assert.equal(movement(0),'On date')
assert.equal(movement(null),'—')
assert.equal(linkedHeading([]),'Linked activities')
const relItem={...sample,kind:'relationship',row:d,path:undefined}
const relInput={...input,reference:{...analysis,traceRelationships:[{task_id:'d',pred_task_id:'c',pred_type:'PR_SS',lag_hr_cnt:'24'}]}}
assert.deepEqual(predecessorChanges(relItem,relInput),[{code:'C',prior:'SS · 24 h',current:'FS · 0 h'}])
assert.match(render(relItem,relInput),/SS · 24 h/)
const absent=render({...sample,kind:'removed',removed:true},input)
assert.doesNotMatch(absent,/Open in tracker|Trace</)
assert.match(absent,/Check the missing activity/)
const generic=render({...sample,kind:'logic',path:undefined}, {...input,comparison:false},{p:{canEdit:false}})
assert.match(generic,/No comparison schedule selected/)
assert.match(generic,/Successors · 2/)
assert.doesNotMatch(generic,/Submission four|Add to agenda/)
assert.match(render(sample,{...input,comparison:false},{chosen:true}),/On agenda/)
console.log('PASS meeting evidence, confirmed links, movement, owner access, missing and unphased schedules')
if(process.argv[2]&&process.argv[3]){
  const [reference,analysis]=process.argv.slice(2,4).map(file=>analyzeXER(parseXER(fs.readFileSync(path.resolve(file),'latin1'))))
  const {varianceRows}=require('../src/lib/milestoneVariance')
  const rows=varianceRows(analysis,reference)
  const realInput={...opts,reference,tracker:{rows,absent:[],dd:analysis.dataDate}}
  const items=meetingFindings(realInput)
  const examples=new Map()
  for(const point of items)if(!examples.has(point.kind))examples.set(point.kind,point)
  for(const item of examples.values()){
    const html=render(item,realInput)
    console.log('Rendered',item.kind,item.row.code,html.length)
    if(item.path?.length)assert.ok(evidencePath(item))
  }
}
