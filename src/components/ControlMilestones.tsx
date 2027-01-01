'use client'
import {useMemo,useState} from 'react'
import Link from 'next/link'
import {buildReviewIndex,filterTargets,backwardReview,reviewTaskDate} from '@/lib/phaseMilestoneReview'
import {displayScheduleDate} from '@/lib/activityNetwork'
export default function ControlMilestones({analysis}:{analysis:any}){
 const index=useMemo(()=>buildReviewIndex(analysis),[analysis])
 const [phase,setPhase]=useState(''),[query,setQuery]=useState(''),[id,setId]=useState(''),[extra,setExtra]=useState(false)
 const targets=useMemo(()=>filterTargets(index,phase?[phase]:[],[],'all',extra,query),[index,phase,extra,query])
 const target=targets.find(t=>t.id===id)||targets[0]
 const graph=useMemo(()=>target?backwardReview(index,target):null,[index,target])
 const phases=Array.from(new Set(index.targets.filter(t=>t.kind==='milestone'||extra).map(t=>t.phase)))
 const box="rounded-md border bg-white px-3 py-2 text-sm max-w-full"
 return <section className="rounded-xl bg-white border p-5">
  <div className="flex flex-wrap gap-3 items-center justify-between">
   <h2 className="font-bold text-lg">Milestone paths</h2>
   <Link className="text-blue-700 text-sm print:hidden" href="/dashboard/reports/logic-trace">Logic Trace report →</Link></div>
  <div className="flex flex-wrap items-center gap-3 mt-4 print:hidden">
   {phases.length>1&&<select className={box} aria-label="Phase" value={phase} onChange={e=>setPhase(e.target.value)}><option value="">All phases</option>{phases.map(p=><option key={p}>{p}</option>)}</select>}
   <input className={box} type="search" placeholder="Name or activity ID" aria-label="Search milestones" value={query} onChange={e=>setQuery(e.target.value)}/>
   <label className="text-sm"><input type="checkbox" checked={extra} onChange={e=>{setExtra(e.target.checked);setPhase('')}}/> Include activities</label>
   {targets.length>0&&<select className={box} aria-label="Select target" value={target.id} onChange={e=>setId(e.target.value)}>{targets.map(t=><option key={t.id} value={t.id}>{t.code} · {t.name}</option>)}</select>}</div>
  {!graph?<p className="my-5 text-sm">No matching target. Try another name or include activities.</p>:<>
   <h3 className="font-semibold text-blue-900 mt-5">{target.code} · {target.name}</h3>
   <p className="text-sm text-slate-600 my-2">{graph.direct.length} direct links · {graph.reported.length} activities flagged on the project longest path in this trace. A link alone cannot confirm the driver.</p>
   <div className="overflow-auto"><table className="w-full text-left text-sm"><thead><tr>{['Activity','Name','Start','Finish','Date basis','Role'].map(label=><th className="p-2 bg-slate-100" key={label}>{label}</th>)}</tr></thead>
   <tbody>{graph.tasks.map(t=>{const d=reviewTaskDate(t);return <tr key={t.task_id} className="border-b">{[t.task_code,t.task_name,displayScheduleDate(d.start),displayScheduleDate(d.finish),d.basis,t.task_id===target.taskId?'Target':graph.direct.some(r=>r.pred_task_id===t.task_id)?'Direct predecessor':'Upstream'].map((v,i)=><td className="p-2" key={i}>{v||'—'}</td>)}</tr>})}</tbody></table></div>
   </>}
 </section>
}
