'use client'
import {useEffect,useRef,useState} from 'react'
import {Copy,ExternalLink,Video,X} from 'lucide-react'
import type {BriefMeeting,BriefProps,Audience} from '@/lib/meetingTypes'
import {audiences} from '@/lib/meetingExport'
import {cloudId} from '@/lib/controlWorkflow'
import {localInput,meetingTime,providerName,safeAuth,safeJoinUrl,toInstant,validMeeting} from '@/lib/meetingInvite'

type Provider=BriefMeeting['provider']
type MeetingAccounts=Record<Provider,{configured:boolean;connected:boolean}>
type Options=Pick<BriefProps,'draft'|'priorMeeting'|'p'|'update'> & {
  close:()=>void; send:(audience:Audience)=>void; options:Audience[]; initial:Audience
}
function initialTime(date:string){
  const next=new Date()
  next.setHours(next.getHours()+1,0,0,0)
  return date&&date>localInput(next).slice(0,10)?date+'T09:00':localInput(next)
}
export function CopyJoin({meeting}:{meeting:BriefMeeting}){
  const [message,say]=useState('')
  async function copy(){
    const link=safeJoinUrl(meeting.provider,meeting.joinUrl)
    if(!link)return
    try{await navigator.clipboard.writeText(link);say('Link copied.')}
    catch{window.prompt('Copy the meeting link',link)}
  }
  return <button className="link" type="button" onClick={copy}><Copy size={15}/>{message||'Copy link'}</button>
}
export default function MeetingInvite({draft,priorMeeting,p,close,options,initial,update,send}:Options){
  const ref=useRef<HTMLDialogElement>(null),pop=useRef<Window|null>(null),cleanup=useRef(()=>{})
  const existing=validMeeting(draft.meeting)?draft.meeting:undefined
  const [provider,choose]=useState<Provider>(existing?.provider||'teams')
  const [title,setTitle]=useState(existing?.title||((p.project.projectId||p.project.name)+' coordination meeting').slice(0,200))
  const [when,setWhen]=useState(existing?localInput(new Date(existing.start)):initialTime(draft.date))
  const [duration,minutes]=useState(String(existing?.duration||30))
  const [link,paste]=useState(existing?.joinUrl||'')
  const [audience,setAudience]=useState(initial)
  const [accounts,setAccounts]=useState<MeetingAccounts>()
  const [notice,say]=useState(''),[busy,lock]=useState(false)
  const [pending,retain]=useState<BriefMeeting>(),[saved,done]=useState<BriefMeeting>()
  const [changed,edit]=useState(false)
  const [uncertain,warn]=useState(false)
  const slot=accounts?.[provider],name=providerName[provider]
  const blocked=busy||p.saving,disabled=blocked||!!pending||!!saved
  const date=when.slice(0,10),start=toInstant(when)
  const label=title.trim()
  const join=safeJoinUrl(provider,link)
  const valid=!!label&&!!start&&Number.isInteger(+duration)&&+duration>0&&+duration<=1440
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone
  const loaded=!!slot?.configured&&slot.connected

  async function refresh(){
    try{
      const r=await fetch('/api/meeting',{cache:'no-store',credentials:'same-origin'})
      if(!r.ok)throw Error()
      setAccounts(await r.json())
    }catch{setAccounts(undefined);say('Provider connection unavailable. Paste a participant link below.')}
  }
  useEffect(()=>{
    const node=ref.current!
    node.showModal()
    void refresh()
    return ()=>{cleanup.current();node.close()}
  },[])
  useEffect(()=>{
    if(!changed&&!pending&&!busy)return
    const guard=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=''}
    window.addEventListener('beforeunload',guard)
    return ()=>window.removeEventListener('beforeunload',guard)
  },[changed,pending,busy])
  function leave(){
    if(blocked)return
    if((pending||changed)&&!window.confirm(pending?'The provider created a meeting. Copy its link before leaving if it did not save. Close anyway?':'Discard the unsaved meeting details?'))return
    close()
  }
  function connectPopup(popup:Window,url:string){
    if(!safeAuth(provider,url)||popup.closed)throw Error('Could not open the provider. Check popup permissions or paste a link.')
    function message(e:MessageEvent){
      if(e.origin!==window.location.origin||e.source!==popup||e.data?.type!=='cpm-meeting-auth')return
      finish(e.data.ok?'Account connected.':e.data.error||'Connection failed. Paste a link to continue.')
    }
    const timer=window.setInterval(()=>{if(popup.closed)finish('Check the connection status or paste a link below.')},700)
    const timeout=window.setTimeout(()=>finish('Account connection timed out. Reconnect or paste a link.'),120000)
    function finish(text:string){
      cleanup.current()
      say(text);lock(false);void refresh()
    }
    cleanup.current=()=>{
      window.removeEventListener('message',message)
      window.clearInterval(timer);window.clearTimeout(timeout)
      pop.current=null
    }
    window.addEventListener('message',message)
    popup.location.href=url
  }
  async function store(meeting:BriefMeeting,generated:boolean){
    if(generated)retain(meeting)
    try{
      if(!await update({meeting,date}))throw Error()
      done(meeting);retain(undefined);edit(false);say('Meeting saved for this schedule. No invitations sent.')
    }catch{
      say(generated?'Meeting created, but the brief did not save. Copy the link or retry saving. No duplicate meeting will be created.':
        'Meeting could not be saved. Copy the link before reloading.')
    }
  }
  function confirmReplace(){
    return !existing||window.confirm('Replace the meeting details for this comparison? Earlier calendar invitations and provider events will remain unchanged.')
  }
  async function pasteLink(){
    if(blocked||!p.canEdit||!valid||!join||(!pending&&!confirmReplace()))return
    lock(true)
    try{
      const unchanged=existing&&join===existing.joinUrl&&existing.start===start&&existing.duration===+duration&&existing.title===label
      await store(pending||(unchanged?existing:{title:label,start,duration:+duration,provider,uid:crypto.randomUUID(),joinUrl:join,createdAt:new Date().toISOString()}),!!pending)
    }finally{lock(false)}
  }
  async function run(action:'connect'|'disconnect'|'create'){
    if(disabled||!p.canEdit)return
    if(action==='disconnect'&&!window.confirm('Disconnect your '+name+' account from CPMreview? Existing meetings will remain unchanged.'))return
    if(action==='create'&&(!valid||!loaded||Date.parse(start)<=Date.now()||link||uncertain||!confirmReplace()))return
    lock(true);say('')
    let waiting=false,creating=false
    try{
      const identity={projectId:cloudId(p.project.id),versionId:cloudId(p.version.id)}
      if(action==='connect'){
        pop.current=window.open('about:blank','_blank','popup,width=600,height=760')
        if(!pop.current)throw Error('Allow popups to connect, or paste a participant link.')
      }
      const fields=action==='create'?{title:label,start,duration:+duration,requestId:crypto.randomUUID()}:{}
      creating=action==='create'
      const r=await fetch('/api/meeting',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action,provider,...identity,...fields})})
      const data=await r.json()
      if(!r.ok){
        if(r.status<500)creating=false
        if(r.status===401||r.status===403)void refresh()
        throw Error(data.error||'Provider unavailable. Paste a participant link.')
      }
      if(action==='connect'){
        connectPopup(pop.current!,data.url)
        waiting=true;say('Finish connecting in the provider window.')
      }else if(action==='disconnect'){
        await refresh();say('Disconnected.')
      }else{
        const joinUrl=safeJoinUrl(provider,data.joinUrl)
        if(!joinUrl||provider!==data.provider)throw Error('No verified participant link returned.')
        paste(joinUrl)
        await store({provider,title:label,start,duration:+duration,uid:fields.requestId!,createdAt:new Date().toISOString(),joinUrl},true)
      }
    }catch(e){
      if(pop.current&&!waiting)pop.current.close()
      if(creating)warn(true)
      say((e instanceof Error?e.message:'Could not reach the provider.')+(creating?
        ' Check your calendar before creating another meeting. Paste its participant link here if created.':''))
    }finally{if(!waiting)lock(false)}
  }
  return <dialog className="ta-mail mb-invite" ref={ref} aria-labelledby="invite-title" data-navigation-controls onCancel={e=>{e.preventDefault();leave()}}>
    <div className="ta-bar"><h2 id="invite-title"><Video size={19}/>Schedule meeting</h2><button disabled={blocked} aria-label="Close meeting setup" onClick={leave}><X size={18}/></button></div>
    <p>Save one meeting for this schedule comparison. Invitations are prepared separately for each audience.</p>
    <fieldset disabled={disabled} onChange={()=>edit(true)}>
      <div className="ta-bar">
        <div className="ta-tabs">{(['teams','zoom'] as Provider[]).map(id=>
          <button key={id} aria-pressed={id===provider} onClick={()=>{if(provider!==id){choose(id);paste('');say('');edit(true)}}}>{providerName[id]}</button>)}</div>
        {validMeeting(priorMeeting)&&<button className="ta-btn" onClick={()=>{
          choose(priorMeeting.provider);paste(priorMeeting.joinUrl);setTitle(priorMeeting.title);minutes(String(priorMeeting.duration))
          edit(true);say('Using the previous link. Confirm the meeting is still active and check its date with the organizer.')
        }}>Reuse previous link</button>}
      </div>
      <label>Meeting title<input maxLength={200} value={title} onChange={e=>setTitle(e.target.value)}/></label>
      <div className="mb-time">
        <label>Start · {zone}<input type="datetime-local" value={when} onChange={e=>setWhen(e.target.value)}/></label>
        <label>Minutes<input type="number" min={1} max={1440} step={1} value={duration} onChange={e=>minutes(e.target.value)}/></label>
      </div>
      {slot?.configured?<div className="ta-bar"><span>{loaded?name+' connected':'Connect to create a meeting'}</span>
        <button className="ta-btn" onClick={()=>void run(loaded?'disconnect':'connect')}>{loaded?'Disconnect':'Connect '+name}<ExternalLink size={14}/></button>
      </div>:<p>Paste the participant link from {name}. Direct scheduling requires a configured provider.</p>}
      <label>Participant link<input type="url" value={link} placeholder={'Paste a '+name+' link'} onChange={e=>paste(e.target.value.trim())} maxLength={4096}/></label>
      {!!link&&!join&&<p className="ta-alert">Use an HTTPS participant link for {name}. Host or sign-in links cannot be saved.</p>}
      {!start&&<p className="ta-alert">Select a valid local date and time.</p>}
      {!link&&loaded&&valid&&Date.parse(start)<=Date.now()&&<p className="ta-alert">Choose a future time to create a meeting.</p>}
      <p>{link?'Saving a link will not reschedule the provider event.':'Create a meeting without guests or agenda notes.'} The meeting link is visible to project members.</p>
    </fieldset>
    {(pending||saved)&&<div className="ta-bar"><span>{meetingTime((pending||saved)!)}</span><CopyJoin meeting={(pending||saved)!}/></div>}
    <label>Invitation audience<select value={audience} onChange={e=>setAudience(e.target.value as Audience)}>{options.map(id=>
      <option value={id} key={id}>{audiences[id]}</option>)}</select></label>
    {notice&&<p className="ta-alert" role="status">{notice}</p>}
    <div className="ta-bar">
      {pop.current&&busy?<button className="ta-btn" onClick={()=>{pop.current?.close();cleanup.current();lock(false);say('Connection cancelled.')}}>Cancel connection</button>:
        <button className="ta-btn" disabled={blocked} onClick={leave}>{saved?'Done':'Cancel'}</button>}
      {saved?<button className="ta-btn ta-primary" onClick={()=>send(audience)}>Prepare invitation</button>:
        pending||link?<button className="ta-btn ta-primary" disabled={!join||!valid||blocked} onClick={pasteLink}>{pending?'Retry saving link':'Save meeting link'}</button>:
        <button className="ta-btn ta-primary" disabled={!valid||disabled||!loaded||uncertain||Date.parse(start)<=Date.now()} onClick={()=>void run('create')}>Create {name} meeting</button>}
    </div>
  </dialog>
}
