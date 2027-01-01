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
 assert(render(await home()).includes('Request free access'))
 assert(!render(await start()).includes('type="password"'))
 process.env.CPMREVIEW_STARTER_ENABLED='true'
 ready=false
 assert(!render(await start()).includes('Create free account'))
 ready=true
 const html=render(await home())
 for(const s of ['No P6 experience? No problem.','Microsoft Project (.xml)','Primavera P6 (.xer)','Start one project free','Explore sample project','href="/sample"','href="/login"','sales@cpmreview.com','support@cpmreview.com','14-day lookahead','Five biggest milestone delays','Full milestone history','Portfolio dashboard'])assert(html.includes(s),s)
 assert(!/control-lens|pilot access|checkout|15-day/i.test(html))
 assert(render(await start()).includes('Create free account'))
 assert(render(await sample()).includes('Start one project free'))
 assert.equal((await denyNonMember()).status,401)
 user=confirmed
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
 assert.equal(await denyNonMember(),null)
 await requireArea('dashboard')
 await assert.rejects(()=>requireArea('free'),e=>e.digest.includes('/dashboard/workspace'))
 plan=null
 assert.equal((await denyNonMember()).status,503)
 console.log('PASS | Starter and company routes, registration switch, public pages, plan limits and API denials')
}
test().catch(err=>{console.error(err);process.exitCode=1})
