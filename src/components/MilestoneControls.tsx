'use client'
import {useEffect, useRef, useState, type ReactNode} from 'react'
import {ChevronDown, FileSpreadsheet, GitBranch, History, Layers, Search, X} from 'lucide-react'
import {date, suggestedGroup, type Selection, type Register, type Milestone} from '@/lib/milestoneVariance'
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
function Check({items,picked,disabled,toggle,label}:{
  items:Milestone[];picked:Set<string>;disabled:boolean;toggle:(add:boolean)=>void;label:string
}) {
  const count=items.reduce((n,m)=>n+Number(picked.has(m.key)),0)
  return <input aria-label={label} type="checkbox" checked={count===items.length}
    ref={el=>{if(el)el.indeterminate=count>0&&count<items.length}}
    disabled={disabled} onChange={e=>toggle(e.target.checked)}/>
}

export function Choose({reg,columns,selected,eventKeys,canEdit,saving,close,error,apply}:EditProps&{
  columns:string[];selected:Milestone[];eventKeys?:string[];canEdit:boolean;apply:(next:Selection,save:boolean)=>void
}){
  const [query,search]=useState(''),[persist,check]=useState(false)
  const [expanded,expand]=useState<Set<string>>(()=>new Set())
  const [types,setTypes]=useState<string[]|undefined>(eventKeys?undefined:columns)
  const [picked,setPicked]=useState(()=>new Set(eventKeys||selected.map(m=>m.key)))
  const q=query.trim().toLowerCase()
  const selectedRows=reg.all.filter(m=>picked.has(m.key))
  const unsafe=!types&&selectedRows.some(m=>!m.unique)
  const grouped=reg.phases.some(p=>p!=='Project')
  const matches=reg.families.flatMap(k=>{
    const all=reg.groups.get(k)!
    const items=!q||k.toLowerCase().includes(q)?all:
      all.filter(m=>[m.phase,m.name,m.id].some(t=>t.toLowerCase().includes(q)))
    return items.length?[{k,items,all}]:[]
  })
  // The main checkbox selects the type everywhere. As soon as an individual
  // event is toggled, retain the exact activity IDs across filters and updates.
  function toggle(items:Milestone[],add:boolean,labels?:string[]) {
    const next=new Set(picked)
    for(const m of items)if(add)next.add(m.key);else next.delete(m.key)
    setPicked(next)
    if(labels&&types){
      const set=new Set(types)
      for(const k of labels)if(add)set.add(k);else set.delete(k)
      setTypes(Array.from(set))
    }else setTypes(undefined)
  }
  function bulk(add:boolean){
    if(!q){
      setPicked(new Set(add?reg.all.map(m=>m.key):[]))
      setTypes(add?reg.families:[])
    }else toggle(matches.flatMap(v=>v.items),add,matches.every(v=>v.all.length===v.items.length)?matches.map(v=>v.k):undefined)
  }
  function suggested(){
    setTypes(reg.suggested)
    setPicked(new Set(reg.suggested.flatMap(k=>reg.groups.get(k)!.map(m=>m.key))))
    search('')
  }
  const hint=grouped?'Find a milestone, activity ID or phase':'Find a milestone or activity ID'
  return <Popover id="columns" title="Choose milestones" close={close} busy={saving}>
    <div className="psub">
      <label className="search"><Search className="ic" size={17}/><input type="search" placeholder={hint}
        aria-label="Find a milestone type" value={query} onChange={e=>search(e.target.value)}/></label>
      <div className="mv-bulk">
        <button className="textbtn" disabled={saving||!matches.length} onClick={()=>bulk(true)}>{q?'Select matches':'Select all'}</button>
        <button className="textbtn" disabled={saving||!matches.length} onClick={()=>bulk(false)}>{q?'Clear matches':'Clear all'}</button>
        <span role="status">{selectedRows.length} of {reg.all.length} selected</span>
      </div>
    </div>
    <div id="choices" key={q}>
      {matches.map(({k,items,all})=>{
        const partial=items.length!==all.length
        const open=expanded.has(k)||partial
        const count=items.filter(m=>picked.has(m.key)).length
        const single=items.length===1
        const first=items[0]
        return <div key={k} className="mv-choicegroup">
          <div className="mv-choicehead">
            <label className="choice" title={first.name}>
              <Check items={items} picked={picked} disabled={saving} label={k}
                toggle={b=>toggle(items,b,partial?undefined:[k])}/>
              <span>{k}<small>{single?[first.phase==='Project'?'':first.phase,first.id,first.kind].filter(Boolean).join(' · '):
                items.length+(partial?' matching':'')+' events · '+count+' selected'}</small></span>
            </label>
            {!single&&!partial&&<button aria-expanded={open} aria-label={'Show activities for '+k} className="mv-unfold"
              onClick={()=>{const next=new Set(expanded);if(open)next.delete(k);else next.add(k);expand(next)}}>
              <ChevronDown size={17}/></button>}
          </div>
          {!single&&open&&items.map(m=><label className="choice mv-event" key={m.key}>
            <Check items={[m]} picked={picked} disabled={saving} label={m.id+' '+m.name} toggle={b=>toggle([m],b)}/>
            <span>{m.phase==='Project'?m.name:m.phase}<small>{m.id} · {m.kind}</small></span>
            <time>{date(m.current)}</time>
          </label>)}
        </div>
      })}
      {!matches.length&&<p className="none">No matching milestones.</p>}
    </div>
    {canEdit&&<label className="mv-check"><input type="checkbox" checked={persist} disabled={saving} onChange={e=>check(e.target.checked)}/>Save as the default for this project</label>}
    {persist&&unsafe&&<p className="bad mv-error">Individual selections need unique activity IDs to save. Uncheck the project default to view them now.</p>}
    {picked.size>selectedRows.length&&<p className="fine mv-error">{picked.size-selectedRows.length} saved selections unavailable in this schedule.</p>}
    {error&&<p role="alert" className="bad mv-error">{error}</p>}
    <div className="drawerFoot"><button className="textbtn" disabled={saving} onClick={suggested}>Use suggested</button>
      <button className="btn primary" disabled={!selectedRows.length||saving||persist&&unsafe}
        onClick={()=>apply(types?{columns:types}:{eventKeys:Array.from(picked)},persist)}>{saving?'Saving…':'Apply'}</button>
    </div>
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
