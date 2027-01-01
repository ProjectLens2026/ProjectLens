// Server routes only. No service-role key, provider tokens in project JSON,
// background refresh, email delivery, or participant data sent to providers.
import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto'
import {NextResponse,type NextRequest} from 'next/server'
import {createClient} from './supabase/server'
import {safeJoinUrl} from './meetingInvite'

export type Provider='teams'|'zoom'
export type Context={user:string; db:ReturnType<typeof createClient>}
export class MeetingError extends Error {
  constructor(message:string,readonly status=400){super(message)}
}
export const privateHeaders={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}
export const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:privateHeaders})
export function problem(e:unknown) {
  return e instanceof MeetingError?json({error:e.message},e.status):json({error:'Unable to verify meeting access. Try again.'},503)
}
export const uuid=(id:unknown):id is string=>typeof id==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id)
export function originFor(req:NextRequest) {
  try{
    const url=new URL(process.env.MEETING_ORIGIN||'')
    if(url.protocol==='https:'&&url.href===url.origin+'/'&&url.origin===req.nextUrl.origin)return url.origin
  }catch{/* Unconfigured providers remain disabled. */}
  return ''
}
export async function authenticate():Promise<Context> {
  const db=createClient()
  const {data,error}=await db.auth.getUser()
  if(error||!data.user)throw new MeetingError('Sign in to CPMreview first.',401)
  return {db,user:data.user.id}
}
export async function authorize({db}:Context,project:unknown,version:unknown){
  if(!uuid(project)||!uuid(version))throw new MeetingError('Select a saved project and schedule version.')
  // Same database permission as editing the project. The version query also
  // enforces RLS and must match the project, including on OAuth callback.
  const edit=await db.rpc('cpmr_can_write',{p_project:project,p_decision:false})
  if(edit.error||edit.data!==true)throw new MeetingError('Project edit access is required.',403)
  const match=await db.from('schedule_versions').select('id').eq('project_id',project).eq('id',version)
    .is('deleted_at',null).is('archived_at',null).maybeSingle()
  if(match.error||!match.data)throw new MeetingError('Choose an accessible, active schedule version.',403)
}

const entra='https://login.microsoftonline.com/organizations/oauth2/v2.0'
const zoom='https://zoom.us/oauth'
export function settings(origin:string,provider:Provider) {
  const teams=provider==='teams'
  const id=(teams?process.env.TEAMS_CLIENT_ID:process.env.ZOOM_CLIENT_ID)?.trim()
  const secret=(teams?process.env.TEAMS_CLIENT_SECRET:process.env.ZOOM_CLIENT_SECRET)?.trim()
  const key=process.env.MEETING_COOKIE_SECRET?.trim()
  if(!origin||!id||!secret||!key||key.length<32)return null
  return {id,secret,key:createHash('sha256').update(key).digest(),provider,origin,base:teams?entra:zoom,
    callback:origin+'/api/meeting/callback'}
}
type Config=NonNullable<ReturnType<typeof settings>>
type Session={token:string;expires:number}
type State={state:string;verifier:string;project:string;version:string;expires:number}
type Purpose='token'|'flow'
const identifier=(cfg:Config,kind:Purpose)=>'__Secure-cpm-'+cfg.provider+'-'+kind
const cookieOptions={secure:true,httpOnly:true,sameSite:'lax' as const,path:'/api/meeting'}
const aad=(cfg:Config,user:string,kind:Purpose)=>Buffer.from(JSON.stringify([cfg.origin,cfg.id,cfg.provider,user,kind]))
const chunk=3300
// Split larger Graph credentials across two cookies, never across providers.
// GCM binds every credential to the signed-in user, application and purpose.
function store(res:NextResponse,cfg:Config,user:string,kind:Purpose,data:Session|State) {
  const iv=randomBytes(12)
  const cipher=createCipheriv('aes-256-gcm',cfg.key,iv)
  cipher.setAAD(aad(cfg,user,kind))
  const value=Buffer.concat([iv,cipher.update(JSON.stringify(data)),cipher.final(),cipher.getAuthTag()]).toString('base64url')
  if(value.length>2*chunk)throw new MeetingError('The provider returned an oversized credential. Contact your administrator.')
  const maxAge=Math.max(1,Math.floor((data.expires-Date.now())/1000))
  for(let i=0;i<2;i++){
    const part=value.slice(i*chunk,(i+1)*chunk)
    res.cookies.set(identifier(cfg,kind)+i,part,{...cookieOptions,maxAge:part?maxAge:0})
  }
}
export function clear(res:NextResponse,cfg:Config,kind:Purpose) {
  for(let i=0;i<2;i++)res.cookies.set(identifier(cfg,kind)+i,'',{...cookieOptions,maxAge:0})
}
function read<T extends Session|State>(req:NextRequest,cfg:Config,user:string,kind:Purpose):T|null {
  const key=identifier(cfg,kind)
  const first=req.cookies.get(key+'0')?.value
  if(!first)return null
  try{
    const value=Buffer.from(first+(req.cookies.get(key+'1')?.value||''),'base64url')
    const dec=createDecipheriv('aes-256-gcm',cfg.key,value.subarray(0,12))
    dec.setAAD(aad(cfg,user,kind))
    dec.setAuthTag(value.subarray(-16))
    const data=JSON.parse(Buffer.concat([dec.update(value.subarray(12,-16)),dec.final()]).toString()) as T
    return data.expires>Date.now()?data:null
  }catch{return null}
}
export function credential(req:NextRequest,cfg:Config,user:string) {
  return read<Session>(req,cfg,user,'token')?.token
}
export function connect(cfg:Config,user:string,project:string,version:string) {
  const state=cfg.provider+'.'+randomBytes(32).toString('base64url')
  const verifier=randomBytes(48).toString('base64url')
  const params=new URLSearchParams({client_id:cfg.id,response_type:'code',redirect_uri:cfg.callback,state})
  if(cfg.provider==='teams'){
    params.set('scope','https://graph.microsoft.com/Calendars.ReadWrite')
    params.set('code_challenge',createHash('sha256').update(verifier).digest('base64url'))
    params.set('code_challenge_method','S256')
    params.set('prompt','select_account')
  }
  const res=json({url:cfg.base+'/authorize?'+params})
  store(res,cfg,user,'flow',{state,verifier,project,version,expires:Date.now()+600000})
  return res
}
async function providerFetch(url:string,opts:RequestInit,message:string){
  try{
    const res=await fetch(url,{...opts,signal:AbortSignal.timeout(14000),redirect:'error',cache:'no-store'})
    if(res.status===401)throw new MeetingError('Authorization expired or was rejected. Reconnect the provider.',401)
    if(res.ok)return await res.json()
  }catch(e){if(e instanceof MeetingError)throw e}
  throw new MeetingError(message,502)
}
export async function exchange(req:NextRequest,cfg:Config,ctx:Context,res:NextResponse) {
  const flow=read<State>(req,cfg,ctx.user,'flow')
  const query=req.nextUrl.searchParams,code=query.get('code')
  if(!flow||query.get('state')!==flow.state)throw new MeetingError('The connection request expired. Start again from CPMreview.')
  if(!code||query.has('error'))throw new MeetingError('Connection was cancelled or declined.')
  await authorize(ctx,flow.project,flow.version)
  const body=new URLSearchParams({grant_type:'authorization_code',redirect_uri:cfg.callback,code})
  const headers:Record<string,string>={'Content-Type':'application/x-www-form-urlencoded'}
  if(cfg.provider==='teams'){
    body.set('client_id',cfg.id)
    body.set('client_secret',cfg.secret)
    body.set('code_verifier',flow.verifier)
  }else headers.Authorization='Basic '+Buffer.from(cfg.id+':'+cfg.secret).toString('base64')
  const error='Could not connect. Check the app credentials, permissions and callback address.'
  const data=await providerFetch(cfg.base+'/token',{method:'POST',headers,body},error)
  const ttl=Math.min(3600,Number(data?.expires_in))-60
  if(typeof data?.access_token!=='string'||!data.access_token||!Number.isFinite(ttl)||ttl<1)throw new MeetingError(error)
  store(res,cfg,ctx.user,'token',{token:data.access_token,expires:Date.now()+ttl*1000})
  clear(res,cfg,'flow')
}

type Meeting={title:string;duration:number;start:string;requestId:string}
export function validateMeeting({title,duration,start,requestId}:Meeting) {
  if(typeof title!=='string'||!title.trim()||title.length>200||/[\u0000-\u001F\u007F]/.test(title))throw new MeetingError('Enter a meeting title of 1 to 200 characters.')
  if(!uuid(requestId))throw new MeetingError('A meeting request ID is required.')
  if(!Number.isInteger(duration)||duration<1||duration>1440)throw new MeetingError('Select a duration from 1 to 1440 minutes.')
  const time=typeof start==='string'?Date.parse(start):NaN
  if(!Number.isFinite(time)||time<=Date.now()||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(start)||
    new Date(time).toISOString().slice(0,19)!==start.slice(0,19))throw new MeetingError('Select a future meeting date and time.')
  return {title:title.trim(),start:new Date(time).toISOString().slice(0,19),end:new Date(time+duration*60000).toISOString().slice(0,19),duration,requestId}
}
export function validJoin(value:unknown,provider:Provider):value is string {
  return typeof value==='string'&&!!safeJoinUrl(provider,value)
}
export async function createMeeting(provider:Provider,token:string,input:Meeting) {
  const {title,start,end,duration,requestId}=validateMeeting(input)
  const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'}
  const teams=provider==='teams',graph='https://graph.microsoft.com/v1.0/me'
  if(teams){
    const calendar=await providerFetch(graph+'/calendar?$select=allowedOnlineMeetingProviders',{headers},
      'Cannot read your Outlook calendar. Check delegated calendar permission.')
    if(!calendar?.allowedOnlineMeetingProviders?.includes('teamsForBusiness'))
      throw new MeetingError('The selected Outlook calendar does not support Teams meetings.')
  }
  const payload=teams?
    {subject:title,start:{dateTime:start,timeZone:'UTC'},end:{dateTime:end,timeZone:'UTC'},sensitivity:'private',
      isOnlineMeeting:true,onlineMeetingProvider:'teamsForBusiness',transactionId:requestId}:
    {type:2,topic:title,start_time:start+'Z',duration,timezone:'UTC',default_password:true,
      settings:{use_pmi:false,waiting_room:true,join_before_host:false}}
  const caution='No join link confirmed. Check your provider calendar before trying again.'
  // This call must never be retried automatically. Some providers may create
  // the meeting successfully even if the response times out.
  const result=await providerFetch(teams?graph+'/events':'https://api.zoom.us/v2/users/me/meetings',
    {method:'POST',headers,body:JSON.stringify(payload)},caution)
  const link=teams?result?.onlineMeeting?.joinUrl:result?.join_url
  if(!validJoin(link,provider))throw new MeetingError(caution,502)
  return {joinUrl:link,provider}
}
