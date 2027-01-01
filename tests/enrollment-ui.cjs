// Local component tests with the installed React and TypeScript packages.
// No live database, browser session or extra test dependencies.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup: html } = require('react-dom/server')
const read = f => fs.readFileSync(path.join(__dirname,'../src/',f),'utf8')
const route = '/dashboard/portfolio/signups'
const redirects = [], calls = []
const router = {replace: url => redirects.push(url)}
const permissions = {isAuthenticated:true, user:{id:'operator'}, isPlatformOwner:true, can:{manageWorkspace:true}}
const auth = {data:{user:{id:'operator',email_confirmed_at:'2027-01-02'}},error:null}
let access = false
let reply = {data:null,error:null}
let active
const hooks = {
  ...React,
  useState: value => active.state(value),
  useEffect: (fn,deps) => active.effect(fn,deps)
}
const client = {
  auth:{getUser:async()=>auth},
  rpc(name,args) {
    calls.push({name,args})
    assert(['cpmreview_can_view_enrollments','cpmreview_list_enrollments'].includes(name))
    return {abortSignal: async signal => {
      assert(signal instanceof AbortSignal)
      return name==='cpmreview_can_view_enrollments'?{data:access,error:null}:reply
    }}
  }
}
const mocks = {
  react:hooks,
  'next/navigation':{useRouter:()=>router,useSearchParams:()=>new URLSearchParams(),usePathname:()=>route},
  'next/link':{default:({prefetch,...props})=> React.createElement('a',props)},
  '@/lib/supabase/client':{createClient:()=>client},
  '@/lib/usePermissions':{usePermissions:()=>permissions}
}
function compile(f) {
  const exports = {}
  const js = ts.transpileModule(read(f),{compilerOptions:{
    target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX
  }}).outputText
  Function('require','exports',js)(id=>mocks[id]||require(id),exports)
  return exports
}
mocks['@/lib/launchPolicy']=compile('lib/launchPolicy.ts')
const nav = mocks['@/components/PortfolioNav']=compile('components/PortfolioNav.tsx')
const Page = compile('app/dashboard/portfolio/signups/page.tsx').default

// Simulate hooks and immediate async RPCs, including cleanup on query changes.
function mount(component, props={}) {
  const values = [], effects = []
  let index, pending
  function render() {
    index=0
    pending=[]
    active={
      state(defaultValue){
        const id=index++
        if(!(id in values))values[id]=defaultValue
        return [values[id],v=>{values[id]=typeof v==='function'?v(values[id]):v}]
      },
      effect(fn,deps){
        const id=index++,prior=effects[id]
        if(prior && deps.every((v,i)=>v===prior.deps[i]))return
        pending.push(()=>{prior?.cleanup?.();effects[id]={deps,cleanup:fn()}})
      }
    }
    const tree=component(props)
    pending.forEach(f=>f())
    return tree
  }
  return async () => {
    render()
    await new Promise(resolve=>setImmediate(resolve))
    return render()
  }
}
function find(tree,type,label) {
  if(!tree || typeof tree!=='object')return
  if(tree.type===type && (!label || html(tree).includes(label)))return tree
  for(const child of React.Children.toArray(tree.props?.children)) {
    const found=find(child,type,label)
    if(found)return found
  }
}
const fake = i => ({
  user_id:'u'+i,name:'Person '+i,email:'person'+i+'@example.invalid',verified:i%2===0,
  company:i===1?'<Unsafe>':null,member:i===1,plan:'pro',requested_at:null,created_at:'2027-01-02T01:00:00Z'
})
const listCall=()=>calls.filter(x=>x.name==='cpmreview_list_enrollments').at(-1)
async function main(){
  assert(read('components/WorkspaceHeader.tsx').includes("'"+route+"'"))
  const Links=nav.default({permissions}).props.children.type
  const links=async()=>html(await mount(Links,{permissions})())
  let header=await links()
  assert(header.includes('Companies')&&!header.includes('Signups'))
  assert.equal(await mount(Page)(),null)
  assert.equal(redirects.at(-1),'/dashboard/workspace')
  assert(!listCall())
  access=true
  header=await links()
  assert(header.indexOf('Companies')<header.indexOf('Signups'))
  assert(header.includes('aria-current="page"'))
  permissions.isPlatformOwner=false
  header=await links()
  assert(!header.includes('Companies')&&header.includes('Signups'),'SQL grant only changes Signups')
  const gate=await mount(Page)()
  const directory=mount(gate.type,gate.props)
  reply={data:{total:26,rows:Array.from({length:25},(_,i)=>fake(i))},error:null}
  let tree=await directory()
  const markup=html(tree)
  assert(markup.includes('person24@example.invalid')&&markup.includes('Pending')&&markup.includes('Verified'))
  assert(markup.includes('&lt;Unsafe&gt;')&&markup.includes('02 Jan 2027'))
  assert.deepEqual(listCall().args,{p_plan:'all',p_search:'',p_limit:25,p_offset:0})
  assert(find(tree,'button','Previous').props.disabled)
  find(tree,'button','Next').props.onClick()
  reply.data={total:26,rows:[fake(25)]}
  tree=await directory()
  assert.equal(listCall().args.p_offset,25)
  assert(find(tree,'button','Next').props.disabled)
  assert(!html(tree).includes('person24@example.invalid'))
  find(tree,'input').props.onChange({target:{value:'  Person  '}})
  tree=await directory()
  find(tree,'form').props.onSubmit({preventDefault(){}})
  tree=await directory()
  assert.equal(listCall().args.p_search,'Person')
  assert.equal(listCall().args.p_offset,0)
  find(tree,'select').props.onChange({target:{value:'company'}})
  reply.data={total:0,rows:[]}
  tree=await directory()
  assert.equal(listCall().args.p_plan,'company')
  assert(html(tree).includes('No signups match'))
  find(tree,'button','Clear filters').props.onClick()
  reply={data:null,error:{code:'42501',message:'Raw error text'}}
  tree=await directory()
  assert(html(tree).includes('does not have access')&&!html(tree).includes('Raw error text'))
  assert(!html(tree).includes('person25@'))
  const savedWindow=Object.getOwnPropertyDescriptor(global,'window')
  const savedNavigator=Object.getOwnPropertyDescriptor(global,'navigator')
  try{
    let copied=''
    Object.defineProperty(global,'window',{configurable:true,value:{location:{origin:'https://example.invalid'}}})
    Object.defineProperty(global,'navigator',{configurable:true,value:{clipboard:{writeText:async s=>{copied=s}}}})
    await find(tree,'button','Copy signup link').props.onClick()
    assert.equal(copied,'https://example.invalid/start')
    global.navigator.clipboard.writeText=async()=>{throw new Error('blocked')}
    await find(tree,'button','Copy signup link').props.onClick()
    assert(html(await directory()).includes('https://example.invalid/start'))
  }finally{
    if(savedWindow)Object.defineProperty(global,'window',savedWindow);else delete global.window
    if(savedNavigator)Object.defineProperty(global,'navigator',savedNavigator);else delete global.navigator
  }
  auth.data.user.id='changed'
  const before=calls.length
  find(tree,'button','Retry').props.onClick()
  tree=await directory()
  assert.equal(calls.length,before)
  assert(html(tree).includes('Sign in again'))
  console.log('PASS Signups visibility, separate grants, pagination, search, filters, public link, errors and account switch')
}
main().catch(e=>{console.error(e);process.exitCode=1})
