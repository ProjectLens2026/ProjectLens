'use client'
import Link from 'next/link'
import {useProjectWorkspace} from '@/components/useProjectWorkspace'
import SchedulerReportWriter from '@/components/SchedulerReportWriter'
import {useEffect} from 'react'
import {loadVersionAnalysis} from '@/lib/projectStore'
export default function WriterPage(){
 const {project,version,ready}=useProjectWorkspace()
 useEffect(()=>{if(version?.analysisState==='summary')void loadVersionAnalysis(version.id)},[version?.id,version?.analysisState])
 return <main className="flex-1 min-h-0 overflow-auto bg-slate-50 p-5"><div className="max-w-[1520px] mx-auto">
 <div className="flex gap-4 text-sm text-blue-700 font-semibold mb-4 print:hidden"><Link href="/dashboard/reports">← Reports</Link><Link href="/dashboard/approval">Schedule Check</Link><Link href="/dashboard/changes">Changes &amp; Trends</Link></div>
 {!ready?<p>Loading schedules…</p>:!project||!version?<Link href="/dashboard/schedules">Choose a schedule version</Link>:version.analysisState==='error'?<button onClick={()=>void loadVersionAnalysis(version.id)}>Schedule unavailable · Retry</button>:['summary','loading'].includes(version.analysisState)?<p>Loading the selected schedule…</p>:<SchedulerReportWriter key={project.id+':'+version.id} project={project} version={version}/>}
 </div></main>
}
