import { denyNonMember } from '@/lib/starterServer'
import type {NextRequest} from 'next/server'
import {authenticate,authorize,clear,connect,createMeeting,credential,json,MeetingError,originFor,problem,settings,type Provider} from '@/lib/meetingServer'

export const runtime='nodejs'
export const dynamic='force-dynamic'

export async function GET(req:NextRequest){
  const denied = await denyNonMember()
  if (denied) return denied
  try{
    const {user}=await authenticate()
    const status=(provider:Provider)=>{
      const cfg=settings(originFor(req),provider)
      return {configured:!!cfg,connected:!!cfg&&!!credential(req,cfg,user)}
    }
    return json({teams:status('teams'),zoom:status('zoom')})
  }catch(e){return problem(e)}
}

export async function POST(req:NextRequest){
  const denied = await denyNonMember()
  if (denied) return denied
  try{
    const origin=originFor(req)
    if(!origin||origin!==req.headers.get('origin'))throw new MeetingError('Meeting links require the configured CPMreview site.',403)
    if(req.headers.get('content-type')?.split(';')[0].trim()!=='application/json')throw new MeetingError('Expected a JSON meeting request.')
    const ctx=await authenticate()
    const body=await req.json().catch(()=>null)
    const {action,provider,projectId,versionId}=body||{}
    if(provider!=='teams'&&provider!=='zoom')throw new MeetingError('Select Teams or Zoom.')
    const cfg=settings(origin,provider)
    if(!cfg)throw new MeetingError('This provider has not been configured.',503)
    if(action==='disconnect'){
      const res=json({ok:true})
      clear(res,cfg,'flow')
      clear(res,cfg,'token')
      return res
    }
    if(action!=='connect'&&action!=='create')throw new MeetingError('Choose a meeting action.')
    await authorize(ctx,projectId,versionId)
    if(action==='connect')return connect(cfg,ctx.user,projectId,versionId)
    const token=credential(req,cfg,ctx.user)
    if(!token)throw new MeetingError('Connect the meeting provider first.',401)
    try{
      return json(await createMeeting(provider,token,body))
    }catch(e){
      const res=problem(e)
      if(e instanceof MeetingError&&e.status===401)clear(res,cfg,'token')
      return res
    }
  }catch(e){return problem(e)}
}
