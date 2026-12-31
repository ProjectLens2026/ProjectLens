// Optional arguments are individual, single-project XER exports.
// Compare parsed hierarchy against raw table rows without packaging client files.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
require.extensions['.ts'] = (mod,p) => mod._compile(ts.transpileModule(fs.readFileSync(p,'utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}
}).outputText,p)
const { parseXER,analyzeXER } = require('../src/lib/xerParser')
const { wbsTree } = require('../src/lib/trackerWbs')

const header = '%T\tPROJECT\n%F\tproj_id\tproj_short_name\n%R\t1\tExample\n%T\tPROJWBS\n%F\twbs_id\tparent_wbs_id\twbs_short_name\twbs_name\tproj_node_flag\tseq_num\n'
const wbs = (id,parent,name,seq,root=false) => ['%R',id,parent,'C'+id,name,root?'Y':'N',seq].join('\t')+'\n'
const load = rows => parseXER(header+rows)
const item = (task_id,wbs_id,extra={})=>({task_id,wbs_id,task_code:'CODE-'+task_id,task_name:'Ignore classification and wording',...extra})
const verify = (tree,n) => {
  assert.equal(tree.byTask.size,n)
  assert.equal(tree.order.length,tree.nodes.size)
  assert.equal(new Set(tree.order).size,tree.order.length)
  assert.equal(tree.roots.reduce((a,id)=>a+tree.nodes.get(id).total,0),n)
  for(const [id,node] of tree.nodes){
    assert.equal(node.trail.at(-1),id)
    assert.equal(node.depth,node.path.length)
    assert.equal(node.depth,node.trail.length)
    assert.equal(node.parent,node.trail.at(-2)||null)
    assert.deepEqual(node.path,node.trail.map(key=>tree.nodes.get(key).name))
    assert.equal(node.total,node.direct.length+node.children.reduce((a,s)=>a+tree.nodes.get(s).total,0))
    assert.ok(node.direct.every(task=>tree.byTask.get(task)===id))
  }
}
const parsed=load(
  wbs('11','9','Identical',10)+wbs('9','333','Project',5,true)+wbs('10','9','Identical',10)+
  wbs('15','9','First',2)+wbs('16','11','Floor / Zone',1)+wbs('17','16','Mécanique',1)
)
const tasks=[item('a','9'),item('b','17'),item('c','16'),item('d','10')]
const copy=JSON.parse(JSON.stringify(parsed))
const tree=wbsTree(copy,tasks)
verify(tree,4)
assert.deepEqual(tree.order,['9','15','11','16','17','10'])
assert.deepEqual(tree.nodes.get('17').path,['Project','Identical','Floor / Zone','Mécanique'])
assert.equal(tree.nodes.get('11').total,2)
assert.equal(tree.nodes.get('15').total,0)
assert.equal(tree.nodes.get('16').code,'C16')
assert.equal(tree.nodes.get('9').parent,null)
assert.equal(copy.wbsNodes['9'].parent_wbs_id,'333')
assert.equal(copy.wbsNodes['9'].proj_node_flag,'Y')
assert.deepEqual(tree.warnings,[])
const repeated=wbsTree(load(wbs('1','','Root',1)+wbs('1','','Duplicate',2)),[])
assert.equal(repeated.nodes.get('1').name,'Duplicate')
assert.ok(repeated.warnings.some(w=>w.includes('Repeated WBS ID')))
const legacy=JSON.parse(JSON.stringify(parsed.wbsNodes))
for(const n of Object.values(legacy))for(const prop of ['seq_num','source_order','wbs_short_name','proj_node_flag'])delete n[prop]
const saved=wbsTree({wbsNodes:legacy},tasks)
verify(saved,4)
assert.equal(saved.nodes.size,6)
assert.deepEqual(saved.nodes.get('17').trail,['9','11','16','17'])
assert.ok(saved.warnings.length)
const traces=wbsTree({},[
  item('one','1',{wbs_path:['Head','Level 1','Testing'],parent_wbs_id:'A'}),
  item('two','2',{wbs_path:['Head','Level 1','Testing'],parent_wbs_id:'B'}),
  item('three','3',{wbs_path:['Head','Level 1','Testing'],parent_wbs_id:'A'}),
  item('four',undefined,{wbs_path:['Head','Level 2','Testing']}),
  item('five',undefined,{wbs_path:['Head','Level 2','Testing']}),
  item('six',undefined),item('seven','404'),
])
verify(traces,7)
assert.deepEqual(traces.nodes.get('A').children,['1','3'])
assert.deepEqual(traces.nodes.get('B').children,['2'])
assert.equal(traces.byTask.get('four'),traces.byTask.get('five'))
assert.equal(traces.byTask.get('seven'),'404')
assert.notEqual(traces.byTask.get('six'),traces.byTask.get('seven'))
assert.ok(traces.warnings.length)
const broken=load(wbs('one','two','First',1)+wbs('two','one','Loop',2)+wbs('three','gone','No parent',3)+wbs('four','four','Self',4))
const safe=wbsTree(broken,[item('1','two'),item('2','three'),item('3','four')])
verify(safe,3)
assert.equal(safe.roots.length,3)
assert.ok(safe.warnings.some(v=>/circular/i.test(v)))
assert.ok(safe.warnings.some(v=>/missing parent/i.test(v)))
assert.equal(broken.wbsNodes.two.parent_wbs_id,'one')
assert.ok(broken.wbsNodes.one.full_path.length<=2)
// A chain longer than the previous 50-level guard, children first.
const deep=load(Array.from({length:96},(_,i)=>wbs('n'+(95-i),i===95?'':'n'+(94-i),'Level '+(95-i),1,i===95)).join(''))
const tall=wbsTree(deep,[item('a','n95')])
verify(tall,1)
assert.equal(tall.depth,96)
assert.equal(deep.wbsNodes.n95.full_path.length,96)
assert.deepEqual(tall.nodes.get('n95').path,deep.wbsNodes.n95.full_path)

for(const file of process.argv.slice(2)) {
  const content=fs.readFileSync(file,'latin1')
  const nodes=new Map(),rawTasks=[]
  let tab='',fields=[]
  for(const line of content.split(/\r?\n/)){
    const [tag,...values]=line.split('\t')
    if(tag==='%T')tab=values[0]
    if(tag==='%F')fields=values
    if(tag!=='%R'||!['PROJWBS','TASK'].includes(tab))continue
    const v=Object.fromEntries(fields.map((k,i)=>[k,values[i]||'']))
    if(tab==='PROJWBS')nodes.set(v.wbs_id,v)
    else rawTasks.push(v)
  }
  const analysis=analyzeXER(parseXER(content))
  const t=wbsTree(analysis,Object.values(analysis.traceTasks))
  verify(t,rawTasks.length)
  assert.equal(t.nodes.size,nodes.size)
  assert.deepEqual(t.warnings,[])
  let empty=0
  const children=new Map()
  for(const [id,raw] of nodes) {
    const branch=t.nodes.get(id)
    if(!branch.total)empty++
    assert.equal(branch.name,raw.wbs_name)
    assert.equal(branch.code,raw.wbs_short_name)
    const names=[],ids=[]
    for(let v=raw;v;v=nodes.get(v.parent_wbs_id)){
      assert.ok(!ids.includes(v.wbs_id))
      names.unshift(v.wbs_name)
      ids.unshift(v.wbs_id)
    }
    assert.deepEqual(branch.path,names)
    assert.deepEqual(branch.trail,ids)
    if(nodes.has(raw.parent_wbs_id)){
      if(!children.has(raw.parent_wbs_id))children.set(raw.parent_wbs_id,[])
      children.get(raw.parent_wbs_id).push(raw)
    }
  }
  for(const [id,siblings] of children)assert.deepEqual(t.nodes.get(id).children,siblings.sort((a,b)=>Number(a.seq_num)-Number(b.seq_num)).map(n=>n.wbs_id))
  for(const task of rawTasks){
    assert.equal(t.byTask.get(task.task_id),task.wbs_id)
    assert.deepEqual(t.nodes.get(task.wbs_id).path,analysis.traceTasks[task.task_id].wbs_path)
  }
  console.log(path.basename(file),t.nodes.size,'nodes',t.depth,'levels',empty,'empty',t.byTask.size,'activities')
}
console.log('PASS full WBS ancestry, source ordering, direct and subtree totals, legacy paths, unresolved nodes and cycles')
