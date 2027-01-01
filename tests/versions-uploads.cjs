const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),ts=require('typescript'),React=require('react')
const root=path.resolve(__dirname,'..')
function load(file,mocks={},globals={}){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,Date,Map,Set,console,require:id=>Object.hasOwn(mocks,id)?mocks[id]:id.endsWith('.css')?{}:require(id),...globals});return exports}
function hooks(){let slots=[],cursor=0,pending=[];const api={...React,useState(initial){const i=cursor++;if(!slots[i])slots[i]={value:typeof initial==='function'?initial():initial};return[slots[i].value,v=>slots[i].value=typeof v==='function'?v(slots[i].value):v]},useRef(value){const i=cursor++;if(!slots[i])slots[i]={current:value};return slots[i]},useEffect(fn,deps){const i=cursor++,old=slots[i];if(!old||deps.some((d,j)=>!Object.is(d,old.deps[j])))pending.push(()=>{old?.cleanup?.();slots[i]={deps,cleanup:fn()}})}};return{api,render(fn){cursor=0;pending=[];const out=fn();for(const f of pending)f();return out},unmount(){for(const s of slots)s?.cleanup?.()}}}
const walk=(n,p)=>!n||typeof n!=='object'?[]:Array.isArray(n)?n.flatMap(x=>walk(x,p)):[...(p(n)?[n]:[]),...walk(n.props?.children,p)]
const label=n=>Array.isArray(n)?n.map(label).join(''):n&&typeof n==='object'?label(n.props?.children):String(n??'')
const byClass=(tree,name)=>walk(tree,n=>n.props?.className?.split(' ').includes(name))
const stub={default:()=>null},browser=load('src/lib/versionBrowser.ts',{'./sourceScheduleDate':{versionDataDate:v=>v.dataDate}}),workflowHelpers={cloudId:x=>{if(x==='unsaved')throw Error('Not saved');return x},decisionLabel:x=>x||'Not recorded'}
const task=(id,type,date)=>({id,scheduleType:type,dataDate:date,fileName:id+'.xer',versionLabel:id})
async function main(){
 let rpcCalls=[],reply={saved:true},rpcError=null,pendingResolve=null
 const client={rpc:async(name,args)=>{rpcCalls.push({name,args});if(pendingResolve===true)return new Promise(resolve=>pendingResolve=resolve);return {data:reply,error:rpcError}}}
 const references=load('src/lib/scheduleReferences.ts',{'./controlWorkflow':workflowHelpers,'./supabase/client':{createClient:()=>client},'./versionBrowser':browser})
 const versions=[task('b','baseline','2026-09-01'),task('rb','rebaseline','2026-09-02'),task('u','update','2026-11-09'),task('bad','update','2026-11-16'),task('frag','fragnet','2026-11-17'),{...task('archived','update','2026-11-18'),archivedAt:'2026-11-20'},{...task('deleted','update','2026-11-19'),deletedAt:'2026-11-20'},task('unsaved','baseline','2026-09-01')]
 const reviews=[{version_id:'b',disposition:'APPROVED'},{version_id:'rb',disposition:'ACCEPTED_WITH_COMMENTS'},{version_id:'u',disposition:'ACCEPTED_WITH_COMMENTS'},{version_id:'bad',disposition:'RETURNED_FOR_REVISION'},{version_id:'frag',disposition:'APPROVED'},{version_id:'archived',disposition:'APPROVED'},{version_id:'deleted',disposition:'APPROVED'}]
 assert.equal(references.referenceCandidates(versions,reviews,'baseline').map(v=>v.id).join(','),'b')
 assert.equal(references.referenceCandidates(versions,reviews,'update').map(v=>v.id).join(','),'u')
 await assert.rejects(references.assignScheduleReference('p','u','update','no',4),/authority/)
 await references.assignScheduleReference('p','u','update',' Letter 100 ',4);assert.equal(rpcCalls.at(-1).args.p_expected,4);assert.equal(rpcCalls.at(-1).args.p_reason,'Letter 100');assert.equal(rpcCalls.at(-1).args.p_action,'assign_update')
 rpcError={message:'References changed in another session'};await assert.rejects(references.assignScheduleReference('p','u','update','Letter 100',4),/changed/)
 rpcError=null;reply={};await assert.rejects(references.assignScheduleReference('p','u','update','Letter 100',4),/verified/);reply={saved:true}

 // The reference dialog changes control assignments without selecting a viewed XER.
 const h=hooks(),events=[];let canManage=true,revision=4,reloads=0
 const workflow={reviews,control:{baseline_version_id:'b',update_version_id:null,revision},loading:false,error:'',reload:()=>reloads++}
 const Refs=load('src/components/ScheduleControlReferences.tsx',{'react':h.api,'@/lib/usePermissions':{usePermissions:()=>({isOwner:canManage,isAdmin:false})},'@/lib/controlWorkflow':workflowHelpers,'@/lib/scheduleReferences':references,'@/lib/versionBrowser':browser,'./WorkspaceDialog':stub},{window:{dispatchEvent:e=>events.push(e.type)},Event:class{constructor(type){this.type=type}}}).default
 const render=()=>h.render(()=>Refs({project:{id:'p',versions},workflow}));let tree=render();walk(tree,n=>n.type==='button'&&label(n)==='Manage references')[0].props.onClick();tree=render()
 walk(tree,n=>n.type==='select')[1].props.onChange({target:{value:'u'}});walk(tree,n=>n.type==='input')[0].props.onChange({target:{value:'Approval letter 100'}});tree=render();const form=walk(tree,n=>n.type==='form')[0]
 pendingResolve=true;const assigning=form.props.onSubmit({preventDefault(){}});const callsBefore=rpcCalls.length;await form.props.onSubmit({preventDefault(){}});assert.equal(rpcCalls.length,callsBefore,'A second click cannot issue a duplicate assignment');pendingResolve({data:{saved:true},error:null});pendingResolve=null;await assigning;assert.equal(events.at(-1),'cpmr:workflow');assert.equal(rpcCalls.at(-1).args.p_version,'u')
 tree=render();walk(tree,n=>n.type==='button'&&label(n)==='Manage references')[0].props.onClick();workflow.control.revision=5;tree=render();assert.equal(walk(tree,n=>n.type==='form')[0].props.children.at(-1).props.children.at(-1).props.disabled,true,'Changed reference revisions disable assignment')
 h.unmount()
 const viewer=hooks();canManage=false;const Viewer=load('src/components/ScheduleControlReferences.tsx',{'react':viewer.api,'@/lib/usePermissions':{usePermissions:()=>({isOwner:false,isAdmin:false})},'@/lib/controlWorkflow':workflowHelpers,'@/lib/scheduleReferences':references,'@/lib/versionBrowser':browser,'./WorkspaceDialog':stub}).default
 let vtree=viewer.render(()=>Viewer({project:{id:'p',versions},workflow}));walk(vtree,n=>n.type==='button'&&label(n)==='View references')[0].props.onClick();vtree=viewer.render(()=>Viewer({project:{id:'p',versions},workflow}));assert.equal(walk(vtree,n=>n.type==='form').length,0);viewer.unmount()

 // Viewers retain download access without being offered organization mutations.
 let downloads=0;const ah=hooks(),Actions=load('src/components/ScheduleVersionActions.tsx',{'react':ah.api,'@/lib/controlWorkflow':workflowHelpers,'@/lib/scheduleFolders':{folderForVersion:()=>null},'./ScheduleFoldersProvider':{useScheduleFolders:()=>({library:{can_edit:false},loading:false,error:'',busy:false})},'./ScheduleFolderDialog':stub,'./WorkspaceMenu':stub}).default
 const actions=ah.render(()=>Actions({version:versions[2],compact:true,onDownload:()=>downloads++}));assert.equal(walk(actions,n=>n.props?.role==='menuitem').length,1);walk(actions,n=>n.props?.role==='menuitem')[0].props.onClick();assert.equal(downloads,1);ah.unmount()

 // Exercise the real page, folder search / sort and upload destination with
 // provider state held in memory. A viewer gets no upload button.
 const ph=hooks(),navigationCalls=[]
 const rows=[...versions.slice(0,4),versions[5],versions[6]]
 const pageState={project:{id:'p',projectId:'IAD174',versions:rows},version:rows[2],ready:true}
 const recordState={...workflow,loading:false,error:'',reviews:[reviews[0],reviews[2]]}
 const folderState={
  library:{folders:[{id:'f',name:'Updates',parent_id:null,sort_order:0}],filing:[{version_id:'u',folder_id:'f'}],can_edit:false},
  scope:'all',query:'',sort:'newest',setQuery(q){this.query=q},setSort(sort){this.sort=sort}
 }
 const Tree={default:()=>null}
 const folders=load('src/lib/scheduleFolders.ts',{'./versionBrowser':browser})
 const destination=load('src/lib/uploadDestination.ts',{'./supabase/client':{},'./controlWorkflow':workflowHelpers,'./scheduleFolders':folders,'./projectWorkspace':{}},{URLSearchParams})
 let canUpload=false,opening=false
 const Page=load('src/app/dashboard/schedules/page.tsx',{
  'react':ph.api,'next/link':stub,
  '@/components/ScheduleFoldersProvider':{useScheduleFolders:()=>folderState},
  '@/components/ScheduleFolderTree':Tree,'@/components/ScheduleFolderDialog':stub,
  '@/components/ScheduleVersionActions':stub,'@/components/ScheduleControlReferences':stub,
  '@/lib/scheduleFolders':folders,'@/lib/uploadDestination':destination,
  '@/lib/usePermissions':{usePermissions:()=>({can:{uploadSchedule:canUpload}})},
  '@/components/useProjectWorkspace':{useProjectWorkspace:()=>pageState},
  '@/components/useControlWorkflow':{useControlWorkflow:()=>recordState},
  '@/lib/controlWorkflow':workflowHelpers,
  '@/components/VersionNavigation':{useVersionNavigation:()=>({opening,request:(...args)=>navigationCalls.push(args)})},
  '@/lib/versionBrowser':browser,'@/lib/supabase/db':{}
 },{AbortController}).default
 const renderPage=()=>ph.render(()=>Page())
 let page=renderPage()
 const submissions=()=>byClass(page,'versions-submission')
 const uploadLinks=()=>walk(page,n=>n.props?.href?.startsWith('/dashboard/upload'))
 const row=id=>walk(page,n=>n.type==='tr'&&n.key===id)[0]
 const filter=()=>walk(page,n=>n.props?.['aria-label']==='Filter schedule review decision')[0]
 const changeFilter=value=>{filter().props.onChange({target:{value}});page=renderPage()}
 const search=value=>{
  walk(page,n=>n.type==='input')[0].props.onChange({target:{value}})
  page=renderPage()
 }
 assert.equal(uploadLinks().length,0)
 assert.equal(walk(page,n=>n.props?.id==='versions-view-select').length,0)
 assert.equal(walk(page,n=>n.props?.href==='/dashboard/projects?projectId=p').length,1)
 const menu=byClass(page,'versions-folders')[0]
 assert.equal(menu.type,'details')
 assert.match(label(walk(menu,n=>n.type==='summary')[0]),/All folders/)
 assert.equal(walk(menu,n=>n.type===Tree.default).length,1,'The folder tree is accessible from the menu')
 assert.equal(walk(menu,n=>n.type===Tree.default)[0].props.foldersOnly,true)
 assert.equal(label(byClass(page,'versions-count')[0]),'4','Archived and deleted versions are excluded')
 assert.equal(walk(page,n=>n.type==='aside').length,0)
 assert.equal(walk(page,n=>n.type==='h1').length,1)
 assert.match(label(walk(page,n=>n.type==='h1')[0]),/^Versions & uploads/)
 assert.deepEqual(walk(page,n=>n.type==='th').map(n=>label(n).trim()),
  ['Submission / original file','Folder','Data date','Uploaded','Reviewed','Review decision','Approved','Control role','Actions'])
 assert.match(label(walk(row('u'),n=>n.props?.['data-label']==='Folder')[0]),/Updates/)
 assert.equal(submissions().length,4)
 assert.match(label(row('u')), /09 Nov 2026/)
 assert.equal(label(walk(row('u'),n=>n.props?.['data-label']==='Reviewed')[0]),'—')
 const sort=value=>{
  walk(page,n=>n.props?.['aria-label']==='Sort schedule submissions')[0].props.onChange({target:{value}})
  page=renderPage()
 }
 const sortedBy=()=>walk(page,n=>Boolean(n.props?.['aria-sort']))[0]
 assert.equal(sortedBy().props['aria-sort'],'descending')
 assert.match(label(submissions()[0]),/bad.xer/)
 sort('oldest')
 assert.equal(sortedBy().props['aria-sort'],'ascending')
 assert.match(label(submissions()[0]),/b.xer/)
 sort('name')
 assert.equal(label(sortedBy()),'Submission / original file')
 sort('newest')
 for(const query of ['09 Nov 2026','2026-11-09','11-09-26','u.xer']){
  search(query)
  assert.equal(submissions().length,1,'Search by '+query)
  assert.ok(row('u'))
 }
 search('')
 canUpload=true
 folderState.scope='f'
 page=renderPage()
 assert.equal(uploadLinks().length,1)
 assert.equal(uploadLinks()[0].props.href,'/dashboard/upload?mode=existing&project=p&folder=f')
 assert.equal(label(byClass(page,'versions-count')[0]),'4','The title retains the active project count while filtering')
 assert.match(label(byClass(page,'versions-scope')[0]),/Updates.*1 submission$/)
 assert.equal(submissions().length,1)
 assert.ok(row('u'))
 folderState.scope='all'
 page=renderPage()
 for(const id of ['b','u']){
  const name=byClass(row(id),'versions-submission')[0]
  assert.ok(label(name).includes(id+'.xer'))
  name.props.onClick()
  assert.deepEqual(navigationCalls.pop(),['p',id,'/dashboard/tracker'])
 }
 // Plain rows and explicit buttons use the exact ID even for duplicate labels and dates.
 rows.push({...rows[2],id:'revision'},versions[4])
 page=renderPage()
 const clickRow=(id,inside=true,interactive=false)=>row(id).props.onClick({currentTarget:{contains:()=>inside},target:{closest:()=>interactive?{}:null}})
 for(const [id,buttonText,route] of [['revision','Open tracker','/dashboard/tracker'],['frag','Select fragnet','/dashboard/schedules']]){
  clickRow(id)
  assert.deepEqual(navigationCalls.pop(),['p',id,route])
  const button=byClass(row(id),'versions-open')[0]
  assert.equal(label(button).trim(),buttonText)
  button.props.onClick()
  assert.deepEqual(navigationCalls.pop(),['p',id,route])
 }
 clickRow('u',true,true)
 clickRow('u',false)
 assert.equal(navigationCalls.length,0,'Actions and popovers do not also open the row')
 opening=true
 page=renderPage()
 clickRow('u')
 assert.equal(navigationCalls.length,0,'No duplicate requests while opening')
 for(const cls of ['versions-open','versions-submission','versions-evaluate']) assert.ok(byClass(row('u'),cls)[0].props.disabled)
 opening=false
 rows.splice(6)
 page=renderPage()
 byClass(row('u'),'versions-evaluate')[0].props.onClick()
 assert.deepEqual(navigationCalls.pop(),['p','u','/dashboard/approval'])
 changeFilter('ACCEPTED_WITH_COMMENTS')
 assert.equal(submissions().length,1)
 assert.ok(row('u'))
 changeFilter('NOT_RECORDED')
 assert.equal(submissions().length,2)
 recordState.error='Permission denied'
 page=renderPage()
 assert.equal(submissions().length,4)
 assert.equal(filter().props.disabled,true)
 assert.equal(label(byClass(page,'versions-decision')[0]),'Unavailable')
 recordState.error=''
 pageState.project={...pageState.project,versions:[]}
 pageState.version=null
 page=renderPage()
 assert.equal(submissions().length,0)
 assert.equal(uploadLinks().length,1,'A new project can upload its first XER')
 assert.equal(byClass(page,'versions-empty').length,1)
 canUpload=false
 page=renderPage()
 assert.equal(uploadLinks().length,0,'Empty projects still respect upload permissions')
 pageState.project=null
 page=renderPage()
 assert.equal(walk(page,n=>n.props?.href==='/dashboard/workspace').length,1)
 ph.unmount()
 console.log('PASS: reference eligibility, server revision/reason validation, duplicate-write guard, viewer read/download access, folder menu, date search, upload permissions, row actions and separate viewing/evaluation routes, recorded-decision filters and failed-load states. Existing original-download and folder lifecycle tests cover the retained source actions.')
}
main().catch(e=>{console.error(e);process.exitCode=1})
