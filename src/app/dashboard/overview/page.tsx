'use client'

import Link from 'next/link'
import {useProjectWorkspace} from '@/components/useProjectWorkspace'
import {useControlWorkflow} from '@/components/useControlWorkflow'
import {usePermissions} from '@/lib/usePermissions'
import {cloudId} from '@/lib/controlWorkflow'
import {loadVersionAnalysis,saveTrackerEdits,type ScheduleVersion} from '@/lib/projectStore'
import {workspaceVersion} from '@/lib/projectWorkspace'
import {scheduleUploadUrl} from '@/lib/uploadDestination'
import {useScheduleFolders} from '@/components/ScheduleFoldersProvider'
import ProjectTracker from '@/components/ProjectTracker'
import ProjectDashboard from '@/components/ProjectDashboard'
import TeamActions from '@/components/TeamActions'
import '../tracker/project-tracker.css'
import './dashboard.css'
import './alerts.css'
import './daily.css'
import './meeting.css'
import './meetingAgenda.css'
import './meetingEvidence.css'
import './meetingNotes.css'

export default function ProjectOverviewPage(){
  const {ready,project,version:selected}=useProjectWorkspace()
  const workflow=useControlWorkflow(project?.id)
  const {can,user}=usePermissions()
  const folders=useScheduleFolders()
  const version=workspaceVersion(project,selected?.id)
  const baseline=project?.versions.find((v:ScheduleVersion)=>{
    try {return cloudId(v.id)===workflow.control?.baseline_version_id} catch {return false}
  })
  if(!ready)return <p className="p-6" role="status">Opening project…</p>
  const notice=project&&selected?.scheduleType==='fragnet'?<aside role="status" className="bg-blue-50 text-blue-900 text-sm px-5 py-3 break-words">
    <strong>{selected.versionLabel||selected.fileName||'Selected file'}</strong> is a fragnet. Project totals exclude fragnets.{' '}
    {version&&<>Showing {version.versionLabel||version.fileName||'the latest project schedule'}. </>}
    <Link className="underline" href="/dashboard/schedules">View fragnet in Versions &amp; uploads</Link>
  </aside>:null
  if(!project||!version)return <main className="pt-root pd-root"><div className="pt-blank">
    {notice}
    <h1>Project dashboard</h1>
    {!!project&&!!Object.keys(project.controlBasis?.trackerActions||{}).length&&
       <TeamActions key={project.id} project={project} rows={[]} userId={user?.id} onOpen={()=>{}}/>}
    <p>{!project?'Choose a project in your portfolio.':can.uploadSchedule?'Upload a baseline or update to see activities, milestones and risks.':'This project has no active baseline or update yet.'}</p>
    {project&&can.uploadSchedule&&<Link className="pt-button pt-solid mt-4" href={scheduleUploadUrl(project.id,folders.scope)}>Upload XER</Link>}
    <p><Link href={project?'/dashboard/schedules':'/dashboard/workspace'}>{project?'Versions & uploads':'Portfolio'} →</Link></p>
  </div></main>
  return <>{notice}<ProjectTracker key={project.id+':'+version.id} project={project} version={version}
    actor={user?{id:user.id,displayName:user.displayName}:undefined} canEdit={can.uploadSchedule} assignedBaselineId={baseline?.id} load={loadVersionAnalysis}
    save={saveTrackerEdits} dashboard={ProjectDashboard}/></>
}
