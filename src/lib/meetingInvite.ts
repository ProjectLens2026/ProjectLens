import type {BriefMeeting} from './meetingTypes'
import {draftLinks} from './teamActions'

type Provider=BriefMeeting['provider']
export const providerName={teams:'Microsoft Teams',zoom:'Zoom'}

export function safeJoinUrl(provider:Provider,input:string){
  if(!input||input.length>4096||/[\u0000-\u0020\\]/.test(input.trim()))return ''
  try{
    const u=new URL(input.trim())
    if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash)return ''
    const host=u.hostname
    if(provider==='teams'){
      if(!['teams.microsoft.com','teams.cloud.microsoft','teams.live.com'].includes(host))return ''
      if(!/^\/(?:l\/meetup-join\/[^/]+\/\d+|meet\/[a-zA-Z0-9._-]+)\/?$/i.test(u.pathname))return ''
    }else if(provider==='zoom'){
      if(!/(^|\.)zoom\.(us|com)$/.test(host)||!/^\/(?:j\/\d+|wc\/join\/\d+|my\/[\w.-]+)\/?$/i.test(u.pathname))return ''
      // Never publish a host key, ZAK or a registrant-specific token.
      let unsafe=false
      u.searchParams.forEach((_,key)=>{if(!['pwd','omn','from','prefer','jst'].includes(key.toLowerCase()))unsafe=true})
      if(unsafe)return ''
    }else return ''
    return u.href
  }catch{return ''}
}
export function safeAuth(provider:Provider,value:string) {
  try{
    const u=new URL(value)
    return !u.username&&!u.password&&!u.hash&&u.origin+u.pathname===(provider==='teams'?
      'https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize':'https://zoom.us/oauth/authorize')
  }catch{return false}
}
export function validMeeting(m?:BriefMeeting):m is BriefMeeting{
  return !!m&&!!safeJoinUrl(m.provider,m.joinUrl)&&Number.isInteger(m.duration)&&m.duration>=1&&m.duration<=1440&&
    Number.isFinite(Date.parse(m.start))&&Number.isFinite(Date.parse(m.createdAt))&&typeof m.uid==='string'&&
    /^[a-z\d-]{1,80}$/i.test(m.uid)&&typeof m.title==='string'&&!!m.title.trim()
}
export const localInput=(time:Date)=>new Date(time.getTime()-time.getTimezoneOffset()*60000).toISOString().slice(0,16)
export function toInstant(input:string) {
  const d=new Date(input)
  return Number.isFinite(d.getTime())&&localInput(d)===input?d.toISOString():''
}
export function meetingTime(m:BriefMeeting){
  return new Date(m.start).toLocaleString('en-GB',{year:'numeric',month:'short',day:'2-digit',hour:'2-digit',minute:'2-digit',timeZoneName:'short'})+' · '+m.duration+' min'
}
export function includeMeeting(body:string,m?:BriefMeeting){
  if(!validMeeting(m))return body
  return [m.title,meetingTime(m)+' ('+Intl.DateTimeFormat().resolvedOptions().timeZone+')',
    'Join '+providerName[m.provider]+' · '+safeJoinUrl(m.provider,m.joinUrl),'',body].join('\n')
}
const utc=(v:string|number)=>new Date(v).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z')
const safeText=(text:string)=>text.replace(/\\/g,'\\\\').replace(/\r\n?|\n/g,'\\n').replace(/([,;])/g,'\\$1').replace(/[\u0000-\u001f]/g,'')
// RFC 5545 limits physical lines by octet, including continuation whitespace.
function fold(line:string){
  let s='',n=0
  const utf8=new TextEncoder()
  for(const c of Array.from(line)){
    const bytes=utf8.encode(c).length
    if(n+bytes>75){s+='\r\n ';n=1}
    s+=c;n+=bytes
  }
  return s
}
export function calendarFile(m:BriefMeeting,notes:string){
  if(!validMeeting(m))throw new Error('Invalid meeting details')
  const url=safeJoinUrl(m.provider,m.joinUrl)
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//CPMreview//Coordination meeting//EN','CALSCALE:GREGORIAN',
    'BEGIN:VEVENT','UID:'+m.uid+'@cpmreview.com','DTSTAMP:'+utc(m.createdAt),'DTSTART:'+utc(m.start),
    'DTEND:'+utc(Date.parse(m.start)+m.duration*60000),'SUMMARY:'+safeText(m.title),'LOCATION:'+providerName[m.provider],
    'URL:'+url,'DESCRIPTION:'+safeText('Join '+providerName[m.provider]+' · '+url+'\n\n'+notes),
    'END:VEVENT','END:VCALENDAR',''].map(fold).join('\r\n')
}
export function withRecipient(subject:string,body:string,address:string){
  // Only plain addresses, kept separately for each audience.
  const recipients=Array.from(new Set(address.split(/[,;]+/).map(x=>x.trim()).filter(Boolean)))
  if(recipients.some(s=>!/^[A-Z\d._+-]+@[A-Z\d.-]+\.[A-Z]{2,}$/i.test(s)))return null
  const target=recipients.join(',')
  const base=draftLinks(subject,body)
  if(!target)return base
  const to=recipients.map(encodeURIComponent).join(',')
  const full={gmail:base.gmail+'&to='+to,outlook:base.outlook+'&to='+to,mail:base.mail.replace('mailto:?','mailto:'+to+'?')}
  if(!base.paste&&Object.values(full).some(url=>url.length>1800)){
    const subjectOnly=draftLinks(subject,'')
    return {paste:true,gmail:subjectOnly.gmail+'&to='+to,outlook:subjectOnly.outlook+'&to='+to,
      mail:subjectOnly.mail.replace('mailto:?','mailto:'+to+'?')}
  }
  return {paste:base.paste,...full}
}
