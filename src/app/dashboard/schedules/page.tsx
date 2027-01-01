'use client'
import {useEffect,useRef,useState} from 'react'
import Link from 'next/link'
import {useScheduleFolders,FolderEdit} from '@/components/ScheduleFoldersProvider'
import ScheduleFolderTree from '@/components/ScheduleFolderTree'
import ScheduleFolderDialog from '@/components/ScheduleFolderDialog'
import ScheduleVersionActions from '@/components/ScheduleVersionActions'
import ScheduleControlReferences from '@/components/ScheduleControlReferences'
import {filterFolderVersions,folderPath,folderForVersion,FolderSort} from '@/lib/scheduleFolders'
import {useProjectWorkspace} from '@/components/useProjectWorkspace'
import {useControlWorkflow} from '@/components/useControlWorkflow'
import {cloudId,decisionLabel} from '@/lib/controlWorkflow'
import {useVersionNavigation} from '@/components/VersionNavigation'
import {browserDate,scheduleDataDate,scheduleOpenPath} from '@/lib/versionBrowser'
import {getSavedVersionXerSignedUrl} from '@/lib/supabase/db'
import {usePermissions} from '@/lib/usePermissions'
import {scheduleUploadUrl} from '@/lib/uploadDestination'
import {
 ArrowDownWideNarrow, ArrowUpRight, ChevronDown, FileSpreadsheet, Folder, FolderOpen,
 FolderPlus, Inbox, Info, Search, Settings2, Upload
} from 'lucide-react'
import './versions.css'

const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
function date(value?:string){
 const parts=value?.match(/^(\d{4})-(\d{2})-(\d{2})/)
 if(!parts || !months[Number(parts[2])-1])return '—'
 return parts[3]+' '+months[Number(parts[2])-1]+' '+parts[1]
}
const columns=['Submission / original file','Folder','Data date','Uploaded','Reviewed','Review decision','Approved','Control role','Actions']

export default function ProjectSchedules(){
 const {project,version,ready}=useProjectWorkspace(),navigation=useVersionNavigation(),workflow=useControlWorkflow(project?.id),folders=useScheduleFolders()
 const [busy,setBusy]=useState(''),[error,setError]=useState(''),[decision,setDecision]=useState('all'),[folderEdit,setFolderEdit]=useState<FolderEdit|null>(null),request=useRef<AbortController|null>(null)
 useEffect(()=>{setError('');setBusy('');setFolderEdit(null);return()=>{request.current?.abort();request.current=null}},[project?.id,version?.id])
 useEffect(()=>{setDecision('all')},[project?.id])
 const permissions=usePermissions(),folderMenu=useRef<HTMLDetailsElement>(null)
 function closeFolders(){
  if(!folderMenu.current)return
  folderMenu.current.open=false
  folderMenu.current.querySelector('summary')?.focus()
 }
 useEffect(()=>{
  if(typeof document==='undefined')return
  function closeOutside(event:Event){
   const menu=folderMenu.current
   if(menu?.open && !menu.contains(event.target as Node) && !menu.querySelector('dialog[open]'))menu.open=false
  }
  document.addEventListener('pointerdown',closeOutside)
  document.addEventListener('focusin',closeOutside)
  return ()=>{
   document.removeEventListener('pointerdown',closeOutside)
   document.removeEventListener('focusin',closeOutside)
  }
 },[])
 async function download(v:any){
  request.current?.abort();const controller=new AbortController();request.current=controller;setBusy(v.id);setError('')
  try{
   const signed=await getSavedVersionXerSignedUrl(v.id)
   if(controller.signal.aborted)return
   if(!signed.ok||!signed.signedUrl)throw Error('The original source file is unavailable for '+v.fileName+'. Re-upload that submission to restore source download.')
   const response=await fetch(signed.signedUrl,{signal:controller.signal});if(!response.ok)throw Error('The stored source could not be downloaded.')
   const blob=await response.blob();if(controller.signal.aborted)return
   const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=v.fileName||'schedule.xer';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
  }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Download failed.')}
  finally{if(request.current===controller){request.current=null;setBusy('')}}
 }
 if(!ready)return <main className="versions-root flex-1 p-5">Loading schedules…</main>
 if(!project)return <main className="versions-root flex-1 p-5"><Link href="/dashboard/workspace">Select a project from Portfolio.</Link></main>
 const mapped=(v:any)=>{try{return cloudId(v.id)}catch{return ''}}
 const reviewFor=(v:any)=>workflow.reviews.find((r:any)=>r.version_id===mapped(v))
 const folderScope=folders.error?'all':folders.scope
 const active=(project.versions||[]).filter((v:any)=>!v.deletedAt&&!v.archivedAt)
 const scoped=filterFolderVersions(active,folders.library,folderScope,'',folders.sort,cloudId)
 const query=folders.query.trim().toLowerCase()
 const versions=scoped.filter(v=>{
  if(!workflow.loading&&!workflow.error&&decision!=='all'&&(reviewFor(v)?.disposition||'NOT_RECORDED')!==decision)return false
  if(!query)return true
  const day=scheduleDataDate(v)
  return [v.fileName,v.versionLabel,v.scheduleType,day,day&&date(day),day&&browserDate(day)].join(' ').toLowerCase().includes(query)
 })
 const reviewDate=(d?:string)=>workflow.loading?'Loading…':workflow.error?'Unavailable':date(d)
 const path=folderScope==='all'?'All schedules':folderScope==='unfiled'?'Unfiled':folderPath(folders.library.folders,folderScope)
 return <main className="versions-root flex-1 min-h-0 overflow-y-auto" data-navigation-controls>
  <div className="versions-heading">
   <div><h1>Versions &amp; uploads</h1><span className="versions-count">{active.length}</span></div>
   <div className="versions-actions">
    <Link href={'/dashboard/projects?projectId='+encodeURIComponent(project.id)}><Settings2 size={16} strokeWidth={1.85} aria-hidden="true"/>Manage versions</Link>
    {permissions.can.uploadSchedule&&<Link className="versions-upload" href={scheduleUploadUrl(project.id,folders.scope)}>
     <Upload size={17} aria-hidden="true"/>Upload XER
    </Link>}
   </div>
  </div>
  <ScheduleControlReferences key={project.id} project={project} workflow={workflow}/>
  <div className="versions-toolbar">
   <details className="versions-folders" key={project.id} ref={folderMenu} onKeyDown={e=>{
    if(e.key==='Escape'&&e.currentTarget.open&&!e.currentTarget.querySelector('dialog[open],[role="menu"]')){
     e.preventDefault()
     closeFolders()
    }
   }}>
    <summary><FolderOpen size={18} strokeWidth={1.85} aria-hidden="true"/>
     <span title={path}>{folderScope==='all'?'All folders':path}</span>
     <ChevronDown size={15} strokeWidth={1.85} aria-hidden="true"/>
    </summary>
    <ScheduleFolderTree foldersOnly onChoose={closeFolders}/>
   </details>
   <label className="versions-search">
    <Search size={17} strokeWidth={1.85} aria-hidden="true"/>
    <input type="search" aria-label="Find a schedule submission" placeholder="Search by version, file name or data date" value={folders.query} onChange={e=>folders.setQuery(e.target.value)}/>
   </label>
   <label className="versions-filter" data-filter={decision}>
    <select aria-label="Filter schedule review decision" value={decision} disabled={workflow.loading||!!workflow.error} onChange={e=>setDecision(e.target.value)}>
     <option value="all">All decisions</option><option value="APPROVED">Approved</option>
     <option value="ACCEPTED_WITH_COMMENTS">Accepted with comments</option>
     <option value="RETURNED_FOR_REVISION">Returned for revision</option>
     <option value="NOT_RECORDED">Not recorded</option>
    </select>
    <ChevronDown size={15} strokeWidth={1.85} aria-hidden="true"/>
   </label>
   <label className="versions-sort">
    <ArrowDownWideNarrow size={16} strokeWidth={1.85} aria-hidden="true"/>
    <select aria-label="Sort schedule submissions" value={folders.sort} onChange={e=>folders.setSort(e.target.value as FolderSort)}>
     <option value="newest">Newest data date</option><option value="oldest">Oldest data date</option><option value="name">Submission name</option>
    </select>
    <ChevronDown size={15} strokeWidth={1.85} aria-hidden="true"/>
   </label>
   {folders.library.can_edit&&!folders.error&&<button type="button" disabled={folders.busy||folders.loading}
    onClick={()=>setFolderEdit({action:'create',parent:!['all','unfiled'].includes(folders.scope)?folders.scope:null})}>
    <FolderPlus size={17} strokeWidth={1.85} aria-hidden="true"/>New folder
   </button>}
  </div>
  <p className="versions-scope" aria-live="polite"><strong>{path}</strong><span>·</span>{versions.length} {versions.length===1?'submission':'submissions'}</p>
  {folders.error&&<p role="alert" className="versions-error">{folders.error}</p>}
  {workflow.error&&<p role="alert" className="versions-error">{workflow.error}</p>}
  {error&&<p role="alert" className="versions-error">{error}</p>}
  <div className="versions-table-shell">
   <table className="versions-table">
    <caption className="sr-only">Schedule submissions for {project.projectId||project.name}</caption>
    <colgroup>{columns.map(column=><col key={column}/>)}</colgroup>
    <thead><tr>{columns.map(h=><th scope="col" key={h}
     aria-sort={h==='Data date'&&folders.sort!=='name'?(folders.sort==='oldest'?'ascending':'descending'):h===columns[0]&&folders.sort==='name'?'ascending':undefined}>{h}</th>)}</tr></thead>
    <tbody>{versions.map(v=>{
     const id=mapped(v),review=reviewFor(v),disposition=review?.disposition||'NOT_RECORDED'
     const role=workflow.loading?'Loading…':workflow.error?'Unavailable':id===workflow.control?.baseline_version_id?'Approved baseline':id===workflow.control?.update_version_id?'Active control update':'History / analysis only'
     const folderId=folderForVersion(folders.library,id)
     const folder=folders.loading?'Loading folder…':folders.error?'Folder unavailable':folderPath(folders.library.folders,folderId)
     const FolderIcon=folderId?Folder:Inbox
     const openSubmission=()=>navigation.request(project.id,v.id,scheduleOpenPath(v.scheduleType))
     return <tr key={v.id} className={version?.id===v.id?'versions-selected':''} onClick={e=>{
      const target=e.target as Element
      if(navigation.opening||e.defaultPrevented||!e.currentTarget.contains(target)||target.closest('button,a,[data-label="Actions"]'))return
      openSubmission()
     }}>
      <td data-label="Submission">
       <button type="button" className="versions-submission" disabled={navigation.opening}
        title={v.scheduleType==='fragnet'?'Select fragnet':'Open in Project Tracker'} onClick={openSubmission}>
        <FileSpreadsheet size={21} strokeWidth={1.85} aria-hidden="true"/>
        <span><strong>{v.versionLabel||v.scheduleType||'Schedule'}</strong><span className="versions-filename">{v.fileName}</span></span>
       </button>
      </td>
      <td data-label="Folder"><div className="versions-folder"><FolderIcon size={16} strokeWidth={1.85} aria-hidden="true"/><span>{folder}</span></div></td>
      <td data-label="Data date">{date(scheduleDataDate(v))}</td>
      <td data-label="Uploaded">{date(v.uploadedAt)}</td>
      <td data-label="Reviewed" className={!review?.reviewed_at?'versions-missing':''}>{reviewDate(review?.reviewed_at)}</td>
      <td data-label="Review decision">
       <span className="versions-decision" data-decision={workflow.loading||workflow.error?'UNKNOWN':disposition}>
        {workflow.loading?'Loading…':workflow.error?'Unavailable':decisionLabel(review?.disposition)}
       </span>
       {review?.decided_at&&!workflow.loading&&!workflow.error&&<p className="versions-decision-date">{date(review.decided_at)}</p>}
      </td>
      <td data-label="Approved" className={!review?.approved_at?'versions-missing':''}>{reviewDate(review?.approved_at)}</td>
      <td data-label="Control role">{role}</td>
      <td data-label="Actions"><div className="versions-row-actions">
       <button type="button" className="versions-open" disabled={navigation.opening} onClick={openSubmission}>
        {v.scheduleType==='fragnet'?'Select fragnet':<>Open tracker <ArrowUpRight size={14} strokeWidth={2.3} aria-hidden="true"/></>}
       </button>
       <button type="button" className="versions-evaluate" disabled={navigation.opening} onClick={()=>navigation.request(project.id,v.id,'/dashboard/approval')}>Schedule Check</button>
       <ScheduleVersionActions key={v.id} version={v} compact onDownload={()=>download(v)} downloadBusy={Boolean(busy)}/>
      </div></td>
     </tr>
    })}</tbody>
   </table>
   {!versions.length&&<p className="versions-empty">No active submissions match this folder and filter.</p>}
  </div>
  <p className="versions-note"><Info size={15} strokeWidth={1.85} aria-hidden="true"/>Opening a schedule in Project Tracker keeps your control references in place.</p>
  {folderEdit&&<ScheduleFolderDialog key={project.id} edit={folderEdit} onClose={()=>setFolderEdit(null)}/>}
 </main>
}
