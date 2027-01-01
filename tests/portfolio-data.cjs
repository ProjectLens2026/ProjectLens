'use strict'
// Run with node tests/portfolio-data.cjs. Only the query transport is simulated.
// The directory parameters, date logic, baseline choices and action rules are real.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
require.extensions['.ts'] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES5}
}).outputText, filename)
const {readDirectory, portfolioRows, readMilestones} = require('../src/lib/portfolioData')

const id = n => '12345678-1234-4123-a123-' + String(n).padStart(12, '0')
const org = id(501), other = id(502), group = id(503), today = '2027-03-01'
const signal = () => new AbortController().signal
const project = n => ({
  id:id(n), name:'Project '+n, project_code:'P'+n, status:'active', stage:null, group_id:group,
})
const extra = (n, actions = null) => ({id:id(n), org_id:org, created_at:'2026-09-03T13:30:00Z', actions})
const version = (n, p = 1, fields = {}) => ({
  id:id(n), project_id:id(p), org_id:org, data_date:'2027-01-29', schedule_type:'update',
  sequence_number:n, projected_end:'2027-08-12', uploaded_at:'2027-02-01T10:00Z',
  version_label:null, file_name:'submitted.xer', analysis_path:null, manual_date:null,
  archived_at:null, deleted_at:null, ...fields,
})

// In-memory equivalent of the authenticated directory plus paginated SELECTs.
// A low server cap forces actual range continuation even with tiny fixtures.
/** @typedef {{data:object[]|null, count:number|null, error:Error|null}} Page */
function store(directory, tables = {}, mutate = () => {}, cap = 2) {
  const calls = []
  return {
    calls,
    rpc(name, params) {
      const q = {name, ...params}
      calls.push(q)
      const start = q.p_page * q.p_size
      const result = {error:null, data: directory.slice(start, start+q.p_size)
        .map(row=>({...row, total_count:String(directory.length)}))}
      return {abortSignal(s){q.signal=s; mutate(q,result);return Promise.resolve(result)}}
    },
    from(name) {
      const q = {name, eq:{}, is:{}, in:{}, order:[]}
      calls.push(q)
      let records = (tables[name] || []).map(row=>({...row}))
      return {
        select(fields, opts){ q.fields=fields; q.count=opts.count; return this },
        eq(k,v){ q.eq[k]=v; records=records.filter(r=>r[k]===v); return this },
        is(k,v){ q.is[k]=v; records=records.filter(r=>r[k]===v); return this },
        in(k,values){ q.in[k]=values; records=records.filter(r=>values.includes(r[k])); return this },
        order(k){ q.order.push(k); return this },
        range(first,last){ q.first=first; q.last=last; return this },
        abortSignal(s){
          q.signal=s
          /** @type {Page} */
          const result = {error:null, count:records.length, data:records.slice(q.first, Math.min(q.last+1,q.first+cap))}
          mutate(q,result)
          return Promise.resolve(result)
        },
      }
    },
  }
}

async function directoryChecks() {
  const many = Array.from({length:103}, (_,i)=>project(i+1))
  const db=store(many), s=signal()
  assert.deepEqual(await readDirectory(db,org,group,s),many)
  assert.deepEqual(db.calls.map(q=>q.p_page),[0,1])
  for(const q of db.calls) {
    assert.equal(q.name,'cpmr_group_project_directory')
    assert.equal(q.p_size,100)
    assert.equal(q.p_group,group)
    assert.equal(q.p_org,org)
    assert.equal(q.p_unassigned,false)
    assert.equal(q.signal,s)
  }
  const unassigned = store([{...project(1),group_id:null}])
  assert.equal((await readDirectory(unassigned,org,'unassigned',s)).length,1)
  assert.equal(unassigned.calls[0].p_unassigned,true)
  assert.equal(unassigned.calls[0].p_group,null)
  assert.deepEqual(await readDirectory(store([]),org,'all',s),[])
  await assert.rejects(readDirectory(db,org,'other',s))
  await assert.rejects(readDirectory(db,'none','all',s))
  assert.equal(db.calls.length,2)
  for(const bad of [project(2),{...project(1),group_id:id(4)},{...project(1),status:'deleted'}]){
    const rows=[project(2),bad]
    await assert.rejects(readDirectory(store(rows),org,group,s))
  }
  await assert.rejects(readDirectory(store([project(1)]),org,'unassigned',s))
  await assert.rejects(readDirectory(store(many,{},(q,r)=>{ if(q.p_page) r.data[0].total_count=104 }),org,'all',s))
  await assert.rejects(readDirectory(store(many,{},(q,r)=>{ r.data.pop() }),org,'all',s))
  const cancel=new AbortController()
  await assert.rejects(readDirectory(store(many,{},()=>cancel.abort()),org,'all',cancel.signal),/cancel/i)

  const bulk=store(many,{projects:many.map((_,i)=>extra(i+1))},undefined,100)
  assert.equal((await portfolioRows(bulk,org,'all',today,false,s)).length,many.length)
  const ids=bulk.calls.filter(q=>q.name==='projects').map(q=>q.in.id)
  assert.ok(ids.length>1)
  assert.deepEqual(ids.flat(),many.map(p=>p.id))
}

const action = (due, state='Open') => ({note:'Confirm dates',owner:'PM',due,state})
const fixture = {
  projects:[
    extra(1,{early:action('2027-02-19','Blocked'), later:action('2027-02-28'), today:action(today),
      future:action('2027-03-04'), invalid:action('2027-02-30'), empty:action(''),
      closed:{...action('2026-01-01','Closed'),history:[action('2026-01-01')]},
      blank:{...action('2026-01-01'),note:'  '}}),
    extra(2),extra(3,[]),extra(4),
  ],
  schedule_versions:[
    version(11,1,{schedule_type:'baseline',data_date:'2026-09-03',projected_end:'2027-08-10'}),
    version(12,1,{data_date:'2027-01-01',projected_end:'2027-08-16'}), version(13),
    version(14,1,{archived_at:'2027-02-01'}),version(15,1,{deleted_at:'2027-02-01'}),
    version(16,1,{org_id:other}),version(17,4),version(18,2,{data_date:null,projected_end:null}),
  ],
  cpmr_control_references:[{project_id:id(1),baseline_version_id:id(11)}],
  project_access:[{project_id:id(1),user_id:id(80),access_level:'edit'},
    {project_id:id(1),user_id:id(81),access_level:'view'},
    {project_id:id(2),user_id:id(82),access_level:'edit'},
    {project_id:id(3),user_id:id(83),access_level:'edit'}],
  organization_members:[{org_id:org,user_id:id(80),role:'pm'},{org_id:org,user_id:id(81),role:'pm'},
    {org_id:other,user_id:id(82),role:'pm'},{org_id:org,user_id:id(83),role:'admin'}],
  profiles:[80,81,82,83].map(n=>({id:id(n),name:' PM '+n+' '})),
}
const scope=[project(1),project(2),project(3)]
const load=(db,withPM=false,s=signal())=>portfolioRows(db,org,group,today,withPM,s)

async function portfolioChecks() {
  const db=store(scope,fixture), s=signal()
  const [first,second,third] = await load(db,true,s)
  assert.equal(first.schedule.current.id,id(13))
  assert.equal(first.schedule.baselineSource,'assigned')
  assert.equal(first.schedule.vsBaseline,2)
  assert.equal(first.schedule.vsPrevious,-4)
  assert.equal(first.age,31)
  assert.equal(first.created,'2026-09-03')
  assert.equal(first.milestones,undefined)
  assert.deepEqual(first.late.map(a=>[a.code,a.state]),[['early','Blocked'],['later','Open']])
  assert.deepEqual(second.late,[])
  assert.equal(second.age,null)
  assert.equal(third.late,null)
  assert.equal(third.schedule.current,null)
  assert.equal(third.milestones,null)
  assert.deepEqual([first.pms,second.pms,third.pms],[['PM 80'],[],[]])
  const reads=db.calls.filter(q=>q.fields)
  assert.deepEqual(reads.filter(q=>q.name==='schedule_versions').map(q=>q.first),[0,2])
  for(const q of reads) {
    assert.equal(q.signal,s)
    assert.equal(q.count,'exact')
    assert.ok(q.order.length)
    assert.ok(!q.fields.includes('*'))
    if(['projects','schedule_versions','organization_members'].includes(q.name))assert.equal(q.eq.org_id,org)
    if(['project_access','schedule_versions','cpmr_control_references'].includes(q.name))assert.deepEqual(q.in.project_id,scope.map(p=>p.id))
    if(q.name==='schedule_versions')assert.deepEqual(q.is,{archived_at:null,deleted_at:null})
    if(q.name==='profiles')assert.deepEqual(q.in.id,[id(80)])
  }
  const limited=store(scope,fixture)
  assert.ok((await load(limited,false)).every(p=>p.pms.length===0))
  assert.ok(!limited.calls.some(q=>['project_access','organization_members','profiles'].includes(q.name)))
  const change = (table,fn)=>load(store(scope,fixture,(q,res)=>{if(q.name===table)fn(q,res)}))
  const deny=(_q,r)=>{r.error=new Error('denied');r.data=null}
  assert.equal((await change('projects',deny))[0].late,null)
  assert.equal((await change('cpmr_control_references',deny))[0].schedule.baselineSource,'unavailable')
  await assert.rejects(change('projects',(_q,r)=>{r.data[0].org_id=other}),/accessible/)
  for(const alter of [deny,(_q,r)=>{r.count=null},(q,r)=>{if(q.first)r.count++},
    (q,r)=>{if(q.first)r.data=[]},(_q,r)=>{r.data[0]={...r.data[0],org_id:other}},
    (_q,r)=>{r.data[0]=version(23,4)},(_q,r)=>{r.data[0]=r.data[1]}]) {
    const [row]=await change('schedule_versions',alter)
    assert.equal(row.schedule,null)
    assert.equal(row.age,null)
    assert.equal(row.milestones,null)
  }
  const cancel=new AbortController()
  await assert.rejects(load(store(scope,fixture,(q)=>{if(q.name==='projects')cancel.abort()}),false,cancel.signal),/cancel/i)
}

async function milestoneChecks() {
  const make = n => {
    const v=version(n+100,n)
    v.analysis_path=org+'/'+id(n)+'/'+v.id+'.analysis.json'+(n%2?'.gz':'')
    return {...project(n),schedule:{current:v}}
  }
  const list=[1,2,3,4,5,6,7,8,9].map(make)
  list[2].schedule.current.analysis_path=null
  list[5].schedule.current.analysis_path=other+'/unexpected.analysis.json.gz'
  list[6].schedule.current.project_id=id(99)
  list[7].milestones=null
  list[8].schedule=null
  const analysis={totalActivities:1,traceTasks:{one:{task_id:'one',task_code:'M1',task_name:'Handover',
    task_type:'TT_FinMile',status_code:'TK_NotStart',early_end_date:today,total_float_hr_cnt:'0'}}}
  const calls=[], published=new Map()
  let active=0, max=0
  const read=async (key,path)=>{
    calls.push([key,path]);active++;max=Math.max(active,max)
    await new Promise(resolve=>setImmediate(resolve))
    active--
    if(key===id(104))throw Error('File unavailable')
    return {ok:key!==id(105),analysis}
  }
  await readMilestones(org,list,today,read,signal(),(key,value)=>published.set(key,value))
  assert.equal(max,2)
  assert.equal(active,0)
  assert.deepEqual(calls,list.slice(0,5).map(r=>[r.schedule.current.id,r.schedule.current.analysis_path||undefined]))
  assert.equal(published.size,7)
  for(const n of [1,2,3])assert.equal(published.get(id(n)).next.code,'M1')
  for(const n of [4,5,6,7])assert.equal(published.get(id(n)),null)

  // Both workers have a pending download. A scope change invalidates both.
  const cancel=new AbortController(), pending=[], stale=[]
  const reader=()=>new Promise(resolve=>pending.push(resolve))
  const work=readMilestones(org,list,today,reader,cancel.signal,(key)=>stale.push(key))
  assert.equal(pending.length,2)
  cancel.abort()
  pending.forEach(resolve=>resolve({ok:true,analysis}))
  await work
  assert.deepEqual(stale,[])
  assert.equal(pending.length,2)
}
async function main(){
  await directoryChecks()
  await portfolioChecks()
  await milestoneChecks()
  console.log('Portfolio data checks passed')
}
const timeout=setTimeout(()=>{throw Error("Pending portfolio read")},10000)
main().finally(()=>clearTimeout(timeout)).catch(e=>{console.error(e);process.exitCode=1})
