'use client'

import {Fragment, useEffect, useMemo, useRef, useState} from 'react'
import {AlertTriangle, ChevronRight, Copy, Flag, GitBranch, Info, TrendingUp, X} from 'lucide-react'
import {candidate, days, isMilestone, type TrackerRow} from '@/lib/projectTracker'
import type {TrackerLink} from '@/lib/trackerLogic'
import {sourceDay} from '@/lib/sourceScheduleDate'
import {date, num, variance, type Milestone} from '@/lib/milestoneVariance'

type Props = {
  item:Milestone; queue:Milestone[]; selected:Milestone[]; columns:string[]
  onOpen:(m:Milestone)=>void; onClose:()=>void
  onTrend:(m:Milestone)=>void; onEdit:(m:Milestone)=>void; canEdit:boolean; saving:boolean
  notes:Record<string,string>; onNote:(m:Milestone,text:string)=>Promise<boolean>
  rows:TrackerRow[]; baseRows:TrackerRow[]; version:string; baseline:string
  project:string; dataDate:string
}

const tabs={overview:'Overview',trace:'Logic trace',changes:'Changes',notes:'Review note'}
type Tab=keyof typeof tabs
type Index=Map<string,TrackerRow>
type Network={now:Index; then:Index; byCode:Index}
type Direction='pre'|'succ'
type Visit=(row:TrackerRow)=>void
const wd=(n?:number|null)=>n==null?'—':num(n)+' wd'
const symbol=(d:number|null)=>d===null?'neutral':d<0?'bad':d>0?'good':'ok'
const code=(r:TrackerRow)=>r.t.task_code||'ID missing'
const label=(r:TrackerRow)=>r.t.task_name||code(r)
const startEvent=(r:TrackerRow)=>r.t.task_type==='TT_Mile'||r.t.task_type==='TT_StartMile'
const actual=(m:Milestone)=>!!sourceDay(m.kind==='Start'?m.row.t.act_start_date:m.row.t.act_end_date)
const byTask=(rows:TrackerRow[]):Index=>new Map(rows.map(r=>[r.t.task_id,r]))
const sorted=(links:TrackerLink[])=>[...links].sort((a,b)=>
  Number(candidate(b))-Number(candidate(a))||Number(b.status==='Driving')-Number(a.status==='Driving')||
  (a.gap??Infinity)-(b.gap??Infinity))
const edgeName=(e:TrackerLink)=>(e.type||'Unknown')+(!Number.isFinite(e.lag)?' · lag unknown':e.lag?' '+num(e.lag)+'h':'')
function edgeStatus(e:TrackerLink){
  switch(e.status){
    case 'Potential':return 'Zero gap'
    case 'Gap':return e.gap+' h gap'
    case 'Overlap':return Math.abs(e.gap||0)+' h overlap'
    case 'Review':return 'Check link'
    default:return e.status
  }
}
function summary(m:Milestone){
  const d=variance(m)
  if(d===null)return !m.current?'No P6 date':'No baseline date'
  return d===0?'On time':Math.abs(d)+(Math.abs(d)===1?' day':' days')+(d<0?' late':' early')
}
function constraint(r:TrackerRow){
  const names:Record<string,string>={CS_MEOB:'Finish on or before',CS_MSOA:'Start on or after'}
  return [[r.t.cstr_type,r.t.cstr_date],[r.t.cstr_type2,r.t.cstr_date2]]
    .filter(([type,d])=>type||d)
    .map(([type,d])=>[type&&Object.prototype.hasOwnProperty.call(names,type)?names[type]:type,d?date(sourceDay(d),true):''].filter(Boolean).join(' '))
    .join(' · ')||'None'
}
// Task IDs link activities within one export. Only unique activity codes can cross versions.
function matching(r:TrackerRow|undefined,graph:Network){
  if(!r?.unique)return
  const old=graph.byCode.get(r.code)
  if(!old||isMilestone(r.t)!==isMilestone(old.t)||startEvent(r)!==startEvent(old))return
  return old
}
function pathFor(row:TrackerRow|undefined,index:Index){
  if(!row)return []
  const chain=[row], seen=new Set([row.t.task_id])
  while(chain.length<48){
    const incoming=chain[0].preds.filter(candidate)
    if(incoming.length!==1||seen.has(incoming[0].id))break
    const next=index.get(incoming[0].id)
    if(!next)break
    chain.unshift(next)
    seen.add(next.t.task_id)
  }
  return chain
}
function Connections({links,index,visit,direction}:{links:TrackerLink[];index:Index;visit:Visit;direction:Direction}){
  return <div className="connections">{links.map((link,i)=>{
    const r=index.get(link.id)
    const endpoint=link.type[direction==='pre'?0:1]
    const day=r&&(isMilestone(r.t)?r.event:endpoint==='F'?r.finish:endpoint==='S'?r.start:'')
    return <button key={i} className="connection" data-node={r?.t.task_code} disabled={!r} onClick={()=>r&&visit(r)}>
      <span><b>{r?label(r):'Unresolved activity'}</b>
        <small>{r?code(r):link.id} · {edgeName(link)} · <em className={link.status}>{edgeStatus(link)}</em></small>
      </span>
      <span>{date(day)}<small>Float {wd(r?.tf)}</small></span>
      {r&&<ChevronRight className="ic" size={17}/>}
    </button>
  })}</div>
}
function Notice({p}:{p:Props}){
  const {item:m}=p
  if(m.issue)return <div className="callout"><AlertTriangle size={18} className="ic"/><div><b>Check this milestone</b><p>{m.issue}</p></div></div>
  if(!m.current||!m.baseline)return <div className="callout blue"><Info size={18} className="ic"/><div>
    <b>{!m.current?'P6 date unavailable':'Baseline date unavailable'}</b>
    <p>{!m.current?'Check the exported activity dates.':!p.baseRows.length?'Select a baseline with activity details.':
      'Check the activity ID, milestone type and date in the baseline.'} This comparison requires both dates.</p>
  </div></div>
  return null
}
type DetailView={p:Props; graph:Network; route:TrackerRow[]; visit:Visit}
function Overview({p,graph,route,visit}:DetailView){
  const {item:m}=p, d=variance(m), direct=sorted(m.row.preds)
  const path=route.length>1?route.slice(-6):[]
  const multi=direct.filter(candidate).length>1
  const peers=p.selected.filter(t=>t.phase===m.phase)
  return <>
    <div className="scoreline">
      <div><span>Variance vs {p.baseline}</span><strong className={symbol(d)}>{summary(m)}</strong></div>
      <div><span>Total float</span><strong>{m.tf==null?'Unavailable':num(m.tf)+' working days'}</strong></div>
    </div>
    <div className="dateband">
      <div className="ref"><small>{p.baseline}</small><b>{date(m.baseline,true)}</b></div>
      <div className="cur"><small>{p.version}{m.current?(actual(m)?' actual':' forecast'):''}</small><b>{date(m.current,true)}</b></div>
    </div>
    <div className="formula">{d==null?'Variance requires both dates.':<>
      {date(m.baseline,true)} − {date(m.current,true)} = <b>{num(d)} calendar days</b>
    </>}</div>
    <div className="smallhead">
      <p className="fine">{m.name}{m.row.wbs&&<><br/>{m.row.wbs}</>}</p>
      {p.canEdit&&m.unique&&<button className="textbtn" disabled={p.saving} onClick={()=>p.onEdit(m)}>Edit group</button>}
    </div>
    <Notice p={p}/>
    <div className="smallhead"><h3>{path.length?'Path to '+m.type:'Linked predecessors'}</h3>
      <button className="textbtn" data-tab="trace" onClick={()=>visit(m.row)}><GitBranch size={17} className="ic"/>Trace logic</button>
    </div>
    {path.length?<>
      <p className="fine">{route.length>6?'Last 6 of '+route.length+' activities · ':''}Potential driving sequence in {p.version}.</p>
      <div className="timeline">{path.map((r,i)=>{
        const link=path[i+1]?.preds.find(e=>e.id===r.t.task_id&&candidate(e))
        const day=link?.type.startsWith('S')&&!isMilestone(r.t)?r.start:r.event
        return <button key={r.t.task_id} className={'step'+(r===m.row?' target':'')} data-node={code(r)} onClick={()=>visit(r)}>
          <i/><span>{label(r)}<small>{code(r)}{link?' · '+edgeName(link)+' · '+edgeStatus(link):''}</small></span><time>{date(day,true)}</time>
        </button>
      })}</div>
      <div className="fine explanation"><Info size={16} className="ic"/><span>Driving links have a P6 relationship flag. Zero gap means no working time separates the linked events. Confirm the driving logic in P6.</span></div>
    </>:<>
      <p className="fine">{actual(m)?'This milestone has an actual date.':multi?'Several links may drive this milestone. Trace each branch to compare.':
        direct.length?'Review the relationships and constraints to identify the driver.':'No direct predecessors were found in this schedule.'}</p>
      {direct.length>0&&<Connections links={direct.slice(0,5)} index={graph.now} visit={visit} direction="pre"/>}
    </>}
    {p.columns.includes(m.type)&&peers.length>0&&<div className="related"><h3>{m.phase} milestones</h3>
      <div>{peers.map(t=>{
        const value=variance(t)
        return <button key={t.key} data-open={t.id} disabled={p.saving||t.key===m.key} onClick={()=>p.onOpen(t)}>
          <span>{t.type}</span>{date(t.current)} <b style={value==null||value>=0?{color:value&&value>0?'#137460':'var(--mut)'}:undefined}>{num(value)}{value==null?'':' d'}</b>
        </button>
      })}</div>
    </div>}
  </>
}
type TraceState={net:'current'|'baseline'; direction:Direction; trail:string[]}
const initialTrace:TraceState={net:'current',direction:'pre',trail:[]}
function Trace({p,graph,state,update}:{p:Props;graph:Network;state:TraceState;update:(s:TraceState)=>void}){
  const {net,direction,trail}=state
  const current=p.item.row, prior=matching(current,graph)
  const index=net==='current'?graph.now:graph.then
  const start=net==='current'?current:prior
  const row=trail.length?index.get(trail[trail.length-1]):start
  if(!start||!row)return <p className="none">A matching activity is required to trace relationships.</p>
  const backward=direction==='pre', list=sorted(backward?row.preds:row.succs)
  const backTo=(length:number)=>update({...state,trail:trail.slice(0,length)})
  function visit(next:TrackerRow){update({...state,trail:[...trail,next.t.task_id]})}
  return <>
    <div className="smallhead tracehead"><div className="seg">
      {(['current','baseline'] as const).map(key=><button key={key} data-net={key} aria-pressed={net===key}
        disabled={key==='baseline'&&!prior} onClick={()=>update({...initialTrace,net:key})}>
        {key==='current'?p.version:p.baseline}
      </button>)}
    </div>
      {trail.length>0&&<button className="textbtn" data-back onClick={()=>backTo(trail.length-1)}>Back one step</button>}
    </div>
    <div className="tracecrumb">{[start.t.task_id,...trail].map((id,i)=>{
      const target=index.get(id)
      return <Fragment key={i}>{i>0&&' / '}<button data-backto={i} onClick={()=>backTo(i)}>{target?code(target):id}</button></Fragment>
    })}</div>
    <section className="focus"><b>{label(row)}</b><p>{row.wbs}</p>
      <div className="focusdates">
        {row.t.task_type!=='TT_FinMile'&&<span>Start<b>{date(row.start)}</b></span>}
        {!startEvent(row)&&<span>Finish<b>{date(row.finish)}</b></span>}
        <span>Float<b>{wd(row.tf)}</b></span><span>Status<b>{row.status}</b></span>
      </div>
      {constraint(row)!=='None'&&<p>Constraint · {constraint(row)}</p>}
      {row.t.float_path&&<p>Float path {row.t.float_path}{row.t.float_path_order?' · Order '+row.t.float_path_order:''}</p>}
      {row.assumedHours&&row.tf!==null&&<p>Float assumes eight hours per working day because calendar hours are missing.</p>}
    </section>
    <div className="seg directions">
      <button data-dir="pre" aria-pressed={backward} onClick={()=>update({...state,direction:'pre'})}>Predecessors ({row.preds.length})</button>
      <button data-dir="succ" aria-pressed={!backward} onClick={()=>update({...state,direction:'succ'})}>Successors ({row.succs.length})</button>
    </div>
    <p className="fine">Choose an activity to follow the link. Dates show the linked start or finish. Gaps and lags use working hours.</p>
    {list.length?<Connections index={index} direction={direction} visit={visit} links={list}/>:
      <div className="none">No direct {backward?'predecessors':'successors'}.</div>}
    <div className="fine explanation"><Info size={16} className="ic"/><span>Zero gap indicates a possible driver. A date match alone cannot confirm criticality.</span></div>
  </>
}

// Never infer an added or removed relationship from a missing reference file,
// an external link or an ambiguous activity code.
function incoming(row:TrackerRow,index:Index){
  const edges=new Map<string,string>()
  for(const edge of row.preds){
    const from=index.get(edge.id)
    if(!from?.unique||!Number.isFinite(edge.lag)||!edge.type)return null
    edges.set(JSON.stringify([from.code,edge.type,edge.lag]),code(from)+' → '+code(row)+' · '+edgeName(edge))
  }
  return edges
}
function Changes({p,graph,route,visit}:DetailView){
  const m=p.item,current=m.row,old=matching(current,graph)
  if(!p.baseRows.length)return <p className="none">Select a baseline with activity details to compare changes.</p>
  const fields=[
    [m.kind+' date',date(m.baseline,true),date(m.current,true)],
    ['Total float',wd(old?.tf),wd(current.tf)],
    ['Constraint',old?constraint(old):'—',constraint(current)],
    ['Direct predecessors',old?.preds.length??'—',current.preds.length],
    ['Direct successors',old?.succs.length??'—',current.succs.length]
  ]
  const add:string[]=[], remove:string[]=[]
  let skipped=0
  for(const row of route){
    const before=matching(row,graph)
    const a=before&&incoming(before,graph.then), b=incoming(row,graph.now)
    if(!a||!b){skipped++;continue}
    b.forEach((text,key)=>{if(!a.has(key))add.push(text)})
    a.forEach((text,key)=>{if(!b.has(key))remove.push(text)})
  }
  const nearby=Array.from(new Set([...current.preds.map(e=>graph.now.get(e.id)),current])).filter((r):r is TrackerRow=>!!r)
  const activities=route.length>1?route:nearby
  return <>
    <h3>{p.baseline} vs {p.version}</h3>
    <p className="fine">{old?'Matched by activity ID '+m.id+'.':current.bl.match==='New ID'?'This ID is new in '+p.version+'.':
      'A unique match with the same activity type is unavailable.'}</p>
    <div className="comptable"><div><b>Field</b><b>{p.baseline}</b><b>{p.version}</b></div>
      {fields.map((fields,i)=><div key={i}>{fields.map((v,j)=><span key={j}>{v}</span>)}</div>)}
    </div>
    <h3>{route.length>1?'Activity movement on this sequence':'Milestone and direct predecessors'}</h3>
    <p className="fine">Finish dates or start milestone dates. Changes are in calendar days.</p>
    <div className="changegrid"><div><b>Activity</b><b>Reference</b><b>{p.version}</b><b>Change</b></div>
      {activities.map(r=>{
        const before=matching(r,graph), cur=r===current?m.current:r.event, ref=(r===current?m.baseline:before?.event)||''
        const d=before?days(ref,cur):null
        const duration=before?.duration!=null&&r.duration!=null&&r.duration!==before.duration
        return <button key={r.t.task_id} data-node={code(r)} onClick={()=>visit(r)}>
          <span>{label(r)}<small>{code(r)}{duration?' · Duration '+before?.duration+' to '+r.duration+' wd':''}</small></span>
          <span>{date(ref)}</span><span>{date(cur)}</span>
          <b className={symbol(d)}>{d!==null?num(d)+' d':!before&&r.bl.match==='New ID'?'New':'—'}</b>
        </button>
      })}
    </div>
    <h3>Incoming logic changes</h3>
    <p className="fine">{route.length===1?'Selected milestone only.':'Includes incoming links on the displayed sequence.'}{' '}
      {skipped===route.length?'No comparable relationships.':add.length+' added · '+remove.length+' removed'}
      {!!skipped&&' Some comparisons are unavailable. Verify activity IDs and links in both schedules.'}</p>
    {add.map((text,i)=><div className="relrow" key={'a'+i}><b>Added</b>{text}</div>)}
    {remove.map((text,i)=><div className="relrow" key={'r'+i}><b>Removed</b>{text}</div>)}
  </>
}
function suggestedNote(p:Props){
  const {item:m}=p
  const note=[[m.id,m.name].filter(Boolean).join(' · ')]
  const status=actual(m)?' records ':' forecasts '
  const first=variance(m)===null?'Please verify the '+(!m.current?'P6 event':p.baseline)+' date for this milestone.':
    'The '+p.baseline+' date is '+date(m.baseline,true)+'. '+p.version+status+date(m.current,true)+', '+summary(m).toLowerCase()+'.'
  const drivers=m.row.preds.filter(candidate)
  let explanation=''
  if(drivers.length===1&&drivers[0].task){
    const driver=drivers[0]
    explanation=' The link from '+driver.task!.task_name+' ('+driver.task!.task_code+') '+
      (driver.status==='Driving'?'is marked as driving.':'has no working-time gap.')
  }
  return note.concat(first+explanation+(actual(m)?' Please confirm the actual date and supporting record.':
    ' Please confirm the driving activities and explain the current forecast.')).join('\n')
}
function Notes({p,draft,update}:{p:Props;draft?:string;update:(value:string)=>void}){
  const {item:m}=p, saved=p.notes[m.key]
  const [message,setMessage]=useState('')
  const input=useRef<HTMLTextAreaElement>(null)
  const suggest=suggestedNote(p)
  const value=draft??saved??suggest
  const canSave=p.canEdit&&m.unique
  const unchanged=(saved??'')===value.trim()
  async function copy(){
    try{
      await navigator.clipboard.writeText(value)
      setMessage('Copied to clipboard.')
    }catch{
      input.current?.select()
      setMessage('Use Copy to copy the selected text.')
    }
  }
  async function save(){
    if(!canSave||p.saving||unchanged)return
    const text=value.trim()
    try{
      if(await p.onNote(m,text)){
        update(text)
        setMessage(text?'Saved to this schedule version.':'Note removed.')
        return
      }
    }catch{/* Keep the draft so the reviewer can copy or retry it. */}
    setMessage('Could not save this note. Copy your text before reloading the project.')
  }
  return <>
    <h3>Review note</h3>
    <p className="fine">{canSave?'Edit the draft before saving. Saved notes belong to this schedule version.':
      !p.canEdit?'You can copy the note in read-only mode.':'A unique milestone ID is required to save a note.'}</p>
    <textarea ref={input} value={value} onChange={e=>{update(e.target.value);setMessage('')}} rows={9}
      aria-label="Review note" id="note" readOnly={!canSave||p.saving}/>
    <div className="noteactions">
      {canSave&&<button id="regen" className="textbtn" disabled={p.saving} onClick={()=>{update(suggest);setMessage('')}}>Reset draft</button>}
      <button id="copy" className="btn" onClick={copy}><Copy className="ic" size={16}/>Copy</button>
      {canSave&&<button id="saveNote" className="btn primary" onClick={save} disabled={unchanged||p.saving}>
        {p.saving?'Saving…':unchanged&&saved?'Saved':!value.trim()&&saved?'Remove note':'Save note'}
      </button>}
    </div>
    <div id="noteMsg" role="status">{message}</div>
    <h3>Reference</h3><p className="fine">{p.project} · {p.version} · {date(p.dataDate,true)}<br/>{m.row.wbs}</p>
  </>
}
export default function MilestoneDetail(p:Props){
  const {item:m,rows,baseRows}=p
  const dialog=useRef<HTMLDialogElement>(null)
  const body=useRef<HTMLDivElement>(null)
  const [tab,setTab]=useState<Tab>('overview')
  const [trace,setTrace]=useState<TraceState>(initialTrace)
  const [drafts,setDrafts]=useState<Record<string,string>>({})
  const graph=useMemo<Network>(()=>({
    now:byTask(rows),then:byTask(baseRows),
    byCode:new Map(baseRows.filter(r=>r.unique).map(r=>[r.code,r]))
  }),[rows,baseRows])
  const route=useMemo(()=>pathFor(m.row,graph.now),[m.row,graph])
  const queue=p.queue.some(v=>v.key===m.key)?p.queue:[m]
  const position=queue.findIndex(v=>v.key===m.key)
  function visit(row:TrackerRow){
    setTrace({...initialTrace,trail:row===m.row?[]:[row.t.task_id]})
    setTab('trace')
  }
  useEffect(()=>{
    const panel=dialog.current
    if(panel&&!panel.open)panel.showModal()
    return ()=>{if(panel?.open)panel.close()}
  },[])
  useEffect(()=>{setTab('overview');setTrace(initialTrace)},[m.key])
  useEffect(()=>{if(body.current)body.current.scrollTop=0},[tab,m.key,trace])
  const title=m.phase==='Project'?m.type:m.phase+' · '+m.type
  const mode=m.current?(actual(m)?'Actual':'Forecast'):'Date unavailable'
  return <dialog ref={dialog} id="panel" aria-labelledby="dtitle" onCancel={event=>{event.preventDefault();if(!p.saving)p.onClose()}}
    onClick={event=>{
      if(event.target!==event.currentTarget||p.saving)return
      const rect=event.currentTarget.getBoundingClientRect()
      if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)p.onClose()
    }}>
    <div id="detail" style={{overflowWrap:'anywhere'}}>
      <header className="drawerH">
        <div className={'markIcon tone'+Math.max(0,p.columns.indexOf(m.type))%6}><Flag className="ic" size={22}/></div>
        <div><h2 id="dtitle">{title}</h2><small>{m.id&&m.id+' · '}{m.kind} milestone · {mode}</small></div>
        {m.unique&&<button className="textbtn mv-trend-open" disabled={p.saving} onClick={()=>p.onTrend(m)}
          title="View this milestone across schedule updates"><TrendingUp className="ic" size={16}/>Trend</button>}
        <button className="cross" data-close aria-label="Close milestone details" disabled={p.saving} onClick={p.onClose}><X className="ic" size={18}/></button>
      </header>
      <nav className="tabs" aria-label="Milestone review">
        {(Object.keys(tabs) as Tab[]).map(k=><button key={k} data-tab={k} aria-pressed={tab===k} disabled={p.saving}
          onClick={()=>setTab(k)}>{tabs[k]}{k==='notes'&&p.notes[m.key]?' ✓':''}</button>)}
      </nav>
      <div ref={body} className="detailbody">
        {tab==='overview'&&<Overview p={p} graph={graph} route={route} visit={visit}/>}
        {tab==='trace'&&<Trace p={p} graph={graph} state={trace} update={setTrace}/>}
        {tab==='changes'&&<Changes p={p} graph={graph} route={route} visit={visit}/>}
        {tab==='notes'&&<Notes key={m.key} p={p} draft={drafts[m.key]} update={value=>setDrafts(all=>({...all,[m.key]:value}))}/>}
      </div>
      <footer className="drawerFoot">
        <button className="btn" data-prev disabled={p.saving||position<=0} onClick={()=>p.onOpen(queue[position-1])}>Previous</button>
        <span>{position+1} of {queue.length}</span>
        <button className="btn" data-next disabled={p.saving||position>=queue.length-1} onClick={()=>p.onOpen(queue[position+1])}>Next</button>
        <button className="btn primary" data-close disabled={p.saving} onClick={p.onClose}>Done</button>
      </footer>
    </div>
  </dialog>
}
