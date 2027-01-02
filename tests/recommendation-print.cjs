'use strict'
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript')
const React=require('react')
function load(file,imports={}){
 const code=ts.transpileModule(fs.readFileSync(require.resolve('../src/'+file),'utf8'),{
  compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}
 }).outputText
 const exports={}
 vm.runInNewContext(code,{exports,require:id=>imports[id]||{}})
 return exports
}
const api=load('lib/recommendationPrint.ts')
const {recommendationDocument:render}=api
const base={
 group:'progress',key:'p',id:'1',code:'M1',name:'Open for use',section:'Area 1',
 title:'Out-of-sequence progress',evidence:'M1 started 2026-11-15 at 08h00. A1 has an actual finish of 2026-11-15 at 17h30. The link is FS with no lag.',
 suggestion:'Check field records.',why:'Logic may be incomplete.',basis:'Submitted relationship',
 links:[{code:'A1',name:'Access <permit>',label:'FS predecessor'}]
}
const rows=Array.from({length:1912},(_,i)=>({...base,key:'p'+i,name:'Name '+i,id:String(i)}))
const tasks=new Map(rows.map(r=>[r.id,{task_code:'M1',task_name:r.name,act_start_date:'2026-11-15',act_end_date:'2026-11-17'}]))
const metrics=Array.from({length:14},(_,i)=>({label:'Measure '+i,value:'3 / 5',basis:'Source',suggestion:'Verify links',ids:['.<img>','0']}))
const data={rows,tasks,project:'Sample',version:'V1',reference:'V0',dataDate:'2026-09-01',mode:'all',metrics,partial:false,baseline:false}
const all=render(data)
assert.equal(all.title,'Schedule recommendations')
assert.equal(all.project,'Sample')
assert.equal(all.dataDate,'2026-09-01')
assert.match(all.subtitle,/V0/)
assert.match(all.body,/Name 1911/)
assert.equal(all.body.split('class="rec-link"').length-1,1912)
assert.equal(all.body.split('Check field records.').length-1,1)
assert.match(all.body,/17:30/)
assert.match(all.body,/08:00/)
assert.match(all.body,/17 Nov 2026/)
assert.match(all.body,/Access &lt;permit&gt;/)
const summary=render({...data,mode:'summary',partial:true})
assert.match(summary.body,/1,912 findings/)
assert.match(summary.body,/first matching finding/)
assert.match(summary.body,/Relationship data unavailable/)
assert.doesNotMatch(summary.body,/Name 1911/)
for(const value of ['M1 started 2026-11-15. A1 has no recorded actual finish. The link is FS with 16 h lag.',
 'M1 started 2026-11-15. A1 has no recorded actual finish. The link is FS with -16 h lag.']){
 const missing=render({...data,rows:[{...base,evidence:value}]})
 assert.match(missing.body,/Unrecorded/)
 assert(missing.body.includes(value.includes('-16')?'-16 h':'16 h'))
}
const unsafe='<script>alert("x")</script>'
const fallback=render({...data,rows:[{...base,evidence:unsafe,section:'A & B',suggestion:unsafe},
 {...base,suggestion:'Different suggestion',links:[{label:'FS predecessor',code:'A1',name:unsafe}]}]})
assert.doesNotMatch(fallback.body,/<script>/)
assert.match(fallback.body,/A &amp; B/)
assert.match(fallback.body,/&lt;script&gt;/)
assert.match(fallback.body,/Different suggestion/)
assert.match(render({...data,rows:[]}).body,/No findings/)
const dcma=render({...data,mode:'dcma',filter:'Ignored filter'})
assert.doesNotMatch(dcma.subtitle,/Ignored filter/)
assert.match(dcma.body,/Measure 13/)
assert.match(dcma.body,/&lt;img&gt;/)
assert.doesNotMatch(dcma.body,/<img>|Name 1911/)
assert.match(dcma.body,/Baseline measures require/)

// Simulate changes in the on-screen controls. Both direct printing and the
// browser's print command must get the same complete, filtered document.
let pos=0,opened
const state=[]
const hooks={useMemo:f=>f(),useState:value=>{
 const key=pos++
 if(!(key in state))state[key]=value
 return [state[key],v=>state[key]=typeof v==='function'?v(state[key]):v]
}}
const NativeReport=()=>null
const {AdviceView}=load('components/ScheduleCheck.tsx',{
 react:hooks,'react/jsx-runtime':require('react/jsx-runtime'),'lucide-react':require('lucide-react'),
 '@/lib/recommendationPrint':api,'./ReportPrint':{NativeReport,openReport:doc=>{opened=doc}}
})
function screen(){
 pos=0
 return AdviceView({...data,report:true,title:'Sample',a:{traceRelationships:[{}]},base:false})
}
function find(el,match){
 if(!React.isValidElement(el))return
 if(match(el))return el
 for(const child of React.Children.toArray(el.props.children)){
  const hit=find(child,match)
  if(hit)return hit
 }
}
function print(page){
 const doc=find(page,el=>el.type===NativeReport).props.document
 find(page,el=>el.props.className==='cqa-print-button').props.onClick()
 assert.equal(opened,doc)
 return doc
}
assert.equal(print(screen()).title,'Schedule check summary')
find(screen(),el=>el.props['aria-label']==='Print scope').props.onChange({target:{value:'all'}})
assert.match(print(screen()).body,/Name 1911/)
find(screen(),el=>el.props.type==='search').props.onChange({target:{value:'Name 1901'}})
const one=print(screen())
assert.match(one.body,/Name 1901/)
assert.doesNotMatch(one.body,/Name 1911/)
find(screen(),el=>el.props.children==='DCMA 14').props.onClick()
assert.match(print(screen()).body,/Measure 13/)
console.log('PASS | Schedule Check summary, complete filtered register, native printing, exact timestamps, escaping and DCMA 14')
