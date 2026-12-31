const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),ts=require('typescript'),React=require('react')
const root=path.resolve(__dirname,'..')
function load(file,mocks={},globals={}){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,Date,Map,Set,console,require:id=>Object.hasOwn(mocks,id)?mocks[id]:id.endsWith('.css')?{}:require(id),...globals});return exports}
function hooks(){let slots=[],cursor=0,pending=[];const api={...React,useState(initial){const i=cursor++;if(!slots[i])slots[i]={value:typeof initial==='function'?initial():initial};return[slots[i].value,v=>slots[i].value=typeof v==='function'?v(slots[i].value):v]},useRef(value){const i=cursor++;if(!slots[i])slots[i]={current:value};return slots[i]},useEffect(fn,deps){const i=cursor++,old=slots[i];if(!old||deps.some((d,j)=>!Object.is(d,old.deps[j])))pending.push(()=>{old?.cleanup?.();slots[i]={deps,cleanup:fn()}})}};return{api,render(fn){cursor=0;pending=[];const out=fn();for(const f of pending)f();return out},unmount(){for(const s of slots)s?.cleanup?.()}}}
const walk=(n,p)=>!n||typeof n!=='object'?[]:Array.isArray(n)?n.flatMap(x=>walk(x,p)):[...(p(n)?[n]:[]),...walk(n.props?.children,p)]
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
 const render=()=>h.render(()=>Refs({project:{id:'p',versions},workflow}));let tree=render();walk(tree,n=>n.type==='button'&&n.props.children==='Manage references')[0].props.onClick();tree=render()
 walk(tree,n=>n.type==='select')[1].props.onChange({target:{value:'u'}});walk(tree,n=>n.type==='input')[0].props.onChange({target:{value:'Approval letter 100'}});tree=render();const form=walk(tree,n=>n.type==='form')[0]
 pendingResolve=true;const assigning=form.props.onSubmit({preventDefault(){}});const callsBefore=rpcCalls.length;await form.props.onSubmit({preventDefault(){}});assert.equal(rpcCalls.length,callsBefore,'A second click cannot issue a duplicate assignment');pendingResolve({data:{saved:true},error:null});pendingResolve=null;await assigning;assert.equal(events.at(-1),'cpmr:workflow');assert.equal(rpcCalls.at(-1).args.p_version,'u')
 tree=render();walk(tree,n=>n.type==='button'&&n.props.children==='Manage references')[0].props.onClick();workflow.control.revision=5;tree=render();assert.equal(walk(tree,n=>n.type==='form')[0].props.children.at(-1).props.children.at(-1).props.disabled,true,'Changed reference revisions disable assignment')
 h.unmount()
 const viewer=hooks();canManage=false;const Viewer=load('src/components/ScheduleControlReferences.tsx',{'react':viewer.api,'@/lib/usePermissions':{usePermissions:()=>({isOwner:false,isAdmin:false})},'@/lib/controlWorkflow':workflowHelpers,'@/lib/scheduleReferences':references,'@/lib/versionBrowser':browser,'./WorkspaceDialog':stub}).default
 let vtree=viewer.render(()=>Viewer({project:{id:'p',versions},workflow}));walk(vtree,n=>n.type==='button'&&n.props.children==='View references')[0].props.onClick();vtree=viewer.render(()=>Viewer({project:{id:'p',versions},workflow}));assert.equal(walk(vtree,n=>n.type==='form').length,0);viewer.unmount()

 // Viewers retain download access without being offered organization mutations.
 let downloads=0;const ah=hooks(),Actions=load('src/components/ScheduleVersionActions.tsx',{'react':ah.api,'@/lib/controlWorkflow':workflowHelpers,'@/lib/scheduleFolders':{folderForVersion:()=>null},'./ScheduleFoldersProvider':{useScheduleFolders:()=>({library:{can_edit:false},loading:false,error:'',busy:false})},'./ScheduleFolderDialog':stub,'./WorkspaceMenu':stub}).default
 const actions=ah.render(()=>Actions({version:versions[2],compact:true,onDownload:()=>downloads++}));assert.equal(walk(actions,n=>n.props?.role==='menuitem').length,1);walk(actions,n=>n.props?.role==='menuitem')[0].props.onClick();assert.equal(downloads,1);ah.unmount()

 // Actual page: decision filters preserve missing-record states and both navigation routes.
 const ph=hooks(),navigationCalls=[];const rows=[...versions.slice(0,4)],pageState={project:{id:'p',projectId:'IAD174',versions:rows},version:rows[2],ready:true},recordState={...workflow,loading:false,error:'',reviews:[reviews[0],reviews[2]]},folderState={library:{folders:[],filing:[],can_edit:false},scope:'all',query:'',sort:'newest',setQuery(){},setSort(){}}
 const Page=load('src/app/dashboard/schedules/page.tsx',{'react':ph.api,'next/link':stub,'@/components/ScheduleFoldersProvider':{useScheduleFolders:()=>folderState},'@/components/ScheduleFolderTree':stub,'@/components/ScheduleFolderDialog':stub,'@/components/ScheduleVersionActions':stub,'@/components/ScheduleControlReferences':stub,'@/lib/scheduleFolders':{filterFolderVersions:v=>v,folderPath:()=> 'Unfiled',folderForVersion:()=>null},'@/components/useProjectWorkspace':{useProjectWorkspace:()=>pageState},'@/components/useControlWorkflow':{useControlWorkflow:()=>recordState},'@/lib/controlWorkflow':workflowHelpers,'@/components/VersionNavigation':{useVersionNavigation:()=>({opening:false,request:(...args)=>navigationCalls.push(args)})},'@/lib/versionBrowser':browser,'@/lib/supabase/db':{}},{AbortController}).default
 let page=ph.render(()=>Page());walk(page,n=>n.props?.className==='versions-submission')[0].props.onClick();assert.deepEqual(navigationCalls.pop(),['p','b','/dashboard/tracker'])
 const selected=walk(page,n=>n.props?.className==='versions-submission')[2]
 assert.ok(walk(selected,n=>n.props?.children==='u.xer').length)
 selected.props.onClick()
 assert.deepEqual(navigationCalls.pop(),['p','u','/dashboard/tracker'])
 const picker=walk(page,n=>n.props?.id==='versions-view-select')[0]
 assert.equal(picker.props.value,'')
 picker.props.onChange({target:{value:'u'}})
 assert.deepEqual(navigationCalls.pop(),['p','u','/dashboard/tracker'])
 // A plain row click must use the exact ID even for duplicate labels and dates.
 rows.push({...rows[2],id:'revision'},versions[4])
 const clickable=walk(ph.render(()=>Page()),n=>n.type==='tr'&&n.props.onClick)
 const clickRow=(index,inside=true,interactive=false)=>clickable[index].props.onClick({currentTarget:{contains:()=>inside},target:{closest:()=>interactive?{}:null}})
 clickRow(4)
 assert.deepEqual(navigationCalls.pop(),['p','revision','/dashboard/tracker'])
 clickRow(5)
 assert.deepEqual(navigationCalls.pop(),['p','frag','/dashboard/schedules'])
 clickRow(0,true,true)
 clickRow(0,false)
 assert.equal(navigationCalls.length,0,'Actions and popovers do not also open the row')
 rows.splice(4)
 walk(page,n=>n.props?.className==='versions-evaluate')[0].props.onClick();assert.equal(navigationCalls.at(-1)[2],'/dashboard/approval')
 walk(page,n=>n.props?.['aria-label']==='Filter schedule review decision')[0].props.onChange({target:{value:'ACCEPTED_WITH_COMMENTS'}});page=ph.render(()=>Page());assert.equal(walk(page,n=>n.props?.className==='versions-submission').length,1)
 walk(page,n=>n.props?.['aria-label']==='Filter schedule review decision')[0].props.onChange({target:{value:'NOT_RECORDED'}});page=ph.render(()=>Page());assert.equal(walk(page,n=>n.props?.className==='versions-submission').length,2)
 recordState.error='Permission denied';page=ph.render(()=>Page());assert.equal(walk(page,n=>n.props?.className==='versions-submission').length,4);assert.equal(walk(page,n=>n.props?.['aria-label']==='Filter schedule review decision')[0].props.disabled,true);assert.equal(walk(page,n=>n.props?.className==='versions-decision')[0].props.children,'Unavailable');ph.unmount()
 console.log('PASS: reference eligibility, server revision/reason validation, duplicate-write guard, viewer read/download access, separate viewing/evaluation routes, recorded-decision filters and failed-load states. Existing original-download and folder lifecycle tests cover the retained source actions.')
}
main().catch(e=>{console.error(e);process.exitCode=1})
