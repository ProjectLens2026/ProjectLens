'use client'
import { useEffect, useRef, useState } from 'react'
import type { Project, ScheduleVersion } from '@/lib/projectStore'
import type { PhasePlan } from '@/lib/trackerPhase'
import { activityStatus, areas, candidate, finishDay, normalizeCode, startDay, type TrackerAction, type TrackerRow } from '@/lib/projectTracker'
import type { TrackerLink } from '@/lib/trackerLogic'
import { displayDate as date } from '@/lib/projectTracker'
import TrackerTrace from './TrackerTrace'
import {WbsTrail} from './TrackerWbs'
import type { WbsTree } from '@/lib/trackerWbs'
import {shift,shiftClass,type ReferenceKey} from './TrackerVariance'
import type { CommitTracker } from './ProjectTracker'
import {actionStamp,recordAction,type ActionActor} from '@/lib/teamActions'

type Props={row:TrackerRow;plan:PhasePlan;project:Project;version:ScheduleVersion;canEdit:boolean;saving:boolean;
  tree:WbsTree;byId:Map<string,TrackerRow>;reference:ReferenceKey;notes:string[]
  actor?:ActionActor; startOnAction?:boolean; viewActions?:()=>void
  onBranch:(id:string)=>void;onBack?:()=>void;onHome?:()=>void
  commit:CommitTracker;onPick:(id:string)=>void;onClose:()=>void}
const blank:TrackerAction={owner:'',state:'Open',due:'',note:''}
const hours=(n:number|null)=>n!==null&&Number.isFinite(n)?Number(n.toFixed(2))+' h':'—'
function Connections({links,label,pick}:{links:TrackerLink[];label:string;pick:(id:string)=>void}){
  const ordered=links.slice().sort((a,b)=>Number(candidate(b))-Number(candidate(a)))
  return <section><h3>{label} · {links.length}</h3>
    {!links.length?<p>No direct links recorded.</p>:<div className="pt-scroll"><table>
      <thead><tr><th>Activity</th><th>Link</th><th>Lag</th><th>Gap</th><th>Evidence</th></tr></thead>
      <tbody>{ordered.map((l,i)=><tr key={i}><td className="pt-wrap">{l.task?
        <><button className="pt-link" onClick={()=>pick(l.id)}>{l.task.task_code} · {l.task.task_name}</button>
          <small>{activityStatus(l.task)} · {date(startDay(l.task))} → {date(finishDay(l.task))}</small></>:
        'Unresolved link '+l.id}</td><td>{l.type}</td><td>{hours(l.lag)}</td><td>{hours(l.gap)}</td>
        <td className={candidate(l)?'pt-good':''}>{l.status}</td></tr>)}</tbody>
    </table></div>}
  </section>
}
export default function ActivityPanel({row:r,plan,project,canEdit,saving,commit,onPick,onClose,
  tree,byId,reference,notes,onBranch,onBack,onHome,actor,version,startOnAction,viewActions}:Props){
  const [tab,setTab]=useState(startOnAction&&(r.action||(canEdit&&r.unique))?'Team action':'Trace paths')
  const [copied,setCopied]=useState('')
  const branch=tree.nodes.get(tree.byTask.get(r.t.task_id)||'')
  const c=r[reference],basis=reference==='bl'?'Baseline':'Previous update'
  const facts=[
    (r.t.task_code||'No ID')+' · '+r.t.task_name,
    branch?.path.join(' › ')||r.wbs,
    notes[1],notes[reference==='bl'?2:3],
    c.match==='Matched'?'':c.match,
    r.start&&'Start · '+(c.start?date(c.start)+' → ':'')+date(r.start)+(c.deltaStart===null?'':' · '+shift(c.deltaStart)),
    r.finish&&'Finish · '+(c.finish?date(c.finish)+' → ':'')+date(r.finish)+(c.deltaFinish===null?'':' · '+shift(c.deltaFinish)),
    c.wbsChange==='Changed'?'Former WBS · '+c.wbs:'',
    r.action?.note&&'Next action · '+r.action.note+' · '+(r.action.owner||'Unassigned')+' · '+date(r.action.due),
    'Please confirm current progress, the reason for any date changes and the next action.'
  ].filter(Boolean).join('\n')
  async function copy(){
    try{await navigator.clipboard.writeText(facts);setCopied('Copied')}
    catch{setCopied('Select the text below to copy it.')}
  }

  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const node=ref.current;node?.showModal();return ()=>node?.close()},[])
  const [action,setAction]=useState<TrackerAction>(r.action||blank)
  const [phase,setPhase]=useState(r.groupOverride||''),[area,setArea]=useState(r.categoryOverride||'')
  const [failed,setFailed]=useState(false)
  const [confirmed,confirmSave]=useState(false)
  const original=useRef(r.action)
  const [dirty,setDirty]=useState(false)
  const editable=canEdit&&r.unique
  const leave=(go:()=>void)=>{if(!saving&&(!dirty||window.confirm('Discard unsaved activity changes?')))go()}
  async function submit(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault()
    if(!editable||saving||!dirty)return
    const before=original.current
    if(before?.updatedAt!==r.action?.updatedAt||before?.note!==r.action?.note||
       before?.state!==r.action?.state||before?.owner!==r.action?.owner||before?.due!==r.action?.due){setFailed(true);return}
    setFailed(false)
    const overrides=Object.fromEntries(Object.entries(plan.overrides||{}).filter(([id])=>normalizeCode(id)!==r.code))
    const categories=Object.fromEntries(Object.entries(project.controlBasis?.trackerCategories||{}).filter(([id])=>normalizeCode(id)!==r.code))
    if(phase)overrides[r.code]=phase
    if(area)categories[r.code]=area
    const next=recordAction(r.action,action,actor,r.t.task_name,phase||r.phase,version.versionLabel||version.fileName)
    const changed=next!==r.action
    const editedGroup=phase!==(r.groupOverride||'')||area!==(r.categoryOverride||'')
    if(!changed&&!editedGroup){setDirty(false);return}
    const ok=await commit({
      ...(editedGroup?{trackerPlan:{...plan,overrides},trackerCategories:categories}:{}),
      ...(changed&&next?{trackerActions:{...project.controlBasis?.trackerActions,[r.code]:next}}:{})
    })
    if(!ok){setFailed(true);return}
    if(!changed||!next||!viewActions){onClose();return}
    original.current=next
    setAction(next);setDirty(false);confirmSave(true)
  }
  const update=(change:Partial<TrackerAction>)=>setAction(a=>({...a,...change}))
  return <dialog ref={ref} className="pt-dialog" onCancel={e=>{e.preventDefault();leave(onClose)}} aria-label="Activity details">
    <header>
      {onBack&&<button className="pt-button" onClick={()=>leave(onBack)}>← Back</button>}
      {onHome&&<button className="pt-link" onClick={()=>leave(onHome)}>Original activity</button>}
      <div><small>{r.t.task_code} · {r.phase} · {r.area} · {r.status}</small><h2>{r.t.task_name}</h2></div>
      <button className="pt-button" aria-label="Close details" disabled={saving} onClick={()=>leave(onClose)}>Close ×</button>
    </header>
    <div className="pt-inside">
      <WbsTrail tree={tree} selected={branch} onSelect={id=>leave(()=>onBranch(id))}/>
      <div className="pt-snapshot">
        <span>Selected <b>{[r.start,r.finish].filter(Boolean).map(date).join(' → ')||'—'}</b></span>
        {c.match!=='No reference'&&<span>{basis} <b>{c.match==='Matched'?([c.start,c.finish].filter(Boolean).map(date).join(' → ')||'—'):c.match}</b></span>}
        {c.deltaEvent!==null&&<strong className={shiftClass(c.deltaEvent)}>{r.finish?'Finish':'Start'} · {shift(c.deltaEvent)}</strong>}
        <span>Float <b className={(r.tf??0)<0?'pt-bad':''}>{r.tf===null?'—':r.tf+' wd'}</b></span>
        {r.t.driving_path_flag==='Y'&&<b>P6 path</b>}
        {r.t.float_path&&<span>Float path {r.t.float_path} · order {r.t.float_path_order||'—'}</span>}
        {r.t.cstr_type&&<span>Constraint · {r.t.cstr_type} {date(r.t.cstr_date)}</span>}
        {r.t.cstr_type2&&<span>Constraint · {r.t.cstr_type2} {date(r.t.cstr_date2)}</span>}
      </div>
      <div className="pt-tabs pt-panel-tabs">
        {['Trace paths','Compare dates','Direct links',...(editable||r.action?['Team action']:[])].map(k=>
          <button key={k} aria-pressed={tab===k} onClick={()=>setTab(k)}>{k}{k==='Team action'&&r.action?' · '+r.action.state:''}</button>)}
        <button className="pt-link" onClick={copy}>{copied==='Copied'?'Copied ✓':'Copy for follow-up'}</button>
      </div>
      {copied&&copied!=='Copied'&&<div role="status" className="pt-notice">{copied}<pre className="pt-facts">{facts}</pre></div>}
      <div hidden={tab!=='Trace paths'}>
        <TrackerTrace row={r} byId={byId} reference={reference} notes={notes} pick={id=>leave(()=>onPick(id))}/>
      </div>
      <div hidden={tab!=='Compare dates'}>
      <div className="pt-scroll">
        <table><thead><tr><th>Schedule</th><th>Start</th><th>Start change</th><th>Finish</th><th>Finish change</th><th>Duration (wd)</th><th>Status</th></tr></thead>
          <tbody>
            <tr><td><b>Selected</b></td><td>{date(r.start)}</td><td>—</td><td>{date(r.finish)}</td><td>—</td><td>{r.duration??'—'}</td><td>{r.status}</td></tr>
            {(['bl','ls'] as const).map(k=>{
              const v=r[k]
              return <tr key={k}><td><b>{k==='bl'?'Baseline':'Previous update'}</b></td>
                {v.match!=='Matched'?<td colSpan={6}>{v.match}</td>:<>
                <td>{date(v.start)}</td><td className={shiftClass(v.deltaStart)}>{shift(v.deltaStart)}</td>
                <td>{date(v.finish)}</td><td className={shiftClass(v.deltaFinish)}>{shift(v.deltaFinish)}</td>
                <td>{v.duration??'—'}{!!v.durationChange&&' ('+(v.durationChange>0?'+':'')+v.durationChange+' wd)'}</td><td>{v.status}</td></>}
              </tr>
            })}
          </tbody></table>
      </div>
      <p>Changes show how the selected schedule compares with each reference in calendar days. Duration changes use working days.</p>
      {(['bl','ls'] as const).map(k=>r[k].task&&<div key={k} className="pt-old">
        <b>{notes[k==='bl'?2:3]}</b><p>{r[k].task?.task_code} · {r[k].task?.task_name}</p>
        <p>WBS · {r[k].wbs||'Unavailable'} · {r[k].wbsChange}</p></div>)}
      <div className="pt-dates">
        {[
          ['Status',r.status],['Start',date(r.start)],['Finish',date(r.finish)],['Float',r.tf===null?'—':r.tf+' wd'],
          ['Baseline',date(r.base)],['Previous',date(r.prior)],['Contract',date(r.target)],['Remaining',r.remaining===null?'—':r.remaining+' wd'],
          ['Actual start',date(r.t.act_start_date)],['Actual finish',date(r.t.act_end_date)],['Late start',date(r.t.late_start_date)],['Late finish',date(r.t.late_end_date)]
        ].map(([k,v])=><div key={k}><small>{k}</small><strong>{v}</strong></div>)}
      </div>
      {r.flags.length>0&&<div className="pt-warning">{r.flags.join(' · ')}</div>}
      <p>Category source · {r.categoryOverride?'Project assignment':r.auto.basis}. {r.assumedHours?'Calendar hours unavailable. Used 8 hours per workday.':r.dayHours+' hours per workday.'}</p>
      </div>
      <div hidden={tab!=='Team action'}>
      {(editable||r.action)&&<form data-navigation-controls onSubmit={submit} onChange={()=>{setDirty(true);confirmSave(false)}}>
        <h3>Team action</h3><p>This action stays with the activity across schedule versions. Find it under Team actions on your dashboard.</p>
        <fieldset disabled={!editable||saving}>
          <label>Next action or blocker
            <textarea rows={2} value={action.note} required={!!r.action||!!action.due||!!action.owner||action.state!=='Open'}
              maxLength={1200} placeholder="What needs to happen next?" onChange={e=>update({note:e.target.value})}/></label>
          <div className="pt-fields"><label>Owner<input value={action.owner} placeholder="Name or team" maxLength={100} onChange={e=>update({owner:e.target.value})}/></label>
            <label>Due date<input value={action.due} type="date" onChange={e=>update({due:e.target.value})}/></label>
            <label>Action status<select value={action.state} onChange={e=>update({state:e.target.value as TrackerAction['state']})}>
              <option>Open</option><option>Blocked</option><option>Closed</option></select></label></div>
          {editable&&<details><summary>Correct the group or category</summary><div className="pt-fields">
            <label>Group<select value={phase} onChange={e=>setPhase(e.target.value)}><option value="">Automatic</option>
              {[...plan.names,'Shared','Unassigned'].map(s=><option key={s}>{s}</option>)}</select></label>
            <label>Work category<select value={area} onChange={e=>setArea(e.target.value)}><option value="">Automatic · {r.auto.area}</option>
              {areas.map(s=><option key={s}>{s}</option>)}</select></label></div></details>}
          {editable&&<button className="pt-button pt-solid" disabled={!dirty||saving||(!action.note.trim()&&!!(action.note||r.action||action.owner||action.due||action.state!=='Open'))}>
            {saving?'Saving…':'Save changes'}</button>}
        </fieldset>
        {confirmed&&<div className="ta-saved" role="status">Saved to Team actions.
          <button type="button" className="pt-link" onClick={viewActions}>View team actions →</button></div>}
        {r.action?.updatedAt&&<p>Last saved by {r.action.updatedBy?.displayName||'Unknown'} · {actionStamp(r.action.updatedAt)}</p>}
        {!!r.action?.history?.length&&<details className="ta-versions"><summary>Earlier entries ({r.action.history.length})</summary>
          {r.action.history.map((v,i)=><div key={i}><small>{v.updatedBy?.displayName||'Unknown'} · {actionStamp(v.updatedAt)} · {v.state} · {v.owner||'Unassigned'} · Due {date(v.due)}</small>
            <div className="ta-note">{v.note}</div></div>)}</details>}
        {failed&&<p role="alert" className="pt-warning">Save could not be confirmed. Keep your notes and reload the project before retrying.</p>}
      </form>}
      {!r.unique&&<p className="pt-warning">A unique activity ID is required before saving changes.</p>}
      </div>
      <div hidden={tab!=='Direct links'}>
      <Connections links={r.preds} label="Predecessors" pick={id=>leave(()=>onPick(id))}/>
      <Connections links={r.succs} label="Successors" pick={id=>leave(()=>onPick(id))}/>
      <p>Driving requires an explicit relationship flag. Potential means zero working time between linked dates on the same calendar with zero lag. Gap and overlap describe date spacing. Review indicates incomplete evidence, differing calendars or lag. These links alone cannot establish the cause of a delay.</p>\n      </div>
    </div>
  </dialog>
}
