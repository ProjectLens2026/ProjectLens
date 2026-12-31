// Run with node tests/tracker-trace.cjs [one or more local XERs].
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
require.extensions['.ts'] = (mod,p) => mod._compile(ts.transpileModule(fs.readFileSync(p,'utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}
}).outputText,p)
const { traceNetwork, traceRoute } = require('../src/lib/trackerTrace')
const { parseXER, analyzeXER } = require('../src/lib/xerParser')
const { trackerNetwork } = require('../src/lib/trackerLogic')

function graph(ids) {
  const rows = new Map([...ids].map(id=>[id,{code:id,t:{task_id:id,task_code:id},preds:[],succs:[]}]))
  function link(a,b,status='Driving',type='FS',lag=0) {
    const rel = id => ({task:rows.get(id)?.t,id,type,lag,status,gap:null})
    rows.get(a)?.succs.push(rel(b))
    rows.get(b)?.preds.push(rel(a))
  }
  return {rows,link}
}

// Check all source relationships independently with a stack walk. A join may
// have several incoming links, each of which needs a complete, continuous path.
function check(rows,id,side,pred=false) {
  const stack=[id], visited=new Set(), source=new Set()
  while(stack.length) {
    const current=stack.pop()
    if(visited.has(current)) continue
    visited.add(current)
    for(const link of rows.get(current)?.[pred?'preds':'succs'] || []) {
      source.add(link)
      stack.push(link.id)
    }
  }
  assert.equal(side.routes.has(id),false)
  assert.equal(side.routes.size,visited.size-1)
  assert.equal(side.edges.length,source.size)
  let depth=0, rank=-1
  for(const edge of side.edges) {
    assert.ok(source.delete(edge.link))
    assert.equal(edge.from,pred?edge.far:edge.near)
    assert.equal(edge.to,pred?edge.near:edge.far)
    assert.equal(edge.link.id,edge.far)
    const strength=['Driving','Potential','Other'].indexOf(edge.strength)
    assert.ok(edge.depth>depth || (edge.depth===depth && rank<=strength))
    depth=edge.depth; rank=strength
    const route=traceRoute(side,edge)
    assert.equal(route[0].near,id)
    assert.equal(route.at(-1),edge)
    assert.ok(route.length>=depth && route.length<=visited.size)
    for(let i=1;i<route.length;i++) assert.equal(route[i-1].far,route[i].near)
    const status=route.map(e=>e.link.status)
    assert.equal(edge.strength,status.every(s=>s==='Driving') ? 'Driving'
      : status.every(s=>s==='Potential'||s==='Driving') ? 'Potential' : 'Other')
  }
  assert.equal(source.size,0)
}

{
  const {rows,link}=graph(['A','B','C','D','E','F','G','H','I','J','K'])
  rows.get('C').code='ID2'
  rows.get('B').code='ID10'
  link('A','B')
  link('A','C')
  link('A','B','Potential','SS',8)
  link('A','D','Potential')
  link('D','E')
  link('A','F','Gap')
  link('F','G')
  link('B','H')
  link('C','H')
  link('H','external','Review')
  link('upstream','A','Review')
  link('I','J')
  link('J','K')
  link('K','I')
  const before=JSON.stringify([...rows])
  const {pred,succ}=traceNetwork(rows,'A')
  assert.equal(JSON.stringify([...rows]),before)
  assert.equal(succ.cycles,false)
  assert.equal(pred.cycles,false)
  assert.deepEqual(succ.edges.map(e=>e.far),['C','B','D','B','F','H','H','E','G','external'])
  assert.equal(succ.routes.get('B').link.type,'FS')
  assert.equal(succ.routes.get('E').strength,'Potential')
  assert.equal(succ.routes.get('G').strength,'Other')
  assert.equal(succ.routes.get('external').link.task,undefined)
  assert.equal(pred.routes.get('upstream').link.task,undefined)
  check(rows,'A',pred,true)
  check(rows,'A',succ)
  assert.deepEqual(traceNetwork(rows,'missing').pred,{edges:[],routes:new Map(),cycles:false})
}

{
  const {rows,link}=graph('ABCDEFGH')
  link('A','C','Potential')
  link('A','B')
  link('B','C')
  link('C','D')
  link('C','E','Potential')
  link('A','F','Gap')
  link('E','F')
  link('F','G','Gap')
  link('G','H')
  const {succ}=traceNetwork(rows,'A')
  const pathTo=id=>traceRoute(succ,succ.routes.get(id)).map(e=>e.far).join('')
  assert.equal(succ.routes.get('C').near,'B')
  assert.equal(succ.routes.get('D').depth,2)
  assert.equal(pathTo('D'),'BCD')
  assert.equal(pathTo('E'),'CE')
  assert.equal(pathTo('F'),'CEF')
  assert.equal(pathTo('H'),'FGH')
  check(rows,'A',succ)
  const {pred}=traceNetwork(rows,'D')
  assert.deepEqual(traceRoute(pred,pred.routes.get('A')).map(e=>[e.from,e.to]),
    [['C','D'],['B','C'],['A','B']])
  check(rows,'D',pred,true)
}

{
  const {rows,link}=graph('ABCDE')
  link('A','B')
  link('B','C')
  link('C','B')
  link('C','D')
  link('E','E')
  for(const id of ['A','B','D','E']) {
    const {pred,succ}=traceNetwork(rows,id)
    assert.equal(pred.cycles,id!=='A')
    assert.equal(succ.cycles,id!=='D')
    check(rows,id,pred,true)
    check(rows,id,succ)
  }
}

{
  const ids=Array.from({length:10001},(_,i)=>String(i))
  const {rows,link}=graph(ids)
  for(let i=1;i<ids.length;i++) link(ids[i-1],ids[i])
  const {succ}=traceNetwork(rows,'0')
  assert.equal(succ.cycles,false)
  assert.equal(succ.edges.at(-1).depth,10000)
  assert.equal(traceRoute(succ,succ.edges.at(-1)).length,10000)
}
console.log('Trace checks passed, including 10,000 links, joins, loops, mixed evidence and missing activities.')

for(const filename of process.argv.slice(2)) {
  const analysis=analyzeXER(parseXER(fs.readFileSync(filename,'latin1')))
  const net=trackerNetwork(analysis)
  const rows=new Map(Object.values(analysis.traceTasks).map(t=>{
    const links=net.get(t.task_id)
    return [t.task_id,{t,code:t.task_code,preds:links.predecessors,succs:links.successors}]
  }))
  const selection=new Set((process.env.TRACE_CODES||'').split(',').filter(Boolean))
  const samples=[...rows.values()].filter(r=>selection.has(r.code))
  if(!samples.length) samples.push([...rows.values()].sort((a,b)=>b.preds.length+b.succs.length-a.preds.length-a.succs.length)[0])
  for(const {t,code} of samples) {
    const trace=traceNetwork(rows,t.task_id)
    for(const [direction,side] of Object.entries(trace)) {
      check(rows,t.task_id,side,direction==='pred')
      const summary={file:path.basename(filename),code,direction,tasks:side.routes.size,
        links:side.edges.length,cycles:side.cycles,maxLevel:side.edges.at(-1)?.depth||0,
        direct:side.edges.filter(e=>e.depth===1).map(e=>[e.link.task?.task_code||e.far,e.link.status])}
      for(const strength of ['Driving','Potential','Other']) summary[strength]=side.edges.filter(e=>e.strength===strength).length
      console.log(JSON.stringify(summary))
    }
  }
}
