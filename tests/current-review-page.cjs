const assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript')
const React = require('react'), {renderToStaticMarkup:render} = require('react-dom/server')
const read = file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8')
const source = read('src/app/dashboard/approval/page.tsx')
assert.match(source,/<ScheduleCheck\b/)
assert.doesNotMatch(source,/VersionDecisionPanel|CommentRegisterPanel|SchedulerReportWriter/)
assert.match(read('src/app/dashboard/reports/writer/page.tsx'),/<SchedulerReportWriter\b/)
assert.match(read('src/app/dashboard/reports/page.tsx'),/reports\/writer/)
const jsx = read('src/components/ScheduleCheck.tsx')
const compiled = ts.transpileModule(jsx,{reportDiagnostics:true,compilerOptions:{
  target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}})
assert.deepEqual(compiled.diagnostics,[])
const docModule = {}
vm.runInNewContext(ts.transpileModule(read('src/lib/recommendationPrint.ts'),{compilerOptions:{
  target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText,{exports:docModule})
const code = {}
vm.runInNewContext(compiled.outputText,{exports:code, require(id) {
  if(['react','react/jsx-runtime','lucide-react'].includes(id)) return require(id)
  if(id==='./ReportPrint') return {NativeReport:({document})=>{assert.equal(document.title,'Schedule check summary');return null}}
  if(id==='@/lib/recommendationPrint') return docModule
  if(id==='next/link'||id.startsWith('./')||id.startsWith('@/lib')) return {}
  throw Error(id)
}})
const row={key:'a',id:'1',code:'S-01',name:'Install supports',group:'logic',section:'Construction',
  title:'Missing links',evidence:'No incoming relationship.',basis:'Current file',why:'A start may move.',
  suggestion:'Verify the release before installation.',links:[{code:'R-11',name:'Site release',label:'Earlier file'}]}
const props={rows:[row],tasks:new Map([['1',{early_start_date:'2027-01-04'}]]),reference:'BL · 2026-11-02',
  a:{traceRelationships:[{}]},metrics:[],base:true,title:'Tower · Update · 2026-12-18'}
for (const report of [true,false]) {
  const text=render(React.createElement(code.AdviceView,{...props,report}))
  for(const value of ['Print / Save PDF','Install supports','Site release','2027-01-04','CPMreview recommends','Finding details',row.evidence,row.why,row.suggestion]){
    assert.ok(text.includes(value),value)
  }
  assert.doesNotMatch(text,/register|comment|reject|approval|approve|<textarea/i)
  if(report)for(const value of ['id="cqa-print"',props.title,props.reference]) assert.ok(text.includes(value),value)
}
assert.match(render(React.createElement(code.AdviceView,{...props,rows:[],a:{}})),/no usable links/)
console.log('PASS: selected schedule, recommendation evidence, missing data warning, report print area, and separate writer.')

// Double-check each project print destination. The reports hub must never
// select a default project just to fill an empty dashboard.
const viewProject={id:'project-1',projectId:'Test project',versions:[]}
const version={id:'ver-2',fileName:'Schedule B.xer',analysisState:'loaded',analysis:{traceTasks:{a:{task_id:'a'}}}}
viewProject.versions=[version]
const state={ready:true,project:viewProject,version}
const modules={
  'next/link':{default:({href,children})=>React.createElement('a',{href},children)},
  'next/navigation':{usePathname:()=>'/dashboard/reports/risks'},
  '@/components/useProjectWorkspace':{useProjectWorkspace:()=>state},
  './useProjectWorkspace':{useProjectWorkspace:()=>state},
  '@/lib/projectStore':{loadVersionAnalysis(){throw Error('Unexpected server load during rendering')}},
  '@/lib/reports':{fmtReportDate:s=>s},
  '@/lib/versionBrowser':{scheduleDataDate:()=> '2027-01-01'}
}
function loadView(file){
 const props={}
 const result=ts.transpileModule(read(file),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}})
 vm.runInNewContext(result.outputText,{exports:props,require:id=>modules[id]||require(id)})
 return props.default
}
const Reports=loadView('src/app/dashboard/reports/page.tsx')
const markup=render(React.createElement(Reports))
for(const value of ['Print &amp; Save PDF','Project Tracker','Meeting brief','Team actions','Milestone alerts',version.fileName])assert.ok(markup.includes(value),value)
const links=Array.from(markup.matchAll(/href="(\/dashboard[^"?]*)[^"]*"/g),m=>m[1])
assert.ok(links.length>=25)
for(const route of links)assert.ok(fs.existsSync(path.resolve(__dirname,'../src/app'+route+'/page.tsx')),route)
const Gate=loadView('src/components/ReportVersion.tsx')
const frame=()=>render(React.createElement(Gate,null,'Full data'))
assert.match(frame(),/Full data/)
for(const status of ['unavailable','summary','loading','error']){
 version.analysisState=status
 assert.doesNotMatch(frame(),/Full data/)
}
version.analysisState='loaded'
version.archivedAt='2026-12-31'
assert.doesNotMatch(frame(),/Full data/)
console.log('PASS: print links and schedule availability checks.')
