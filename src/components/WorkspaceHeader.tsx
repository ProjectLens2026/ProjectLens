'use client'
import PortfolioNav from './PortfolioNav'
import {useEffect,useRef,useState} from 'react'
import {ChevronDown, ChevronRight} from 'lucide-react'
import {workspaceAccountLabel} from '@/lib/workspaceBranding'
import ProjectControlBanner from './ProjectControlBanner'
import {useScheduleFolders} from './ScheduleFoldersProvider'
import {scheduleUploadUrl} from '@/lib/uploadDestination'
import Link from 'next/link'
import {usePathname,useRouter} from 'next/navigation'
import {useProjectWorkspace} from './useProjectWorkspace'
import {PROJECT_DASHBOARD,PROJECT_TABS,isVersionsPage,workspaceTab,workspaceIdentity} from '@/lib/projectWorkspace'
import {compareScheduleVersions,scheduleDataDate,browserDate} from '@/lib/versionBrowser'
import {useVersionNavigation} from './VersionNavigation'
import {usePermissions} from '@/lib/usePermissions'
import {createClient} from '@/lib/supabase/client'
export default function WorkspaceHeader({user}:{user:{name:string;company:string;initials:string}}){
 const folders=useScheduleFolders()
 const path=usePathname(),router=useRouter(),state=useProjectWorkspace(),navigation=useVersionNavigation(),permissions=usePermissions(),[error,setError]=useState('')
 const portfolio=['/dashboard/workspace','/dashboard/enterprise','/dashboard/portfolio','/dashboard/portfolio/signups','/dashboard/projects','/dashboard/settings'].includes(path),identity=permissions.user
 const {project}=state,tab=workspaceTab(path),info=project?workspaceIdentity(project):null
 const dashboard=path===PROJECT_DASHBOARD, library=isVersionsPage(path)
 const tabBar=useRef<HTMLElement>(null)
 useEffect(()=>{
   const nav=tabBar.current
   const current=nav?.querySelector<HTMLElement>('a[aria-current="page"]')
   if(!nav||!current)return
   const viewport=nav.getBoundingClientRect(),item=current.getBoundingClientRect()
   if(item.left<viewport.left||item.right>viewport.right)nav.scrollLeft+=item.left-viewport.left-12
 },[tab])
 const versions=(project?.versions||[]).filter((v:any)=>!v.deletedAt&&!v.archivedAt&&(!dashboard||v.scheduleType!=='fragnet')).sort(compareScheduleVersions)
 const version=dashboard?versions.find((v:any)=>v.id===state.version?.id)||versions[0]:state.version
 const optionLabels=versions.map((v:any)=>{
   const day=scheduleDataDate(v)
   return (day?browserDate(day):'Date unavailable')+' · '+(v.versionLabel||v.fileName||v.scheduleType||'Schedule')
 })
 const counts=new Map<string,number>()
 for(const label of optionLabels)counts.set(label,(counts.get(label)||0)+1)
 async function signOut(){setError('');try{const result=await createClient().auth.signOut();if(result.error)throw result.error;router.replace('/login')}catch{setError('Sign out failed. Please retry.')}}

 const organization=identity?.orgName||identity?.company||user.company
 const accountLinks=[
   ['Profile','/dashboard/profile'],['Settings & members','/dashboard/settings'],['Help & support','/dashboard/help'],
   ['Archived projects','/dashboard/projects?view=archived'],['Deleted items','/dashboard/projects?view=deleted']
 ]
 if(project&&!portfolio) {
   const url='/dashboard/projects?projectId='+encodeURIComponent(project.id)
   accountLinks.push(['Archived versions',url+'&view=archived'],['Deleted versions',url+'&view=deleted'])
 }
 if(permissions.isPlatformOwner&&!portfolio)accountLinks.push(['Companies','/dashboard/portfolio'])
 const upload=permissions.can.uploadSchedule&&project&&
   <Link className="project-upload" href={scheduleUploadUrl(project.id,folders.scope)}>Upload XER</Link>
 const projectName=info?.name||'Select a project'
 return <header className="workspace-header shrink-0 bg-white border-b border-slate-200 print:hidden" data-navigation-controls>
   <div className="project-topbar" data-library={library}>
     <Link href="/dashboard/workspace" aria-label="CPMreview Portfolio" className="project-logo" title={organization}>
       <svg width="29" height="22" viewBox="0 0 44 32" aria-hidden="true">
         <rect width="32" height="5" rx="1" fill="#2563eb"/><rect y="9" width="44" height="5" rx="1" fill="#dc2626"/>
         <rect y="18" width="26" height="5" rx="1" fill="#16a34a"/><rect y="27" width="36" height="5" rx="1" fill="#9ca3af"/>
       </svg>
       <span>CPM<span className="text-blue-400">review</span></span>
     </Link>
     {portfolio?<span className="project-company">{organization}</span>:<div className="project-breadcrumb">
       <Link href="/dashboard/workspace">Portfolio</Link>
       {tab&&<><span aria-hidden="true">/</span>
         <Link className="project-name" href={project?'/dashboard/schedules':'/dashboard/workspace'}
           title={project?`Versions & uploads · ${project.name||projectName}`:projectName}
           aria-label={project?`${projectName} – Versions & uploads`:projectName}>{projectName}</Link>
       </>}
       {library&&<><ChevronRight size={15} strokeWidth={1.85} aria-hidden="true"/><strong className="project-name" aria-current="page">{projectName}</strong></>}
       {!tab&&!library&&project&&<Link className="project-name" href="/dashboard/schedules">Versions &amp; uploads</Link>}
     </div>}
     {tab&&<div className="project-switch">
       <label><span>Selected version</span>
         <select aria-label="Showing schedule version" disabled={navigation.opening||!project||!versions.length} value={version?.id||''}
           onChange={e=>project&&e.target.value&&navigation.request(project.id,e.target.value,path)}>
           <option value="" disabled>Choose version</option>
           {versions.map((v:any,index:number)=><option key={v.id} value={v.id}>
             {optionLabels[index]}{(counts.get(optionLabels[index])||0)>1?' · #'+(versions.length-index):''}
           </option>)}
         </select>
       </label>
       <span>Data date: {version?browserDate(scheduleDataDate(version)):'Not reported'}</span>
       {upload}
     </div>}
     {library&&organization&&<span className="versions-company" title={organization}>{organization}</span>}
     <details key={path} className="project-account">
       <summary>{library?<><span>{workspaceAccountLabel(user,permissions.isPlatformOwner)}</span><ChevronDown size={14} strokeWidth={1.85} aria-hidden="true"/></>:workspaceAccountLabel(user,permissions.isPlatformOwner)}</summary>
       <div>
         {organization&&<strong>{organization}</strong>}
         {accountLinks.map(([label,href])=><Link className="block p-2" key={href} href={href}>{label}</Link>)}
         <button className="p-2 text-red-700" onClick={signOut}>Sign out</button>
         {error&&<p role="alert">{error}</p>}
       </div>
     </details>
   </div>
   {portfolio&&<PortfolioNav permissions={permissions}/>}
   {tab&&<>
     <nav ref={tabBar} aria-label="Project workspace">
       {PROJECT_TABS.map(t=><Link key={t.href} href={t.href} aria-current={tab===t.label?'page':undefined}>{t.label}</Link>)}
     </nav>
     {tab==='Project Controls'&&<nav aria-label="Project control tools" className="flex flex-wrap gap-4 px-5 py-2 border-t text-xs">
       {[['Project Pulse','/dashboard'],['Detailed analysis','/dashboard/lens'],['Period progress','/dashboard/controls/progress'],['Control tools','/dashboard/controls'],['Project setup','/dashboard/project-setup']].map(([label,href])=><Link href={href} key={href} className="text-blue-700">{label}</Link>)}
     </nav>}
   </>}
   {tab==='Project Controls'&&!dashboard&&path!=='/dashboard/tracker'&&path!=='/dashboard/milestone-variance'&&<ProjectControlBanner compact />}
 </header>
}
