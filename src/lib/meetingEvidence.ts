import type {BriefFinding,BriefInput} from './meetingTypes'
import {normalizeCode,trackerTasks,type TrackerRow} from './projectTracker'
import {suggestedGroup,date} from './milestoneVariance'

export const evidenceDate=(iso:string)=>date(iso,true)
export const evidenceName=(r:TrackerRow)=>r.t.task_name?.trim()||r.t.task_code||'Unnamed activity'

// Retain qualifiers and show the exact XER text as the source. Extract a shared
// delivery noun only if all the names describe the same material.
function material(r:TrackerRow) {
  const phrase=evidenceName(r).match(/\bdelivery\s+of\s+(.+?)(?=\s+[-–—|]\s+|$)/i)?.[1]?.trim()
  return phrase&&phrase.length<=36?phrase:''
}
export function linkedHeading(rows:TrackerRow[]){
  if(!rows.length||!rows.every(r=>r.delivery))return 'Linked activities'
  const type=material(rows[0])
  return type && rows.every(r=>material(r)===type)
    ?'Linked '+(/[a-z]/.test(type)?type.toLowerCase():type)+' deliveries'
    :'Linked deliveries'
}
export function traceStep(r:TrackerRow) {
  if(r.milestone)return suggestedGroup(r).type
  if(r.delivery&&material(r))return material(r)+' delivery'
  return evidenceName(r)
}
export function traceTitle(r:TrackerRow){
  if(!r.milestone)return traceStep(r)
  const {phase,type}=suggestedGroup(r)
  return phase==='Project'||type.includes(phase)?type:phase+' '+type
}
export const movement=(delta:number|null)=>delta===null?'—':delta===0?'On date':
  Math.abs(delta)+' d '+(delta<0?'later':'earlier')

export function eventChange(r:TrackerRow,comparison:boolean) {
  if(!comparison||r.bl.match!=='Matched'||r.bl.typeChanged||!r.event||!r.base)return null
  return r.bl.deltaEvent
}

// Reject stale, cyclic or disconnected paths, including when opening a prior
// meeting topic on a version with missing tasks. An edge alone is not causation.
export function evidencePath(item:BriefFinding) {
  const path=item.path||[]
  if(item.removed||path.length<2||path[0].t.task_id!==item.row.t.task_id)return
  const seen=new Set<string>()
  let allFS=true
  for(let index=0;index<path.length;index++){
    const row=path[index]
    const id=row.t.task_id
    if(!id||seen.has(id))return
    seen.add(id)
    if(!index)continue
    const edges=path[index-1].succs.filter(e=>e.id===id&&e.task&&/^[SF][SF]$/.test(e.type))
    if(!edges.length)return
    if(!edges.some(e=>e.type==='FS'))allFS=false
  }
  return {path,end:path[path.length-1],allFS}
}

// Show which predecessor links were added/removed, even when a P6 task ID
// changed between exports. A blank side indicates an absent relationship.
export function predecessorChanges(item:BriefFinding,input:BriefInput){
  const before=input.reference, row=item.row
  if(item.kind!=='relationship'||!input.comparison||!before?.traceRelationships?.length||
     row.bl.match!=='Matched'||!row.bl.task)return []
  const priorTasks=new Map(trackerTasks(before).map(t=>[t.task_id,normalizeCode(t.task_code)]))
  const current=new Map<string,Set<string>>(),prior=new Map<string,Set<string>>()
  function add(map:Map<string,Set<string>>,code:string,type:string,lag:number){
    if(!code||!/^[FS][FS]$/.test(type)||!Number.isFinite(lag))return false
    if(!map.has(code))map.set(code,new Set())
    map.get(code)!.add(type+' · '+lag+' h')
    return true
  }
  for(const link of before.traceRelationships)if(link.task_id===row.bl.task.task_id){
    if(!String(link.lag_hr_cnt??'').trim()||!add(prior,priorTasks.get(link.pred_task_id)||'',
      normalizeCode(link.pred_type).replace(/^PR_/,''),Number(link.lag_hr_cnt)))return []
  }
  for(const link of row.preds)if(!add(current,normalizeCode(link.task?.task_code),link.type,link.lag))return []
  const codes=Array.from(new Set([...Array.from(prior.keys()),...Array.from(current.keys())]))
  const text=(set?:Set<string>)=>Array.from(set||[]).sort().join(', ')
  return codes.map(code=>({code,prior:text(prior.get(code)),current:text(current.get(code))})).filter(x=>x.prior!==x.current)
}
