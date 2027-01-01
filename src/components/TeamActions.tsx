'use client'
import {Printer} from 'lucide-react'
import {printProjectSheet} from '@/lib/printProjectSheet'
import {useEffect,useMemo,useRef,useState} from 'react'
import {ListChecks,Mail,Download,Search,ExternalLink,X,Copy} from 'lucide-react'
import type {Project} from '@/lib/projectStore'
import {displayDate,type TrackerRow} from '@/lib/projectTracker'
import {localDay} from '@/lib/projectDashboard'
import {actionItems,actionDraft,actionStamp,draftLinks,findActions,type ActionItem,type ActionView} from '@/lib/teamActions'
import {teamActionWorkbook} from '@/lib/teamActionWorkbook'

function EmailActions({project,items,day,close}:{project:string;items:ActionItem[];day:string;close:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null),bodyRef=useRef<HTMLTextAreaElement>(null)
  const [draft,edit]=useState(()=>actionDraft(project,day,items))
  const [notice,message]=useState('')
  const links=draftLinks(draft.subject,draft.body)
  useEffect(()=>{
    const el=ref.current!
    el.showModal()
    return ()=>el.close()
  },[])
  async function copy(){
    try{await navigator.clipboard.writeText(draft.body);message('Message copied.')}
    catch{bodyRef.current?.focus();bodyRef.current?.select();message('Text selected. Use your device’s Copy command.')}
  }
  return <dialog ref={ref} className="ta-mail" aria-labelledby="ta-mail-heading" onCancel={e=>{e.preventDefault();close()}} data-navigation-controls>
    <div className="ta-bar"><h2 id="ta-mail-heading">Email actions</h2>
      <button aria-label="Close email preview" onClick={close}><X size={19}/></button></div>
    <p>Review {items.length===1?'this action':items.length+' actions'}. Add recipients and send in your email app.</p>
    <label>Subject<input value={draft.subject} onChange={e=>edit({...draft,subject:e.target.value})} maxLength={240}/></label>
    <label>Message<textarea ref={bodyRef} rows={11} value={draft.body} onChange={e=>{edit({...draft,body:e.target.value});message('')}}/></label>
    {links.paste&&<p className="ta-alert">This message is too long for an email link. Copy the message, open a draft below and paste it in. Only the subject will open in the draft.</p>}
    <div className="ta-bar">
      <button className="ta-btn" onClick={copy}><Copy size={15}/>Copy message</button>
      <span role="status">{notice}</span>
    </div>
    <div className="ta-compose"><span>Open draft in</span>
      <a className="ta-btn" href={links.gmail} target="_blank" rel="noreferrer noopener">Gmail <ExternalLink size={13}/></a>
      <a className="ta-btn" href={links.outlook} target="_blank" rel="noreferrer noopener">Outlook <ExternalLink size={13}/></a>
      <a className="ta-btn" href={links.mail}>Default mail app</a>
    </div>
  </dialog>
}

type Props={schedule?:string;project:Project;rows:TrackerRow[];userId?:string;onOpen:(id:string)=>void;reveal?:number}
export default function TeamActions({project,rows,userId,onOpen,reveal,schedule}:Props){
  const [day,setDay]=useState(localDay)
  const root=useRef<HTMLElement>(null),scroll=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    function tick(){setDay(localDay())}
    const clock=window.setInterval(tick,60000)
    window.addEventListener('focus',tick)
    return ()=>{clearInterval(clock);window.removeEventListener('focus',tick)}
  },[])
  useEffect(()=>{
    if(reveal)root.current?.scrollIntoView({block:'center'})
  },[reveal])
  const actions=project.controlBasis?.trackerActions
  const items=useMemo(()=>actionItems(actions,rows,day,userId),[actions,rows,day,userId])
  const [filter,setFilter]=useState<ActionView>(),[status,setStatus]=useState(''),[query,setQuery]=useState('')
  const [checked,mark]=useState<string[]>([]),[draft,setDraft]=useState<ActionItem[]>()
  const [error,warn]=useState(''),[busy,setBusy]=useState(false)
  const mine=items.filter(a=>a.mine).length
  const views:Array<[ActionView,string,number]>=[
    ...(userId?[['mine','Mine today',mine] as [ActionView,string,number]]:[]),
    ['today','Team today',items.filter(a=>a.today).length],['all','All actions',items.length],
    ['overdue','Overdue',items.filter(a=>a.overdue).length]
  ]
  const view=filter||(mine?'mine':'all')
  const visible=useMemo(()=>findActions(items,view,status,query),[items,view,status,query])
  const selected=new Set(checked)
  const chosen=visible.filter(r=>selected.has(r.key))
  const send=chosen.length?chosen:visible
  const title=project.projectId||project.name
  const scope=views.find(v=>v[0]===view)?.[1]||''
  const count=send.length.toLocaleString('en-US')
  function reset(next:ActionView){
    setFilter(next);setQuery('');setStatus('');mark([]);warn('')
  }
  useEffect(()=>{if(scroll.current)scroll.current.scrollTop=0},[view,status,query,day])
  useEffect(()=>{mark([])},[day,userId])
  function printActions(){
    printProjectSheet({project:title,title:'Team actions',
      context:[schedule?'Activity matching · '+schedule:'Shared across project versions',
        [scope,status||'All statuses',query&&'Search “'+query+'”',displayDate(day)].filter(Boolean).join(' · ')],
      sections:[{heading:count+(chosen.length?' selected':' matching')+' actions',entries:send.map(a=>({
        title:[a.code,a.name,a.group].filter(Boolean).join(' · '),
        meta:[a.owner||'Unassigned',a.state,a.due?'Due '+displayDate(a.due):'No due date',a.overdue&&'Overdue',
          a.version,a.unmatched&&'No unique match in the selected schedule'].filter(Boolean).join(' · '),
        text:[a.note,'Saved by '+cpmActionAuthorLabel(a.editor||'Unknown')+' · '+actionStamp(a.time),a.newer&&'A newer edit is in All actions.'].filter(Boolean).join('\n')
      }))}]})
  }
  async function download(){
    setBusy(true);warn('')
    try{
      const blob=await teamActionWorkbook(send,{project:title,scope:[scope,status,chosen.length?'Selected':''].filter(Boolean).join(' · '),day})
      const a=document.createElement('a'),href=URL.createObjectURL(blob)
      a.href=href;a.download=title.replace(/[^\w .-]/g,'_')+' - Team actions '+day+'.xlsx'
      document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(href),30000)
    }catch{warn('Excel export failed. Your actions are still saved. Please try again.')}
    finally{setBusy(false)}
  }
  return <section ref={root} className="ta-card" aria-label="Team actions" data-navigation-controls>
    <div className="ta-bar">
      <h2><ListChecks size={20} aria-hidden/>Team actions</h2>
      {!items.length?<p>Save a team action on any activity to see it here.</p>:<>
        <div className="ta-tabs" aria-label="Show actions">
          {views.map(([id,name,n])=><button key={id} aria-pressed={id===view} onClick={()=>reset(id)}>
            {name} <b>{n}</b></button>)}
        </div>
        <div className="ta-tools">
          <label className="ta-find"><Search size={15}/><input type="search" value={query} aria-label="Find team actions"
            placeholder="Find action, ID or owner" onChange={e=>{setQuery(e.target.value);mark([])}}/></label>
          <select value={status} aria-label="Filter actions by status" onChange={e=>{setStatus(e.target.value);mark([])}}>
            <option value="">All statuses</option><option>Open</option><option>Blocked</option><option>Closed</option>
          </select>
          <button type="button" className="ta-btn" disabled={!send.length} onClick={printActions} title={chosen.length?'Print selected actions':'Print all matching actions'}><Printer size={15}/>Print / PDF</button>
          <button className="ta-btn" disabled={!send.length||busy} onClick={download}><Download size={15}/>Excel</button>
          <button className="ta-btn ta-primary" disabled={!send.length} onClick={()=>setDraft(send)}><Mail size={15}/>Email ({count})</button>
        </div>
      </>}
    </div>
    {error&&<p role="alert" className="ta-alert">{error}</p>}
    {!!items.length&&<>
      <div className="ta-table" ref={scroll}>
        {visible.length?<table aria-label="Saved actions">
          <thead><tr>
            <th><input type="checkbox" aria-label="Select all visible actions" checked={chosen.length===visible.length}
              ref={el=>{if(el)el.indeterminate=!!chosen.length&&chosen.length!==visible.length}}
              onChange={e=>mark(e.target.checked?visible.map(a=>a.key):[])}/></th>
            <th>Activity</th><th>Action item</th><th>Owner</th><th>Due date</th><th>Status</th><th>Saved by</th>
          </tr></thead>
          <tbody>{visible.map(a=><tr key={a.key} data-marked={selected.has(a.key)}>
            <td><input type="checkbox" aria-label={'Select action '+a.code} checked={selected.has(a.key)}
              onChange={e=>mark(e.target.checked?[...checked,a.key]:checked.filter(k=>k!==a.key))}/></td>
            <td>{a.task?<button className="ta-activity" onClick={()=>onOpen(a.task!)} title={'Open team action for '+a.code}>{a.name}</button>:<b>{a.name}</b>}
              <small>{[a.code,a.group].filter(Boolean).join(' · ')}</small>
              {a.unmatched&&<small className="ta-red">No unique match in this schedule</small>}</td>
            <td><span className="ta-note">{a.note}</span>{a.newer&&<small className="ta-red">A newer edit is in All actions.</small>}</td>
            <td data-field="Owner">{a.owner||'Unassigned'}</td>
            <td data-field="Due" className={a.overdue?'ta-red':''}>{displayDate(a.due)}{a.overdue&&<small>Overdue</small>}</td>
            <td data-field="Status"><span className="ta-state" data-status={a.state}>{a.state}</span></td>
            <td data-field="Saved by">{cpmActionAuthorLabel(a.editor||'Unknown')}<small>{actionStamp(a.time)}</small></td>
          </tr>)}</tbody>
        </table>:<div className="ta-empty">No matching actions. <button onClick={()=>reset('all')}>Show all actions</button></div>}
      </div>
      <div className="ta-footer"><span aria-live="polite">{chosen.length?count+' selected':visible.length+' shown'} · {chosen.length?'Print, Excel and email use the selection.':'Select rows to print, export or email a subset.'}</span>
        {chosen.length?<button onClick={()=>mark([])}>Clear selection</button>:
          <span>{view==='mine'?'Your saves today':view==='today'?'Team saves today':'All schedule versions'} · {displayDate(day)}</span>}</div>
    </>}
    {draft&&<EmailActions project={title} items={draft} day={day} close={()=>setDraft(undefined)}/>}
  </section>
}


// Display alias only. Leave the audit record and all other users untouched.
function cpmActionAuthorLabel<T>(value:T):T|string {
  return typeof value==='string'&&/^control\s*lens\s+support$/i.test(value.trim())?'CPMreview Support':value
}
