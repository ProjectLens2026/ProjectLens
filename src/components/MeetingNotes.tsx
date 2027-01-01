'use client'
import {Printer} from 'lucide-react'
import {printProjectSheet} from '@/lib/printProjectSheet'

import {useEffect,useMemo,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {Copy,Download,Link2,NotebookPen,Pencil,X} from 'lucide-react'
import {actionStamp} from '@/lib/teamActions'
import {downloadOverviewXlsx} from '@/lib/overviewXlsx'
import {versionTitle} from '@/lib/meetingBook'
import {activityLink,activityLabel,findNoteActivities,findReviewNotes,recordReviewNote,reviewText,reviewSheets,
  reviewSections,type ReviewNote,type NoteActivity} from '@/lib/meetingNotes'
import type {DashboardSource} from './ProjectTracker'
import type {TrackerRow} from '@/lib/projectTracker'

type Props={p:DashboardSource;notes:ReviewNote[];row?:TrackerRow;close:()=>void;save:(next:ReviewNote[])=>Promise<boolean>}
const meta=(n:Pick<ReviewNote,'at'|'author'>)=>[n.author?.displayName||'Team member',actionStamp(n.at)].join(' · ')
const defaultSection=(row?:TrackerRow)=>row?.milestone?'Milestones':
  row&&['OFCI','CFCI','Other procurement'].includes(row.area)?'Procurement':
  row&&reviewSections.includes(row.area)?row.area:'General'

export default function MeetingNotes({p,notes,row,close,save}:Props){
  const dialog=useRef<HTMLDialogElement>(null),field=useRef<HTMLTextAreaElement>(null),saving=useRef(false)
  const [mounted,ready]=useState(false),[busy,lock]=useState(false),[message,say]=useState('')
  const [editing,edit]=useState<ReviewNote>(),[section,choose]=useState(defaultSection(row))
  const [activity,attach]=useState<NoteActivity|undefined>(()=>row&&activityLink(row))
  const [text,write]=useState(''),[picker,show]=useState(false),[term,lookup]=useState('')
  const [filter,only]=useState(''),[query,search]=useState('')
  const project=p.project.projectId||p.project.name,version=versionTitle(p.version)
  const waiting=busy||p.saving
  const dirty=editing?text!==editing.text||section!==editing.section||activity?.taskId!==editing.activity?.taskId:!!text.trim()
  const visible=findReviewNotes(notes,filter,query)
  const choices=useMemo(()=>Array.from(new Set([...reviewSections,...notes.map(n=>n.section)])),[notes])
  const activities=useMemo(()=>p.tracker.rows.map(activityLink),[p.tracker.rows])
  const options=picker?findNoteActivities(activities,term):[]
  useEffect(()=>ready(true),[])
  useEffect(()=>{
    if(!mounted)return
    const el=dialog.current
    el?.showModal()
    return ()=>el?.close()
  },[mounted])
  useEffect(()=>{
    if(!dirty&&!waiting)return
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=''}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[dirty,waiting])
  if(!mounted)return null
  const proceed=()=>!waiting&&(!dirty||window.confirm('Discard the unsaved review note?'))
  function reset(next?:ReviewNote){
    edit(next);choose(next?.section||defaultSection(row));write(next?.text||'')
    attach(next?next.activity:row&&activityLink(row));show(false);lookup('');say('')
    if(next)field.current?.focus()
  }
  async function submit(){
    if(!p.canEdit||waiting||saving.current||!text.trim()||!dirty)return
    saving.current=true;lock(true);say('')
    try{
      if(editing&&notes.find(n=>n.id===editing.id)?.at!==editing.at)throw Error()
      const value=recordReviewNote(editing,editing?.id||crypto.randomUUID(),version,section,text,activity,p.actor)
      if(value!==editing&&!await save([value,...notes.filter(n=>n.id!==value.id)]))throw Error()
      reset();search('');only('');say('Review note saved for this version.')
    }catch{say('Could not confirm the save. Keep a copy of your text and reload the project before retrying.')}
    finally{saving.current=false;lock(false)}
  }
  async function copy(items:ReviewNote[]){
    try{await navigator.clipboard.writeText(reviewText(items,project,version));say('Copied '+items.length+' review '+(items.length===1?'note.':'notes.'))}
    catch{say('Clipboard unavailable. Select the text manually or export to Excel.')}
  }
  function printNotes(){
    printProjectSheet({project,title:'PM review notes',
      context:['Internal to the project team · Saved notes only',version,
        [filter||'All sections',query&&'Search “'+query+'”'].filter(Boolean).join(' · ')],
      sections:[{heading:visible.length+' of '+notes.length+' saved notes',entries:visible.map(n=>({
        title:[n.section,activityLabel(n.activity)].filter(Boolean).join(' · '),meta:meta(n),text:n.text,
      }))}]})
  }
  function download(){
    try{downloadOverviewXlsx(reviewSheets(visible,project),[project,version,'Review-notes.xlsx'].join('-'));say('Exported the visible notes and their edit history.')}
    catch{say('Export failed. Try narrowing your search.')}
  }
  return createPortal(<dialog ref={dialog} className="mn-dialog" aria-labelledby="mn-title" data-navigation-controls
    onCancel={e=>{e.preventDefault();if(proceed())close()}}>
    <div className="mn-head">
      <div><h2 id="mn-title"><NotebookPen size={19}/> PM review notes</h2><p>{project} · {version}</p></div>
      <button type="button" disabled={waiting} onClick={()=>{if(proceed())close()}} aria-label="Close review notes"><X size={18}/></button>
    </div>
    <div className="mn-wrap">
      <p className="mn-muted">Internal to the project team. Notes stay with this version and are excluded from meeting emails.</p>
      {p.canEdit&&<fieldset disabled={waiting}>
        <div className="mn-line">
          <label>Section<input value={section} list="mn-sections" placeholder="Choose or type a section" maxLength={120}
            onFocus={e=>e.target.select()} onChange={e=>choose(e.target.value)}/></label>
          <datalist id="mn-sections">{choices.map(s=><option key={s} value={s}/>)}</datalist>
          <button onClick={()=>show(!picker)} aria-expanded={picker}><Link2 size={15}/>{activity?'Change activity':'Link activity'}</button>
        </div>
        {activity&&<div className="mn-link"><span>{activityLabel(activity)}</span><button aria-label="Unlink activity" onClick={()=>attach(undefined)}><X size={14}/></button></div>}
        {picker&&<div className="mn-picker">
          <input type="search" autoFocus placeholder="Search ID, activity or group" aria-label="Search activities to link" value={term} onChange={e=>lookup(e.target.value)}/>
          <div>{options.map(a=><button key={a.taskId} onClick={()=>{attach(a);show(false);lookup('')}}>{activityLabel(a)}</button>)}
            {!options.length?<p>No matches in this version.</p>:options.length===30&&<p>First 30 matches. Refine your search to see more.</p>}</div>
        </div>}
        <label>{editing?'Edit review note':'Review note'}
          <textarea ref={field} value={text} maxLength={12000} rows={4} onChange={e=>{write(e.target.value);say('')}} placeholder="Record an observation, question or recommendation…"/>
        </label>
        <div className="mn-controls">{editing&&<button onClick={()=>{if(proceed())reset()}}>Cancel edit</button>}
          <button className="mn-save" disabled={!text.trim()||!dirty} onClick={submit}>{busy?'Saving…':editing?'Save changes':'Save note'}</button></div>
      </fieldset>}
      <p role="status">{message}</p>
      <div className="mn-line mn-tools"><h3>Saved notes · {visible.length} of {notes.length}</h3>
        <button disabled={!visible.length} onClick={()=>copy(visible)}><Copy size={14}/>Copy visible</button>
        <button type="button" disabled={!visible.length||waiting} onClick={printNotes} title="Print the visible saved notes for this version"><Printer size={14}/>Print / PDF</button>
        <button disabled={!visible.length} onClick={download}><Download size={14}/>Export Excel</button></div>
      <div className="mn-line"><input type="search" placeholder="Search notes, activity or author" aria-label="Search review notes" value={query} onChange={e=>search(e.target.value)}/>
        <select value={filter} onChange={e=>only(e.target.value)} aria-label="Filter review notes by section"><option value="">All sections</option>
          {choices.map(s=><option key={s}>{s}</option>)}</select></div>
      {!visible.length&&<p className="mn-muted">{notes.length?'No matching notes.':'No review notes for this version yet.'}</p>}
      {visible.map(n=><article key={n.id}>
        <div className="mn-line"><b>{n.section}</b>
          <button aria-label={'Copy note · '+n.section} onClick={()=>copy([n])}><Copy size={14}/></button>
          {p.canEdit&&<button disabled={waiting} onClick={()=>{if(proceed())reset(n)}}><Pencil size={13}/> Edit</button>}</div>
        {n.activity&&<strong>{activityLabel(n.activity)}</strong>}
        <p>{n.text}</p><small>{meta(n)}</small>
        {!!n.history.length&&<details><summary>Edit history ({n.history.length})</summary>
          {n.history.map((h,i)=><div key={i}><small>{meta(h)} · {h.section}</small>
            {h.activity&&<strong>{activityLabel(h.activity)}</strong>}<p>{h.text}</p></div>)}</details>}
      </article>)}
    </div>
  </dialog>,document.body)
}
