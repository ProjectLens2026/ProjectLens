const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),ts=require('typescript')
const tooling=process.env.CPM_TEST_TOOLS
if(!tooling)throw Error('Set CPM_TEST_TOOLS to React 18 / react-test-renderer 18 node_modules')
const React=require(path.join(tooling,'react')),R=require(path.join(tooling,'react-test-renderer'))
let pathname='/dashboard/tracker',calls=[],allowUpload=false,owner=false,opening=false
const versions=[
 {id:'v1',fileName:'first.xer',dataDate:'2026-11-01'},
 {id:'v2',fileName:'old.xer',archivedAt:'2026-11-01'},
 {id:'v3',fileName:'deleted.xer',deletedAt:'2026-11-02'},
 {id:'v4',fileName:'latest.xer',dataDate:'2026-11-09'}
]
let project={id:'p1',projectId:'PRJ174',name:'Permitted project',versions}
const user={name:'User',company:'Company',initials:'U'}
const folders={library:{can_edit:false,folders:[{id:'f1',parent_id:null,name:'Updates',sort_order:1}],filing:[{version_id:'v1',folder_id:'f1'}]},scope:'f1',query:'',sort:'newest',busy:false,setScope:scope=>{folders.scope=scope}}
// Exercise the current folder tree, schedule filtering, routing and upload URL code.
// Stub only provider state, external services and independent UI controls.
const stub={default:()=>null}
const modules={
 'react':React,'react/jsx-runtime':require(path.join(tooling,'react/jsx-runtime')),
 'lucide-react':new Proxy({}, {get:(_,name)=>props=>React.createElement('svg',{'data-icon':name,...props})}),
 'next/link':{default:({children,...props})=>React.createElement('a',props,children)},
 'next/navigation':{usePathname:()=>pathname,useRouter:()=>({push:x=>calls.push(x),replace:()=>{}})},
 './useProjectWorkspace':{useProjectWorkspace:()=>({project,version:project?.versions[3]||null})},
 './useSidebarWidth':{default:()=>({width:320,start(){},key(){}})},
 './VersionNavigation':{useVersionNavigation:()=>({opening,request:(...args)=>calls.push(args)})},
 './ScheduleFoldersProvider':{useScheduleFolders:()=>folders},
 './ProjectControlBanner':stub,'./ScheduleFolderDialog':stub,'./ScheduleVersionActions':stub,'./WorkspaceMenu':stub,
 '@/lib/usePermissions':{usePermissions:()=>({isPlatformOwner:owner,can:{uploadSchedule:allowUpload},user:{displayName:'Assigned PM',initials:'AP',orgName:'Company',orgRole:allowUpload?'pm':'viewer'}}),roleLabel:x=>x},
 '@/lib/supabase/client':{createClient:()=>({auth:{signOut:async()=>({})}})},
 '@/lib/controlWorkflow':{cloudId:x=>x}
}
function compile(file){
 const exports={}
 const code=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src',file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX}}).outputText
 vm.runInNewContext(code,{exports,URLSearchParams,require:id=>{
  const key=file.startsWith('lib/')&&id.startsWith('./')?'@/lib/'+id.slice(2):id
  if(!Object.hasOwn(modules,key))throw Error('Missing '+key+' in '+file)
  return modules[key]
 }})
 return exports
}
for(const lib of ['sourceScheduleDate','versionBrowser','workspaceBranding','projectWorkspace','scheduleFolders','uploadDestination'])modules['@/lib/'+lib]=compile('lib/'+lib+'.ts')
modules['./ScheduleFolderTree']=compile('components/ScheduleFolderTree.tsx')
const showSidebar=modules['@/lib/projectWorkspace'].showScheduleSidebar
const Sidebar=compile('components/WorkspaceSidebar.tsx').default,Header=compile('components/WorkspaceHeader.tsx').default
let sidebar,header
function render(){
 R.act(()=>{
  const s=showSidebar(pathname)?React.createElement(Sidebar,{user}):null,h=React.createElement(Header,{user})
  if(sidebar){sidebar.update(s);header.update(h)}
  else{sidebar=R.create(s);header=R.create(h)}
 })
}
const text=tree=>JSON.stringify(tree.toJSON())
const hrefs=tree=>tree.root.findAllByType('a').map(n=>n.props.href)
const upload=()=>hrefs(header).find(h=>h.startsWith('/dashboard/upload'))
const select=()=>header.root.findByProps({'aria-label':'Showing schedule version'})
const tabs=()=>header.root.findByProps({'aria-label':'Project workspace'}).findAllByType('a')
const active=()=>tabs().find(n=>n.props['aria-current']==='page')?.props.href
pathname='/dashboard/schedules';render()
assert.ok(text(sidebar).includes('Assigned PM')&&text(sidebar).includes('PRJ174'))
assert.ok(!text(sidebar).includes('Platform administration'))
assert.ok(!text(sidebar).includes('Accessible projects'))
assert.ok(sidebar.root.findByProps({'aria-label':'Project schedule navigation'}))
assert.ok(hrefs(sidebar).includes('/dashboard/projects?projectId=p1&view=archived'))
assert.ok(hrefs(sidebar).includes('/dashboard/projects?projectId=p1&view=deleted'))
assert.ok(sidebar.root.findAllByType('a').some(n=>n.props.className.includes('workspace-brand')&&n.props.href==='/dashboard/workspace'))
assert.ok(!text(sidebar).includes('old.xer')&&!text(sidebar).includes('deleted.xer'))
assert.ok(text(sidebar).includes('first.xer'))
R.act(()=>sidebar.root.findByProps({'aria-label':'Collapse Updates'}).props.onClick())
assert.ok(!text(sidebar).includes('first.xer'))
R.act(()=>sidebar.root.findByProps({'aria-label':'Expand Updates'}).props.onClick())
R.act(()=>sidebar.root.findAllByType('button').find(b=>b.findAllByType('span').some(s=>s.children[0]==='first.xer')).props.onClick())
assert.deepEqual(calls.pop(),['p1','v1','/dashboard/tracker'])
pathname='/dashboard/tracker';render()
assert.equal(sidebar.toJSON(),null)
assert.ok(hrefs(header).includes('/dashboard/projects?projectId=p1&view=archived'))
assert.ok(hrefs(header).includes('/dashboard/projects?projectId=p1&view=deleted'))
assert.ok(header.root.findByProps({'aria-label':'CPMreview Portfolio'}))
assert.equal(upload(),undefined,'No upload for viewer permissions')
assert.deepEqual(select().findAllByType('option').map(n=>n.props.value),['','v4','v1'])
R.act(()=>select().props.onChange({target:{value:'v1'}}))
assert.deepEqual(calls.pop(),['p1','v1','/dashboard/tracker'])
assert.deepEqual(tabs().map(n=>n.props.href),['/dashboard/overview','/dashboard/tracker','/dashboard/schedules','/dashboard/approval','/dashboard','/dashboard/changes'])
assert.equal(tabs()[0].children[0],'Dashboard')
assert.equal(tabs()[1].children[0],'Project Tracker')
assert.equal(tabs()[2].children[0],'Versions & uploads')
assert.equal(active(),'/dashboard/tracker')
opening=true;allowUpload=true;render()
assert.ok(select().props.disabled)
assert.equal(upload(),'/dashboard/upload?mode=existing&project=p1&folder=f1')
opening=false;pathname='/dashboard/changes';render()
assert.equal(active(),'/dashboard/changes')
assert.equal(upload(),'/dashboard/upload?mode=existing&project=p1&folder=f1')
R.act(()=>select().props.onChange({target:{value:'v1'}}))
assert.deepEqual(calls.pop(),['p1','v1','/dashboard/changes'])
pathname='/dashboard/controls/progress';render()
assert.equal(active(),'/dashboard')
assert.ok(header.root.findByProps({'aria-label':'Project control tools'}))
pathname='/dashboard/schedules';render()
assert.equal(header.root.findAllByProps({'aria-label':'Showing schedule version'}).length,0)
assert.equal(active(),'/dashboard/schedules')
const clickVersion=filename=>R.act(()=>sidebar.root.findAllByType('button').find(b=>b.findAllByType('span').some(s=>s.children[0]===filename)).props.onClick())
clickVersion('latest.xer')
assert.deepEqual(calls.pop(),['p1','v4','/dashboard/tracker'])
clickVersion('first.xer')
assert.deepEqual(calls.pop(),['p1','v1','/dashboard/tracker'])
pathname='/dashboard/overview'
project={...project,versions:versions.concat([
  {id:'frag',fileName:'fragnet.xer',scheduleType:'fragnet',dataDate:'2026-12-01'},
  {id:'revA',fileName:'same.xer',scheduleType:'update',dataDate:'2026-11-10',versionLabel:'Update 02'},
  {id:'revB',fileName:'same.xer',scheduleType:'update',dataDate:'2026-11-10',versionLabel:'Update 02'}
])}
render()
assert.equal(active(),'/dashboard/overview')
assert.equal(upload(),'/dashboard/upload?mode=existing&project=p1&folder=f1')
const options=select().findAllByType('option')
assert.deepEqual(options.map(n=>n.props.value),['','revA','revB','v4','v1'])
assert.notEqual(options[1].children.join(''),options[2].children.join(''))
assert.ok(options[1].children.join('').includes('Update 02'))
R.act(()=>select().props.onChange({target:{value:'v4'}}))
assert.deepEqual(calls.pop(),['p1','v4','/dashboard/overview'])
assert.equal(sidebar.toJSON(),null)
pathname='/dashboard/schedules';render()
clickVersion('fragnet.xer')
assert.deepEqual(calls.pop(),['p1','frag','/dashboard/schedules'])
project={...project,versions}
pathname='/dashboard/approval';render()
assert.equal(sidebar.toJSON(),null)
R.act(()=>select().props.onChange({target:{value:'v1'}}))
assert.deepEqual(calls.pop(),['p1','v1','/dashboard/approval'])
pathname='/dashboard/workspace';render()
assert.equal(header.root.findAllByProps({'aria-label':'Project workspace'}).length,0)
assert.ok(!hrefs(header).includes('/dashboard/portfolio'))
owner=true;render()
assert.ok(hrefs(header).includes('/dashboard/portfolio'))
for(const tab of modules['@/lib/projectWorkspace'].PROJECT_TABS){
 pathname=tab.href;render()
 assert.equal(active(),pathname)
 const back=header.root.findByProps({className:'project-breadcrumb'}).findAllByType('a')
 assert.deepEqual(back.map(n=>n.props.href),['/dashboard/workspace','/dashboard/schedules'])
 assert.deepEqual(back.map(n=>n.children[0]),['Portfolio','PRJ174'])
 assert.equal(back[1].props['aria-label'],'PRJ174 – Versions & uploads')
 assert.equal(!!sidebar.toJSON(),pathname==='/dashboard/schedules')
 assert.ok(hrefs(header).includes('/dashboard/portfolio'))
}
owner=false;pathname='/dashboard/tracker';project={...project,versions:[]};render()
assert.deepEqual(select().findAllByType('option').map(n=>n.props.value),[''])
assert.equal(upload(),'/dashboard/upload?mode=existing&project=p1&folder=f1')
project=null;pathname='/dashboard/schedules';render()
assert.ok(text(sidebar).includes('Choose a project from Portfolio.'))
assert.ok(text(header).includes('Select a project'))
assert.ok(!hrefs(sidebar).some(h=>h.includes('projectId=')))
pathname='/dashboard/tracker';render()
assert.ok(select().props.disabled)
assert.equal(upload(),undefined)
R.act(()=>{header.unmount();sidebar.unmount()})
console.log('PASS: dashboard and tracker order, return to versions and portfolio, active submission, permissions, uploads and empty states.')
