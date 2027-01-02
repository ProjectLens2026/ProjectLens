'use client'
import Link from 'next/link'
import {useState,useEffect,useMemo} from 'react'
import {ArrowRight, CheckSquare, Clock3, GitPullRequest, Workflow, CalendarDays, Truck, BarChart3, Search, Printer, ListChecks} from 'lucide-react'
import {useProjectWorkspace} from './useProjectWorkspace'
import {loadVersionAnalysis,type ScheduleVersion} from '@/lib/projectStore'
import {scheduleDataDate,compareScheduleVersions} from '@/lib/versionBrowser'
import {activityAdvice} from '@/lib/advisoryActivities'
import {sequenceAdvice} from '@/lib/advisorySequence'
import {advisoryMetrics} from '@/lib/advisoryMetrics'
import type {Advice,Metric} from '@/lib/advisoryTypes'
import {NativeReport,openReport} from './ReportPrint'
import {recommendationDocument} from '@/lib/recommendationPrint'
import './schedule-check.css'

const labels = {
  all:'All',logic:'Missing links',sequence:'Sequence',progress:'Progress logic',
  duration:'Duration',procurement:'Long-lead items',float:'Total float',dates:'Dates'
}
const icons={all:ListChecks,logic:GitPullRequest,sequence:Workflow,progress:CheckSquare,duration:Clock3,procurement:Truck,float:BarChart3,dates:CalendarDays}
type Group=keyof typeof labels
const count=(n:number)=>n.toLocaleString('en-US')
const name=(s:ScheduleVersion)=>[s.versionLabel||s.fileName||s.id,scheduleDataDate(s)||'Undated'].join(' · ')
const comparisonName=(s:ScheduleVersion)=>{
 const date=scheduleDataDate(s)
 const dateLabel=date&&/^\d{4}-\d\d-\d\d$/.test(date)?
   new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',day:'2-digit',month:'short',year:'numeric'}).format(new Date(date+'T00:00:00Z')):'Undated'
 return [s.versionLabel||s.fileName||s.id,dateLabel].join(' · ')
}
const txt=(v:unknown)=>v==null?'':String(v)
function indexOfTasks(a:any):Map<string,any>{
 const table=new Map<string,any>()
 for(const t of Object.values<any>(a?.traceTasks||{}))if(t?.task_id!=null)table.set(String(t.task_id),t)
 return table
}
export default function ScheduleCheck({report=false}:{report?:boolean}){
 const {project,version,ready}=useProjectWorkspace()
 if(!ready)return <p className="p-6">Loading schedules…</p>
 if(!project||!version)return <Link className="p-6 text-blue-700" href="/dashboard/workspace">Open a project and select a schedule.</Link>
 return <Review key={JSON.stringify([project.id,version.id])} project={project} version={version} report={report}/>
}
function Review({project,version,report}:{project:any;version:ScheduleVersion;report:boolean}){
 const versions:ScheduleVersion[]=project.versions.filter((v:ScheduleVersion)=>v.id!==version.id&&!v.archivedAt&&!v.deletedAt&&v.scheduleType!=='fragnet').sort(compareScheduleVersions)
 const previous=versions.find(v=>scheduleDataDate(v)&&scheduleDataDate(v)<scheduleDataDate(version))
 const [ref,setRef]=useState(previous?.id||'')
 const reference=versions.find(v=>v.id===ref)
 const [loading,setLoading]=useState(false)
 const [retry,setRetry]=useState(0)
 const [failed,setFailed]=useState('')
 const [details,setDetails]=useState<{key:string;current:ScheduleVersion;other?:ScheduleVersion}>()
 const key=JSON.stringify([version.id,reference?.id,retry])
 useEffect(()=>{
   let alive=true
   setFailed('');setLoading(true)
   async function load(){
     const current=version.analysis?.traceTasks?version:await loadVersionAnalysis(version.id)
     if(!alive)return
     if(!current?.analysis?.traceTasks||current.id!==version.id)throw Error('Detailed activity data is unavailable for this version.')
     const other=reference?(reference.analysis?.traceTasks?reference:await loadVersionAnalysis(reference.id,{retainWith:[version.id]})):undefined
     if(!alive)return
     if(reference&&(!other?.analysis?.traceTasks||other.id!==reference.id))throw Error('The comparison schedule is unavailable. Try another version or select this schedule only.')
     setDetails({current,other:other||undefined,key})
   }
   void load().catch(e=>{if(alive)setFailed(e.message||'Schedule details unavailable.')}).finally(()=>{if(alive)setLoading(false)})
   return ()=>{alive=false}
   // Store hydration changes metadata while this request is in flight.
   // eslint-disable-next-line react-hooks/exhaustive-deps
 },[key])
 const data=details?.key===key?details:undefined
 const result=useMemo(()=>{
    if(!data)return
    const a=data.current.analysis,b=data.other?.analysis
    try{
     const tasks=indexOfTasks(a)
     if(!tasks.size)return
     const base=data.other?.scheduleType==='baseline'||data.other?.scheduleType==='rebaseline'
     const rows=[...sequenceAdvice(a,b),...activityAdvice(a,b)]
     const metrics=advisoryMetrics(a,base?b:undefined)
     return {rows,tasks,metrics,base,a}
    }catch{return}
 },[data])
 const source=data?.current||version
 const reportName=project.projectId||project.name
 return <main className="cqa"><div className="cqa-wrap">
  <div className="cqa-row cqa-top"><div><h1>{report?'Schedule recommendations':'Schedule Check'}</h1>
   <p>{reportName}　·　{name(source)}{source.versionLabel&&source.fileName?'　·　'+source.fileName:''}</p></div>
   <div className="cqa-row"><Link href={report?'/dashboard/approval':'/dashboard/changes'}>{report?'Schedule Check':'Changes & Trends'}</Link>
   <Link href="/dashboard/reports">Reports <ArrowRight size={14}/></Link></div></div>
  <div className="cqa-row cqa-source"><label>Compare with <select value={reference?.id||''} onChange={e=>setRef(e.target.value)}>
   <option value="">This schedule only</option>{versions.map(v=><option key={v.id} value={v.id}>{name(v)} · {v.scheduleType||v.fileName}</option>)}</select></label>
   <span>{result?count(result.tasks.size)+' activities　·　':''}Read-only recommendations</span></div>
  {failed?<div role="alert">{failed} <button onClick={()=>setRetry(n=>n+1)}>Retry</button></div>:loading||!data?<p>Reading schedule activities…</p>:!result?<p role="alert">No usable activity details were found. Check the source file or try another version.</p>:
  <AdviceView key={key} {...result} report={report} title={reportName+' · '+name(data.current)} reference={data.other?comparisonName(data.other):''}
    project={reportName} version={data.current.versionLabel||data.current.fileName||data.current.id} dataDate={scheduleDataDate(data.current)}/>}
 </div></main>
}
export function AdviceView({rows,metrics,tasks,report,title,reference,a,base,project,version,dataDate}:{project?:string;version?:string;dataDate?:string;rows:Advice[];metrics:Metric[];tasks:Map<string,any>;report:boolean;title:string;reference:string;a:any;base:boolean}){
 const [view,setView]=useState<'advice'|'dcma'|'report'>(report?'report':'advice')
 const [group,setGroup]=useState<Group>('all'), [query,setQuery]=useState(''),[scope,setScope]=useState('')
 const [active,setActive]=useState(''),[limit,setLimit]=useState(50)
 const reset=()=>{setGroup('all');setQuery('');setScope('');setActive('');setLimit(50)}
 const sections=useMemo(()=>Array.from(new Set(rows.map(r=>r.section).filter(Boolean))).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})),[rows])
 const scoped=useMemo(()=>rows.filter(r=>(!scope||r.section===scope)&&(!query.trim()||[r.code,r.name,r.title,r.evidence,r.section,r.suggestion].join(' ').toLowerCase().includes(query.trim().toLowerCase()))),[rows,query,scope])
 const shown=useMemo(()=>scoped.filter(r=>group==='all'||r.group===group),[scoped,group])
 const chosen=shown.find(r=>r.key===active)||shown[0]
 const [full,setFull]=useState(false)
 const visible=shown.slice(0,limit)
 const list=view!=='dcma'
 const summary=[labels[group],scope,query].filter(Boolean).join(' · ')
 const partial=!Array.isArray(a?.traceRelationships)||a.traceRelationships.length===0
 const printDoc=useMemo(()=>recommendationDocument({
   project:project||title,version,dataDate,reference,filter:[group==='all'?'':labels[group],scope,query.trim()&&'Search “'+query.trim()+'”'].filter(Boolean).join(' · '),
   rows:shown,tasks,metrics,partial,baseline:base,mode:!list?'dcma':full?'all':'summary'
 }),[project,title,version,dataDate,reference,group,scope,query,shown,tasks,metrics,partial,base,list,full])
 return <>
 <div className="cqa-row cqa-tools"><div className="cqa-row">{(['advice','dcma','report'] as const).map((id,i)=><button key={id} aria-pressed={view===id} onClick={()=>{setView(id);setLimit(50)}}>{['Recommendations','DCMA 14','Finding details'][i]}</button>)}</div>
 <div className="cqa-row">
 {list&&<label>Print scope
  <select aria-label="Print scope" value={full?'all':'summary'} onChange={event=>setFull(event.target.value==='all')}>
   <option value="summary">Summary by category</option>
   <option value="all">All matching findings ({count(shown.length)})</option>
  </select></label>}
 <button type="button" className="cqa-print-button" onClick={()=>openReport(printDoc)}><Printer size={15}/>Print / Save PDF</button></div></div>
 <NativeReport document={printDoc}/>
 {list&&<>
 <div className="cqa-cards">{(Object.keys(labels) as Group[]).map(k=>{const Icon=icons[k];return <button key={k} aria-pressed={group===k} onClick={()=>{setGroup(k);setActive('');setLimit(50)}}><span><Icon size={16}/>{labels[k]}</span><b>{count(k==='all'?scoped.length:scoped.filter(r=>r.group===k).length)}</b></button>})}</div>
 <div className="cqa-row cqa-filter"><label><Search size={16}/><input value={query} type="search" aria-label="Search recommendations" placeholder="Find an activity, ID or recommendation" onChange={e=>{setQuery(e.target.value);setLimit(50);setActive('')}}/></label>
 <select aria-label="Filter by section" value={scope} onChange={e=>{setScope(e.target.value);setLimit(50);setActive('')}}><option value="">All sections</option>{sections.map(s=><option value={s} key={s}>{s}</option>)}</select>
 <button onClick={reset}>Reset</button></div></>}
 {partial&&<p role="status">The schedule has no usable links. Check the export before relying on logic or sequence results.</p>}
 {view==='advice'?<div className="cqa-split"><div className="cqa-box">
   <h2>{count(shown.length)} recommendations</h2>
   <div className="cqa-list">{shown.slice(0,limit).map(item=><button className="cqa-entry" key={item.key} aria-pressed={item===chosen} onClick={()=>setActive(item.key)}>
     <b>{item.name}</b><small>{item.code}　·　{item.title}</small></button>)}
    {shown.length>limit&&<button className="cqa-more" onClick={()=>setLimit(n=>n+50)}>Show more</button>}</div>
  </div>
  <div className="cqa-box cqa-detail" aria-live="polite">{chosen?<Detail row={chosen} tasks={tasks}/>:<p>{rows.length?'No matches. Try clearing the filters.':'No recommendations were generated from the available evidence.'}</p>}</div>
 </div>:<><div id="cqa-print" className="cqa-box cqa-paper">
 <h2>CPMreview　/　{list?'Schedule recommendations':'DCMA 14 · Schedule indicators'}</h2>
 <p>{title}{reference?'　·　Compared with '+reference:''}</p>
 <p>The team can review each suggestion against site conditions. No schedule data has been changed.</p>
 {partial&&<p>Links unavailable. Check the export before relying on sequence and logic results.</p>}
 {list?<><p>{summary}　·　{count(shown.length)} recommendations</p>{visible.map(row=><Detail row={row} key={row.key} tasks={tasks}/>)}</>:
 <><p>The 14 indicators describe the available data. Each row identifies its calculation limits.{base?'':' Choose a baseline or rebaseline as the comparison for baseline measures.'}</p>
 {metrics.map((m,i)=><section key={m.label}><div className="cqa-row"><h3>{i+1}. {m.label}</h3><strong>{m.value}</strong></div><p>{m.basis}</p><p>{m.suggestion}</p>
 {m.ids.length>0&&<details><summary>Example activities · {m.ids.length.toLocaleString('en-US')}</summary><ul>{m.ids.map((id,j)=>{const task=tasks.get(id);return <li key={id+'-'+j}>{task?.task_code||id}　{task?.task_name}</li>})}</ul></details>}</section>)}</>}
 </div>{list&&limit<shown.length&&<button className="cqa-more" onClick={()=>setLimit(n=>n+50)}>Show more · {count(visible.length)} of {count(shown.length)} shown</button>}</>}
 <p className="cqa-note">The project team chooses which suggestions to apply. A connection alone cannot establish the controlling path or the number of days affected.</p>
 </>
}
function Detail({row,tasks}:{row:Advice;tasks:Map<string,any>}){
 const t=tasks.get(row.id)
 const start=txt(t?.act_start_date||t?.early_start_date).slice(0,10)
 const end=txt(t?.act_end_date||t?.early_end_date).slice(0,10)
 return <section>
  <div className="cqa-kicker">{labels[row.group]}　/　{row.title}</div>
  <h3>{row.code}　·　{row.name}</h3>
  <small>{[row.section,start&&(t?.act_start_date?'Actual start ':'Start ')+start,end&&(t?.act_end_date?'Actual finish ':'Finish ')+end].filter(Boolean).join('　·　')}</small>
  <p>{row.evidence}</p>
  {!!row.links?.length&&<div className="cqa-links">{row.links.map((l,i)=><div key={i}><small>{l.label}</small><b>{l.code}　·　{l.name}</b></div>)}</div>}
  <p><b>Why it matters　</b>{row.why}</p>
  <div className="cqa-rec"><b>CPMreview recommends</b><p>{row.suggestion}</p></div>
  <small>{row.basis}</small>
 </section>
}
