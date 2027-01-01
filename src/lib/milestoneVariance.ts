import type {MilestoneVarianceSettings, Project, ScheduleVersion} from './projectStore'
import type {XERAnalysis} from './xerParser'
import {days, isMilestone, normalizeCode, buildTracker, referenceData, trackerTasks, type TrackerRow} from './projectTracker'
import {detectPhases, validatePhases} from './trackerPhase'
import {trackerNetwork} from './trackerLogic'
import {compareScheduleVersions} from './versionBrowser'

export type Milestone = {
  key:string; id:string; name:string; kind:'Start'|'Finish'; phase:string; type:string
  status:string; current:string; baseline:string; tf:number|null
  row:TrackerRow; issue:string; unique:boolean
}

export function variance(m:Milestone) { return days(m.baseline,m.current) }
export function date(iso?:string,full=false) {
  if(!iso) return '—'
  const month='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[+iso.slice(5,7)-1]
  return month ? iso.slice(8,10)+' '+month+' '+iso.slice(full?0:2,4) : '—'
}
export function num(n:number|null) {return n==null?'—':n<0?'−'+Math.abs(n):n>0?'+'+n:'0'}
export const order=(a:string,b:string)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:'base'})
export const activeSchedules=(p:Project)=>p.versions.filter(v=>!v.archivedAt&&!v.deletedAt&&v.scheduleType!=='fragnet').sort(compareScheduleVersions)
export function defaultBase(versions:ScheduleVersion[],current:ScheduleVersion,assigned?:string) {
  const match=versions.find(v=>v.id===assigned&&v.id!==current.id)
  return match||versions.slice(versions.findIndex(v=>v.id===current.id)+1)
    .find(v=>v.id!==current.id&&(v.scheduleType==='baseline'||v.scheduleType==='rebaseline'))
}

// Use the same P6 dates, working calendars and relationship logic as Project Tracker.
export function varianceRows(analysis:XERAnalysis,base:XERAnalysis|undefined,plan?:Project['controlBasis']) {
  const tasks=trackerTasks(analysis)
  const saved=plan?.trackerPlan
  const grouping=saved&&!validatePhases(saved)?saved:detectPhases(tasks)
  return buildTracker({analysis,tasks,plan:grouping,network:trackerNetwork(analysis),baseline:referenceData(base)}).rows
}
const segments=(value:string)=>value.split(/\s+[-–—|]\s+|\s*[:/]\s*/).map(s=>s.trim()).filter(Boolean)
function sourceGroup(r:TrackerRow) {
  const name=r.t.task_name?.trim()||r.t.task_code||'Unnamed milestone'
  const fields=segments(name)
  const wbs=segments(r.wbs).reverse()
  const shared=fields.length>1?wbs.find(p=>fields.some(f=>normalizeCode(f)===normalizeCode(p))):undefined
  const fromPlan=!['Whole project','Unassigned','Shared'].includes(r.phase)?r.phase:''
  const phase=r.groupOverride||fromPlan||shared||'Project'
  const same=(a:string,b:string)=>normalizeCode(a).replace(/\s/g,'')===normalizeCode(b).replace(/\s/g,'')
  const title=fields.length>1?fields.filter(s=>!same(s,phase)&&(!shared||!same(s,shared))).join(' - '):name
  return {phase,type:title||name}
}
// Only remove a complete, already identified group at a title boundary.
// Keep interior qualifiers and P6 activity names intact, including unphased work.
function familyTitle(title:string,phase:string) {
  if(!phase||phase==='Project')return title
  const token=(s:string)=>normalizeCode(s).replace(/[\s#_-]+/g,'').replace(/(^|\D)0+(?=\d)/g,'$1')
  const group=token(phase)
  if(!group)return title
  for(const split of Array.from(title.matchAll(/[\s:|–—_/-]+/g))) {
    const at=split.index||0
    const left=title.slice(0,at),right=title.slice(at+split[0].length)
    if(!left||!right)continue
    if(token(left)===group)return right
    if(token(right)===group)return left
  }
  return title
}
export function suggestedGroup(r:TrackerRow) {
  const {phase,type}=sourceGroup(r)
  return {phase,type:familyTitle(type,phase)}
}
const cell=(m:Milestone)=>JSON.stringify([m.phase,m.type])
// Every matrix cell refers to exactly one event, even for identical WBS/name pairs.
function groupEvents(all:Milestone[]) {
  const count=new Map<string,number>()
  for(const m of all)count.set(cell(m),(count.get(cell(m))||0)+1)
  const occupied=new Set<string>()
  const groups=new Map<string,Milestone[]>()
  for(const m of all) {
    const original=m.type
    if((count.get(cell(m))||0)>1)m.type+=' · '+(m.id||m.row.t.task_id)
    let n=1
    while(occupied.has(cell(m)))m.type=original+' · '+(m.id||'Event')+' ('+(++n)+')'
    occupied.add(cell(m))
    let set=groups.get(m.type)
    if(!set){set=[];groups.set(m.type,set)}
    set.push(m)
  }
  return groups
}
export function register(rows:TrackerRow[], settings:MilestoneVarianceSettings={}) {
  const all:Milestone[]=[]
  const oldTitles=new Map<Milestone,string>()
  for(const r of rows) {
    // Only the P6 task type determines membership. Labels never create events.
    if(!isMilestone(r.t))continue
    const id=r.t.task_code||''
    const def=sourceGroup(r)
    const override=r.unique?settings.groups?.[r.code]:undefined
    const phase=override?.phase?.trim()||def.phase
    const type=override?.type?.trim()||familyTitle(def.type,phase)
    const sameEvent=r.bl.match==='Matched'&&!r.bl.typeChanged
    const problem=!r.unique?'Missing or duplicate P6 activity ID.':
      !r.event?'P6 event date unavailable.':
      r.bl.match==='Ambiguous'?'Duplicate baseline activity ID.':
      r.bl.match==='New ID'?'No matching baseline activity ID.':
      r.bl.typeChanged?'Activity type changed. Baseline comparison excluded.':
      sameEvent&&!r.base?'Missing baseline event date.':''
    const item:Milestone={id,key:r.unique?'p6:'+r.code:'task:'+r.t.task_id,row:r,unique:r.unique,
      phase,type,name:r.t.task_name||id||'Unnamed milestone',
      kind:r.t.task_type==='TT_FinMile'?'Finish':'Start',status:r.status,tf:r.tf,
      current:r.event,baseline:sameEvent?r.base:'',issue:problem}
    all.push(item)
    if(!override?.type?.trim()&&type!==def.type)oldTitles.set(item,def.type)
  }
  // Reproduce legacy labels including suffixes on colliding IDs, for saved views.
  const legacy=oldTitles.size?groupEvents(all.map(m=>({...m,type:oldTitles.get(m)??m.type}))):undefined
  const groups=groupEvents(all)
  const scored=Array.from(groups,([type,set])=>({type,n:set.length,
    open:set.filter(m=>m.current&&m.baseline&&!m.row.complete).length,
    first:set.reduce((a,m)=>m.current&&m.current<a?m.current:a,'9999')}))
  scored.sort((a,b)=>b.open-a.open||b.n-a.n||a.first.localeCompare(b.first)||order(a.type,b.type))
  const families=scored.map(s=>s.type)
  const suggested=families.slice(0,3)
  all.sort((a,b)=>order(a.phase,b.phase)||(a.current||'9999').localeCompare(b.current||'9999')||order(a.name,b.name))
  return {all,groups,legacy,families,suggested,phases:Array.from(new Set(all.map(m=>m.phase)))}
}

export type Register=ReturnType<typeof register>
export function validColumns(columns:string[]|undefined,reg:Register,allowSuggested=true) {
  const available=Array.from(new Set(columns?.filter(k=>reg.groups.has(k))))
  return available.length||!allowSuggested?available:reg.suggested
}
export type Selection = Pick<MilestoneVarianceSettings,'columns'|'eventKeys'>

// Keep the two intents separate. A type applies to all phases. A hand-picked
// activity must never pull in another phase's milestone of the same type.
export function resolveSelection(reg:Register,choice:Selection,allowSuggested=choice.columns===undefined) {
  let eventKeys=choice.eventKeys
  // A saved "Phase 2 Access" column originally meant only that one phase.
  // Preserve its exact events when several columns collapse into "Access".
  if(!eventKeys&&choice.columns?.some(c=>!reg.groups.has(c)&&reg.legacy?.has(c))){
    eventKeys=Array.from(new Set(choice.columns.flatMap(c=>
      (reg.legacy?.get(c)??reg.groups.get(c)??[]).map(m=>m.key))))
  }
  if(eventKeys) {
    const ids=new Set(eventKeys)
    // register() is already ordered by phase and event date.
    const selected=reg.all.filter(m=>ids.has(m.key))
    const columns=Array.from(new Set(selected.map(m=>m.type)))
    return {selected,columns,eventKeys}
  }
  const columns=validColumns(choice.columns,reg,allowSuggested)
  const rank=new Map(columns.map((k,i)=>[k,i]))
  const selected=reg.all.filter(m=>rank.has(m.type)).sort((a,b)=>
    order(a.phase,b.phase)||rank.get(a.type)!-rank.get(b.type)!)
  return {selected,columns,eventKeys}
}
export function summaryText(m:Milestone){
  const d=variance(m)
  return d==null?'No comparison':d===0?'On time':Math.abs(d)+(Math.abs(d)===1?' day':' days')+(d<0?' late':' early')
}
