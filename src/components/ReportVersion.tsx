'use client'
import {useEffect,type ReactNode} from 'react'
import {useProjectWorkspace} from './useProjectWorkspace'
import {loadVersionAnalysis} from '@/lib/projectStore'
import {usePathname} from 'next/navigation'
import Link from 'next/link'
// A report opened directly must not mistake summary-only data for a complete file.
export default function ReportVersion({children}:{children:ReactNode}){
 const {ready,project,version}=useProjectWorkspace()
 const path=usePathname()
 const detail=path!=='/dashboard/reports'&&path!=='/dashboard/reports/trend'
 const available=!!project&&!!version&&!project.deletedAt&&!project.archivedAt&&!['Archived','Deleted'].includes(project.status)&&!version.deletedAt&&!version.archivedAt&&project.versions?.some((v:any)=>v.id===version.id)
 const needsDetails=['summary','unavailable'].includes(version?.analysisState)
 useEffect(()=>{if(available&&detail&&needsDetails)void loadVersionAnalysis(version.id)},[available,version?.id,needsDetails,detail])
 if(!ready)return <p className="p-6">Opening project…</p>
 if(!available)return <Link className="p-6 text-blue-700" href="/dashboard/workspace">Open a project to view its reports.</Link>
 if(detail&&(needsDetails||version.analysisState==='loading'))return <p className="p-6">Loading schedule details…</p>
 if(detail&&(version.analysisState==='error'||!version.analysis||Object.keys(version.analysis).length===0))return <p className="p-6">Schedule unavailable. <button className="text-blue-700" onClick={()=>void loadVersionAnalysis(version.id)}>Try again</button></p>
 return <div className="contents" key={project.id+':'+version.id}>{children}</div>
}
