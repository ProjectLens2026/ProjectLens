'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { Project, ProjectControlBasis, ScheduleVersion } from '@/lib/projectStore'
import { compareScheduleVersions, scheduleDataDate } from '@/lib/versionBrowser'
import { detectPhases, validatePhases, type PhasePlan } from '@/lib/trackerPhase'
import { trackerNetwork } from '@/lib/trackerLogic'
import { displayDate, buildTracker, referenceData, trackerTasks } from '@/lib/projectTracker'
import type { XERAnalysis } from '@/lib/xerParser'
import TrackerPhaseSetup from './TrackerPhaseSetup'
import { wbsTree } from '@/lib/trackerWbs'
import TrackerBoard from './TrackerBoard'
import TeamActions from './TeamActions'

export type TrackerEdits=Pick<ProjectControlBasis,'trackerPlan'|'trackerCategories'|'trackerActions'|'trackerHeadings'|'meetingBriefs'>
export type CommitTracker=(edits:TrackerEdits)=>Promise<boolean>
export type TrackerProps={
  project:Project; version:ScheduleVersion; assignedBaselineId?:string; canEdit:boolean
  load:(id:string,options:{retainWith:string[]})=>Promise<ScheduleVersion|null>
  save:(projectId:string,edits:TrackerEdits,expected?:ProjectControlBasis)=>Promise<boolean>
  actor?:import('@/lib/teamActions').ActionActor
  dashboard?:React.ComponentType<DashboardSource>
}
export type DashboardSource=Omit<TrackerProps,'dashboard'|'save'> & {
  analysis:XERAnalysis; tracker:ReturnType<typeof buildTracker>; plan:PhasePlan; tree:ReturnType<typeof wbsTree>
  choices:ReturnType<typeof references>; base?:ScheduleVersion; prior?:ScheduleVersion
  setBase:(id:string)=>void; setPrior:(id:string)=>void; saving:boolean; commit:CommitTracker
  hasBaseline:boolean; hasPrevious:boolean
}

const isBase=(v:ScheduleVersion)=>v.scheduleType==='baseline'||v.scheduleType==='rebaseline'
export function references(project:Project,current:ScheduleVersion,assigned?:string) {
  const ordered=project.versions.filter(v=>!v.archivedAt&&!v.deletedAt&&v.scheduleType!=='fragnet').sort(compareScheduleVersions)
  const earlier=ordered.slice(ordered.findIndex(v=>v.id===current.id)+1).filter(v=>v.id!==current.id)
  const bases=ordered.filter(v=>v.id!==current.id && (isBase(v)||v.id===assigned||!v.scheduleType))
  const updates=earlier.filter(v=>!isBase(v))
  const baseline=bases.find(v=>v.id===assigned) || earlier.find(isBase)
  return {bases,updates,baseline,previous:updates[0]}
}
function title(v?:ScheduleVersion) {
  return v?(v.versionLabel||v.fileName)+' · '+displayDate(scheduleDataDate(v)):'None'
}
function detailed(a?:XERAnalysis) {
  return !!(a?.traceTasks&&Object.keys(a.traceTasks).length || a?.allTasksForPaths?.length ||
    a?.inProgressActivities?.length || a?.finishedActivities?.length || a?.notStartedActivities?.length)
}
export default function ProjectTracker({project,version,actor,canEdit,assignedBaselineId,load,save,dashboard:Dashboard}:TrackerProps) {
  const opts=references(project,version,assignedBaselineId)
  const [baseId,setBase]=useState<string>(), [priorId,setPrior]=useState<string>()
  const base=baseId===undefined?opts.baseline:opts.bases.find(v=>v.id===baseId)
  const prior=priorId===undefined?opts.previous:opts.updates.find(v=>v.id===priorId)
  const versions=[version,base,prior].filter((v):v is ScheduleVersion=>!!v)
  const key=JSON.stringify(versions.map(v=>v.id))
  const [retry,setRetry]=useState(0)
  const [loaded,setLoaded]=useState<Record<string,XERAnalysis|null>>({})
  const [loading,setLoading]=useState('')
  const [edit,setEdit]=useState(false), [saving,setSaving]=useState(false), [error,setError]=useState('')
  const [expanded,setExpanded]=useState(false)
  const [actionsView,setActionsView]=useState(0)
  const busy=useRef(false)
  // Loading publishes store revisions. A change in the selected IDs is the only
  // reason to start a new batch. Keep the three detailed records together.
  useEffect(()=>{
    let valid=true
    const ids=versions.map(v=>v.id)
    const missing=versions.filter(v=>!detailed(v.analysis))
    if(!missing.length){setLoading('');return}
    setLoading(key)
    void Promise.all(missing.map(async v=>{
      try {
        const full=await load(v.id,{retainWith:ids.filter(id=>id!==v.id)})
        return [v.id,detailed(full?.analysis)?full?.analysis:null] as const
      } catch { return [v.id,null] as const }
    })).then(entries=>{if(valid){setLoaded(Object.fromEntries(entries));setLoading('')}})
    return ()=>{valid=false}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[key,retry])
  const analysisFor=(v?:ScheduleVersion):XERAnalysis|undefined=>v?(detailed(v.analysis)?v.analysis:loaded[v.id]||undefined):undefined
  const current=analysisFor(version), baseline=analysisFor(base), previous=analysisFor(prior)
  const tasks=useMemo(()=>trackerTasks(current),[current])
  const tree=useMemo(()=>current?wbsTree(current,tasks):null,[current,tasks])
  const network=useMemo(()=>current?trackerNetwork(current):new Map(),[current])
  const bl=useMemo(()=>referenceData(baseline),[baseline]), ls=useMemo(()=>referenceData(previous),[previous])
  const basis=project.controlBasis, saved=basis?.trackerPlan
  const plan=useMemo(()=>{
    if(saved&&!validatePhases(saved)) return saved
    const detected=detectPhases(tasks)
    const configured=basis?.projectPhases?.slice().sort((a,b)=>a.sequence-b.sequence).map(p=>p.name.trim())
    if(configured?.length && !saved && detected.label==='Project'){
      const candidate={label:detected.label==='Project'?'Phase':detected.label,names:configured}
      if(!validatePhases(candidate))return candidate
    }
    return validatePhases(detected)?{label:'Project',names:['Whole project']}:detected
  },[tasks,saved,basis?.projectPhases])
  const tracker=useMemo(()=>current ? buildTracker({analysis:current,tasks,network,plan,baseline:bl,previous:ls,
    actions:basis?.trackerActions,categories:basis?.trackerCategories,contract:project.contractDates?.contractMilestones}):null,
    [current,tasks,network,plan,bl,ls,basis?.trackerActions,basis?.trackerCategories,project.contractDates?.contractMilestones])
  const commit:CommitTracker=async (edits)=>{
    if(!canEdit||busy.current) return false
    busy.current=true; setSaving(true); setError('')
    try {
      if(!await save(project.id,edits,basis))throw Error()
      return true
    } catch {
      setError('Changes could not be confirmed. Check your connection and reload the latest project before retrying.')
      return false
    } finally {busy.current=false;setSaving(false)}
  }
  async function configure(next:PhasePlan){
    if(!validatePhases(next)&&await commit({trackerPlan:next}))setEdit(false)
  }
  const missing=versions.filter(v=>!analysisFor(v))
  const failed=missing.filter(v=>loaded[v.id]===null && loading!==key)
  const pending=missing.length>failed.length
  if(Dashboard)return <main className="pt-root pd-root">
    {failed.length>0&&<div className="pt-warning" role="alert">Could not read {failed.map(v=>title(v)).join(', ')}. <button onClick={()=>setRetry(n=>n+1)}>Retry</button></div>}
    {error&&<div className="pt-warning" role="alert">{error}</div>}
    {pending&&<p role="status" className="pt-notice">Loading schedule details…</p>}
    {!pending&&!tasks.length&&!!Object.keys(basis?.trackerActions||{}).length&&
      <TeamActions project={project} rows={[]} userId={actor?.id} onOpen={()=>{}}/>}
    {tracker&&tree&&current&&tasks.length>0?<Dashboard actor={actor} project={project} version={version}
      tracker={tracker} tree={tree} analysis={current} choices={opts} base={base} prior={prior}
      assignedBaselineId={assignedBaselineId} setBase={setBase} setPrior={setPrior}
      plan={plan} saving={saving} canEdit={canEdit} commit={commit} load={load}
      hasBaseline={!!bl} hasPrevious={!!ls}/>:!pending&&<p className="pt-blank">No activity details available. Check Versions &amp; uploads.</p>}
  </main>
  return <main className="pt-root">
    <div className="pt-container" data-expanded={expanded&&!edit}>
      <div className="pt-top">
        <div><h1>Project Tracker</h1>
          <p>{project.projectId||project.name} · {version.versionLabel||version.fileName} · {tracker?.dd?'As of '+displayDate(tracker.dd):'Data date unavailable'}</p>
        </div>
        <div className="pt-head-actions" data-navigation-controls>
        {tracker&&tasks.length>0&&!edit&&<button className="pt-button" aria-expanded={!!actionsView}
          onClick={()=>{setExpanded(false);setActionsView(n=>n?0:1)}}>Team actions · {Object.keys(basis?.trackerActions||{}).length}</button>}
        {tracker&&tasks.length>0&&!edit&&<button className="pt-button" aria-pressed={expanded}
          onClick={()=>setExpanded(value=>!value)}>{expanded?'Show summary':'Expand table'}</button>}
        {tracker&&tasks.length>0&&!edit&&<button className="pt-button pt-solid" onClick={()=>{
          const search=document.querySelector<HTMLInputElement>('.pt-register input[aria-label="Search activities"]')
          search?.focus({preventScroll:true});search?.scrollIntoView({block:'center'})
        }}>Find &amp; trace ↓</button>}
        {canEdit&&!!tasks.length&&!edit&&<button className="pt-button" disabled={saving} onClick={()=>{setError('');setEdit(true)}}>
          {saved?'Edit groups':'Confirm groups'}</button>}</div>
      </div>
      {failed.length>0&&<div className="pt-warning" role="alert">Activity details unavailable for {failed.map(v=>title(v)).join(', ')}. <button onClick={()=>setRetry(n=>n+1)}>Retry</button></div>}
      {error&&<div className="pt-warning" role="alert">{error}</div>}
      {pending&&<p role="status" className="pt-notice">Reading activity records and relationships…</p>}
      {edit?<fieldset disabled={saving}><TrackerPhaseSetup tasks={tasks} initial={plan} onConfirm={configure} onCancel={()=>{setError('');setEdit(false)}}/></fieldset>:
      tracker&&tasks.length>0?<>
        <div className="pt-refs" data-navigation-controls>
          <label>Baseline<select value={base?.id||''} onChange={e=>setBase(e.target.value)}>
            <option value="">No baseline</option>{opts.bases.map(v=><option key={v.id} value={v.id}>{title(v)}{v.id===assignedBaselineId?' · Approved':''}</option>)}</select></label>
          <label>Previous update<select value={prior?.id||''} onChange={e=>setPrior(e.target.value)}>
            <option value="">No previous update</option>{opts.updates.map(v=><option key={v.id} value={v.id}>{title(v)}</option>)}</select></label>
          <div><strong>Current selection</strong><span>{title(version)}</span></div>
        </div>
        {prior&&tracker.dd&&scheduleDataDate(prior)===tracker.dd&&<p className="pt-warning">Same data date as the previous submission. Check whether this is a revision.</p>}
        {base && scheduleDataDate(base)>tracker.dd && <p className="pt-warning">The selected baseline has a later data date. Review your comparison.</p>}
        {(!saved||validatePhases(saved))&&<div className="pt-suggested">Suggested grouping · {plan.label} · {plan.names.length} {plan.names.length===1?'group':'groups'}{canEdit?' · Review or customize anytime.':''}</div>}
        {!current?.traceRelationships?.length&&<p className="pt-warning">No direct relationships available in this version. Check the source export.</p>}
        <TrackerBoard key={version.id} actor={actor} actionsView={actionsView}
          viewActions={()=>{setExpanded(false);setActionsView(n=>n+1)}} tree={tree!} tracker={tracker} plan={plan} canEdit={canEdit} saving={saving} commit={commit}
          project={project} version={version} hasBaseline={!!bl} hasPrevious={!!ls} busy={!!missing.length}
          notes={[project.name,'Selected schedule · '+title(version),'Baseline · '+title(base),'Previous · '+title(prior)]}/>
      </>:!pending&&<div className="pt-blank">No activities could be read. Open Versions &amp; uploads and check the detailed schedule file.</div>}
    </div>
  </main>
}
