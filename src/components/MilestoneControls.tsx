'use client'
import {useEffect, useRef, useState, type ReactNode} from 'react'
import {ChevronDown, FileSpreadsheet, GitBranch, History, Layers, Search, X} from 'lucide-react'
import {date, suggestedGroup, type Register, type Milestone} from '@/lib/milestoneVariance'
import type {ScheduleVersion} from '@/lib/projectStore'
import {scheduleDataDate} from '@/lib/versionBrowser'

export const scheduleName=(v:ScheduleVersion)=>v.versionLabel||v.fileName||'Schedule'
export const scheduleTitle=(v:ScheduleVersion)=>scheduleName(v)+' · '+date(scheduleDataDate(v))
export function Select({id,label,value,set,items,disabled=false}:{id?:string;label:string;value:string;set:(s:string)=>void;items:[string,string][];disabled?:boolean}) {
  return <label className="sel"><select id={id} value={value} disabled={disabled} aria-label={label}
    title={items.find(p=>p[0]===value)?.[1]||label} className={value?'filtered':''} onChange={e=>set(e.target.value)}>
    {items.map(([k,text])=><option key={k} value={k}>{text}</option>)}
  </select><ChevronDown className="ic" size={18}/></label>
}
export function Popover({id,title,close,children,busy=false}:{id:string;title:string;close:()=>void;children:ReactNode;busy?:boolean}) {
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const dialog=ref.current!
    if(!dialog.open)dialog.showModal()
    return ()=>{if(dialog.open)dialog.close()}
  },[])
  return <dialog ref={ref} id={id} className="mv-pop" aria-labelledby={id+'Title'}
    onCancel={e=>{e.preventDefault();if(!busy)close()}}
    onClick={e=>{
      if(e.target!==e.currentTarget||busy)return
      const r=e.currentTarget.getBoundingClientRect()
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()
    }}>
    <div className="drawerH"><h2 id={id+'Title'}>{title}</h2>
      <button className="cross" aria-label="Close" disabled={busy} onClick={close}><X size={18}/></button></div>
    {children}
  </dialog>
}
type EditProps={reg:Register; saving:boolean; close:()=>void; error:string}
export function Choose({reg,columns,canEdit,saving,close,error,apply}:EditProps&{
  columns:string[];canEdit:boolean;apply:(next:string[],save:boolean)=>void
}){
  const [list,setList]=useState(columns),[query,search]=useState(''),[persist,check]=useState(false)
  const visible=reg.families.filter(k=>k.toLowerCase().includes(query.toLowerCase().trim()))
  return <Popover id="columns" title="Choose milestones" close={close} busy={saving}>
    <div className="psub"><p>Choose up to three milestone types to compare side by side. The full list includes all P6 milestones.</p>
      <label className="search"><Search className="ic" size={17}/><input type="search" placeholder="Find a milestone type"
        aria-label="Find a milestone type" value={query} onChange={e=>search(e.target.value)}/></label>
    </div>
    <div id="choices">{visible.map(k=>{
      const n=list.indexOf(k), items=reg.groups.get(k)!
      return <label key={k} className={'choice tone'+n} title={items[0].name}>
        <input type="checkbox" checked={n>=0} disabled={saving||n<0&&list.length>=3}
          onChange={e=>setList(e.target.checked?[...list,k]:list.filter(v=>v!==k))}/>
        <span>{k}<small>{items.length} {items.length===1?'event':'events'} · {items.filter(m=>m.baseline).length} matched to baseline</small></span>
        {n>=0&&<i/>}</label>
    })}{!visible.length&&<p className="none">No matching types.</p>}</div>
    {canEdit&&<label className="mv-check"><input type="checkbox" checked={persist} onChange={e=>check(e.target.checked)}/>Save as the default for this project</label>}
    {error&&<p role="alert" className="bad mv-error">{error}</p>}
    <div className="drawerFoot"><button className="textbtn" disabled={saving} onClick={()=>{setList(reg.suggested);search('')}}>Use suggested</button>
      <span>{list.length} of 3 selected</span>
      <button className="btn primary" disabled={!list.length||saving} onClick={()=>apply(list,persist)}>{saving?'Saving…':'Apply'}</button></div>
  </Popover>
}

export function GroupEditor({reg,item,close,saving,apply,error}:EditProps&{
  item:Milestone;apply:(phase:string,type:string,reset:boolean)=>void
}){
  const [phase,setPhase]=useState(item.phase),[kind,setKind]=useState(item.type)
  const defaults=suggestedGroup(item.row)
  return <Popover id="mv-group" title="Edit group" close={close} busy={saving}>
    <form onSubmit={e=>{e.preventDefault();if(kind.trim()&&phase.trim())apply(phase.trim(),kind.trim(),false)}}>
      <div className="mv-entry">
        <strong>{item.id} · {item.name}</strong>
        <p className="fine">Group this activity ID across this project's versions. The P6 activity name and dates stay unchanged.</p>
        <label>Phase or area<input list="mv-phases" value={phase} required maxLength={180} onChange={e=>setPhase(e.target.value)}/></label>
        <datalist id="mv-phases">{reg.phases.map(k=><option key={k} value={k}/>)}</datalist>
        <label>Milestone type<input list="mv-types" value={kind} required maxLength={240} onChange={e=>setKind(e.target.value)}/></label>
        <datalist id="mv-types">{reg.families.map(k=><option key={k} value={k}/>)}</datalist>
        <p className="fine">Detected group · {defaults.phase} / {defaults.type}</p>
        {error&&<p role="alert" className="bad">{error}</p>}
      </div>
      <div className="drawerFoot"><button type="button" className="textbtn" disabled={saving} onClick={()=>apply('','',true)}>Restore detected group</button>
        <button className="btn primary" type="submit" disabled={!kind.trim()||!phase.trim()||saving}>Save group</button></div>
    </form>
  </Popover>
}

export function Sources({reg,version,base,approved,close,missing}:{
  reg:Register;version:ScheduleVersion;base?:ScheduleVersion;approved?:string;close:()=>void;missing:Milestone[]
}) {
  const matched=reg.all.filter(m=>m.baseline&&m.current).length
  return <Popover id="reference" title="Data sources" close={close}>
    <div className="sourcebody">
      <section><FileSpreadsheet size={20} className="ic"/><div>
        <h3>Selected schedule · {date(scheduleDataDate(version),true)}</h3><p>{scheduleName(version)} · {version.fileName}</p>
        <p>{reg.all.length} P6 start and finish milestones in {reg.families.length} groups. Actual dates take priority over remaining and early dates. This view does not reschedule the project.</p>
      </div></section>
      <section><History size={20} className="ic"/><div>
        <h3>{base&&base.id===approved?'Approved baseline':'Comparison baseline'}{base&&' · '+date(scheduleDataDate(base),true)}</h3>
        {base?<><p>{scheduleName(base)} · {base.fileName}</p>
          <p>{matched} comparable dates. Each match requires a unique activity ID and the same start or finish event. {reg.all.length-matched} events cannot be compared.</p>
          {missing.length>0&&<details><summary>{missing.length} baseline IDs missing in this submission</summary>
            {missing.map(m=><p key={m.key}>{m.id} · {m.name} · {date(m.current)}</p>)}</details>}</>:
          <p>Select a baseline in the comparison bar. Choosing one here does not assign or approve a baseline.</p>}
      </div></section>
      <section><Layers size={20} className="ic"/><div><h3>Milestone selection</h3>
        <p>Types come from P6 activity names and WBS groups. Suggestions favor the most open events with matching baseline dates. Choose milestones to change the columns. Edit group in a milestone's details to adjust its phase and type.</p>
      </div></section>
      <section><GitBranch size={20} className="ic"/><div><h3>Dates and logic</h3>
        <p>Variance uses calendar days. Negative values indicate a later date. Float uses the activity calendar's hours per day, or eight hours when unavailable. A zero working-time gap identifies a possible driver.</p>
      </div></section>
    </div>
  </Popover>
}
