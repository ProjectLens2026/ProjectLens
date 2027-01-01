import { denyNonMember } from '@/lib/starterServer'
import {randomBytes} from 'node:crypto'
import {NextResponse,type NextRequest} from 'next/server'
import {authenticate,exchange,MeetingError,originFor,privateHeaders,settings} from '@/lib/meetingServer'

export const runtime='nodejs'
export const dynamic='force-dynamic'

function finish(origin:string,error?:string){
  const nonce=randomBytes(20).toString('base64')
  // Only application-authored messages are displayed. Never forward an OAuth
  // code, state, credential, or arbitrary provider error to a browser window.
  const text=error||'Connected. Return to your meeting agenda.'
  const event=JSON.stringify({type:'cpm-meeting-auth',ok:!error,error}).replace(/</g,'\\u003c')
  const html=`<!doctype html><html lang="en"><head><title>CPMreview meeting connection</title><meta charset="utf-8"></head>
    <body><h1>CPMreview</h1><p>${text}</p><p>You can close this window.</p>
    <script nonce="${nonce}">history.replaceState(null,'',location.pathname);
    if(window.opener && !window.opener.closed){window.opener.postMessage(${event},${JSON.stringify(origin)});window.close()}</script></body></html>`
  return new NextResponse(html,{headers:{...privateHeaders,'Content-Type':'text/html; charset=utf-8',
    'Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; frame-ancestors 'none'; base-uri 'none'"}})
}
export async function GET(req:NextRequest){
  const denied = await denyNonMember()
  if (denied) return denied
  const origin=originFor(req)
  if(!origin)return new NextResponse('Meeting callback site is not configured.',{status:400,headers:privateHeaders})
  try{
    const provider=req.nextUrl.searchParams.get('state')?.split('.')[0]
    const cfg=(provider==='teams'||provider==='zoom')&&settings(origin,provider)
    if(!cfg)throw new MeetingError('Start the connection again from CPMreview.')
    const ctx=await authenticate()
    const res=finish(origin)
    await exchange(req,cfg,ctx,res)
    return res
  }catch(e){return finish(origin,e instanceof MeetingError?e.message:'Connection failed. Return to CPMreview and try again.')}
}
