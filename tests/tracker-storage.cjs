// Run with node tests/tracker-storage.cjs. No Supabase credentials are used.
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript')
const id='31415926-5358-4897-9323-846264338327'
let row,updates,deny,race
const db={
  from(table){
    assert.equal(table,'projects')
    const filters={}
    let patch,cols
    return {
      select(fields){cols=fields;return this},
      eq(k,v){filters[k]=v;return this},
      update(data){patch=data;return this},
      is(k,v){filters[k]=v;return this},
      async maybeSingle(){
        assert.equal(filters.id,id)
        assert.equal(cols,'id')
        if(filters['control_basis->>updatedAt']!==(row.control_basis?.updatedAt??null))return {data:null}
        row=structuredClone(patch)
        return {data:{id}}
      },
      async single(){
        assert.equal(filters.id,id)
        if(deny)return {data:null,error:{message:'Not available'}}
        if(!patch){
          assert.equal(cols,'control_basis,updated_at')
          return {data:structuredClone(row)}
        }
        assert.deepEqual(Object.keys(patch).sort(),['control_basis','updated_at'])
        assert.equal(cols,'control_basis')
        if(race)row.updated_at='concurrent-edit'
        if(filters.updated_at!==row.updated_at)return {data:null,error:{message:'No match'}}
        row={...patch};updates++
        return {data:{control_basis:structuredClone(row.control_basis)}}
      }
    }
  }
}
const file=path.resolve(__dirname,'../src/lib/supabase/db.ts')
const result=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}})
const api={}
new Function('exports','require',result.outputText)(api,request=>{
  if(request==='./client')return {createClient:()=>db}
  throw Error('Unexpected dependency '+request)
})
;(async()=>{
  const save=api.saveTrackerFieldsInSupabase
  const profile={address:'Saved elsewhere',stage:'Construction'}
  const expected={projectProfile:{address:'Old'},updatedAt:'basis-version'}
  row={updated_at:'server-version',control_basis:{projectProfile:profile,p6Settings:{keep:'unchanged'},updatedAt:'basis-version'}}
  updates=0
  const plan={label:'Wing',names:['North','South']}
  const saved=await save(id,{trackerPlan:plan,contractor:'unexpected',projectProfile:{address:'Overwritten'}},expected)
  assert.deepEqual(saved.projectProfile,profile)
  assert.deepEqual(saved.p6Settings,{keep:'unchanged'})
  assert.deepEqual(saved.trackerPlan,plan)
  assert.equal(saved.contractor,undefined)
  assert.equal(await save(id,{trackerHeadings:['Turnover']},expected),null)
  assert.equal(await save(id,{contractor:'x'},saved),null)
  race=true
  assert.equal(await save(id,{trackerHeadings:['Turnover']},saved),null)
  race=false
  deny=true
  assert.equal(await save(id,{trackerPlan:plan},saved),null)
  assert.equal(updates,1)
  deny=false
  row={updated_at:'new',control_basis:null}
  const fresh=await save(id,{trackerHeadings:['Handover']},undefined)
  assert.deepEqual(fresh.trackerHeadings,['Handover'])
  assert.equal(updates,2)
  const action={owner:'Site',due:'2027-02-01',note:'Check delivery',state:'Open',updatedBy:{id:'u',displayName:'Reviewer'}}
  const savedAction=await save(id,{trackerActions:{AB:action}},fresh)
  assert.ok(savedAction)
  assert.equal(await api.updateProjectControlBasisInSupabase(id,{facilityType:'Other'},fresh.updatedAt),false)
  assert.deepEqual(row.control_basis.trackerActions.AB,action)
  assert.equal(await api.updateProjectControlBasisInSupabase(id,{...savedAction,facilityType:'Other'},savedAction.updatedAt),true)
  assert.deepEqual(row.control_basis.trackerActions.AB,action)
  assert.equal(await api.updateProjectControlBasisInSupabase(id,{},undefined),false)
  row={control_basis:null}
  assert.equal(await api.updateProjectControlBasisInSupabase(id,{updatedAt:'x'},undefined),true)
  console.log('PASS tracker project field merge, stale writes, concurrent updates, unavailable access and first save')
})().catch(err=>{console.error(err);process.exitCode=1})
