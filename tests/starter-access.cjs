'use strict'
// Test actual route decisions and markup with an in-memory session / RPC transport.
const assert = require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript')
const Module=require('node:module'),path=require('node:path')
const resolve=Module._resolveFilename
Module._resolveFilename=function(name,...args){
 return resolve.call(this,name.startsWith('@/')?path.join(__dirname,'../src',name.slice(2)):name,...args)
}
require.extensions['.ts']=require.extensions['.tsx']=(mod,file)=>mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{
 compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}
}).outputText,file)
// Resolve TypeScript before stylesheet stubs on case-insensitive volumes.
// StarterDashboard.tsx and starterDashboard.css share a stem on Windows.
require.extensions['.css']=()=>{}
assert.equal(path.extname(require.resolve('../src/components/StarterDashboard')),'.tsx','StarterDashboard must resolve to the React component')
const {renderToStaticMarkup:render} = require('react-dom/server')
const {checkAccess,routeFor,apiStatus} = require('../src/lib/starterAccess')
const confirmed = {id:'u1',email_confirmed_at:'2026-09-02',user_metadata:{account_type:'business',role:'owner',plan:'pro'}}
let user=null, plan='free', ready=false
const result=data=>({data,error:null})
const db={
 auth:{getUser:async()=>({data:{user},error:user?null:{name:'AuthSessionMissingError'}})},
 rpc:async(name)=>name==='cpmreview_access'?result(plan):name==='cpmreview_starter_ready'?result(ready):Promise.reject(new Error('Unexpected RPC'))
}
const server=require.resolve('../src/lib/supabase/server')
require.cache[server]={loaded:true,exports:{createClient:()=>db}}
const {requireArea,denyNonMember}=require('../src/lib/starterServer')
const home=require('../src/app/page').default
const start=require('../src/app/start/page').default
const sample=require('../src/app/sample/page').default
const login=require('../src/app/login/page').default
const requestPage=require('../src/app/request-access/page').default
const {signupPlan,requestAccessHref}=require('../src/lib/launchPolicy')

// Invoke the real form handlers with a local auth transport. No network or email.
async function submitForms(){
 const React=require('react'),origState=React.useState,origData=global.FormData,origWindow=global.window
 const client=require('../src/lib/supabase/client'),originalClient=client.createClient
 const Entry=require('../src/components/EntryForm').default
 const calls=[],redirects=[]
 const location={origin:'https://example.test',assign:url=>redirects.push(url),replace:url=>redirects.push(url)}
 function find(el,type){
  if(!el||typeof el!=='object')return
  if(el.type===type)return el
  for(const child of React.Children.toArray(el.props?.children)){
   const found=find(child,type)
   if(found)return found
  }
 }
 let session=null,account=null,disabled=false,signOut=0
 const answer=()=>({data:{session,user:account},error:disabled?{code:'signup_disabled',message:'Signups not allowed'}:null})
 const auth={
  signUp:async props=>{calls.push(props);return answer()},
  signInWithPassword:async()=>answer(),
  signOut:async()=>{signOut++;return {}}
 }
 try{
  client.createClient=()=>({auth})
  global.window={location}
  global.FormData=class{constructor(form){this.form=form}get(k){return this.form[k]}}
  async function submit(start,plan,company=''){
   const state=[]
   let at=0
   React.useState=value=>{const key=at++;if(!(key in state))state[key]=value;return [state[key],v=>state[key]=v]}
   const props={start,plan,ready:true}
   const form=find(Entry(props),'form')
   await form.props.onSubmit({preventDefault(){},currentTarget:{name:'  Test User  ',company,email:' user@example.test ',password:'eight-character-password'}})
   at=0
   return Entry(props)
  }
  for(const p of ['free','pro','company']){
   await submit(true,p,p==='company'?'  Acme  ':'')
   const input=calls.at(-1)
   assert.deepEqual(input.options.data,{name:'Test User',company:p==='company'?'Acme':'',cpmreview_plan:p,cpmreview_signup:'public'})
   assert.equal(input.email,'user@example.test')
   assert.equal(input.options.emailRedirectTo,'https://example.test/auth/callback')
   assert.equal(redirects.pop(),'/auth/check-email?email=user%40example.test')
  }
  disabled=true
  const retry=await submit(true,'pro')
  assert(!find(retry,'form'))
  assert.equal(find(find(retry,'section'),'a').props.href,'/sample')
  assert.equal(React.Children.toArray(retry.props.children).at(-1).props.href,'/start?plan=pro')
  disabled=false
  session={};account={id:'user'}
  await submit(false,'pro')
  assert.equal(signOut,1);assert(!redirects.length)
  account=confirmed
  await submit(true,'company')
  assert.equal(redirects.pop(),'/free')
  await submit(false,'free')
  assert.equal(redirects.pop(),'/dashboard/workspace')
  await submit(false,'company')
  assert.equal(redirects.pop(),'/request-access?plan=company')

  const PlanRequest=require('../src/components/PlanRequest').default
  const states=[],requests=[]
  let at=0
  React.useState=value=>{const key=at++;if(!(key in states))states[key]=value;return [states[key],v=>states[key]=v]}
  function current() {
   at=0
   return PlanRequest({userId:confirmed.id,plan:'pro',initial:null,account:'one@example.test',unavailable:false})
  }
  auth.getUser=async()=>result({user:account})
  let fail=false
  client.createClient=()=>({auth,rpc:async(name,args)=>{
   assert.equal(name,'cpmreview_request_plan')
   requests.push(args)
   return fail?{data:null,error:{message:'private message'}}:result({plan:args.p_plan,company:args.p_company,requested_at:'2027-01-02T03:04:05Z'})
  }})
  find(current(),'select').props.onChange({target:{value:'company'}})
  find(current(),'input').props.onChange({target:{value:'  Acme  '}})
  assert.equal(requests.length,0)
  async function send(){await find(current(),'form').props.onSubmit({preventDefault(){}})}
  account={...confirmed,id:'different-user'}
  await send()
  assert.equal(requests.length,0)
  account=confirmed
  find(current(),'select').props.onChange({target:{value:'company'}})
  await send()
  assert.deepEqual(requests,[{p_plan:'company',p_company:'Acme'}])
  assert.equal(find(current(),'button').props.disabled,true)
  await send()
  assert.equal(requests.length,1)
  find(current(),'select').props.onChange({target:{value:'pro'}})
  fail=true
  await send()
  assert.equal(find(current(),'button').props.disabled,true)
  assert(!JSON.stringify(current()).includes('private message'))
  assert.equal(redirects.length,0)
 }finally{
  React.useState=origState;client.createClient=originalClient;global.FormData=origData
  if(origWindow===undefined)delete global.window
  else global.window=origWindow
 }
}

async function test(){
 const rpc=async()=>result('free')
 const old=async()=>result([{org_id:'old'}])
 const missing=async()=>({error:{code:'PGRST202'},data:null})
 assert.equal(await checkAccess(null,true,rpc,old),'guest')
 assert.equal(await checkAccess({id:'u'},true,rpc,old),'unverified')
 assert.equal(await checkAccess(confirmed,true,rpc,old),'free')
 assert.equal(await checkAccess(confirmed,false,rpc,old),'free')
 assert.equal(await checkAccess(confirmed,false,missing,old),'member')
 assert.equal(await checkAccess(confirmed,true,missing,old),'unavailable')
 assert.equal(await checkAccess(confirmed,false,missing,async()=>result([])),'unavailable')
 assert.equal(await checkAccess(confirmed,false,async()=>{throw new Error('offline')},old),'unavailable')
 assert.equal(await checkAccess(confirmed,false,async()=>({error:{code:'42501'}}),old),'unavailable')
 assert.equal(routeFor('guest','dashboard'),'/login')
 assert.equal(routeFor('unavailable','dashboard'),'/access-unavailable')
 assert.equal(routeFor('unverified','free'),'/login?error=email_not_verified')
 assert.equal(routeFor('free','dashboard'),'/free')
 assert.equal(routeFor('free','start'),'/free')
 assert.equal(routeFor('member','free'),'/dashboard/workspace')
 assert.equal(routeFor('member','dashboard'),null)
 assert.equal(apiStatus('unavailable'),503)
 process.env.CPMREVIEW_STARTER_ENABLED='false'
 ready=true
 assert(!/Request free access|mailto:sales/i.test(render(await home())))
 const paused=render(await start({searchParams:{plan:'company'}}))
 assert(paused.includes('Check again')&&paused.includes('href="/start?plan=company"')&&paused.includes('href="/sample"'))
 assert(!paused.includes('mailto:'))
 assert(paused.includes('New registrations are paused')&&paused.includes('href="/login?plan=company"'))
 assert.equal((paused.match(/href="\/sample"/g)||[]).length,1)
 assert(render(await login({searchParams:{}})).includes('type="password"'))
 assert(!render(await start({})).includes('type="password"'))
 process.env.CPMREVIEW_STARTER_ENABLED='true'
 ready=false
 assert(!render(await start({})).includes('Create free account'))
 ready=true
 const html=render(await home())
 for(const s of ['No P6 experience? No problem.','Microsoft Project (.xml)','Primavera P6 (.xer)','Start one project free','Explore sample project','href="/sample"','href="/login"','href="/start"','href="/start?plan=pro"','href="/start?plan=company"','mailto:support@cpmreview.com','14-day lookahead','Five biggest milestone delays','Full milestone history','Portfolio dashboard'])assert(html.includes(s),s)
 assert(!/control-lens|pilot access|checkout|15-day|mailto:sales/i.test(html))
 for(const item of ['free','company','pro','invalid',['company','pro'],'//outside.example']){
  const valid=item==='pro'||item==='company'?item:'free'
  assert.equal(signupPlan(item),valid)
  const form=render(await start({searchParams:{plan:item}}))
  assert.match(form,/name="company" autoComplete="organization"/i)
  assert(form.includes('value="'+valid+'" selected=""'))
  assert(!form.includes('mailto:'))
  if(valid!=='free'){
   assert(form.includes('Paid features stay locked'))
   assert(form.includes('href="/login?plan='+valid+'"'))
  }
 }
 await submitForms()
 await assert.rejects(()=>requestPage({searchParams:{plan:'company'}}),e=>e.digest.includes('/start?plan=company'))
 await assert.rejects(()=>requestPage({searchParams:{plan:'//outside.test'}}),e=>e.digest.includes('/start?plan=pro'))
 user={id:'not-confirmed'}
 await assert.rejects(()=>requestPage({searchParams:{plan:'pro'}}),e=>e.digest.includes('/login?error=email_not_verified'))
 user=confirmed
 const fallback=render(await requestPage({searchParams:{plan:'company'}}))
 assert(fallback.includes('Check again')&&!fallback.includes('<form'))
 const originalRpc=db.rpc
 const seen=[]
 let requested=null
 db.rpc=async name=>{seen.push(name);return result(requested)}
 const noPlan=render(await requestPage({searchParams:{plan:'company'}}))
 assert(noPlan.includes('Submit interest')&&noPlan.includes('value="company" selected=""'))
 requested={plan:'company',company:'Example',requested_at:'2027-01-01T07:00Z'}
 const saved=render(await requestPage({}))
 assert(saved.includes('Company interest saved')&&saved.includes('01 Jan 2027')&&saved.includes('value="Example"'))
 assert.deepEqual(seen,['cpmreview_my_plan','cpmreview_my_plan'])
 db.rpc=originalRpc
 user=null
 assert(render(await start({})).includes('Create free account'))
 assert(render(await sample()).includes('Start one project free'))
 assert.equal((await denyNonMember()).status,401)
 user=confirmed
 for(const p of ['pro','company'])await assert.rejects(()=>start({searchParams:{plan:p}}),e=>e.digest.includes(requestAccessHref(p)))
 await assert.rejects(()=>start({searchParams:{plan:'invalid'}}),e=>e.digest.includes('/free'))
 assert.equal((await denyNonMember()).status,403)
 await assert.rejects(()=>requireArea('dashboard'),e=>e.digest.includes('/free'))
 await requireArea('free')
 for(const key of ['compare','trend-report','help','rfi','analyze','notify-signup','meeting','meeting/callback']){
  const code=fs.readFileSync(path.join(__dirname,'../src/app/api',key,'route.ts'),'utf8')
  assert.equal(code.match(/export async function (GET|POST)\(/g).length,code.match(/await denyNonMember\(\)/g).length,key)
 }
 for(const key of ['compare','trend-report','analyze']){
  const req=await require('../src/app/api/'+key+'/route').POST({})
  assert.equal(req.status,403)
 }
 plan='member'
 await assert.rejects(()=>start({searchParams:{plan:'company'}}),e=>e.digest.includes('/request-access?plan=company'))
 assert.equal(await denyNonMember(),null)
 await requireArea('dashboard')
 await assert.rejects(()=>requireArea('free'),e=>e.digest.includes('/dashboard/workspace'))
 plan=null
 assert.equal((await denyNonMember()).status,503)
 console.log('PASS | Starter signup, verified plan requests, public pages, plan limits and API denials')
}
test().catch(err=>{console.error(err);process.exitCode=1})
