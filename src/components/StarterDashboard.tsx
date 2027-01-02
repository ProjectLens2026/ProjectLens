'use client'

import {useEffect, useMemo, useRef, useState} from 'react'
import {ArrowRight, CalendarDays, ChevronLeft, ChevronRight, Clock3, FileUp, Flag, LockKeyhole, LogOut, TrendingDown} from 'lucide-react'
import {createClient} from '@/lib/supabase/client'
import {PRO_HREF,requestAccessHref} from '@/lib/launchPolicy'
import {Mark} from './PublicBrand'
import {calendarDayDifference} from '@/lib/calendarDate'
import {checkUpdate, compareStarter, readStarterSchedule, starterWindow, validSnapshot, type Snapshot, type StarterProject} from '@/lib/starterSchedule'
import './starterDashboard.css'

const sampleToday='2027-05-05'
const columns='user_id,project_name,baseline,latest,updated_at'
const count=(n:number)=>n.toLocaleString('en-US')
const dateFmt=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',day:'2-digit',month:'short',year:'numeric'})
const fmt=(s:string)=>s?dateFmt.format(new Date(s+'T00:00:00Z')):'Not reported'
const plural=(n:number,word:string)=>count(n)+' '+word+(n===1?'':word==='finish'?'es':'s')
function localToday(){
  const d=new Date()
  return [String(d.getFullYear()),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
function demo():StarterProject{
  function snap(latest:boolean):Snapshot{
    const rows:Snapshot['rows']=[
      {id:'EL-202',name:'Inspect switchgear connections',status:'active',start:'2027-05-03',finish:sampleToday,kind:'task',critical:true},
      {id:'ME-310',name:'Start chilled water flushing',status:'open',start:sampleToday,finish:'2027-05-08',kind:'task',critical:true},
      {id:'FA-114',name:'Install smoke detectors',status:'open',start:'2027-05-07',finish:'2027-05-09',kind:'task',critical:false},
    ]
    for(const [id,name,before,after] of [
      ['MS-100','Electrical energization','05-08','05-15'],
      ['MS-110','Fire alarm inspection','05-09','05-14'],
      ['MS-120','Air balancing complete','05-13','05-17'],
      ['MS-130','Equipment startup','05-16','05-19'],
      ['MS-140','Clinical systems testing','05-19','05-21'],
      ['MS-150','Occupancy approval','06-18','06-19'],
      ['MS-160','Handover','06-30','06-30'],
    ])rows.push({id,name,status:'open',kind:'finish',start:'',finish:'2027-'+(latest?after:before),critical:id==='MS-100'})
    return {version:1,source:'XER',file:latest?'Riverside_Update_04.xer':'Riverside_Baseline.xer',date:latest?'2027-05-04':'2027-01-15',rows}
  }
  return {user_id:'sample',project_name:'Riverside Medical Center',updated_at:'',baseline:snap(false),latest:snap(true)}
}

function verify(data:StarterProject,uid:string) {
  if(!data||data.user_id!==uid||typeof data.project_name!=='string'||!data.updated_at||!validSnapshot(data.baseline)
    || (data.latest!==null&&(!validSnapshot(data.latest)||data.latest.source!==data.baseline.source)))
    throw new Error('The saved schedule could not be read. Refresh the page or contact support.')
  return data
}

function DashboardView({project,today,sample,preview=false}:{project:StarterProject;today:string;sample:boolean;preview?:boolean}){
  const {baseline,latest}=project
  const source=latest||baseline
  const diff=useMemo(()=>latest?compareStarter(baseline,latest):null,[baseline,latest])
  const {events,critical,last,unknown}=useMemo(()=>starterWindow(source,today),[source,today])
  const [focus,setFocus]=useState(false)
  const [page,setPage]=useState(0)
  const list=focus?critical:events
  const from=page*8
  const age=calendarDayDifference(source.date,today)
  const [selected,select]=useState(0)
  const active=diff?.top[selected]
  const pro=sample?PRO_HREF:requestAccessHref('pro')
  const starts=critical.filter(e=>e.label==='Start').length
  function showEvents(criticalOnly:boolean){
    setFocus(criticalOnly)
    setPage(0)
  }

  return <>
    {!preview&&<div className="st-files">
      {[baseline,latest].map((s,index)=><div key={index}>
        <span>{index?'Latest update':'Baseline'}</span>
        {s?<><b>{s.file}</b><small>Data date · {fmt(s.date)}</small></>:<strong>Upload an update to compare milestone dates.</strong>}
      </div>)}
    </div>}
    {age===null||age<0||age>30?<p className="st-warning">{age===null?'Data date unavailable.':age<0?'The schedule data date is in the future.':'The schedule data date is '+age+' days old.'} Verify upcoming work with the field team.</p>:null}
    <div className="st-metrics">
      {preview?<div><FileUp/><span>Schedule preview</span><b>{count(source.rows.length)}</b><small>Activities · Unsaved</small></div>:<a href="#milestone-changes"><TrendingDown/><span>Milestones delayed</span><b>{diff?diff.matched?count(diff.delays):'—':'—'}</b><small>{diff?count(diff.matched)+' open milestones compared':'Waiting for an update'}</small></a>}
      <a href="#schedule-events" onClick={()=>showEvents(true)}><Clock3/><span>Critical events today</span><b>{critical.length}</b><small>{plural(starts,'start')} · {plural(critical.length-starts,'finish')}</small></a>
      <a href="#schedule-events" onClick={()=>showEvents(false)}><CalendarDays/><span>14-day lookahead</span><b>{count(events.length)}</b><small>Starts and finishes through {fmt(last)}</small></a>
    </div>
    {!preview&&<section className="st-panel" id="milestone-changes">
      <div className="st-section"><div><h2>Milestone variance</h2><p>{diff?'Largest delays against baseline in calendar days. Select a row for dates.':'Add your latest update to see the five largest open milestone delays.'}</p></div>
        {diff&&<a href={pro} className="st-pro"><LockKeyhole/> Full history &amp; variance · Pro</a>}</div>
      {diff&&<>
        {diff.top.length>0?<div className="st-results">
          <div className="st-scroll">
            <table><thead><tr><th>Milestone</th><th>Baseline</th><th>Latest update</th><th>Delay</th></tr></thead>
              <tbody>{diff.top.map((d,i)=><tr key={d.row.id} className={selected===i?'st-highlight':''} onClick={()=>select(i)}>
                <td><button type="button" onClick={()=>select(i)} aria-pressed={selected===i}>{d.row.name}</button><small>{d.row.id}</small></td>
                <td>{fmt(d.before)}</td><td>{fmt(d.after)}</td><td><span className="st-red">{plural(d.days,'day')}</span></td>
              </tr>)}</tbody>
            </table>
          </div>
          {active&&<div className="st-detail" aria-live="polite">
            <Flag/><span className="st-note">{active.row.id} · {active.row.kind==='start'?'Start':'Finish'} milestone</span>
            <h3>{active.row.name}</h3>
            <strong>{plural(active.days,'day')} later</strong>
            <div className="st-dates">{fmt(active.before)} <ArrowRight/> {fmt(active.after)}</div>
            <p>{sample&&active.row.id==='MS-100'?'Sample follow-up — Confirm the switchgear delivery date with the GC.':'Ask the team what changed and which activities could recover time.'}</p>
            <a href={pro} className="st-pro">Trace the path · Pro <ArrowRight/></a>
          </div>}
        </div>:<p className="st-empty">{diff.matched?'No matched open milestone moved later.':'No open milestones with matching IDs, types and usable dates.'}</p>}
        <div className="st-foot">Showing {diff.top.length} of {diff.delays} delayed · Matched by {source.source==='XML'?'task UID':'activity ID'} · {diff.added} new open milestones · {diff.removed} baseline milestones missing · {diff.review} to verify
          {!!diff.review&&<p>Missing or repeated IDs, changed event types, unknown status and missing dates are excluded from the comparison.</p>}</div>
      </>}
    </section>}
    <section className="st-panel" id="schedule-events">
      <div className="st-section">
        <div><h2>{focus?'Today’s critical starts and finishes':'14-day lookahead'}</h2><p>{preview?'Unsaved preview':latest?'Latest update':'Baseline only'} · {fmt(today)}{!focus&&' – '+fmt(last)}</p></div>
        <div className="st-toggle">
          <button aria-pressed={!focus} onClick={()=>showEvents(false)}>14 days</button>
          <button aria-pressed={focus} onClick={()=>showEvents(true)}>Critical today</button>
        </div>
      </div>
      {list.length?<div className="st-scroll"><table><thead><tr><th>Activity</th><th>Event</th><th>Date</th><th>Critical</th></tr></thead>
        <tbody>{list.slice(from,from+8).map(({row,label,date},i)=><tr key={i}>
          <td>{row.name}<small>{row.id||'Missing ID'}</small></td><td>{label}</td><td>{fmt(date)}</td>
          <td>{row.critical===null?'Unknown':row.critical?<span className="st-red">Yes</span>:'No'}</td>
        </tr>)}</tbody></table></div>:<p className="st-empty">No {focus?'confirmed critical ':''}starts or finishes scheduled for this period.</p>}
      <div className="st-foot st-between">
        <div>Open starts and finishes only. Critical means {source.source==='XML'?'zero or negative total slack, or the exported critical flag when slack is absent.':'zero or negative total float.'}
          {unknown>0&&<p>{unknown} activities excluded because status is missing.</p>}</div>
        {list.length>8&&<div className="st-pages"><button disabled={!page} aria-label="Previous events" onClick={()=>setPage(page-1)}><ChevronLeft/></button>
          {from+1}–{Math.min(from+8,list.length)} of {count(list.length)}
          <button disabled={from+8>=list.length} aria-label="Next events" onClick={()=>setPage(page+1)}><ChevronRight/></button></div>}
      </div>
    </section>
  </>
}

export default function StarterDashboard({sample=false,signupOpen=true}:{sample?:boolean;signupOpen?:boolean}){
  const [project,setProject]=useState<StarterProject|null>(()=>sample?demo():null)
  const [uid,setUid]=useState('')
  const [busy,setBusy]=useState(sample?'':'Loading your project…')
  const [error,setError]=useState('')
  const [reload,setReload]=useState(false)
  const [proposal,setProposal]=useState<ReturnType<typeof readStarterSchedule>|null>(null)
  const [name,setName]=useState('')
  const [today,setToday]=useState(sample?sampleToday:'')
  const file=useRef<HTMLInputElement>(null)
  useEffect(()=>{
    if(sample)return
    let active=true
    const refresh=()=>setToday(localToday())
    refresh()
    const timer=setInterval(refresh,60000)
    const db=createClient()
    let current=''
    async function init(){
      const {data:{user},error}=await db.auth.getUser()
      if(!active)return
      if(error||!user)throw new Error('Your session could not be verified. Please sign in again.')
      current=user.id
      const response=await db.from('starter_projects').select(columns).eq('user_id',current).maybeSingle()
      if(!active)return
      if(response.error)throw new Error('Could not load your project. Refresh to try again.')
      if(response.data)setProject(verify(response.data,current))
      setUid(current)
    }
    const {data:{subscription}}=db.auth.onAuthStateChange((event,session)=>{
      if(event==='SIGNED_OUT'||(current&&session?.user&&session.user.id!==current)){
        active=false
        setUid('');setProject(null);setProposal(null);window.location.replace('/login')
      }
    })
    init().catch(err=>{if(active){setError(err.message);setReload(true)}}).finally(()=>{if(active)setBusy('')})
    return ()=>{active=false;clearInterval(timer);subscription.unsubscribe()}
  },[sample])

  async function choose(f:File){
    setError('');setBusy('Reading the schedule…')
    try{
      if(/\.mpp$/i.test(f.name))throw new Error('In Microsoft Project desktop, choose File → Save As → XML. Upload the .xml copy here.')
      if(f.size>32*1024*1024)throw new Error('Choose an export up to 32 MB.')
      const bytes=new Uint8Array(await f.arrayBuffer())
      let text:string
      try{text=new TextDecoder(bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8',{fatal:true}).decode(bytes)}
      catch{text=new TextDecoder('windows-1252').decode(bytes)}
      const draft=readStarterSchedule(f.name,text)
      if(project)checkUpdate(project,draft.snapshot)
      setProposal(draft);setName(draft.project)
    }catch(err){setError(err instanceof Error?err.message:'Could not read this file. Check the export and try again.')}
    finally{setBusy('');window.scrollTo(0,0)}
  }
  async function save(){
    if(!proposal||!uid||busy||sample||reload)return
    setError('');setBusy('Saving schedule…')
    try{
      const db=createClient()
      const table=db.from('starter_projects')
      const {data,error}=project
        ?await table.update({latest:proposal.snapshot}).eq('user_id',uid).eq('updated_at',project.updated_at).select(columns).maybeSingle()
        :await table.insert({user_id:uid,project_name:name.trim(),baseline:proposal.snapshot}).select(columns).maybeSingle()
      if(error?.code==='23505'||(!error&&!data)){
        setReload(true)
        throw new Error('Another session changed this project. Refresh before uploading again.')
      }
      if(error||!data)throw new Error('Could not confirm the save. Refresh to check your project and try again.')
      setProject(verify(data,uid));setProposal(null)
    }catch(err){setError(err instanceof Error?err.message:'Could not save. Check your connection and retry.')}
    finally{setBusy('')}
  }
  async function signOut(){
    try{
      const {error}=await createClient().auth.signOut({scope:'local'})
      if(error)throw error
      window.location.replace('/')
    }catch{setError('Could not sign out. Please try again.')}
  }
  const canChoose=!!uid&&!reload&&!busy&&!proposal&&!sample
  const preview=useMemo(()=>proposal&&project?compareStarter(project.baseline,proposal.snapshot):null,[project,proposal])
  const ready=sample||!!uid
  return <div className="st-home">
    <header><div className="st-between st-content">
      <a className="st-logo" href="/" aria-label="CPMreview home">
        <Mark light/>
        CPM<span>review</span>
      </a>
      {sample?<a className="st-button" href={signupOpen?'/start':'/login'}>{signupOpen?'Start one project free':'Sign in'} <ArrowRight/></a>:
      <button className="st-signout" onClick={signOut}><LogOut/> Sign out</button>}
    </div></header>
    <main className="st-content">
      <div className="st-title st-between">
        <div><div className="st-note">{sample?'Sample project · Illustrative dates':'Free dashboard · One project'}</div>
          <h1>{project?.project_name||'Project dashboard'}</h1>
          {today&&<p>{sample?'Sample day':'Today'} · {fmt(today)}</p>}
        </div>
        {project&&canChoose&&<button className="st-button" onClick={()=>file.current?.click()}><FileUp/> {project.latest?'Replace update':'Upload latest update'}</button>}
      </div>
      {!sample&&<input ref={file} type="file" hidden disabled={!canChoose} accept=".xer,.xml,.mpp" aria-label="Choose schedule file" onChange={e=>{
        const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(f)void choose(f)
      }}/>}
      {error&&<div className="st-warning" role="alert">{error} {reload&&<button onClick={()=>window.location.reload()}>Refresh</button>} {!ready&&<a href="/login">Sign in</a>}</div>}
      {busy&&<p className="st-progress" role="status">{busy}</p>}
      {proposal&&<form className="st-panel st-preview" onSubmit={e=>{e.preventDefault();void save()}}>
        <h2>{project?'Check your update':'Preview your schedule'}</h2>
        <p><b>{proposal.snapshot.file}</b> · Data date {fmt(proposal.snapshot.date)} · {count(proposal.snapshot.rows.length)} activities</p>
        {project&&preview?<><p>{proposal.project} · {plural(preview.overlap,'unique activity ID')} matched to your baseline. Verify this export belongs to {project.project_name}.</p>
          {project.latest&&<p className="st-warning">Saving replaces {project.latest.file}. The free dashboard keeps only your baseline and the latest update. Keep a copy of the old update.</p>}</>:
          <><label>Project name<input type="text" required maxLength={120} value={name} onChange={e=>setName(e.target.value)}/></label>
            <p>Review the upcoming work below. Save only if this is your baseline. You cannot change your baseline after saving.</p></>}
        <p>Only the project name, file names, data dates and dashboard activity fields are saved. Keep your original exports.</p>
        <div className="st-actions"><button type="submit" className="st-button" disabled={!!busy||reload||(!project&&!name.trim())}>{project?.latest?'Confirm replacement':project?'Save update':'Save baseline'}</button>
          <button type="button" disabled={!!busy} onClick={()=>{setProposal(null);if(!reload)setError('')}}>Cancel</button></div>
      </form>}
      {canChoose&&!project&&<section className="st-panel st-onboard">
        <FileUp/><h2>Open your schedule</h2>
        <p>No P6 experience? No problem. Preview a schedule to see upcoming work, or save your baseline and add an update in the same format. Only upload files you have permission to share.</p>
        <button className="st-button" onClick={()=>file.current?.click()}>Choose a schedule</button>
        <p>Have an .mpp file? In Microsoft Project desktop, choose File → Save As → XML.</p>
        <small>Primavera P6 XER or Microsoft Project XML · Up to 32 MB · 50,000 activities · 6 MiB of dashboard data</small>
      </section>}
      {proposal&&!project&&today&&<DashboardView sample={false} today={today} preview project={{user_id:uid,project_name:name,baseline:proposal.snapshot,latest:null,updated_at:''}}/>}
      {ready&&project&&today&&!proposal&&<DashboardView key={project.updated_at+today} project={project} today={today} sample={sample}/>}
      <footer className="st-between">
        <span>CPMreview by Nobel Project Management Services</span>
        {sample?<a href="/">Back to CPMreview</a>:<span><a href={requestAccessHref('pro')}>Ask about Pro</a>　·　<a href={requestAccessHref('company')}>Ask about Company</a></span>}
      </footer>
    </main>
  </div>
}
