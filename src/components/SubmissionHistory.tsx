'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import type { Project, ScheduleVersion } from '@/lib/projectStore'
import { displayDate, eventDay, isMilestone, normalizeCode, trackerTasks } from '@/lib/projectTracker'
import { compareScheduleVersions, scheduleDataDate } from '@/lib/versionBrowser'
import type { TrackerProps } from './ProjectTracker'

type Props = {
  project:Project
  version:ScheduleVersion
  load:TrackerProps['load']
  keep:string[]
  onClose:()=>void
}
type Events = Map<string,{day:string;start:boolean}|null>
type Dates = {id:string;label:string;day:string;total:number|null;omitted:number}

// An ambiguous code must stay in the index so its counterpart is never counted as added or removed.
function index(v:ScheduleVersion) {
  const tasks=trackerTasks(v.analysis), events:Events=new Map()
  if (!tasks.length) return null
  let unique=0
  for (const t of tasks) {
    const id=normalizeCode(t.task_code)
    if (!id) continue
    if (events.has(id)) {
      if (events.get(id)) unique--
      events.set(id,null)
    } else {
      unique++
      events.set(id,{day:eventDay(t),start:isMilestone(t)&&t.task_type!=='TT_FinMile'})
    }
  }
  return {events,total:tasks.length,omitted:tasks.length-unique}
}
function movement(previous:Events,current:Events) {
  const counts={later:0,earlier:0,same:0,added:0,removed:0,unpaired:0}
  current.forEach((after,id)=>{
    const before=previous.get(id)
    if (!after || before===null) return
    if (!before) counts.added++
    else if (!before.day || !after.day || before.start!==after.start) counts.unpaired++
    else if (after.day===before.day) counts.same++
    else if (after.day>before.day) counts.later++
    else counts.earlier++
  })
  previous.forEach((entry,id)=>{if(entry&&!current.has(id))counts.removed++})
  return counts
}
type Row = Dates & {changes?:ReturnType<typeof movement>;sameDate:boolean}
const fmt = (n?:number|null)=>n==null?'—':n.toLocaleString('en-US')

export default function SubmissionHistory({project,version,load,keep,onClose}:Props) {
  const dialog=useRef<HTMLDialogElement>(null)
  const [retry,setRetry]=useState(0)
  const versions=project.versions.filter(v=>!v.archivedAt&&!v.deletedAt&&v.scheduleType!=='fragnet')
  const key=JSON.stringify([project.id,version.id,versions.map(v=>v.id).sort(),retry])
  const [history,setHistory]=useState<{key:string;rows:Row[]}>()
  const rows=history?.key===key?history.rows:undefined
  useEffect(()=>{
    const node=dialog.current!
    if(!node.open) node.showModal()
    return ()=>node.close()
  },[])

  useEffect(()=>{
    let stale=false
    async function read() {
      const records:{v:ScheduleVersion;data:ReturnType<typeof index>}[]=[]
      for (const source of versions.slice().sort(compareScheduleVersions).reverse()) {
        if (stale) return
        let v=source, data=null
        try {
          data=index(v)
          if (!data) {
            const detail=await load(v.id,{retainWith:keep})
            if (stale) return
            if (detail?.id===source.id) {v=detail;data=index(v)}
          }
        } catch {data=null}
        // Retain the compact index only. Store hydration can reveal a previously unknown data date.
        records.push({v:{...v,analysis:undefined,rawXER:undefined,dataDate:scheduleDataDate(v),
          versionDates:undefined},data})
      }
      const dated=records.filter(r=>r.v.dataDate).sort((a,b)=>compareScheduleVersions(b.v,a.v))
      const ordered=[...dated,...records.filter(r=>!r.v.dataDate)]
      const result=ordered.map(({v,data},i)=>{
        const prior=ordered[i-1]
        return {id:v.id,label:v.versionLabel||v.fileName||v.id,day:v.dataDate||'',
          total:data?.total??null,omitted:data?.omitted||0,sameDate:!!v.dataDate&&v.dataDate===prior?.v.dataDate,
          changes:v.dataDate&&data&&prior?.data ? movement(prior.data.events,data.events) : undefined}
      })
      if (!stale) setHistory({key,rows:result})
    }
    void read()
    return ()=>{stale=true}
    // Store reads publish new project objects. Only a different submission set or retry needs a new pass.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[key])

  return <dialog ref={dialog} aria-label="Submission history" className="pd-history"
    onCancel={e=>{e.preventDefault();onClose()}}>
    <style>{`
      .pd-history{margin:auto;width:min(94vw,1050px);max-height:86vh;overflow:auto;border:0;border-radius:14px;background:white;color:#172f4a;padding:22px;box-shadow:0 20px 70px #05193444;font-size:14px}
      .pd-history::backdrop{background:#081e398c}
      .pd-history h2{font-size:21px;font-weight:700}
      .pd-history p{color:#536a82;margin:10px 0 14px}
      .pd-history a,.pd-history button{font-weight:600;color:#155bc8}
      .pd-history table{width:100%;min-width:770px;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}
      .pd-history th,.pd-history td{padding:11px 9px;text-align:right;white-space:nowrap;border-bottom:1px solid #dde7f1}
      .pd-history th:first-child{text-align:left;white-space:normal;overflow-wrap:anywhere;max-width:230px}
      .pd-history thead{background:#eef4fb;color:#445c77}
      .pd-history [aria-current=true]{background:#f2f7ff}
      .pd-history small{display:block;font-weight:500;color:#95500b}
    `}</style>
    <div className="flex items-center justify-between gap-4">
      <h2>Changes by submission</h2>
      <button type="button" onClick={onClose} aria-label="Close history" className="border rounded-lg px-3 py-1">Close ×</button>
    </div>
    <p>Each submission compares with the row above it. Dates use the recorded or forecast finish, or the start for a start milestone.</p>
    {!rows ? <p role="status">Reading {versions.length} submissions…</p> : <>
      <div className="overflow-x-auto">
        <table aria-label="Schedule changes by data date">
          <thead><tr>{['Submission','Data date','Activities','Later','Earlier','Unchanged','Added','Removed'].map(t=><th scope="col" key={t}>{t}</th>)}</tr></thead>
          <tbody>{rows.map(r=><tr key={r.id} aria-current={r.id===version.id}>
            <th scope="row">{r.label}{r.id===version.id&&<span className="text-blue-700"> · Selected</span>}
              {r.total===null&&<small>Details unavailable</small>}
              {!!r.omitted&&<small>{fmt(r.omitted)} missing or duplicate IDs</small>}
              {!!r.changes?.unpaired&&<small>{fmt(r.changes.unpaired)} dates could not be compared</small>}
            </th>
            <td>{displayDate(r.day)}{r.sameDate&&<small>Same data date</small>}{!r.day&&<small>Undated</small>}</td>
            <td>{fmt(r.total)}</td><td className="text-red-700">{fmt(r.changes?.later)}</td>
            <td className="text-teal-700">{fmt(r.changes?.earlier)}</td><td>{fmt(r.changes?.same)}</td>
            <td>{fmt(r.changes?.added)}</td><td>{fmt(r.changes?.removed)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p>Only unique activity IDs are compared. A dash indicates no comparison. Submissions with the same data date are ordered by sequence, then upload time.
        {rows.some(r=>r.total===null)&&<button type="button" className="ml-2" onClick={()=>setRetry(n=>n+1)}>Retry unavailable details</button>}
      </p>
    </>}
    <div className="flex flex-wrap gap-5">
      <Link href="/dashboard/changes" onClick={onClose}>Compare &amp; revisions →</Link>
      <Link href="/dashboard/approval" onClick={onClose}>QC &amp; decisions →</Link>
    </div>
  </dialog>
}
