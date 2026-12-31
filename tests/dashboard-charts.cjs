// Run with node tests/dashboard-charts.cjs after installing the app's normal dependencies.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const ts = require('typescript')
const React = require('react')
const {renderToStaticMarkup} = require('react-dom/server')

function load(file,lookup=require){
  const name=path.resolve(__dirname,'../src',file)
  const code=ts.transpileModule(fs.readFileSync(name,'utf8'),{
    fileName:name,compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}
  }).outputText
  const out={}
  new Function('require','exports',code)(lookup,out)
  return out
}
const source=load('lib/sourceScheduleDate.ts')
const file='components/DashboardCharts.tsx'
const {ScheduleCurve,LookaheadBars}=load(file,id=>id==='@/lib/sourceScheduleDate'?source:require(id))
const render=(component,props)=>{
  const markup=renderToStaticMarkup(React.createElement(component,props))
  assert.doesNotMatch(markup,/NaN|Infinity|Invalid Date/)
  return markup
}
const pair=(before,after)=>({before,after})
const curve=(events,dataDate)=>render(ScheduleCurve,{events,dataDate,referenceLabel:'Original',currentLabel:'Selected'})
assert.match(curve([],''),/No matching activity dates/)
assert.match(curve([pair('invalid','2030-03-01')],'invalid'),/No matching activity dates/)
assert.match(curve([pair('2031-04-03','2031-04-03')],'2031-04-03'),/Original 100.0%, Selected 100.0%/)
assert.match(curve([pair('2024-02-29','2025-02-28'),pair('2024-02-29','2024-02-28')],'2024-02-29'),/Original 100.0%, Selected 50.0%/)
assert.doesNotMatch(curve([pair('1970-01-01','2120-12-31')],'1969-12-31'),/<circle/)
assert.match(curve([pair('2024-12-31','2025-01-01')],'2024-12-31'),/31 Dec 2024/)
const days=Array.from({length:7},(_,i)=>({date:'2030-04-0'+(i+1),starts:i===2?6300:0,finishes:i===2?24:0}))
assert.match(render(LookaheadBars,{days}),/6,300 starts/)
assert.match(render(LookaheadBars,{days:[days[0]]}),/0 starts and 0 finishes/)
// Exercise the event handlers without a browser or a test renderer dependency.
const hooks={...React,useRef:()=>({current:null}),useState:()=>[300,()=>{}],useEffect(){}}
const {LookaheadBars:Bars}=load(file,id=>id==='@/lib/sourceScheduleDate'?source:id==='react'?hooks:require(id))
const walk=e=>Array.isArray(e)?e.flatMap(walk):e?.props?[e,...walk(e.props.children)]:[]
const clicks=[]
const nodes=walk(Bars({days,onDay:(...args)=>clicks.push(args)}))
const [starts,ends]=nodes.filter(n=>n.type==='button')
starts.props.onClick()
ends.props.onClick()
const target=s=>nodes.find(n=>n.props['aria-label']===s).props
target('3 Apr 2030, 6,300 starts').onClick()
target('3 Apr 2030, 24 finishes').onKeyDown({key:'Enter',preventDefault(){}})
target('3 Apr 2030, 6,300 starts and 24 finishes').onClick()
target('1 Apr 2030, 0 starts and 0 finishes').onKeyDown({key:' ',preventDefault(){}})
assert.deepEqual(clicks,[['','start'],['','finish'],['2030-04-03','start'],['2030-04-03','finish'],['2030-04-03','both'],['2030-04-01','both']])
console.log('PASS dashboard charts: dates, ties, empty and long schedules, keyboard and click selections')
