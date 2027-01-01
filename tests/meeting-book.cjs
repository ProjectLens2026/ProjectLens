// Run node tests/meeting-book.cjs. No accounts, uploads or network access required.
const assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript')
const read = file => fs.readFileSync(path.join(__dirname,'../src',file),'utf8')
const compile = code => ts.transpileModule(code, {compilerOptions:{
  target:ts.ScriptTarget.ES2020, module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.ReactJSX
}}).outputText
require.extensions['.ts'] = (mod,file) => mod._compile(compile(fs.readFileSync(file,'utf8')),file)
const {versionKey:key,earlierVersions,chooseReference,blankDraft,writeBrief,agendaSources,previousActions} = require('../src/lib/meetingBook')
const {recordReviewNote,activityLink} = require('../src/lib/meetingNotes')
const copy = obj => JSON.parse(JSON.stringify(obj))
const uuid = n => '10000000-0000-4000-8222-'+String(n).padStart(12,'0')
const projectId = uuid(50)
const map = {ver_2:uuid(2),second_browser:uuid(2)}
Object.defineProperty(globalThis,'localStorage',{value:{getItem:name=>name==='pl_id_map'?JSON.stringify(map):null},configurable:true})
const schedule = (n,type='update',dd='2027-01-24') => ({
  id:uuid(n),sequenceNumber:n,versionLabel:'Version '+n,fileName:'same.xer',scheduleType:type,
  uploadedAt:'2027-01-25T08:00:00Z',analysis:{sourceDataDate:dd}
})
const baseline = schedule(1,'baseline','2027-01-10'), first = {...schedule(2),id:'ver_2'}, second = schedule(3)
const latest = schedule(4,'update','2027-02-01')
const versions = [baseline,latest,second,{...schedule(6),deletedAt:'yesterday'},schedule(5,'fragnet'),
  {...schedule(7),archivedAt:'yesterday'},first]
const older = earlierVersions({versions},second)
assert.deepEqual(older,[first,baseline])
assert.equal(chooseReference(older),baseline)
assert.equal(chooseReference(older,first.id),first)
assert.equal(chooseReference(older,latest.id),baseline)
assert.equal(chooseReference([first]),first)
assert.equal(key(chooseReference(earlierVersions({versions},baseline))),'none')
assert.equal(key(first),key({id:'second_browser'}))
assert.equal(key(first),key(schedule(2)))
assert.notEqual(key(first),key(second))
assert.notEqual(key({id:'local1'}),key({id:'local2'}))

const now = '2027-01-26T19:45:00Z'
const actor = {id:'pm',displayName:'Sam'}
const activity = {code:'B-1',phase:'East',t:{task_id:'51',task_code:'B-1',task_name:'Building permit'},
  unique:true,event:'2027-01-30',status:'Not started',succs:[{type:'FS',task:{task_code:'C-1'},lag:0}]}
const topic = {key:'milestone:B-1',kind:'milestone',row:activity,title:'Permit',group:'East',audience:'gc',
  question:'When will the permit arrive?',action:'Check permit',owner:'Builder',request:'Share evidence',
  detail:'Later',flag:'Moved',tone:'orange',path:[activity],linked:[activity],checkIds:['51']}
const response = {note:'Confirm by phone',owner:'Builder',carry:true,state:'Open',due:'2027-02-01',savedAt:now}
const draft = {...blankDraft('2027-01-27'),picked:[topic.key],responses:{[topic.key]:response},
  assigned:{[topic.key]:'client'},overrides:{[topic.key]:{question:'Revised?',request:'Send the memo'}}}
const note = recordReviewNote(undefined,'n1',first.versionLabel,'Design','Internal only',activityLink(activity),actor,now)
const seed = {[key(first)]:{notes:[note],watch:{},views:{}}}
const record = (book,v,ref,form=draft,item=topic) => writeBrief(book,key(v),key(ref),form,[item],
  v.versionLabel,ref?.versionLabel||'None',item,now)
const original = record(seed,first,baseline)
const saved = original[key(first)].views[key(baseline)]
assert.deepEqual(seed[key(first)].watch,{})
assert.deepEqual(saved.draft,draft)
assert.equal(saved.items.length,1)
for(const field of ['row','linked','path','checkIds'])assert.ok(!(field in saved.items[0]))
assert.equal(saved.savedAt,now)
const noCompare = record(original,first,undefined,blankDraft('2027-02-03'))
const book = copy(record(noCompare,second,first,blankDraft('2027-02-04')))
assert.equal(original[key(first)].last,key(baseline))
assert.equal(book[key(first)].last,'none')
assert.deepEqual(book[key(first)].notes,[note])
assert.deepEqual(book[key(first)].views[key(baseline)],saved)
assert.equal(book[key(first)].views.none.draft.date,'2027-02-03')
assert.equal(book[key(second)].views[key(first)].draft.date,'2027-02-04')
assert.equal(book[key(second)].notes,undefined)
assert.deepEqual(book[key(second)].watch,{})
assert.deepEqual(book[key(second)].views[key(first)].draft.responses,{})
assert.deepEqual(book[key(first)].watch['B-1'].response,response)

// Saved wording survives recomputation. Missing activities never acquire a different row.
assert.equal(agendaSources([{...topic,question:'New?'}],saved,[activity])[0].question,topic.question)
assert.equal(agendaSources([],saved,[activity])[0].row,activity)
assert.deepEqual(agendaSources([],saved,[{...activity,code:'WH-2'}]),[])
const next = {...activity,t:{...activity.t,task_id:'888'},event:'2027-02-01',succs:[]}
const follow = (b,rows=[next],v=second,live={}) => previousActions({versions,controlBasis:{
  meetingBriefs:b,trackerActions:live}},v,rows)
assert.equal(follow(book,[next],first).matched.length,0)
const carried = follow(book).matched[0]
assert.equal(carried.row,next)
assert.match(carried.detail,/2 d later/)
assert.match(carried.detail,/links changed/i)
assert.equal(carried.action,response.note)
assert.equal(follow(book,[{...next,complete:true}]).matched[0].flag,'Check closure')
assert.equal(follow(book,[{...next,t:{...next.t,task_name:'Renamed'}}]).matched[0].flag,'Check ID')
assert.deepEqual(follow(book,[{...next,unique:false}]),{matched:[],unmatched:['B-1']})
assert.deepEqual(follow(book,[]).unmatched,['B-1'])
assert.equal(follow(book,[next],latest,{'B-1':{state:'Closed'}}).matched.length,0)
for(const changes of [{state:'Closed'},{carry:false}]){
  const newer = record(book,second,first,{...draft,responses:{[topic.key]:{...response,...changes}}})
  assert.deepEqual(follow(newer,[next],latest),{matched:[],unmatched:[]})
}
for(const unsafe of [{...topic,removed:true},{...topic,row:{...activity,unique:false}}]){
  assert.deepEqual(record({},first,baseline,draft,unsafe)[key(first)].watch,{})
}

// Exercise the real guarded Supabase merge against a minimal in-memory projects table.
function offline(file,deps){
  const api={}
  new Function('exports','require',compile(read(file)))(api,name=>{
    if(!deps[name])throw Error('Unexpected dependency '+name)
    return deps[name]
  })
  return api
}
async function storage(){
  let row={updated_at:'r1',control_basis:{updatedAt:'r1',trackerHeadings:['Civil']}}
  const db={from(table){
    assert.equal(table,'projects')
    let patch
    const filters={}
    return {select(){return this},eq(k,v){filters[k]=v;return this},update(data){patch=data;return this},
      async single(){
        assert.equal(filters.id,projectId)
        if(!patch)return {data:copy(row)}
        assert.equal(filters.updated_at,row.updated_at)
        row=copy(patch)
        return {data:copy(row)}
      }}
  }}
  const {saveTrackerFieldsInSupabase:save}=offline('lib/supabase/db.ts',{'./client':{createClient:()=>db}})
  const old=copy(row.control_basis)
  const saved=await save(projectId,{meetingBriefs:book,trackerActions:{'B-1':response}},old)
  assert.deepEqual(saved.meetingBriefs,book)
  assert.deepEqual(saved.trackerHeadings,['Civil'])
  assert.deepEqual(saved.trackerActions['B-1'],response)
  assert.equal(await save(projectId,{meetingBriefs:{}},old),null)
  assert.deepEqual((await save(projectId,{trackerHeadings:['Design']},saved)).meetingBriefs,book)
}

// Execute the upload page's actual post-verification handler, with a fake router.
async function upload(){
  const src=read('app/dashboard/upload/page.tsx')
  const ast=ts.createSourceFile('page.tsx',src,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX)
  const find=n=>ts.isFunctionDeclaration(n)&&n.name?.text==='openSavedUpload'?n:ts.forEachChild(n,find)
  const handler=find(ast)
  assert.ok(handler)
  let active,version,url
  const deps={
    completeUploadDestination:async target=>{
      if(!target.versionId)throw Error('Unverified')
      return '/dashboard/overview?project='+target.projectId+'&folder=unfiled'
    },
    router:{push:route=>{url=new URL(route,'https://example.test')}},
    getActiveProjectId:()=>active,setActiveProjectId:id=>{active=id},
    getActiveVersionId:()=>version,setActiveVersionId:id=>{version=id}
  }
  const open=new Function(...Object.keys(deps),compile(handler.getText(ast))+'\nreturn openSavedUpload')(...Object.values(deps))
  await assert.rejects(open({projectId,openBrief:true}),/Unverified/)
  assert.equal(url,undefined)
  await open({projectId,versionId:first.id,openBrief:true})
  assert.equal(active,projectId)
  assert.equal(version,first.id)
  assert.equal(url.pathname,'/dashboard/overview')
  assert.deepEqual(Object.fromEntries(url.searchParams),{project:projectId,folder:'unfiled',brief:'1'})
  await open({projectId,versionId:second.id,openBrief:false})
  assert.equal(version,second.id)
  assert.equal(url.searchParams.has('brief'),false)
}
storage().then(upload).then(()=>console.log('PASS meeting book, version aliases, same-date uploads, comparison agendas, notes, actions, guarded storage and upload routing'))
  .catch(error=>{console.error(error);process.exitCode=1})
