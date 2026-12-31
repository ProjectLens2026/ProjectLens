'use client'

import {useEffect,useRef,useState,useMemo} from 'react'
import {displayDate as date,startDay,finishDay} from '@/lib/projectTracker'
import type {TrackerRow} from '@/lib/projectTracker'
import {byFloat,fmt,changeLabel,type DashboardList as Selection,type CompareKey} from '@/lib/projectDashboard'

type Props={selection:Selection;reference:CompareKey;hasReference:boolean;onClose:()=>void;onPick:(id:string)=>void}
export default function DashboardList({selection,reference,hasReference,onClose,onPick}:Props){
  const modal=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const dialog=modal.current;dialog?.showModal();return ()=>dialog?.close()},[])
  const [search,setSearch]=useState(''),[phase,setPhase]=useState(''),[order,setOrder]=useState('float'),[p,page]=useState(0)
  const {rows,removed}=selection
  const groups=useMemo(()=>Array.from(new Set((removed||rows).map(r=>r.phase))).sort(),[rows,removed])
  const words=search.trim().toLowerCase().split(/\s+/)
  const accepts=(values:string[])=>{
    const text=values.join(' ').toLowerCase()
    return words.every(w=>text.includes(w))
  }
  const visible=useMemo(()=>{
    const sort=(a:TrackerRow,b:TrackerRow)=>{
      if(order==='id')return a.code.localeCompare(b.code)
      if(order==='start'||order==='finish')return (a[order]||'9999').localeCompare(b[order]||'9999')||byFloat(a,b)
      if(order==='delta')return (a[reference].deltaEvent??Infinity)-(b[reference].deltaEvent??Infinity)||byFloat(a,b)
      return byFloat(a,b)
    }
    return rows.filter(r=>(!phase||phase===r.phase)&&accepts([r.code,r.t.task_name,r.wbs,r.phase,r.status,r.action?.owner||''])).sort(sort)
    // All searchable fields derive from rows and the search string.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[rows,search,phase,order,reference])
  const gone=removed?.filter(({task:t,phase:g})=>(!phase||phase===g)&&accepts([t.task_code,t.task_name,g,t.wbs_path?.join(' ')||'']))
  const total=gone?.length??visible.length,limit=50,max=Math.max(0,Math.ceil(total/limit)-1),index=Math.min(p,max),offset=index*limit
  const table=useRef<HTMLDivElement>(null)
  useEffect(()=>{if(table.current)table.current.scrollTop=0},[index,order,search,phase])
  return <dialog ref={modal} className="pd-list" aria-labelledby="pd-selection" onCancel={e=>{e.preventDefault();onClose()}}>
    <div className="pd-list-head"><div><small>Project Tracker</small><h2 id="pd-selection">{selection.title}</h2><p>{selection.subtitle}</p></div>
      <button type="button" className="pd-ctrl" onClick={onClose}>Close ×</button></div>
    <div className="pd-filter" data-navigation-controls>
      <input type="search" placeholder="Find an activity, ID or WBS" aria-label="Search activities" value={search} onChange={e=>{setSearch(e.target.value);page(0)}}/>
      <select aria-label="Filter list by group" value={phase} onChange={e=>{setPhase(e.target.value);page(0)}}>
        <option value="">All groups</option>{groups.map(g=><option key={g}>{g}</option>)}
      </select>
      {!removed&&<select aria-label="Sort activities" value={order} onChange={e=>{setOrder(e.target.value);page(0)}}>
        <option value="float">Lowest float first</option><option value="start">Earliest start</option><option value="finish">Earliest finish</option>
        {hasReference&&<option value="delta">Most days later</option>}<option value="id">Activity ID</option></select>}
      <strong role="status">{fmt(total)} {total===1?'item':'items'}</strong>
      {max>0&&<><button aria-label="Previous page" disabled={!index} onClick={()=>page(index-1)}>‹</button>{index+1} / {max+1}
        <button aria-label="Next page" disabled={index===max} onClick={()=>page(index+1)}>›</button></>}
    </div>
    <div className="pd-table" ref={table}>
      {gone?<table><thead><tr><th>Reference ID</th><th>Activity</th><th>Group</th><th>Start</th><th>Finish</th></tr></thead>
        <tbody>{gone.slice(offset,offset+limit).map(({task:t,phase:g})=><tr key={t.task_id}><td>{t.task_code}</td><td>{t.task_name}</td><td>{g}</td><td>{date(startDay(t))}</td><td>{date(finishDay(t))}</td></tr>)}</tbody></table>:
      <table><thead><tr><th>Activity / WBS</th><th>Group</th><th>Start</th><th>Finish</th>
        {hasReference&&<><th>{reference==='bl'?'Baseline':'Previous'}</th><th>Change</th></>}<th>Float</th><th>Status</th></tr></thead>
        <tbody>{visible.slice(offset,offset+limit).map(r=><tr key={r.t.task_id}>
          <td><button type="button" onClick={()=>onPick(r.t.task_id)}><b>{r.code}</b> · {r.t.task_name}</button><small>{r.wbs}</small></td>
          <td>{r.phase}</td><td>{date(r.start)}</td><td>{date(r.finish)}</td>
          {hasReference&&<><td>{date(reference==='bl'?r.base:r.prior)}</td>
          <td className={(r[reference].deltaEvent??0)<0?'pd-danger':''}>{r[reference].match==='Matched'?changeLabel(r[reference].deltaEvent):r[reference].match}</td></>}
          <td className={(r.tf??0)<0?'pd-danger':''}>{r.tf===null?'—':r.tf+' d'}</td><td>{r.status}</td>
        </tr>)}</tbody>
      </table>}
      {!total&&<div className="pd-quiet">No activities match this selection.</div>}
    </div>
    <footer>{gone?'These IDs are absent from the selected submission. An activity may have been renumbered.':'Select an activity to trace both directions. Float is in working days. Changes are calendar days by finish or start milestone.'}</footer>
  </dialog>
}
