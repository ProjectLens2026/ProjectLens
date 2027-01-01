'use client'

import Link from 'next/link'
import { useProjectWorkspace } from '@/components/useProjectWorkspace'
import { useControlWorkflow } from '@/components/useControlWorkflow'
import { usePermissions } from '@/lib/usePermissions'
import { cloudId } from '@/lib/controlWorkflow'
import { loadVersionAnalysis, saveTrackerEdits } from '@/lib/projectStore'
import type { ScheduleVersion } from '@/lib/projectStore'
import ProjectTracker from '@/components/ProjectTracker'
import './project-tracker.css'

export default function TrackerPage() {
  const {ready,project,version}=useProjectWorkspace()
  const {can,user}=usePermissions()
  const workflow=useControlWorkflow(project?.id)
  const baseline=project?.versions.find((v:ScheduleVersion)=>{
    try {return cloudId(v.id)===workflow.control?.baseline_version_id} catch {return false}
  })
  if(!ready) return <p className="p-6" role="status">Opening project…</p>
  if(!project || !version || version.scheduleType==='fragnet' || version.archivedAt || version.deletedAt) {
    return <main className="pt-root"><div className="pt-blank">
      <h1>Project Tracker</h1>
      <p>{!project?'Choose a project from your portfolio.':version?.scheduleType==='fragnet'?
        'Choose a baseline or update to track work. Fragnets are available under Project Controls.':
        'Start with a baseline or an update. Confirm how work is grouped, then review milestones, deliveries and field activities.'}</p>
      <Link href={project?'/dashboard/schedules':'/dashboard/workspace'}>{project?'Versions & uploads':'Open portfolio'} →</Link>
    </div></main>
  }
  return <ProjectTracker key={project.id+':'+version.id} project={project} version={version}
    actor={user?{id:user.id,displayName:user.displayName}:undefined} canEdit={can.uploadSchedule} assignedBaselineId={baseline?.id} load={loadVersionAnalysis}
    save={saveTrackerEdits}/>
}
