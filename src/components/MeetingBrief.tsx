'use client'
import {Printer} from 'lucide-react'
import {printProjectSheet} from '@/lib/printProjectSheet'
import {useMemo,useRef,useState,useEffect} from 'react'
import {ArrowLeft,ArrowLeftRight,ArrowRight,ArrowUpRight,ChevronRight,CheckCircle2,Check,ChevronDown,ClipboardCheck,Flag,Layers3,ListChecks,NotebookPen,Search,Truck,X} from 'lucide-react'
import type {ScheduleVersion} from '@/lib/projectStore'
import {buildTracker,referenceData,displayDate,trackerTasks,type TrackerRow} from '@/lib/projectTracker'
import type {XERAnalysis} from '@/lib/xerParser'
import {recordAction} from '@/lib/teamActions'
import {fmt,localDay,type DashboardList as List} from '@/lib/projectDashboard'
import {scheduleDataDate} from '@/lib/versionBrowser'
import type {Audience,BriefDraft,BriefFinding,BriefInput,BriefProps} from '@/lib/meetingTypes'
import {agendaRows} from '@/lib/meetingExport'
import {agendaSources,blankDraft,chooseReference,earlierVersions,previousActions,versionKey,versionName,versionTitle,writeBrief} from '@/lib/meetingBook'
import {meetingFindings} from '@/lib/meetingFindings'
import type {ReviewNote} from '@/lib/meetingNotes'
import type {DashboardSource} from './ProjectTracker'
import {Pill,Role,Foot,party} from './MeetingParts'
import MeetingNotes from './MeetingNotes'
import MeetingEvidence from './MeetingEvidence'
import MeetingAgenda from './MeetingAgenda'
import DashboardList from './DashboardList'
import TrackerActivityPanel from './TrackerActivityPanel'

const longDate=(iso:string)=>iso?displayDate(iso).slice(0,-2)+iso.slice(0,4):'Date unavailable'
const labels={all:'All',gc:'GC',sub:'Subcontractors',client:'Client'}
const kindLabels:Record<string,string>={scope:'Issue scope',start:'Starts',release:'Releases',delivery:'Deliveries',issue:'Issues',milestone:'Milestones',logic:'Logic',progress:'Progress',float:'Float',change:'Duration changes',relationship:'Relationship changes',new:'New IDs',removed:'Missing IDs','follow-up':'Earlier actions'}
const taskId=(r:TrackerRow)=>r.t.task_id
const pageSize=30
type Props={p:DashboardSource;onClose:()=>void}
const isBaseline=(v?:ScheduleVersion)=>v?.scheduleType==='baseline'||v?.scheduleType==='rebaseline'

function Comparison({p,earlier,active,select,close}:{p:DashboardSource;earlier:ScheduleVersion[];active:string;select:(ref:string)=>void;close:()=>void}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const d=ref.current;d?.showModal();return()=>d?.close()},[])
  const views=p.project.controlBasis?.meetingBriefs?.[versionKey(p.version)]?.views
  return <dialog ref={ref} className="mb-compare" aria-labelledby="mb-pick-title" onCancel={close} data-navigation-controls>
    <div className="boxhead"><h2 id="mb-pick-title">Change comparison</h2><button aria-label="Close" onClick={close}><X size={20}/></button></div>
    <p>{versionTitle(p.version)} · {p.version.fileName}</p>
    <p>Each comparison keeps its own agenda. Review notes stay with the selected upload.</p>
    <div className="mb-choices">{[...earlier,undefined].map(v=>{
      const k=versionKey(v),saved=views?.[k]
      return <button key={k} className="mb-choice" aria-pressed={active===k} onClick={()=>select(k)} disabled={p.saving}>
        <span><b>{v?versionTitle(v):'Selected schedule only'}</b>
          <small>{v?[v.fileName,v.id===p.assignedBaselineId?'Approved baseline':v.scheduleType||'Earlier submission',
            scheduleDataDate(v)&&scheduleDataDate(v)===p.tracker.dd?'Same data date':'',v.uploadedAt?.slice(0,10)].filter(Boolean).join(' · '):'Review activities without comparison dates.'}</small>
          {saved&&<small>Saved agenda · {saved.draft.picked.length} selected · {longDate(saved.draft.date)}</small>}
        </span>{active===k?<Check size={18}/>:<ChevronRight size={18}/>}</button>
    })}</div>
  </dialog>
}

export default function MeetingBrief({p,onClose}:Props){
  const {project,version}=p
  const ver=versionKey(version),book=project.controlBasis?.meetingBriefs
  const record=book?.[ver]
  const earlier=useMemo(()=>earlierVersions(project,version),[project,version])
  const [ref,choose]=useState(()=>record?.last||versionKey(chooseReference(earlier,p.assignedBaselineId)))
  const [pick,showOptions]=useState(false)
  const [loaded,setLoaded]=useState<{id:string;analysis?:XERAnalysis}>()
  const [retry,again]=useState(0)
  const comparison=earlier.find(v=>versionKey(v)===ref)
  const [notes,noteFor]=useState<TrackerRow|null|undefined>()
  const previousMeeting=earlier.map(v=>book?.[versionKey(v)]).map(b=>b?.last?b.views[b.last]?.draft.meeting:undefined).find(Boolean)
  const available=comparison?.analysis as XERAnalysis|undefined
  const ready=useMemo(()=>available&&trackerTasks(available).length?available:undefined,[available])
  const reference=ready||(loaded?.id===ref?loaded.analysis:undefined)
  const versionId=version.id,baseId=p.base?.id,previousId=p.prior?.id,chosenId=comparison?.id,load=p.load
  useEffect(()=>{
    if(!chosenId||ready)return
    let valid=true
    const keep=[versionId,baseId,previousId].filter((v):v is string=>!!v&&v!==chosenId)
    void load(chosenId,{retainWith:keep}).then(v=>{
      if(valid)setLoaded({id:ref,analysis:v?.id===chosenId&&v.analysis&&trackerTasks(v.analysis).length?v.analysis:undefined})
    }).catch(()=>{if(valid)setLoaded({id:ref})})
    return ()=>{valid=false}
  },[ref,versionId,baseId,previousId,chosenId,load,retry,ready])
  const input=useMemo<BriefInput>(()=>{
    const tasks=p.tracker.rows.map(r=>r.t)
    const network=new Map(p.tracker.rows.map(r=>[taskId(r),{predecessors:r.preds,successors:r.succs}]))
    const basis=project.controlBasis
    const baseline=referenceData(reference)
    return {versionLabel:versionName(version),referenceLabel:comparison?versionName(comparison):'No comparison',
      comparison:!!reference,reference,tracker:buildTracker({tasks,network,analysis:p.analysis,plan:p.plan,baseline,
        previous:comparison&&!isBaseline(comparison)?baseline:undefined,
        actions:basis?.trackerActions,categories:basis?.trackerCategories,contract:project.contractDates?.contractMilestones})}
  },[version,comparison,p.tracker,reference,p.analysis,p.plan,project.contractDates,project.controlBasis?.trackerCategories,project.controlBasis?.trackerActions])
  async function saveNotes(next:ReviewNote[]){
    if(!p.canEdit||p.saving)return false
    return p.commit({meetingBriefs:{...book,[ver]:{views:{},watch:{},...record,notes:next}}})
  }
  const [error,report]=useState('')
  async function select(k:string){
    if(k!==ref&&p.canEdit){
      const saved=await p.commit({meetingBriefs:{...book,[ver]:{views:{},watch:{},...record,last:k}}})
      if(!saved){report('Unable to save the comparison. Reload this project and try again.');showOptions(false);return}
    }
    report('');choose(k);showOptions(false)
  }
  const noteButton=(r?:TrackerRow)=><button className="link" onClick={()=>noteFor(r||null)}><NotebookPen size={16}/>Review notes{!r&&record?.notes?.length?' · '+record.notes.length:''}</button>
  const loading=!!chosenId&&loaded?.id!==ref
  return <div className="mb-root" data-meeting-brief>
    {error&&<p className="pt-warning" role="alert">{error}</p>}
    {ref!=='none'&&!reference?<section className="box mb-notice">
      <h2>Meeting brief</h2><p role="status">{loading?'Loading comparison…':!chosenId?'The saved reference is no longer available. Choose another comparison.':'The comparison could not be loaded. The saved brief is unchanged.'}</p>
      <div className="buttons"><button className="link" onClick={onClose}>Back to dashboard</button>{noteButton()}
        <button className="bt" onClick={()=>showOptions(true)}>Change comparison</button>
        {!loading&&chosenId&&<button className="bt" onClick={()=>{setLoaded(undefined);again(n=>n+1)}}>Retry</button>}</div>
    </section>:
    <BriefScreen key={ver+':'+ref} p={p} input={input} onClose={onClose} refId={ref} change={()=>showOptions(true)} comparison={comparison}
      priorMeeting={previousMeeting} noteButton={noteButton}/>}
    {pick&&<Comparison p={p} earlier={earlier} active={ref} close={()=>showOptions(false)} select={select}/>}
    {notes!==undefined&&<MeetingNotes p={p} row={notes||undefined} notes={record?.notes||[]} save={saveNotes} close={()=>noteFor(undefined)}/>}
  </div>
}

type ScreenProps=Props & {input:BriefInput;change:()=>void;comparison?:ScheduleVersion;refId:string;
 priorMeeting?:BriefDraft['meeting']; noteButton:(row?:TrackerRow)=>React.ReactNode}

function BriefScreen({p,input,comparison,refId,change,onClose,priorMeeting,noteButton}:ScreenProps){
  const {tracker,versionLabel,referenceLabel}=input
  const {rows,dd}=tracker
  const {project,version}=p
  const book=project.controlBasis?.meetingBriefs,ver=versionKey(version)
  const saved=book?.[ver]?.views?.[refId]
  const root=useRef<HTMLDivElement>(null)
  const [active,focus]=useState(''), [agenda,viewAgenda]=useState(false)
  const [list,select]=useState<List>(), [path,trace]=useState<string[]>([])
  const [all,expand]=useState(false),[scope,filter]=useState<keyof typeof labels>('all')
  const [search,query]=useState(''),[kind,restrict]=useState(''),[page,go]=useState(0)
  const [warning,say]=useState('')
  const lock=useRef(false)
  const opens=useMemo(()=>previousActions(project,version,rows),[project,version,rows])
  const raw=useMemo(()=>meetingFindings(input),[input])
  const sources=useMemo(()=>agendaSources([...opens.matched,...raw],saved,rows),[raw,saved,rows,opens])
  const [initial]=useState(()=>({...blankDraft(localDay()),picked:p.canEdit?sources.slice(0,3).map(s=>s.key):[]}))
  const draft=saved?.draft||initial
  const findings=useMemo(()=>sources.map(f=>{
    const audience=draft.assigned[f.key]||f.audience
    const edit=draft.overrides[f.key]
    return audience===f.audience&&!edit?f:{...f,audience,...edit}
  }),[sources,draft])
  const index=useMemo(()=>new Map(findings.map(f=>[f.key,f])),[findings])
  const picked=draft.picked.flatMap(k=>index.get(k)||[])
  const selected=index.get(active)
  const byId=useMemo(()=>new Map(rows.map(r=>[taskId(r),r])),[rows])
  const current=byId.get(path[path.length-1])
  const ref=comparison&&!isBaseline(comparison)?'ls':'bl'
  const ready=p.canEdit&&!p.saving
  const open=(r:TrackerRow)=>{if(byId.get(taskId(r))===r)trace([taskId(r)])}
  const top=(fn:()=>void)=>{fn();const el=root.current?.closest('.pd-root');if(el)el.scrollTop=0}
  const exit=()=>top(()=>{focus('');viewAgenda(false)})
  const evidence=(item:BriefFinding)=>top(()=>focus(item.key))
  const getEdit=(next:BriefDraft,item?:BriefFinding)=>writeBrief(book,ver,refId,next,findings,versionLabel,referenceLabel,item)
  async function persist(changes:Partial<BriefDraft>,item?:BriefFinding){
    if(!ready||lock.current)return false
    lock.current=true
    say('')
    try{
      const next={...draft,...changes}
      const response=item&&next.responses[item.key]
      const action=item&&response?recordAction(item.row.action,response,p.actor,item.row.t.task_name,item.row.phase,versionLabel,response.savedAt):undefined
      const ok=await p.commit({meetingBriefs:getEdit(next,item),...(item&&action?{trackerActions:{...project.controlBasis?.trackerActions,[item.row.code]:action}}:{})})
      if(!ok)say('The brief could not be saved. Reload this project before trying again.')
      return ok
    }finally{lock.current=false}
  }
  const saveAction:BriefProps['saveAction']=(item,fields,carry)=>{
    if(!item.row.unique||item.removed||!fields.note.trim()||!draft.picked.includes(item.key))return Promise.resolve(false)
    const next={...fields,carry,savedAt:new Date().toISOString(),by:p.actor?.displayName}
    return persist({responses:{...draft.responses,[item.key]:next}},item)
  }
  const toggle=(item:BriefFinding)=>persist({picked:draft.picked.includes(item.key)?draft.picked.filter(k=>k!==item.key):[...draft.picked,item.key]})
  async function review(){
    if(p.canEdit&&!saved&&!await persist({}))return
    top(()=>{focus('');viewAgenda(true)})
  }
  const common:BriefProps={p,input,draft,open,exit,evidence,update:persist,saveAction,priorMeeting}
  const cards=useMemo(()=>{
    const pending=rows.filter(r=>!r.complete)
    const late=(r:TrackerRow)=>!r.bl.typeChanged&&(r.bl.deltaEvent??0)<0
    const against=' vs. '+(isBaseline(comparison)?'baseline':'reference')
    return [
      {icon:Layers3,tone:'blue',items:rows,name:'Activities reviewed',sub:versionLabel},
      {icon:Flag,tone:'red',items:pending.filter(r=>r.milestone&&(!comparison||late(r))),name:comparison?'Milestones moved later':'Open milestones',sub:comparison?'Open milestones'+against:'Selected schedule'},
      {icon:ClipboardCheck,tone:'orange',items:pending.filter(r=>r.ready&&!r.milestone),name:'Starts to verify',sub:'All predecessors complete'},
      {icon:Truck,tone:'violet',items:pending.filter(r=>r.delivery&&(!comparison||late(r))),name:comparison?'Deliveries moved later':'Open deliveries',sub:comparison?'Open deliveries'+against:'Selected schedule'}
    ]
  },[rows,comparison,versionLabel])
  const pool=all?findings:findings.slice(0,5)
  const filtered=pool.filter(f=>(scope==='all'||f.audience===scope)&&(!all||((!kind||f.kind===kind)&&
    (!search||[f.title,f.detail,f.group,f.question,f.row.code,f.row.t.task_name,f.row.wbs].join(' ').toLowerCase().includes(search.trim().toLowerCase())))))
  const maxPage=Math.max(0,Math.ceil(filtered.length/pageSize)-1),pos=Math.min(maxPage,page)
  const shown=filtered.slice(pos*pageSize,pos*pageSize+pageSize)
  // Operate on every matching page. Selections outside the active filters
  // remain untouched, including when the user switches audience.
  const matchingBriefKeys=new Set<string>(all?filtered.map(f=>f.key):[])
  const chosenBriefKeys=new Set<string>(draft.picked)
  let matchingBriefCount=0
  matchingBriefKeys.forEach(key=>{if(chosenBriefKeys.has(key))matchingBriefCount++})
  const matchingBriefAll=matchingBriefKeys.size>0&&matchingBriefCount===matchingBriefKeys.size
  function selectMatchingBrief(add:boolean) {
    if(!ready||!all||!matchingBriefKeys.size)return
    const changed=new Set<string>(chosenBriefKeys)
    matchingBriefKeys.forEach(key=>{if(add)changed.add(key);else changed.delete(key)})
    if(changed.size!==chosenBriefKeys.size)void persist({picked:Array.from(changed)})
  }
  const ddTitle=longDate(dd)
  const short=project.projectId||project.name
  function printBrief(){
    const lines=agendaRows(filtered,scope)
    printProjectSheet({title:'Meeting brief',project:short,
      context:['Selected schedule · '+versionTitle(version),'Comparison · '+(comparison?versionTitle(comparison):'None'),
        [labels[scope],all&&kind&&kindLabels[kind],all&&search&&'Search “'+search+'”'].filter(Boolean).join(' · ')],
      sections:[{heading:'Schedule summary',entries:cards.map(c=>({title:c.name+' · '+fmt(c.items.length),meta:c.sub}))},
        {heading:(all?'Matching findings':'Suggested discussion points')+' · '+fmt(lines.length),
          entries:lines.map((line,i)=>({title:(i+1)+'. '+line.title,
            meta:[line.id,filtered[i].group,line.audience,filtered[i].flag,chosenBriefKeys.has(filtered[i].key)&&'On agenda'].filter(Boolean).join(' · '),
            text:line.question+'\nRequested information · '+line.request,
          }))}]})
  }
  function switchList(full:boolean,k=''){top(()=>{expand(full);filter('all');query('');restrict(k);go(0)})}
  return <div ref={root}>
    {warning&&<p role="alert" className="pt-warning">{warning}</p>}
    {selected?<><div className="mb-context">{noteButton(selected.removed?undefined:selected.row)}</div>
      <MeetingEvidence {...common} item={selected} exit={()=>top(()=>focus(''))} chosen={draft.picked.includes(active)} toggle={()=>void toggle(selected)} agenda={review}/></>:
    agenda?<MeetingAgenda {...common} items={picked}/>:<section className="mb-home">
      <div className="title">
        <div><div className="line"><h1>Meeting brief</h1><Pill tone="teal"><CheckCircle2 size={15}/>{/\.xer$/i.test(version.fileName)?'XER imported':'Schedule imported'}</Pill></div>
          <div className="note" title={version.fileName}>
            {comparison&&<><b>{referenceLabel}</b><span>{longDate(scheduleDataDate(comparison))}</span><ArrowRight size={16}/></>}
            <b>{versionLabel}</b><span>{ddTitle}</span>{!comparison&&<span>· Selected schedule only</span>}
          </div>
        </div>
        <div className="buttons">
          <button type="button" className="bt" onClick={printBrief} disabled={p.saving} title="Print the summary and matching findings across all pages"><Printer size={17}/>Print / PDF</button>
          <button className="bt" onClick={change} disabled={p.saving}><ArrowLeftRight size={17}/>Change comparison</button>
          <button className="bt primary" disabled={p.saving||!picked.length} onClick={review}>Review agenda · {picked.length} <ArrowRight size={17}/></button>
        </div>
      </div>
      <div className="mb-nav">
        <button className="link" onClick={onClose} disabled={p.saving}><ArrowLeft size={16}/>Back to dashboard</button>
        {noteButton()}
        {!!opens.matched.length&&<button className="link" onClick={()=>switchList(true,'follow-up')}>Previous actions · {opens.matched.length}</button>}
        <small role="status">{!p.canEdit?'Read only':p.saving?'Saving…':saved?'Saved for this version · '+longDate(saved.draft.date):'Suggested selection · Review to save'}</small>
      </div>
      {!!opens.unmatched.length&&<p className="pt-warning">Previous actions with missing or ambiguous IDs need review in Team actions · {opens.unmatched.join(', ')}</p>}
      {comparison&&dd&&dd===scheduleDataDate(comparison)&&<p className="pt-warning">Same data date. These submissions have separate version records.</p>}
      <div className="stats box">{cards.map(({icon:Icon,tone,items,name,sub})=>
        <button className="stat" key={name} onClick={()=>select({title:name,rows:items,subtitle:versionTitle(version)+(comparison?' · Compared with '+versionTitle(comparison):'')})}>
          <span className={'square '+tone}><Icon size={22}/></span><span><strong>{fmt(items.length)}</strong><b>{name}</b><small title={sub}>{sub}</small></span><ArrowUpRight size={16}/>
        </button>)}</div>
      <section className="box panel">
        <div className="boxhead"><h2>{all?'All findings':'Suggested discussion points'}</h2>
          <div className="switch" data-navigation-controls>{(Object.keys(labels) as (keyof typeof labels)[]).map(k=>
            <button key={k} aria-pressed={scope===k} onClick={()=>{filter(k);go(0)}}>{labels[k]} {fmt(k==='all'?pool.length:pool.filter(f=>f.audience===k).length)}</button>)}</div>
        </div>
        {all&&<div className="mb-tools" data-navigation-controls>
          <label><Search size={16}/><input aria-label="Search all findings" type="search" value={search} placeholder="Find an ID, activity, group or question" onChange={e=>{query(e.target.value);go(0)}}/></label>
          <select aria-label="Finding type" value={kind} onChange={e=>{restrict(e.target.value);go(0)}}>
            <option value="">All finding types</option>{Array.from(new Set(pool.map(f=>f.kind))).map(k=><option value={k} key={k}>{kindLabels[k]||k}</option>)}
          </select>
          <span>{fmt(filtered.length)} results</span>
          {p.canEdit&&<div className="buttons" role="group" aria-label="Select matching findings across all pages" style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap',gridColumn:'1 / -1'}}>
            <small aria-live="polite">{fmt(matchingBriefCount)} of {fmt(matchingBriefKeys.size)} selected · All pages</small>
            <button type="button" className="bt" style={{height:34}} onClick={()=>selectMatchingBrief(true)}
              title="Select matching findings on every page" disabled={!ready||!matchingBriefKeys.size||matchingBriefAll}>Select all {fmt(matchingBriefKeys.size)}</button>
            <button type="button" className="bt" style={{height:34}} onClick={()=>selectMatchingBrief(false)}
              title="Deselect matching findings on every page" disabled={!ready||!matchingBriefCount}>Deselect all</button>
          </div>}
          <button className="link" onClick={()=>switchList(false)}>Show suggestions <X size={15}/></button>
        </div>}
        <div className="gridrow col">{all&&p.canEdit?<button type="button" role="checkbox" className={'check'+(matchingBriefCount?' yes':'')}
            aria-checked={matchingBriefAll?true:matchingBriefCount?'mixed':false}
            aria-label={matchingBriefAll?'Deselect all matching findings':'Select all matching findings'}
            title="All matching findings across all pages" disabled={!ready||!matchingBriefKeys.size}
            onClick={()=>selectMatchingBrief(!matchingBriefAll)}>{matchingBriefAll?<Check size={14} strokeWidth={3}/>:matchingBriefCount?'−':null}</button>:<span/>}<span>Topic / activity ID</span><span>Ask in the meeting</span><span>Discuss with</span><span>Flag</span><span/></div>
        {shown.map((f,i)=>{
          const chosen=draft.picked.includes(f.key)
          return <div key={f.key} className={'gridrow item'+(i===0?' spot':'')}>
            <button className={'check'+(chosen?' yes':'')} role="checkbox" aria-checked={chosen} aria-label={'Select '+f.title+' '+f.row.code} disabled={!ready} onClick={()=>void toggle(f)}>{chosen&&<Check size={14} strokeWidth={3}/>}</button>
            <button className="task" onClick={()=>evidence(f)}><b>{f.title}</b><small>{f.row.t.task_code||'Check ID'}{f.group&&<> <i>·</i> {f.group}</>}</small></button>
            <div className="ask"><b>{f.question}</b><small>{f.detail}</small></div>
            <label className="mb-audience" title="Choose who should discuss this item" data-navigation-controls><Role audience={f.audience} short/><ChevronDown size={12}/>
              <select aria-label={'Audience for '+f.row.code} value={f.audience} disabled={!ready} onChange={e=>void persist({assigned:{...draft.assigned,[f.key]:e.target.value as Audience}})}>
                {Object.entries(party).map(([v,s])=><option value={v} key={v}>{s}</option>)}
              </select></label>
            <div><Pill tone={f.tone}>{f.flag}</Pill></div><button className="link" onClick={()=>evidence(f)}>Evidence <ChevronRight size={16}/></button>
          </div>
        })}
        {!shown.length&&<p className="mb-notice">{findings.length?'No matching discussion points.':'No flagged activities in this schedule. You can still record review notes.'}</p>}
        <div className="bottom"><span><ListChecks size={18}/><b>{fmt(picked.length)} selected</b> for the meeting agenda</span>
          {all&&maxPage>0&&<div className="buttons">
            <button className="link" disabled={!pos} onClick={()=>top(()=>go(pos-1))}>Previous</button>{pos+1} / {maxPage+1}
            <button className="link" disabled={pos>=maxPage} onClick={()=>top(()=>go(pos+1))}>Next</button></div>}
          <button className="link" onClick={()=>switchList(!all)}>{all?'Show suggestions':'Review all findings'} <ArrowUpRight size={16}/></button>
        </div>
      </section>
      <Foot text={'Schedule status as of '+ddTitle+'. Confirm field progress before assigning actions.'} other={short+' · '+versionLabel}/>
    </section>}
    {list&&<DashboardList selection={list} reference={ref} hasReference={!!comparison} onClose={()=>select(undefined)} onPick={id=>trace([id])}/>}
    {current&&<TrackerActivityPanel key={taskId(current)} row={current} tree={p.tree} byId={byId} plan={p.plan} project={project} version={version} actor={p.actor}
      canEdit={p.canEdit} saving={p.saving} commit={p.commit} reference={ref} notes={[short,versionTitle(version),isBaseline(comparison)?referenceLabel:'',!isBaseline(comparison)?referenceLabel:'']}
      onPick={id=>{if(byId.has(id)&&id!==taskId(current))trace([...path,id])}} onBack={path.length>1?()=>trace(path.slice(0,-1)):undefined}
      onClose={()=>trace([])} onBranch={id=>{
        const node=p.tree.nodes.get(id)
        trace([]);select({title:node?.name||'All activities',subtitle:versionTitle(version),rows:node?rows.filter(r=>p.tree.nodes.get(p.tree.byTask.get(taskId(r))||'')?.trail.includes(id)):rows})
      }}/>}
  </div>
}
