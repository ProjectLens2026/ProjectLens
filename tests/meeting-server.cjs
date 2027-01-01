// Offline API tests. No real credentials, HTTP requests, events or messages.
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript')
const assert=require('node:assert/strict')
const {NextRequest}=require('next/server')
const origin='https://example.test'
Object.assign(process.env,{MEETING_ORIGIN:origin,MEETING_COOKIE_SECRET:'QA only. Never use this string in production.',
  TEAMS_CLIENT_ID:'teams-test',TEAMS_CLIENT_SECRET:'secret1',ZOOM_CLIENT_ID:'zoom-test',ZOOM_CLIENT_SECRET:'secret2'})
const meeting={projectId:'12345678-1234-4567-8901-abcdefabcdef',versionId:'12345678-1234-4567-8901-123456789012',
  requestId:'12345678-1234-4567-8901-999999999999',start:'2099-05-21T17:00:00.000Z',duration:30,title:'Fixture'}
let user='Alice',allowed=true,enabled=true
const db={
  auth:{getUser:async()=>({data:{user:user?{id:user}:null}})},
  rpc:async(key,args)=>({data:key==='cpmr_can_write'&&args.p_project===meeting.projectId&&!args.p_decision&&allowed}),
  from:table=>{
    const equal={}
    return {eq(k,v){equal[k]=v;return this},is(k,v){equal[k]=v;return this},select(){return this},
      async maybeSingle(){return {data:table==='schedule_versions'&&equal.project_id===meeting.projectId&&
        equal.id===meeting.versionId&&equal.deleted_at===null&&equal.archived_at===null?{id:meeting.versionId}:null}}}
  }
}
function load(name){
  const code=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src',name+'.ts'),'utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}
  }).outputText
  const out={}
  new Function('require','exports',code)(name=>name==='./supabase/server'?{createClient:()=>db}:
    name==='@/lib/meetingServer'?lib:name.startsWith('./')?load('lib/'+name.slice(2)):require(name),out)
  return out
}
const lib=load('lib/meetingServer'),api=load('app/api/meeting/route'),callback=load('app/api/meeting/callback/route')
const cookieJar=new Map()
function apply(res){
  for(const c of res.cookies.getAll()){
    assert.ok(c.httpOnly&&c.secure&&c.sameSite==='lax'&&c.path==='/api/meeting')
    if(c.value)cookieJar.set(c.name,c.value);else cookieJar.delete(c.name)
  }
  assert.ok(![...cookieJar.values()].join('').includes('PRIVATE-TOKEN'))
  return res
}
const endpoint=origin+'/api/meeting'
function request(url=endpoint,body,from=origin){
  const headers={origin:from,'content-type':'application/json',cookie:Array.from(cookieJar,([k,v])=>k+'='+v).join('; ')}
  return new NextRequest(url,{headers,...(body?{method:'POST',body:JSON.stringify(body)}:{})})
}
const post=(provider,action,extra,from)=>api.POST(request(endpoint,{...meeting,provider,action,...extra},from))
const token='PRIVATE-TOKEN'+'.'.repeat(2800)
const links={teams:'https://teams.microsoft.com/l/meetup-join/example/0',zoom:'https://us99web.zoom.us/j/123?pwd=test'}
let requests=0
global.fetch=async(url,opts)=>{
  requests++
  assert.equal(opts.redirect,'error')
  if(url.endsWith('/token')){
    const teams=url.includes('microsoft')
    if(teams)assert.ok(opts.body.get('code_verifier'))
    else assert.match(opts.headers.Authorization,/^Basic /)
    assert.equal(opts.body.get('redirect_uri'),endpoint+'/callback')
    return Response.json({access_token:token,refresh_token:'ignore-me',expires_in:3600})
  }
  assert.equal(opts.headers.Authorization,'Bearer '+token)
  if(url.includes('/calendar?'))return Response.json({allowedOnlineMeetingProviders:enabled?['teamsForBusiness']:[]})
  const body=JSON.parse(opts.body)
  if(url==='https://graph.microsoft.com/v1.0/me/events'){
    assert.equal(body.transactionId,meeting.requestId)
    assert.equal(body.sensitivity,'private')
    assert.equal(body.end.dateTime,'2099-05-21T17:30:00')
    assert.equal(body.attendees,undefined)
    return Response.json({onlineMeeting:{joinUrl:links.teams}})
  }
  assert.equal(url,'https://api.zoom.us/v2/users/me/meetings')
  assert.equal(body.settings.meeting_invitees,undefined)
  assert.ok(body.settings.waiting_room)
  return Response.json({join_url:links.zoom,start_url:'PRIVATE-HOST-LINK'})
}
;(async()=>{
  assert.equal((await post('zoom','connect',{},'https://wrong.test')).status,403)
  user=null
  assert.equal((await api.GET(request())).status,401)
  user='Alice'
  allowed=false
  assert.equal((await post('teams','create')).status,403)
  allowed=true
  assert.equal((await post('teams','connect',{versionId:meeting.projectId})).status,403)
  for(const provider of ['teams','zoom']){
    const initial=await (await api.GET(request())).json()
    assert.deepEqual(initial[provider],{configured:true,connected:false})
    const res=apply(await post(provider,'connect'))
    const auth=new URL((await res.json()).url)
    assert.equal(auth.searchParams.get('redirect_uri'),endpoint+'/callback')
    const state=auth.searchParams.get('state')
    if(provider==='teams')assert.equal(auth.searchParams.get('code_challenge_method'),'S256')
    const back=state=>callback.GET(request(endpoint+'/callback?code=fixture&state='+state))
    const before=requests
    assert.match(await (await back(state+'wrong')).text(),/"ok":false/)
    user='Bob'
    assert.match(await (await back(state)).text(),/"ok":false/)
    user='Alice'
    assert.equal(requests,before)
    const text=await apply(await back(state)).text()
    assert.match(text,/"ok":true/)
    assert.ok(!text.includes('PRIVATE')&&text.includes(origin))
    assert.match(await (await back(state)).text(),/"ok":false/)
    assert.equal((await (await api.GET(request())).json())[provider].connected,true)
    user='Bob'
    assert.equal((await post(provider,'create')).status,401)
    user='Alice'
    assert.equal((await post(provider,'create',{duration:0})).status,400)
    assert.equal((await post(provider,'create',{start:'2000-01-01T00:00:00Z'})).status,400)
    assert.equal((await post(provider,'create',{start:'2099-02-31T00:00:00Z'})).status,400)
    assert.equal(requests,before+1)
    if(provider==='teams'){
      enabled=false
      assert.equal((await post(provider,'create')).status,400)
      enabled=true
    }
    assert.deepEqual(await (await post(provider,'create')).json(),{provider,joinUrl:links[provider]})
    apply(await post(provider,'disconnect'))
    assert.equal((await post(provider,'create')).status,401)
    assert.equal(cookieJar.size,0)
  }
  assert.equal(lib.validJoin('https://zoom.us/s/123?zak=host','zoom'),false)
  assert.equal(lib.validJoin('https://zoom.us/j/123?zak=host','zoom'),false)
  assert.equal(lib.validJoin('https://other.test/fake','teams'),false)
  delete process.env.MEETING_COOKIE_SECRET
  assert.equal((await (await api.GET(request())).json()).teams.configured,false)
  console.log('PASS private meeting APIs with mocked Supabase, Zoom and Graph, signed-in permissions, state, expiration controls, link-only output and disconnect')
})().catch(e=>{console.error(e);process.exitCode=1})
