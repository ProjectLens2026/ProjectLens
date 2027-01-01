'use client'
import {Printer} from 'lucide-react'
import {printProjectSheet} from '@/lib/printProjectSheet'

import {useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {ArrowUpRight,CalendarDays,Check,Copy,Download,ExternalLink,Link2,ListTodo,Mail,PencilLine,Plus,UserRound,X,Video} from 'lucide-react'
import {dayOffset,localDay} from '@/lib/projectDashboard'
import {sourceDay} from '@/lib/sourceScheduleDate'
import {type ActionFields} from '@/lib/teamActions'
import {versionTitle} from '@/lib/meetingBook'
import {agendaEmail,agendaRows,audienceIds,audiences,meetingDate,sameAction} from '@/lib/meetingExport'
import type {BriefProps,BriefFinding,Audience,BriefMeeting} from '@/lib/meetingTypes'
import MeetingInvite,{CopyJoin} from './MeetingInvite'
import {calendarFile,includeMeeting,meetingTime,providerName,safeJoinUrl,validMeeting,withRecipient} from '@/lib/meetingInvite'
import {Back,Role,Pill,Foot} from './MeetingParts'

type Props=BriefProps & {items:BriefFinding[]}
type Scope=Audience|'all'
type ActionInput=ActionFields & {carry:boolean}
const number=(i:number)=>String(i+1).padStart(2,'0')
const tabLabel={all:'All',gc:'GC',sub:'Subcontractors',client:'Client'}
const discard=()=>window.confirm('Discard unsaved changes to this meeting?')
function actionDefaults(item:BriefFinding,draft:BriefProps['draft']):ActionInput {
  const saved=draft.responses[item.key]
  const live=item.row.action
  const fields=saved||live
  if(fields)return {note:fields.note,owner:fields.owner,due:fields.due,state:fields.state,carry:saved?.carry??fields.state!=='Closed'}
  return {note:item.action,owner:item.owner,due:dayOffset(sourceDay(draft.date)||localDay(),5),state:'Open',carry:true}
}

function downloadEvent(meeting:BriefMeeting,notes:string) {
  const a=document.createElement('a')
  const url=URL.createObjectURL(new Blob([calendarFile(meeting,notes)],{type:'text/calendar;charset=utf-8'}))
  a.href=url;a.download='Coordination meeting.ics'
  document.body.appendChild(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}
function AgendaEmail({project,version,date,items,initial,close,meeting}:{
  project:string;version:string;date:string;items:BriefFinding[];initial:Audience;close:()=>void;meeting?:BriefMeeting
}){
  const ref=useRef<HTMLDialogElement>(null),textarea=useRef<HTMLTextAreaElement>(null)
  const [audience,setAudience]=useState(initial)
  const [messages,edit]=useState<Partial<Record<Audience,{subject:string;body:string}>>>({})
  const [result,notify]=useState('')
  const [to,recipients]=useState<Partial<Record<Audience,string>>>({})
  const agenda=agendaEmail(project,version,date,items,audience)
  const message=messages[audience]||(agenda&&{...agenda,body:includeMeeting(agenda.body,meeting)})
  const leave=()=>{if(!Object.keys(messages).length||window.confirm('Close this preview? Edits to email drafts are temporary.'))close()}
  useEffect(()=>{
    const el=ref.current
    el?.showModal()
    return ()=>el?.close()
  },[])
  if(!message)return null
  const links=withRecipient(message.subject,message.body,to[audience]||'')
  function change(next:{subject:string;body:string}){
    notify('')
    edit({...messages,[audience]:next})
  }
  async function copy(){
    try{await navigator.clipboard.writeText(message!.body);notify('Message copied.')}
    catch{textarea.current?.focus();textarea.current?.select();notify('Text selected. Use your device’s Copy command.')}
  }
  return <dialog className="ta-mail mb-message" ref={ref} aria-labelledby="mb-email-title" data-navigation-controls
    onCancel={e=>{e.preventDefault();leave()}}>
    <div className="ta-bar"><h2 id="mb-email-title">Prepare email</h2><button aria-label="Close draft" onClick={leave}><X size={19}/></button></div>
    <p>Review the questions for one audience. Recipients are temporary. Send from your email app. Internal team notes stay in CPMreview.</p>
    <label>Audience<select value={audience} onChange={e=>{notify('');setAudience(e.target.value as Audience)}}>
      {audienceIds.map(id=>{
        const n=items.filter(i=>i.audience===id).length
        return n?<option value={id} key={id}>{audiences[id]} ({n})</option>:null
      })}
    </select></label>
    <label>Attendee emails<input type="text" autoComplete="off" placeholder="Separate addresses with commas" maxLength={500} value={to[audience]||''}
      onChange={e=>recipients({...to,[audience]:e.target.value})}/></label>
    {!links&&<p className="ta-alert">Use plain email addresses separated by commas.</p>}
    <label>Subject<input type="text" value={message.subject} onChange={e=>change({...message,subject:e.target.value})}/></label>
    <label>Message<textarea ref={textarea} rows={12} value={message.body} onChange={e=>change({...message,body:e.target.value})}/></label>
    {links?.paste&&<p className="ta-alert">Copy the message before opening a draft. Only the subject fits in the email link.</p>}
    <div className="ta-bar"><button className="ta-btn" onClick={copy}><Copy size={15}/>Copy message</button><span role="status">{result}</span></div>
    {meeting&&agenda&&<p><button className="ta-btn" onClick={()=>downloadEvent(meeting,agenda.body)}><Download size={14}/>Download .ics</button>
      Attach this calendar file manually if needed. It uses the saved agenda for this audience.</p>}
    {links&&<div className="ta-compose"><span>Open draft in</span>
      <a className="ta-btn" href={links.gmail} target="_blank" rel="noreferrer noopener">Gmail <ExternalLink size={13}/></a>
      <a className="ta-btn" href={links.outlook} target="_blank" rel="noreferrer noopener">Outlook <ExternalLink size={13}/></a>
      <a className="ta-btn" href={links.mail}>Default mail app</a>
    </div>}
  </dialog>
}

export default function MeetingAgenda({p,input,draft,items,priorMeeting,exit,open,evidence,update,saveAction}:Props){
  const project=p.project.projectId||p.project.name
  const [scope,filter]=useState<Scope>('all'),[active,pick]=useState('')
  const [writing,setWriting]=useState<{key:string;question:string;request:string}>()
  const [changes,setChanges]=useState<ActionInput>()
  const [dateInput,editDate]=useState<string>()
  const [scheduling,schedule]=useState(false)
  const meeting=validMeeting(draft.meeting)?draft.meeting:undefined
  const [mail,compose]=useState<Audience>()
  const [busy,lock]=useState(false),[notice,say]=useState('')
  const [mounted,mount]=useState(false)
  const panel=useRef<HTMLElement>(null)
  const itemsHere=items.filter(i=>scope==='all'||i.audience===scope)
  const item=itemsHere.find(i=>i.key===active)||itemsHere[0]
  const saved=item&&draft.responses[item.key],live=item?.row.action
  const initial=item&&actionDefaults(item,draft)
  const form=changes||initial
  const saving=p.saving||busy
  const disabled=saving||!p.canEdit
  const dirty=!!changes||!!writing||dateInput!==undefined
  const meetingDay=draft.date||localDay()
  const version=input.versionLabel
  const responseChanged=saved&&live&&!sameAction(saved,live)
  const cannotAssign=!!item&&(item.removed||!item.row.unique)
  const rowKey=item?.row.t.task_code||item?.row.code
  const audienceIdsHere=audienceIds.filter(id=>items.some(i=>i.audience===id))
  const responseNeedsSave=!(saved&&sameAction(form,saved)&&saved.carry===form.carry)
  const touched=!!changes&&initial&&(!sameAction(initial,form)||initial.carry!==form.carry)
  const editingAgenda=!!writing||dateInput!==undefined
  useEffect(()=>{mount(true)},[])
  useEffect(()=>{
    if(!dirty&&!saving)return
    function warn(e:BeforeUnloadEvent){e.preventDefault();e.returnValue=''}
    function leaveHeader(e:MouseEvent){
      if((e.target as Element)?.closest?.('.workspace-header a')&&(saving||!discard())){
        e.preventDefault()
        e.stopPropagation()
      }
    }
    window.addEventListener('beforeunload',warn)
    document.addEventListener('click',leaveHeader,true)
    return ()=>{window.removeEventListener('beforeunload',warn);document.removeEventListener('click',leaveHeader,true)}
  },[dirty,saving])

  function reset(){
    setChanges(undefined);setWriting(undefined);editDate(undefined);say('')
  }
  function leave(go:()=>void){
    if(!saving&&(!dirty||discard())){reset();go()}
  }
  function focus(next:BriefFinding){
    const jump=()=>{
      pick(next.key)
      requestAnimationFrame(()=>panel.current?.scrollIntoView({block:'nearest'}))
    }
    if(item?.key===next.key)jump()
    else leave(jump)
  }
  function changeAction(change:Partial<ActionInput>){say('');setChanges({...form,...change})}
  async function persist(job:()=>Promise<boolean>,message:string) {
    if(disabled)return
    lock(true);say('')
    try {
      if(await job()){reset();say(message)}
      else say('Could not save. Your edits are still here. Check the latest project before retrying.')
    }catch{say('Could not save. Check your connection and try again.')}
    finally{lock(false)}
  }
  function storeAction(e:React.FormEvent){
    e.preventDefault()
    if(disabled||cannotAssign||editingAgenda||!form.note.trim()||!responseNeedsSave)return
    const fields={note:form.note.trim(),owner:form.owner.trim(),state:form.state,due:form.due}
    if(live&&(!sameAction(live,fields)||live.state==='Closed')){
      const info=[live.owner,live.state,live.due].filter(Boolean).join(' · ')
      if(!window.confirm('This activity already has a shared Team action ('+info+').\n\n'+live.note+
        '\n\nSave this version’s action to the shared record? The earlier text will remain in Team actions history.'))return
    }
    void persist(()=>saveAction(item,fields,form.carry&&fields.state!=='Closed'),'Saved to Team actions and this version’s brief.')
  }
  function storeText(e:React.FormEvent){
    e.preventDefault()
    if(!writing||!writing.question.trim()||!writing.request.trim())return
    const {key,question,request}=writing
    void persist(()=>update({overrides:{...draft.overrides,[key]:{question:question.trim(),request:request.trim()}}}),'Agenda updated.')
  }
  function changeDate(day:string){say('');editDate(day)}
  function storeDate(){
    const date=sourceDay(dateInput)
    if(date)void persist(()=>update({date}),'Meeting date saved.')
  }
  const printable=agendaRows(items,scope)
  function printAgenda(){
    printProjectSheet({project,title:'Coordination meeting',
      context:[meetingDate(meetingDay)+' · '+versionTitle(p.version),scope==='all'?'All participants':audiences[scope]],
      sections:[{heading:'Agenda · '+printable.length,entries:printable.map((line,i)=>({
        title:number(i)+'. '+line.title,meta:[line.id,line.audience].filter(Boolean).join(' · '),
        text:line.question+'\nRequested information · '+line.request,
      }))}]})
  }
  return <section className="agenda">
    <div className="title">
      <div><div className="line"><h1>Coordination meeting</h1><Pill tone="blue">Draft</Pill></div>
        <div className="note">
          <Back onClick={()=>leave(exit)}/><i>/</i>{project}<i>·</i>
          <label className="mb-day"><CalendarDays size={15}/>{meetingDate(dateInput??meetingDay)}
            <input type="date" aria-label="Meeting date" value={dateInput??meetingDay}
              disabled={disabled||!!writing||!!changes||!!meeting} onChange={e=>changeDate(e.target.value)}/>
          </label>
          {dateInput!==undefined&&<>
            <button className="link" disabled={disabled||!sourceDay(dateInput)} onClick={storeDate}>Save date</button>
            <button className="link" disabled={saving} onClick={()=>editDate(undefined)}>Cancel</button>
          </>}
        </div>
      </div>
      <div className="buttons">
        {p.canEdit&&<button className="bt" disabled={!itemsHere.length||dirty||saving} onClick={()=>schedule(true)}><Video size={17}/>{meeting?'Meeting setup':'Schedule meeting'}</button>}
        <button className="bt" disabled={!itemsHere.length||editingAgenda||saving} title="Print the visible agenda or choose Save as PDF" onClick={printAgenda}><Printer size={17}/>Print / PDF</button>
        <button className="bt primary" disabled={!itemsHere.length||editingAgenda||saving} onClick={()=>compose(scope==='all'?itemsHere[0].audience:scope)}><Mail size={17}/>Prepare email</button>
      </div>
    </div>
    {meeting&&<div className="box mb-join">
      <b>{meeting.title}</b><span>{meetingTime(meeting)}</span>
      <a className="link" href={safeJoinUrl(meeting.provider,meeting.joinUrl)} target="_blank" rel="noopener noreferrer">Join {providerName[meeting.provider]} <ExternalLink size={14}/></a>
      <CopyJoin key={meeting.uid} meeting={meeting}/>
      <button className="link" onClick={()=>downloadEvent(meeting,version)}><Download size={15}/>Calendar file</button>
    </div>}
    <div className="cols">
      <section className="box points">
        <div className="boxhead"><h2>Agenda <span className="number">{itemsHere.length}</span></h2>
          <div className="switch" aria-label="Agenda audience" data-navigation-controls>
            {(['all',...audienceIds] as Scope[]).map(id=><button key={id} aria-pressed={scope===id} disabled={saving||(id!=='all'&&!audienceIdsHere.includes(id))}
              onClick={()=>{if(scope!==id)leave(()=>{filter(id);pick('')})}}>{tabLabel[id]}</button>)}
          </div>
        </div>
        {!itemsHere.length&&<div className="form">No discussion points selected. <button className="link" onClick={()=>leave(exit)}>Choose points</button></div>}
        {itemsHere.map((point,i)=>{
          const current=point===item,code=point.row.t.task_code||point.row.code
          return <div className={'point'+(current?' focused':'')} key={point.key}>
            <div className="num">{number(i)}</div>
            <div className="body">
              <div className="pointTitle"><h3><button type="button" onClick={()=>focus(point)}>{point.title}</button></h3>
                <Role audience={point.audience} short/></div>
              {writing?.key===point.key&&writing?<form className="mb-wording" onSubmit={storeText}>
                <label>Meeting question<textarea disabled={disabled} maxLength={1200} className="field" value={writing.question} rows={3}
                  onChange={e=>setWriting({...writing,question:e.target.value})}/></label>
                <label>Request<textarea disabled={disabled} maxLength={1200} className="field" value={writing.request} rows={2}
                  onChange={e=>setWriting({...writing,request:e.target.value})}/></label>
                <div className="buttons"><button className="bt primary" disabled={disabled||!writing.question.trim()||!writing.request.trim()}>Save wording</button>
                  <button type="button" className="bt" disabled={saving} onClick={()=>setWriting(undefined)}>Cancel</button></div>
              </form>:<>
                <p>{point.question}</p><small><b>Request</b> &nbsp; {point.request}</small>
                <div className="detailrow">
                  <button className="link" onClick={()=>leave(()=>point.removed?evidence(point):open(point.row))}>{code||'Evidence'} <ArrowUpRight size={15}/></button>
                  <span className="sepa"/>
                  <button className={current?'editing':'plus'} onClick={()=>focus(point)}>
                    {current?<PencilLine size={15}/>:<Plus size={15}/>}
                    {point.removed||!point.row.unique?'Review ID':!p.canEdit?'View action':current?'Editing action':draft.responses[point.key]?'View action':'Add action'}
                  </button>
                  {p.canEdit&&<button className="link mb-edit-link" disabled={saving} onClick={()=>leave(()=>{
                    pick(point.key);setWriting({key:point.key,question:point.question,request:point.request})
                  })}>Edit wording</button>}
                </div>
              </>}
            </div>
          </div>
        })}
      </section>
      {item&&<section ref={panel} className="box follow" aria-label="Team action">
        <div className="boxhead"><h2><ListTodo size={21}/>Team action</h2><span className="simple">Item {number(itemsHere.indexOf(item))}</span></div>
        <form className="form" onSubmit={storeAction}>
          <button type="button" className="activity" onClick={()=>leave(()=>evidence(item))} title="Review evidence">
            <Link2 size={18}/><b>{rowKey||'Review ID'}</b><span>·</span>{item.title}
          </button>
          {cannotAssign&&<p className="ta-alert">Check the activity ID in this submission. Only uniquely matched current activities can receive Team actions.</p>}
          {responseChanged&&<div className="mb-live">Showing this version’s saved action. The shared action has changed.
            <details><summary>View current Team action</summary><p>{live.note}</p><small>{[live.owner,live.state,live.due].filter(Boolean).join(' · ')}</small></details></div>}
          {!saved&&live&&<p className="mb-live">Existing shared Team action{live.version?' · '+live.version:''}</p>}
          <fieldset disabled={disabled||cannotAssign||editingAgenda}>
            <label>Next action<textarea className="field area" value={form.note} maxLength={1200} required rows={4}
              onChange={e=>changeAction({note:e.target.value})}/></label>
            <label>Proposed owner<span className="field"><UserRound size={17}/><input value={form.owner} placeholder="Name or team" maxLength={100}
              onChange={e=>changeAction({owner:e.target.value})}/></span></label>
            <div className="half"><label>Proposed due date<span className="field mb-due">
                <CalendarDays size={16}/>{form.due?meetingDate(form.due):'Choose a date'}
                <input type="date" aria-label="Proposed due date" value={form.due} onChange={e=>changeAction({due:e.target.value})}/>
              </span></label>
              <label>Status<span className="field"><span className="dot" data-state={form.state}/><select value={form.state}
                onChange={e=>changeAction({state:e.target.value as ActionFields['state']})}>
                <option>Open</option><option>Blocked</option><option>Closed</option>
              </select></span></label>
            </div>
            <label className="carry"><input type="checkbox" disabled={form.state==='Closed'} checked={form.carry&&form.state!=='Closed'}
              onChange={e=>changeAction({carry:e.target.checked})}/>
              <span>Review with the next XER<small>Check for changes to linked work and dates.</small></span></label>
            {p.canEdit&&<button type="submit" className="bt primary" disabled={!form.note.trim()||!responseNeedsSave}><Check size={17}/>{busy?'Saving…':'Save to Team actions'}</button>}
          </fieldset>
          {saved&&<small className="mb-history">Saved for this version · {saved.by?saved.by+' · ':''}{new Date(saved.savedAt).toLocaleString()}</small>}
          {changes&&<button className="link mb-reset" type="button" disabled={saving} onClick={()=>{setChanges(undefined);say('')}}>{touched?'Discard changes':'Reset'}</button>}
          {notice&&<p role="status" className="mb-feedback">{notice}</p>}
        </form>
      </section>}
    </div>
    <Foot text="Confirm owners and dates during the meeting. Each email draft includes only the selected audience’s items." other={project+' · '+version}/>
    {scheduling&&<MeetingInvite p={p} draft={draft} priorMeeting={priorMeeting} update={update} initial={scope==='all'?itemsHere[0].audience:scope}
      options={scope==='all'?audienceIdsHere:[scope]} close={()=>schedule(false)} send={id=>{schedule(false);compose(id)}}/>}
    {mail&&<AgendaEmail meeting={meeting} project={project} version={version} date={meetingDay} items={itemsHere} initial={mail} close={()=>compose(undefined)}/>}
    {mounted&&createPortal(<div className="mb-agenda-print">
      <header><strong>CPMreview</strong><h1>Coordination meeting · {project}</h1><p>{meetingDate(meetingDay)} · {version} · {scope==='all'?'All participants':audiences[scope]}</p></header>
      {printable.map((line,i)=><section key={i}>
        <h2>{number(i)}. {line.title}</h2><small>{[line.id,line.audience].filter(Boolean).join(' · ')}</small>
        <p>{line.question}</p><p><strong>Request</strong> &nbsp; {line.request}</p>
      </section>)}
    </div>,document.body)}
  </section>
}
