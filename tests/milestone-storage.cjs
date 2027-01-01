// node tests/milestone-storage.cjs · no credentials or network needed
const assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript')
const projectId = '31415926-5358-4897-9323-846264338327'
const otherId = '31415926-5358-4897-9323-846264338328'
const initial = {updated_at:'r1',
  control_basis:{trackerHeadings:['My work'], projectProfile:{address:'Server value'},updatedAt:'basis-r1'}}
const rows = new Map([[projectId, structuredClone(initial)], [otherId, structuredClone(initial)]])
const patchLog = []
let race = false, denied = false
const db = {
  from(table) {
    assert.equal(table,'projects')
    let patch, fields
    const filters = {}
    return {
      select(value) {fields=value;return this},
      eq(k,v) {filters[k]=v;return this},
      update(value) {patch=value;return this},
      async single() {
        assert.equal(fields,patch?'control_basis':'control_basis,updated_at')
        const row = rows.get(filters.id)
        if(!row)return {error:'Unavailable'}
        if(patch) {
          if(denied)return {error:'Denied'}
          if(race)row.updated_at='concurrent save'
          if(row.updated_at!==filters.updated_at)return {error:'Stale'}
          patchLog.push(Object.keys(patch).sort())
          Object.assign(row,structuredClone(patch))
        }
        return {data:patch?{control_basis:structuredClone(row.control_basis)}:structuredClone(row)}
      }
    }
  }
}
function moduleApi(filename,dependencies,extra='') {
  const source=fs.readFileSync(path.resolve(__dirname,'../src/lib',filename),'utf8')
  const {outputText}=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}})
  const api={}
  new Function('exports','require',outputText+extra)(api,name=>dependencies[name]||{})
  return api
}
const api=moduleApi('supabase/db.ts',{'./client':{createClient:()=>db}})
const store=moduleApi('projectStore.ts',{'./supabase/db':api},
  '\nexports.seed=p=>{_projects=p}; idbPutProject=async p=>{exports.mirror=p};')
const asProject=(id,row)=>({id,versions:[{id:'v1'}],controlBasis:row.control_basis})
;(async()=>{
  const save=store.saveMilestoneVariance
  const columns=['Start','Waterproofing','Inspection','Access','Occupancy','Final review','Closeout']
  const eventKeys=['p6:E-1','p6:E-3','p6:E-5','p6:W-2','p6:W-4','p6:FIN-24']
  const settings={columns:[...columns],eventKeys:[...eventKeys], groups:{'FIN-24':{type:'Closeout',phase:'West'}},
    notes:{v1:{'FIN-24':'Follow up'},v2:{'FIN-24':'Verified'}}}
  const before=asProject(projectId,structuredClone(initial))
  before.controlBasis.projectProfile.address='Client value'
  store.seed([before,asProject(otherId,structuredClone(initial))])
  let changes=0
  store.subscribeToProjects(()=>changes++)
  assert.equal(await save(otherId,{milestoneVariance:settings},before),false)
  assert.equal(await save(projectId,{unrelated:'overwrite'},before),false)
  assert.equal(await save(projectId,{milestoneVariance:settings,trackerHeadings:[]},before),true)
  const saved=store.loadProjects()[0]
  assert.equal(saved,store.mirror)
  assert.deepEqual(saved.controlBasis.milestoneVariance,settings)
  assert.deepEqual(rows.get(projectId).control_basis.milestoneVariance.columns,columns)
  assert.deepEqual(saved.controlBasis.milestoneVariance.columns,columns,'Keep every saved type in the original order')
  assert.deepEqual(rows.get(projectId).control_basis.milestoneVariance.eventKeys,eventKeys)
  assert.deepEqual(saved.controlBasis.milestoneVariance.eventKeys,eventKeys,'Keep exact selections across phases')
  assert.equal(saved.controlBasis.projectProfile.address,'Server value')
  assert.deepEqual(saved.controlBasis.trackerHeadings,['My work'])
  assert.deepEqual(saved.versions,before.versions)
  assert.deepEqual(rows.get(otherId),initial)
  assert.equal(await save(projectId,{milestoneVariance:{}},before),false)
  const row=rows.get(projectId), latest=row.control_basis.updatedAt
  row.control_basis.updatedAt='remote edit'
  assert.equal(await save(projectId,{milestoneVariance:{}},saved),false)
  row.control_basis.updatedAt=latest
  denied=true
  assert.equal(await save(projectId,{milestoneVariance:{}},saved),false)
  denied=false;race=true
  assert.equal(await save(projectId,{milestoneVariance:{}},saved),false)
  assert.equal(store.loadProjects()[0],saved)
  assert.equal(changes,1)
  race=false
  assert.equal(await save(projectId,{milestoneVariance:{...settings,columns:['Start'],eventKeys:[]}},saved),true)
  assert.deepEqual(patchLog,[['control_basis','updated_at'],['control_basis','updated_at']])
  assert.deepEqual(row.control_basis.milestoneVariance.notes,settings.notes)
  assert.deepEqual(row.control_basis.milestoneVariance.eventKeys,[],'An empty event selection is explicit')
  const empty={updated_at:'r2',control_basis:null}
  rows.set(otherId,empty)
  store.seed([asProject(otherId,empty)])
  assert.equal(await save(otherId,{milestoneVariance:{columns:['New']}},store.loadProjects()[0]),true)
  assert.deepEqual(rows.get(otherId).control_basis.milestoneVariance,{columns:['New']})
  console.log('PASS project-scoped milestone settings and version notes, stale/denied writes and cache refresh')
})().catch(e=>{console.error(e);process.exitCode=1})
