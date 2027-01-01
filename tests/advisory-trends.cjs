const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), ts=require('typescript')
function load(file,bindings={}) {
  const src=fs.readFileSync(path.join(__dirname,'../src',file),'utf8')
  const {outputText,diagnostics}=ts.transpileModule(src,{fileName:file,reportDiagnostics:true,
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX}})
  assert.deepEqual(diagnostics,[])
  const out={}
  Function('exports','require',outputText)(out,id=>bindings[id]||(['docx','react','react/jsx-runtime'].includes(id)?require(id):{}))
  return out
}
const details={dataDate:'2026-06-12',traceTasks:{a:{status_code:'TK_NotStart',total_float_hr_cnt:-7},b:{status_code:'TK_Complete'}},outOfSequence:[],projectedEnd:'2027-01-10'}
const v=(id,day,x)=>({id,versionLabel:id,fileName:id+'.xer',dataDate:day,uploadedAt:'2030-01-31',analysis:{...details,dataDate:day},...x})
const versions=[
  v('later','2026-07-20',{analysis:{...details,dataDate:'2026-07-20',projectedEnd:'2027-01-21'}}),
  v('baseline','2026-06-12'),v('frag','2026-06-13',{scheduleType:'fragnet'}),
  v('archive','2026-06-11',{archivedAt:'2026-07-01'}),v('deleted','2026-06-10',{deletedAt:'2026-07-01'}),
  v('same','2026-06-12',{sequenceNumber:1}),v('missing',''),v('old','2026-07-01',{analysisState:'summary',analysis:{sourceDataDate:'2026-07-01'}}),
]
let project={id:'p',versions}
const calls=[]
const m=load('components/VersionTrends.tsx',{'@/lib/sourceScheduleDate':load('lib/sourceScheduleDate.ts'),
  '@/lib/projectStore':{getActiveProject:()=>project,getVisibleVersions:p=>p.versions.filter(v=>!v.deletedAt&&!v.archivedAt),
    loadVersionAnalysis:async (id,options)=>{calls.push([id,options]);return v(id,'2026-07-01')}},
})
const sorted=m.scopeVersions(project,true)
assert.deepEqual(sorted.map(v=>v.id),['baseline','same','old','later','missing'])
assert.deepEqual(m.scopeVersions({...project,status:'Archived'}),[])
assert.deepEqual(m.initialTrendIds(sorted,'same'),['baseline','same'])
assert.deepEqual(m.initialTrendIds(sorted,'baseline'),['baseline'])
assert.deepEqual(m.initialTrendIds(sorted,'missing'),['missing'])
assert.throws(()=>m.trendPoint(sorted[4]),/source data date/)
const points=m.trendRows([m.trendPoint(versions[0]),m.trendPoint(versions[1])])
assert.equal(points[0].name,'baseline')
assert.equal(points[1].move,11)
assert.equal(points[1].prior,11)
assert.equal(points[0].negative,1)
assert.equal(points[0].pct,50)
assert.equal(points[0].health,null)
assert.equal(points[0].ties,null)
assert.equal(m.shortDate('2026-06-12'),'12 Jun 2026')
assert.equal(m.shortDate(''),'—')
async function test(){
  assert.equal((await m.detailedVersion('p','old','later')).id,'old')
  assert.deepEqual(calls,[['old',{retainWith:['later']}]])
  await assert.rejects(m.detailedVersion('p','archive','later'))
  await assert.rejects(m.detailedVersion('other','old','later'))
  assert.equal(calls.length,1)
  const blob=await m.trendDocument('Example',points)
  assert.ok(blob.size>1000)
  const comparison=fs.readFileSync(path.join(__dirname,'../src/app/dashboard/changes/page.tsx'),'utf8')
  assert.match(comparison,/signal.aborted/)
  assert.match(comparison,/navigation.request/)
  assert.doesNotMatch(comparison,/uploadedAt/)
  assert.match(comparison,/printReport\('schedule-comparison'/)
  console.log('PASS version scope, early selections, source dates, lazy load, activity trends, report export and comparison guards')
}
test().catch(error=>{console.error(error);process.exitCode=1})
