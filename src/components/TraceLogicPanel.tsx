'use client'
import {useMemo,useState} from 'react'
import {exploreActivity,upstreamPaths,downstreamPaths,displayScheduleDate,floatDays,displayActivityDates} from '@/lib/activityNetwork'
import ActivityBars from './ActivityBars'
import {downloadOverviewXlsx,type ExcelSheet} from '@/lib/overviewXlsx'
const input='border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white'
const headers=['Activity ID','Name','Type','Status','Start','Finish','Float (days)','Hours per day','Date basis','Calendar ID','Constraint','Secondary constraint','P6 float path','Path order']
const row=(t:any,calendars:Record<string,any>,hours?:number)=>[t.task_code||t.task_id,t.task_name||'',t.task_type||'',t.status_code||'',displayScheduleDate(displayActivityDates(t).start),displayScheduleDate(displayActivityDates(t).finish),floatDays(t,calendars,hours),hours??calendars[t.clndr_id]?.day_hr_cnt??'',displayActivityDates(t).basis,t.clndr_id||'',t.cstr_type||'',t.cstr_type2||'',t.float_path||'',t.float_path_order||'']
export default function TraceLogicPanel({analysis,milestoneMode=false,printing=false}:{analysis:any;milestoneMode?:boolean;printing?:boolean}) {
 const [root,setRoot]=useState(''),[query,setQuery]=useState(''),[type,setType]=useState(milestoneMode?'finish':'all'),[constraint,setConstraint]=useState(''),[page,setPage]=useState(0)
 const [direction,setDirection]=useState('pred'),[depth,setDepth]=useState(1),[mode,setMode]=useState(milestoneMode?'paths':'trace'),[error,setError]=useState('')
 const [pathCount,setPathCount]=useState(5),[dayBasis,setDayBasis]=useState('calendar'),[customHours,setCustomHours]=useState(8)
 const [pathSelection,setPathSelection]=useState(''),[exportAll,setExportAll]=useState(false)
 const calendars=analysis?.calendars||{},hoursPerDay=dayBasis==='custom'?customHours:undefined
 const tasks:Record<string,any>=analysis?.traceTasks||{},links:any[]=analysis?.traceRelationships||[]
 const all=useMemo(()=>Object.values(tasks),[tasks])
 const constraints=useMemo(()=>Array.from(new Set(all.flatMap(t=>[t.cstr_type,t.cstr_type2]).filter(Boolean))).sort(),[all])
 const matches=useMemo(()=>all.filter(t=>{
  const start=['TT_Mile','TT_StartMile'].includes(t.task_type),finish=t.task_type==='TT_FinMile',cs=[t.cstr_type,t.cstr_type2].filter(Boolean)
  return (type==='all'||type==='start'&&start||type==='finish'&&finish||type==='milestones'&&(start||finish))&&(!constraint||constraint==='any'&&cs.length||constraint==='none'&&!cs.length||cs.includes(constraint))&&`${t.task_code} ${t.task_name}`.toLowerCase().includes(query.trim().toLowerCase())
 }),[all,query,type,constraint])
 const network=useMemo(()=>exploreActivity(root,tasks,links,direction,milestoneMode?0:depth),[root,tasks,links,direction,depth,milestoneMode])
 const paths=useMemo(()=>mode==='paths'&&direction!=='succ'?upstreamPaths(root,tasks,links,pathCount):null,[mode,root,tasks,links,direction,pathCount])
 const forwardPaths=useMemo(()=>mode==='paths'&&direction!=='pred'?downstreamPaths(root,tasks,links,pathCount):null,[mode,root,tasks,links,direction,pathCount])
 const sourcePaths=Array.from(new Set(network.tasks.map(t=>t.float_path).filter(p=>p&&Number(p)>0))).sort((a,b)=>Number(a)-Number(b))
 const visibleSourcePaths=sourcePaths.slice(0,pathCount)
 const choices=mode==='paths'?[...(paths?.paths||[]).map((p,i)=>({...p,label:`Incoming path ${i+1}`})),...(forwardPaths?.paths||[]).map((p,i)=>({...p,label:`Outgoing path ${i+1}`}))]:visibleSourcePaths.map(p=>({label:`P6 source path ${p}`,boundary:'Source scheduling run; not a new target-specific calculation',ids:network.tasks.filter(t=>t.float_path===p).sort((a,b)=>Number(a.float_path_order)-Number(b.float_path_order)).map(t=>t.task_id as string)}))
 const selectionKey=root+'|'+direction+'|'+mode+'|'
 const chosenIndex=pathSelection.startsWith(selectionKey)?Math.min(Number(pathSelection.slice(selectionKey.length))||0,Math.max(0,choices.length-1)):0
 const chosen=choices[chosenIndex],exportChoices=exportAll?choices:chosen?[chosen]:[]
 const scopeIds=new Set<string>(mode==='trace'?network.tasks.map(t=>t.task_id):[root,...exportChoices.flatMap(p=>p.ids)])
 const scopedTasks=network.tasks.filter(t=>scopeIds.has(t.task_id))
 const scopedLinks=network.relationships.filter(r=>scopeIds.has(r.task_id)&&scopeIds.has(r.pred_task_id))
 const name=(id:string)=>tasks[id]?.task_code||`Unresolved: ${id}`
 function exportTrace(){try{
  const notes=[`Export scope: selected ${name(root)}; ${scopedTasks.length} activities. ${mode==='trace'?'Selected direction and depth':exportAll?'All requested paths':'Selected individual path'}. Path request: ${pathCount} per direction. Float basis: ${hoursPerDay?hoursPerDay+' hours/day (display override)':'XER activity calendar day_hr_cnt; unavailable values remain blank'}.`,`Selected activity: ${name(root)}. Direction: ${direction}. Depth: ${depth||'all'}. Data date: ${displayScheduleDate(analysis?.dataDate)}.`,'Source dates and recorded relationships only; no CPM recalculation or critical ranking. Picker filters do not prune the trace.',`${network.unresolved} relationships have unresolved endpoints. Cycle in displayed network: ${network.cycle?'Yes':'No'}.`]
  const sheets:ExcelSheet[]=[{name:'Activities',headers,rows:scopedTasks.map(t=>row(t,calendars,hoursPerDay)),notes},{name:'Relationships',headers:['Predecessor','Successor','Type','Lag (hours)'],rows:scopedLinks.map(r=>[name(r.pred_task_id),name(r.task_id),r.pred_type||'',r.lag_hr_cnt??'']),notes}]
  if(mode!=='trace')sheets.push({name:'Selected paths',headers:['Path','Position','Activity ID','Name','Boundary'],rows:exportChoices.flatMap(p=>p.ids.map((id,j)=>[p.label,j+1,name(id),tasks[id]?.task_name||'',p.boundary])),notes:[...notes,`Traversal order, not critical rank. Additional paths omitted: ${paths?.truncated||forwardPaths?.truncated?'Yes':'No'}.`]})
  downloadOverviewXlsx(sheets,`CPMReview_${name(root)}_${mode}.xlsx`)
 }catch(e){setError(e instanceof Error?e.message:'Export failed')}}
 if(!analysis?.traceTasks||!Array.isArray(analysis?.traceRelationships))return <div className="p-6 bg-amber-50 rounded-xl">This saved analysis lacks network data. Re-analyze the source XER to enable tracing.</div>
 function printScope() {
  const selected = tasks[root]
  const lists = !selected ? [{label:'Matching activities',items:matches}] :
   mode==='trace' ? [{label:'Traced activities',items:scopedTasks}] :
   exportChoices.map(p=>({label:p.label+' · '+p.boundary,items:p.ids.map(id=>tasks[id]||{task_code:name(id),task_name:'External or unresolved endpoint'})}))
  return <section className="text-xs space-y-2">
   <style>{`#__print_root .trace-table th, #__print_root .trace-table td {border-bottom:1px solid #cbd5e1;text-align:left;padding:4px;font-size:9pt}
     #__print_root .trace-table th {background:#edf2f7}`}</style>
   {selected ? <>
    <h3 className="font-semibold">{name(root)} · {selected.task_name}</h3>
    <p>{direction==='pred'?'Backward':direction==='succ'?'Forward':'Both directions'} · {mode==='trace' ? (depth ? depth+' level'+(depth===1?'':'s') : 'Full chain') : exportAll ? 'All requested paths' : 'Selected path'}</p>
    <p>Recorded relationships only. Connected paths do not establish critical ranking.</p>
    {network.cycle && <p>The displayed network contains a cycle.</p>}
    {!!network.unresolved && <p>{network.unresolved} relationships have unresolved endpoints.</p>}
    {(paths?.truncated||forwardPaths?.truncated||(mode==='source'&&sourcePaths.length>visibleSourcePaths.length)) && <p>The path request or traversal limit excludes additional paths.</p>}
   </> : <p>{[query && 'Search “'+query+'”', 'Type · '+type, 'Constraint · '+(constraint||'all')].filter(Boolean).join(' · ')}</p>}
   <p>Float in working days using {hoursPerDay ? hoursPerDay+' hours per day' : 'each activity calendar'}. A dash indicates unavailable data.</p>
   {!lists.length && <p>No path data for this selection.</p>}
   {lists.map(({label,items},index)=><div key={index}>
    <h4 className="font-semibold">{label} · {items.length}</h4>
    <table className="trace-table"><thead><tr>
     {['Activity ID','Activity name','Start','Finish','Float'].map((h,i)=><th key={h} style={{width:['17%','41%','16%','16%','10%'][i]}}>{h}</th>)}
    </tr></thead><tbody>{items.map((t,i)=>{
     const cells=row(t,calendars,hoursPerDay)
     return <tr key={i}>{[0,1,4,5,6].map(j=><td key={j}>{cells[j]??'—'}</td>)}</tr>
    })}</tbody></table>
   </div>)}
   {selected && <div><h4 className="font-semibold">Recorded relationships in scope · {scopedLinks.length}</h4>
    {!!scopedLinks.length && <table className="trace-table"><thead><tr><th>Predecessor</th><th>Successor</th><th>Type</th><th>Lag (hours)</th></tr></thead>
     <tbody>{scopedLinks.map((r,i)=><tr key={i}><td>{name(r.pred_task_id)}</td><td>{name(r.task_id)}</td><td>{r.pred_type||'—'}</td><td>{r.lag_hr_cnt??'—'}</td></tr>)}</tbody>
    </table>}
   </div>}
  </section>
 }
 return <div className="space-y-5">
  {printing && printScope()}
  <div className="no-print bg-slate-900 text-white rounded-xl p-5"><h3 className="text-xl font-bold">{milestoneMode?'Phase / Finish Milestone Paths':'Logic Trace'}</h3><p className="mt-2 text-sm text-slate-300">{milestoneMode?'Select a finish milestone to inspect its incoming paths and downstream dependencies.':'Select any XER activity to inspect recorded predecessor and successor relationships.'}</p></div>
  <div className="no-print grid lg:grid-cols-[320px_minmax(0,1fr)] gap-5">
   <section className="border rounded-xl bg-slate-50 p-4 space-y-3">
    <label className="block text-sm font-semibold">Find activity<input className={`${input} w-full mt-2`} value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}} placeholder="Activity ID or name"/></label>
    {!milestoneMode&&<label className="block text-sm">Activity type<select className={`${input} w-full`} value={type} onChange={e=>{setType(e.target.value);setPage(0)}}><option value="all">All activities</option><option value="milestones">All milestones</option><option value="start">Start milestones</option><option value="finish">Finish milestones</option></select></label>}
    <label className="block text-sm">Constraint<select className={`${input} w-full`} value={constraint} onChange={e=>{setConstraint(e.target.value);setPage(0)}}><option value="">All</option><option value="any">Any constraint</option><option value="none">No constraint</option>{constraints.map(c=><option key={c}>{c}</option>)}</select></label>
    <p className="text-xs text-slate-500">{matches.length} matches. Filters narrow selection, not the traced network.</p>
    <div className="max-h-[460px] overflow-auto space-y-1">{matches.slice(page*50,page*50+50).map(t=><button key={t.task_id} aria-pressed={root===t.task_id} onClick={()=>{if(!milestoneMode||t.task_type==='TT_FinMile')setRoot(t.task_id)}} className={`w-full text-left rounded-lg p-3 border ${root===t.task_id?'bg-blue-100 border-blue-500':'bg-white border-slate-200 hover:border-blue-300'}`}><span className="block font-semibold text-sm">{t.task_code}</span><span className="block text-sm text-slate-600">{t.task_name}</span></button>)}{!matches.length&&<p>No matching activities.</p>}</div>
    <div className="flex justify-between text-sm"><button disabled={!page} onClick={()=>setPage(page-1)}>Previous</button><span>{page+1} / {Math.max(1,Math.ceil(matches.length/50))}</span><button disabled={(page+1)*50>=matches.length} onClick={()=>setPage(page+1)}>Next</button></div>
   </section>
   <section className="min-w-0 space-y-4">
    {!tasks[root]?<div className="border border-dashed rounded-xl p-10 text-slate-500">Select an activity or milestone to inspect its network.</div>:<>
     <div className="border-l-4 border-teal-500 bg-teal-50 p-4 rounded-r-xl"><h4 className="font-bold">{name(root)} · {tasks[root].task_name}</h4><p className="text-sm mt-1">Total float: {floatDays(tasks[root],calendars,hoursPerDay)??'Not available'} days · Calendar: {tasks[root].clndr_id||'Not reported'}</p></div>
     <div className="flex flex-wrap gap-2">{milestoneMode&&<select aria-label="Analysis view" className={input} value={mode} onChange={e=>setMode(e.target.value)}><option value="paths">Multiple connected paths</option><option value="source">P6 exported float paths</option></select>}<select aria-label="Trace direction" className={input} value={direction} onChange={e=>setDirection(e.target.value)}><option value="both">Both directions</option><option value="pred">Backward — predecessors</option><option value="succ">Forward — successors</option></select>{!milestoneMode&&<select aria-label="Trace depth" className={input} value={depth} onChange={e=>setDepth(Number(e.target.value))}><option value={0}>Full chain</option><option value={1}>Direct relationships</option><option value={2}>Two levels</option><option value={3}>Three levels</option></select>}<button className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm" onClick={exportTrace}>Export selected scope (.xlsx)</button></div>
     <div className="flex flex-wrap items-end gap-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
      {milestoneMode&&<label className="text-xs font-semibold text-slate-600">Paths per direction (1–100)<input aria-label="Number of paths" type="number" min={1} max={100} className={input+' block w-28 mt-1'} value={pathCount} onChange={e=>setPathCount(Math.max(1,Math.min(100,Math.floor(Number(e.target.value))||1)))}/></label>}
      <label className="text-xs font-semibold text-slate-600">Float day conversion<select aria-label="Float day conversion" className={input+' block mt-1'} value={dayBasis} onChange={e=>setDayBasis(e.target.value)}><option value="calendar">XER activity calendar</option><option value="custom">Custom display basis</option></select></label>
      {dayBasis==='custom'&&<label className="text-xs font-semibold text-slate-600">Hours per working day<input aria-label="Hours per working day" type="number" min={0.1} max={24} step={0.5} className={input+' block w-28 mt-1'} value={customHours} onChange={e=>setCustomHours(Math.max(0.1,Math.min(24,Number(e.target.value)||8)))}/></label>}
      <span className="text-xs text-slate-500">Display only. Original XER data is unchanged. Missing calendar conversion = —.</span>
     </div>
     {milestoneMode&&<p className="border border-amber-200 bg-amber-50 p-3 text-sm"><strong>Milestone-specific critical ranking is not yet available.</strong> These are connected paths, not verified driving paths. P6 source path assignments do not establish a new critical path for each selected milestone.</p>}
     <p className="text-sm text-slate-500">Recorded logic, not a recalculated CPM forward/backward pass. Float is shown in working-day equivalents; lag evidence retains source hours. Connected does not mean driving or critical.</p>
     {error&&<p role="alert" className="text-red-700">{error}</p>}
     {network.cycle&&<p className="p-3 bg-amber-50 text-sm">Cycle detected in the displayed network. A complete precedence order cannot be established.</p>}
     {!!network.unresolved&&<p className="p-3 bg-amber-50 text-sm">{network.unresolved} relationships reach external or unresolved endpoints. Trace coverage is incomplete there.</p>}
     {mode!=='trace'&&<div className="space-y-3">
      <div className="flex flex-wrap items-center gap-4"><label className="font-semibold text-sm">Show path <select aria-label="Selected path" className={input} value={chosenIndex} onChange={e=>setPathSelection(selectionKey+e.target.value)}>{choices.map((p,i)=><option key={i} value={i}>{p.label} · {p.ids.length} entries</option>)}</select></label><label className="text-sm"><input type="checkbox" checked={exportAll} onChange={e=>setExportAll(e.target.checked)}/> Export all requested paths</label></div>
      <p className="text-sm text-slate-500">One path at a time. Path numbers are traversal order, not critical ranking.</p>
      {(paths?.truncated||forwardPaths?.truncated)&&<p className="text-amber-700 text-sm">Additional paths omitted by the requested count or traversal safety limit.</p>}
      {chosen?<><h4 className="font-semibold">{chosen.label} · {chosen.boundary}</h4><ActivityBars key={selectionKey+chosenIndex} calendars={calendars} hoursPerDay={hoursPerDay} tasks={chosen.ids.map(id=>tasks[id]||{task_id:id,task_code:name(id),task_name:'External / unresolved endpoint'})} selected={root} onSelect={()=>{}}/></>:<p>No path data available for this selection. No paths are invented.</p>}
     </div>}

     <h4 className="font-semibold">{scopedTasks.length} activities · {scopedLinks.length} relationships in export scope</h4>
     {mode==='trace'&&<ActivityBars calendars={calendars} hoursPerDay={hoursPerDay} tasks={scopedTasks} selected={root} onSelect={id=>setRoot(id)}/>}
     {!network.relationships.length&&<p className="p-4 bg-slate-50">No relationships found for this activity.</p>}
     <details className="border rounded-lg p-3"><summary>Relationship evidence — including converging branches</summary><div className="overflow-auto max-h-96"><table className="text-sm w-full"><thead><tr>{['Predecessor','Successor','Type','Lag (hours)'].map(h=><th key={h} className="text-left p-2">{h}</th>)}</tr></thead><tbody>{scopedLinks.map((r,i)=><tr key={i} className="border-t"><td className="p-2">{name(r.pred_task_id)}</td><td className="p-2">{name(r.task_id)}</td><td className="p-2">{r.pred_type}</td><td className="p-2">{r.lag_hr_cnt??'Not reported'}</td></tr>)}</tbody></table></div></details>
    </>}
   </section>
  </div>
 </div>
}
