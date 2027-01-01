'use client'

import Link from 'next/link'
import {useEffect, useMemo, useState} from 'react'
import {useProjectWorkspace} from '@/components/useProjectWorkspace'
import {useControlWorkflow} from '@/components/useControlWorkflow'
import {usePermissions} from '@/lib/usePermissions'
import {cloudId} from '@/lib/controlWorkflow'
import {loadVersionAnalysis, type Project, type ScheduleVersion} from '@/lib/projectStore'
import {activeSchedules, defaultBase, varianceRows} from '@/lib/milestoneVariance'
import type {XERAnalysis} from '@/lib/xerParser'
import MilestoneVariance from '@/components/MilestoneVariance'
import './variance.css'
import './chart.css'

const stableId=(v:ScheduleVersion)=>{try{return cloudId(v.id)} catch{return v.id}}
function details(version?:ScheduleVersion):XERAnalysis|undefined {
  const a=version?.analysis
  return a&&(a.traceTasks&&Object.keys(a.traceTasks).length||a.allTasksForPaths?.length||
    a.finishedActivities?.length||a.notStartedActivities?.length||a.inProgressActivities?.length)?a:undefined
}

// Store updates publish while the two versions load. Only request a new pair when the IDs change.
function View({project,version,assigned,canEdit}:{project:Project; version:ScheduleVersion; assigned?:string; canEdit:boolean}) {
  const versions=useMemo(()=>activeSchedules(project),[project.versions])
  const approved=versions.find(v=>stableId(v)===assigned)
  const [choice,setChoice]=useState<string>()
  const base=choice===undefined?defaultBase(versions,version,approved?.id):versions.find(v=>v.id===choice&&v.id!==version.id)
  const [retry,again]=useState(0)
  const [batch,setBatch]=useState<{key:string; values:Map<string,XERAnalysis|undefined>}>()
  const key=JSON.stringify([version.id,base?.id,retry])
  useEffect(()=>{
    let active=true
    const pair=base?[version,base]:[version]
    const need=pair.filter(v=>!details(v))
    if(!need.length)return
    void Promise.all(need.map(async v=>{
      try {
        const full=await loadVersionAnalysis(v.id,{retainWith:pair.filter(u=>v!==u).map(u=>u.id)})
        return [v.id,details(full??undefined)] as const
      } catch{return [v.id,undefined] as const}
    })).then(values=>{if(active)setBatch({key,values:new Map(values)})})
    return ()=>{active=false}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[key])
  const read=(v?:ScheduleVersion)=>details(v)||(v&&batch?.key===key?batch.values.get(v.id):undefined)
  const current=read(version), reference=read(base)
  const plan=project.controlBasis?.trackerPlan
  const rows=useMemo(()=>current?varianceRows(current,reference,{trackerPlan:plan}):[],[current,reference,plan])
  const baseRows=useMemo(()=>reference?varianceRows(reference,undefined,{trackerPlan:plan}):[],[reference,plan])
  if(!current||base&&!reference)return <main className="mv-root"><div className="wrap">
    {batch?.key!==key?<p className="none" role="status">Loading schedule details…</p>:
      <div className="empty" role="alert"><strong>Couldn't load {(!current?version:base)?.fileName||'schedule details'}.</strong>
        <button className="btn primary" onClick={()=>again(i=>i+1)}>Retry</button>
        {current&&<button className="textbtn" onClick={()=>setChoice('')}>Continue without a baseline</button>}
        <Link href="/dashboard/schedules">Versions &amp; uploads</Link></div>}
  </div></main>
  return <MilestoneVariance project={project} version={version} versionKey={stableId(version)}
    rows={rows} baseRows={baseRows} base={base} choices={versions.filter(v=>v.id!==version.id)}
    approved={approved?.id} selectBase={setChoice} canEdit={canEdit}/>
}

export default function MilestonePage() {
  const {ready,project,version}=useProjectWorkspace()
  const workflow=useControlWorkflow(project?.id),{can}=usePermissions()
  if(!ready||project&&workflow.loading)return <p className="p-6" role="status">Opening milestone variance…</p>
  if(!project||!version||version.scheduleType==='fragnet'||version.archivedAt||version.deletedAt)
    return <main className="mv-root"><div className="empty"><h1>Milestone variance</h1>
      <p>{project?'Select a baseline or update to review milestones.':'Select a project first.'}</p>
      <Link className="btn primary" href={project?'/dashboard/schedules':'/dashboard/workspace'}>{project?'Versions & uploads':'Portfolio'}</Link>
    </div></main>
  return <View key={JSON.stringify([project.id,version.id])} project={project} version={version}
    assigned={workflow.control?.baseline_version_id} canEdit={can.uploadSchedule}/>
}
