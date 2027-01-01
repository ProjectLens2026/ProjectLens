import type {ScheduleVersion,Project} from './projectStore'
import type {TrackerRow} from './projectTracker'
import {displayDate,days} from './projectTracker'
import {cloudId} from './controlWorkflow'
import {compareScheduleVersions,scheduleDataDate} from './versionBrowser'
import type {BriefDraft,BriefFinding,BriefResponse} from './meetingTypes'

type Summary=Omit<BriefFinding,'row'|'linked'|'path'|'checkIds'> & {
  task:string;code:string;name:string;event:string;links:string[]
}
type Watch={summary:Summary;response:BriefResponse}
export type BriefEntry={
  draft:BriefDraft; items:Summary[]; savedAt:string; versionLabel:string; referenceLabel:string
}
export type VersionBook={notes?:import('./meetingNotes').ReviewNote[];last?:string; views:Record<string,BriefEntry>; watch:Record<string,Watch>}
export type BriefBook=Record<string,VersionBook>

// Browser-local IDs can change on another device. Project JSON is keyed by
// the stable schedule_versions UUID, never by data date or by the filename.
export function versionKey(v?:ScheduleVersion){
  if(!v)return 'none'
  try{return 'v:'+cloudId(v.id)}catch{return 'local:'+v.id}
}
export function versionName(v:ScheduleVersion){return v.versionLabel||v.fileName||'Schedule'}
export function versionTitle(v:ScheduleVersion){
  return versionName(v)+' · '+(displayDate(scheduleDataDate(v))||'No data date')
}
export function earlierVersions(project:Project,version:ScheduleVersion){
  const sorted=project.versions.filter(v=>!v.archivedAt&&!v.deletedAt&&v.scheduleType!=='fragnet').sort(compareScheduleVersions)
  const pos=sorted.findIndex(v=>v.id===version.id)
  return pos<0?[]:sorted.slice(pos+1)
}
export function chooseReference(earlier:ScheduleVersion[],assigned?:string){
  return earlier.find(v=>v.id===assigned)||earlier.find(v=>v.scheduleType==='rebaseline'||v.scheduleType==='baseline')||earlier[0]
}
export function collectLinks(row:TrackerRow){
  return row.succs.map(s=>[s.type,s.task?.task_code||'?',s.lag].join(' ')).sort()
}
function snapshot(f:BriefFinding):Summary{
  const {row,linked,path,checkIds,...info}=f
  return {...info,task:row.t.task_id,code:row.code,name:row.t.task_name,event:row.event,links:collectLinks(row)}
}
export const blankDraft=(date:string):BriefDraft=>({date,picked:[],assigned:{},overrides:{},responses:{}})

export function writeBrief(book:BriefBook|undefined,ver:string,ref:string,draft:BriefDraft,
                           items:BriefFinding[],versionLabel:string,referenceLabel:string,
                           watchItem?:BriefFinding,now=new Date().toISOString()):BriefBook{
  const saved=book?.[ver]
  const watch={...saved?.watch}
  if(watchItem&&watchItem.row.unique&&!watchItem.removed){
    const response=draft.responses[watchItem.key]
    if(response)watch[watchItem.row.code]={summary:snapshot(watchItem),response}
  }
  const index=new Map(items.map(i=>[i.key,i]))
  const old=new Map(saved?.views[ref]?.items.map(i=>[i.key,i]))
  // No XER arrays are duplicated in the project. Freeze only chosen topics.
  const picks=draft.picked.flatMap(k=>{
    const item=index.get(k),prev=old.get(k)
    return item?[snapshot(item)]:prev?[prev]:[]
  })
  const view={draft,items:picks,savedAt:now,versionLabel,referenceLabel}
  return {...book,[ver]:{...saved,last:ref,views:{...saved?.views,[ref]:view},watch}}
}

// A new upload may have no flag for an open follow-up. Show it independently
// of finding rank. Never attach an action to a name-only or ambiguous match.
export function previousActions(project:Project,version:ScheduleVersion,rows:TrackerRow[]){
  const past=earlierVersions(project,version)
  const found=new Set<string>(),matched:BriefFinding[]=[],unmatched:string[]=[]
  const index=new Map(rows.filter(r=>r.unique).map(r=>[r.code,r]))
  for(const v of past){
    const record=project.controlBasis?.meetingBriefs?.[versionKey(v)]
    for(const {summary:s,response:a} of Object.values(record?.watch||{})){
      if(found.has(s.code))continue
      found.add(s.code)
      if(!a.carry||a.state==='Closed')continue
      const row=index.get(s.code)
      const live=project.controlBasis?.trackerActions?.[s.code]
      if(live?.state==='Closed')continue
      if(!row){unmatched.push(s.code);continue}
      const change=days(s.event,row.event)
      const dateChange=change==null?'Check activity dates':change===0?'Date unchanged':
        displayDate(s.event)+' → '+displayDate(row.event)+' ('+Math.abs(change)+' d '+(change<0?'later':'earlier')+')'
      const links=JSON.stringify(s.links)!==JSON.stringify(collectLinks(row))
      const renamed=s.name!==row.t.task_name
      matched.push({
        key:'watch:'+s.code,row,kind:'follow-up',audience:s.audience,group:row.phase,title:s.title,
        question:renamed?'The activity name changed. Does this action still apply?':
          row.complete?'Is this action ready to close?':'What is the status of the previous commitment?',
        detail:[versionName(v),dateChange,links?'Successor links changed':'',row.status].filter(Boolean).join(' · '),
        flag:renamed?'Check ID':row.complete?'Check closure':links?'Links changed':'Follow up',tone:links||renamed?'orange':'blue',
        request:'Confirm remaining work, responsible party and due date.',action:live?.note||a.note,owner:live?.owner||a.owner
      })
    }
  }
  return {matched,unmatched}
}

// Saved agenda questions remain stable if a project group or label is edited.
// Regenerate evidence only against this entry's immutable XER pair.
export function agendaSources(fresh:BriefFinding[],saved:BriefEntry|undefined,rows:TrackerRow[]){
  if(!saved)return fresh
  const source=new Map(fresh.map(item=>[item.key,item]))
  const tasks=new Map(rows.map(r=>[r.t.task_id,r]))
  for(const s of saved.items){
    const existing=source.get(s.key)
    const row=existing?.row||tasks.get(s.task)
    if(!row||s.code!==row.code||(!existing&&s.removed))continue
    const {task,code,name,event,links,...info}=s
    source.set(s.key,{...existing,...info,row})
  }
  return Array.from(source.values())
}
