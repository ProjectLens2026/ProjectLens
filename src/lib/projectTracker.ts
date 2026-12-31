import { classifyActivity } from './construction/classify'
import { analysisDataDate, sourceDay } from './sourceScheduleDate'
import { makePhaseResolver, type PhasePlan } from './trackerPhase'
import { trackerNetwork, type TrackerLink } from './trackerLogic'
import type { TraceTask, XERAnalysis } from './xerParser'
import type { ContractMilestone } from './projectStore'

export const areas = ['OFCI', 'CFCI', 'Other procurement', 'Preconstruction', 'Design',
  'Construction', 'Commissioning', 'Closeout', 'Schedule issues', 'Milestone', 'Unclassified'] as const
export type Area = typeof areas[number]
export const procurement = (area: Area) => ['OFCI','CFCI','Other procurement'].includes(area)
export const candidate = (link: TrackerLink) => ['Potential','Driving'].includes(link.status)
export const normalizeCode = (s?:string) => (s || '').normalize('NFKC').trim().replace(/[–—−]/g, '-').replace(/\s+/g, ' ').toUpperCase()
const isStartMilestone = (t: TraceTask) => t.task_type==='TT_Mile' || t.task_type==='TT_StartMile'
export const isMilestone = (t: TraceTask) => isStartMilestone(t) || t.task_type==='TT_FinMile'
export const activityStatus = (t: TraceTask) => {
  switch(t.status_code) {
    case 'TK_Complete': return 'Completed'
    case 'TK_Active': return 'In progress'
    case 'TK_NotStart': return 'Not started'
    default: return 'Review'
  }
}
export const startDay = (t:TraceTask) => t.task_type === 'TT_FinMile' ? '' :
  sourceDay(t.act_start_date) || sourceDay(t.restart_date) || sourceDay(t.early_start_date)
export const finishDay = (t:TraceTask) => isStartMilestone(t) ? '' :
  sourceDay(t.act_end_date) || sourceDay(t.reend_date) || sourceDay(t.early_end_date)
export const eventDay = (t?: TraceTask) => !t ? '' : isStartMilestone(t) ? startDay(t) : finishDay(t)
export const days = (earlierReference:string, current:string): number|null =>
  earlierReference && current ? (Date.parse(earlierReference) - Date.parse(current)) / 86400000 : null

// Preserve the activity WBS and supplement older saved analyses from their detailed records.
export function trackerTasks(a?: XERAnalysis): TraceTask[] {
  if (!a) return []
  const tasks = new Map<string, TraceTask>()
  for (const list of [a.allTasksForPaths, a.finishedActivities, a.notStartedActivities, a.inProgressActivities, Object.values(a.traceTasks || {})]) {
    for (const t of list || []) {
      if (!t?.task_id) continue
      const full = tasks.get(t.task_id)
      tasks.set(t.task_id, full ? {...full,...t, restart_date:t.restart_date || full.restart_date, reend_date:t.reend_date || full.reend_date} : t)
    }
  }
  return Array.from(tasks.values(), t=>{
    // Some stored schedules have the full hierarchy only in the node table.
    const node=t.wbs_id ? a.wbsNodes?.[t.wbs_id] : undefined
    return !t.wbs_path?.length && node?.full_path?.length ?
      {...t,wbs_path:node.full_path,wbs_name:node.wbs_name,parent_wbs_id:node.parent_wbs_id} : t
  })
}
const vendorTag = (s:string) => {
  const owner = /\b(?:ofci|owner[ -](?:furnished|provided|supplied))\b/i.test(s)
  const gc = /\b(?:cfci|(?:contractor|gc)[ -](?:furnished|provided|supplied))\b/i.test(s)
  return owner && gc ? 'Other procurement' : owner ? 'OFCI' : gc ? 'CFCI' : undefined
}
const buying = /\b(?:procur\w*|deliver\w*|long[- ]lead|fabricat\w*|purchase orders?|lle|ship(?:ment|ping)?|material release\w*)\b/i
const issue = /\b(?:schedule issues?|fragnets?|change orders?|delay events?)\b/i
export function classifyTracker(t:TraceTask): { area:Area; basis:string } {
  const name=t.task_name || ''
  const path=t.wbs_path?.length ? t.wbs_path : [t.wbs_name || '']
  const wbs = (path.length > 1 ? path.slice(1) : path).join(' / ').replace(/_/g,' ')
  const tag=vendorTag(wbs), titleTag=vendorTag(name)
  const fromWbs=(area:Area)=>({area,basis:'WBS'})
  if (issue.test(wbs)) return fromWbs('Schedule issues')
  const inProc = /\b(procurements?|purchasing|deliveries|long[- ]lead|material releases?)\b/i.test(wbs)
  // A milestone referring to a piece of equipment is not itself a delivery.
  if (/\bmilestones?\b/i.test(wbs) && !inProc && !tag) return fromWbs('Milestone')
  if (tag) return fromWbs(tag)
  if (!inProc && /\b(?:design|engineering)\b/i.test(wbs)) return fromWbs('Design')
  if (titleTag && (inProc || buying.test(name) || /\bsubmittals?\b/i.test(name))) return {area:titleTag,basis:'Activity name'}
  if (inProc && !/\bpre[ -]?construction\b/i.test(wbs)) return fromWbs(vendorTag(t.task_code.replace(/_/g,' ')) || 'Other procurement')
  if (/\b(?:close[ -]?out|turnover|handover)\b/i.test(wbs)) return fromWbs('Closeout')
  if (/\b(?:commissioning|start[ -]?up|testing and commissioning|cx)\b/i.test(wbs)) return fromWbs('Commissioning')
  if (/\bpre[ -]?construction\b/i.test(wbs)) return fromWbs('Preconstruction')
  if (/\b(?:design|engineering)\b/i.test(wbs)) return fromWbs('Design')
  if (/\b(?:construction|fit[ -]?out|installation)\b/i.test(wbs)) return fromWbs('Construction')
  if (buying.test(name)) return {area:titleTag || vendorTag(t.task_code.replace(/_/g,' ')) || 'Other procurement',basis:'Procurement wording'}
  if (isMilestone(t)) return {area:'Milestone',basis:'Milestone type'}
  const phase = classifyActivity(t).phase
  const area:Area = phase ? ({
    PRECONSTRUCTION:'Preconstruction', DESIGN:'Design', PROCUREMENT:'Other procurement',
    CONSTRUCTION:'Construction', STARTUP_COMMISSIONING:'Commissioning', CLOSEOUT:'Closeout',
  } as const)[phase] : 'Unclassified'
  return {area,basis:phase ? 'Activity classification rules' : 'No matching rule'}
}
function index<T>(items:T[], key:(t:T)=>string) {
  const unique = new Map<string,T|null>()
  for (const t of items) {
    const code=normalizeCode(key(t))
    if (code) unique.set(code,unique.has(code) ? null : t)
  }
  return unique
}
// Keep the public code-indexed Map interface. Each reference carries just its
// own calendar data, since calendar IDs and daily hours can change by version.
export type Reference = (Map<string,TraceTask|null> & { calendars?:XERAnalysis['calendars'] }) | undefined
export function referenceData(a?:XERAnalysis):Reference {
  const tasks=trackerTasks(a)
  return tasks.length ? Object.assign(index(tasks,t=>t.task_code),{calendars:a?.calendars}) : undefined
}
export type TrackerComparison = {
  match:'Matched'|'New ID'|'Ambiguous'|'No reference'
  task?:TraceTask
  start:string
  finish:string
  deltaStart:number|null
  deltaFinish:number|null
  deltaEvent:number|null
  wbs:string
  wbsChange:'Changed'|'Same'|'Unknown'
  renamed:boolean
  typeChanged:boolean
  duration:number|null
  durationChange:number|null
  status:string
  assumedHours?:boolean
}
function workTime(t:TraceTask,calendars:XERAnalysis['calendars']) {
  const hours=Number(calendars?.[t.clndr_id||'']?.day_hr_cnt)
  const assumedHours=!Number.isFinite(hours)||hours<=0
  const dayHours=assumedHours?8:hours
  const toDays=(n?:string)=>String(n??'').trim() && Number.isFinite(Number(n)) ? Math.round(Number(n)*100/dayHours)/100 : null
  return {dayHours,assumedHours,toDays,duration:toDays(t.target_drtn_hr_cnt)}
}
const pathLabel=(t:TraceTask)=>t.wbs_path?.join(' / ') || t.wbs_name || ''
function compareWbs(a:TraceTask,b:TraceTask):TrackerComparison['wbsChange'] {
  // Compare individual segments to preserve slashes inside names. P6 commonly
  // renames the project root and regenerates internal WBS IDs on every export.
  const before=a.wbs_path, after=b.wbs_path
  if(!before?.length || !after?.length) return 'Unknown'
  if(before.slice(1).some(s=>!s?.trim()) || after.slice(1).some(s=>!s?.trim())) return 'Unknown'
  if(before.length!==after.length) return 'Changed'
  return before.every((s,i)=>!i || s.trim().normalize('NFC')===after[i].trim().normalize('NFC')) ? 'Same':'Changed'
}
function compareActivity(reference:Reference, code:string, unique:boolean, t:TraceTask,
  start:string, finish:string, duration:number|null):TrackerComparison {
  const task=unique?reference?.get(code):undefined
  if(!task)return {
    match:!reference?'No reference':!unique||task===null?'Ambiguous':'New ID',
    start:'',finish:'',deltaStart:null,deltaFinish:null,deltaEvent:null,
    wbs:'',wbsChange:'Unknown',renamed:false,typeChanged:false,duration:null,durationChange:null,status:'',
  }
  const startRef=startDay(task), finishRef=finishDay(task)
  const deltaStart=days(startRef,start), deltaFinish=days(finishRef,finish)
  const old=workTime(task,reference?.calendars)
  // Do not compare a start milestone to a finish event. A task may have both
  // endpoints even when its reference version is a one-sided milestone.
  const deltaEvent=isStartMilestone(t)!==isStartMilestone(task)?null:isStartMilestone(t)?deltaStart:deltaFinish
  return {
    match:'Matched',task,start:startRef,finish:finishRef,deltaStart,deltaFinish,deltaEvent,
    wbs:pathLabel(task),wbsChange:compareWbs(task,t),
    renamed:(t.task_name||'').trim().normalize('NFC')!==(task.task_name||'').trim().normalize('NFC'),
    typeChanged:t.task_type!==task.task_type && !(isStartMilestone(task)&&isStartMilestone(t)),
    duration:old.duration,assumedHours:old.assumedHours,
    durationChange:old.duration===null || duration===null?null:Math.round((duration-old.duration)*100)/100,
    status:activityStatus(task),
  }
}
export type TrackerAction = { owner:string; due:string; state:'Open'|'Blocked'|'Closed'; note:string }
export type TrackerOptions = {
  actions?:Record<string,TrackerAction>
  analysis:XERAnalysis; tasks:TraceTask[]; plan:PhasePlan; network:ReturnType<typeof trackerNetwork>
  baseline?:Reference; previous?:Reference; categories?: Record<string,string>; contract?:ContractMilestone[]
}
export function buildTracker({analysis,tasks,plan,network,baseline,previous,categories,contract,actions}:TrackerOptions) {
  const now=index(tasks,t=>t.task_code)
  const targets=index(contract||[],m=>m.mappedActivityCode||'')
  const dd=analysisDataDate(analysis)
  const resolve=makePhaseResolver({...plan,overrides:undefined})
  const manualPhases=new Map(Object.entries(plan.overrides||{}).map(([k,v])=>[normalizeCode(k),v]))
  const manualAreas=new Map(Object.entries(categories||{}).map(([k,v])=>[normalizeCode(k),v]))
  const rows=tasks.map(t=>{
    const code=normalizeCode(t.task_code)
    const unique=!!now.get(code) && !/^(?:__PROTO__|CONSTRUCTOR|PROTOTYPE)$/.test(code)
    const action=unique && actions && Object.prototype.hasOwnProperty.call(actions,code) ? actions[code] : undefined
    const contractTarget=unique?targets.get(code):undefined
    const target=sourceDay(contractTarget?.currentDate) || sourceDay(contractTarget?.date)
    const groupOverride=unique?manualPhases.get(code):undefined
    const saved=unique?manualAreas.get(code):undefined
    const categoryOverride=areas.find(x=>x===saved)
    const auto=classifyTracker(t), area=categoryOverride || auto.area
    const phase=groupOverride || resolve(t)
    const milestone=isMilestone(t) || categoryOverride==='Milestone' || !!contractTarget
    const delivery=procurement(area) && /\b(deliver\w*|shipment|ship to site)\b/i.test(t.task_name)
    const status=activityStatus(t), complete=status==='Completed'
    const start=startDay(t), finish=finishDay(t), event=eventDay(t)
    const {dayHours,assumedHours,duration,toDays}=workTime(t,analysis.calendars)
    const bl=compareActivity(baseline,code,unique,t,start,finish,duration)
    const ls=compareActivity(previous,code,unique,t,start,finish,duration)
    const base=eventDay(bl.task), prior=eventDay(ls.task)
    const tf=toDays(t.total_float_hr_cnt)
    const links=network.get(t.task_id) || {predecessors:[],successors:[]}
    const preds=links.predecessors, succs=links.successors
    const ready=status==='Not started' && !!preds.length && preds.every(l=>l.task?.status_code==='TK_Complete')
    const until=days(event,dd)
    const flags:string[]=[]
    if(!unique) flags.push('Missing or duplicate activity ID')
    if(bl.match==='Ambiguous'||ls.match==='Ambiguous'||contractTarget===null) flags.push('Ambiguous comparison ID')
    for(const [label,c] of [['baseline',bl],['previous',ls]] as const){
      if(c.renamed) flags.push('Name changed vs '+label)
      if(c.typeChanged) flags.push('Activity type changed vs '+label)
      if(c.wbsChange==='Changed') flags.push('WBS path changed vs '+label)
      if(c.durationChange) flags.push('Duration changed vs '+label)
      if(c.assumedHours && c.duration) flags.push('8 h/day assumed for '+label+' duration')
    }
    if(phase==='Unassigned') flags.push('Group needs review')
    if(area==='Unclassified') flags.push('Category needs review')
    if(ready) flags.push('All predecessors complete')
    if(tf!==null && tf<0) flags.push('Negative float')
    if(!event) flags.push('Missing event date')
    if(!complete && until!==null && until<0) flags.push('Open past data date')
    if(!complete && succs.some(s=>s.type==='FS' && s.task?.status_code==='TK_Complete')) flags.push('Completed FS successor')
    if(!complete && (days(target,event)??0)<0) flags.push('Later than contract')
    if(preds.some(l=>!l.task)||succs.some(l=>!l.task)) flags.push('Unresolved link')
    return {t,code,unique,action,phase,area,auto,groupOverride,categoryOverride,milestone,delivery,
      status,complete,start,finish,event,base,prior,target,tf,dayHours,assumedHours,bl,ls,
      baseStart:bl.start, priorStart:ls.start,
      deltaBL:bl.deltaEvent, deltaLS:ls.deltaEvent, deltaTarget:days(target,event),
      duration, remaining:toDays(t.remain_drtn_hr_cnt),
      added:(previous?ls:bl).match==='New ID',
      preds,succs,ready,flags,upcoming:!complete && until!==null && until>=0 && until<14,
      wbs:pathLabel(t)}
  })
  const absent: Array<{from:string;task:TraceTask;phase:string}>=[]
  for(const [from,ref] of [['Baseline',baseline],['Previous',previous]] as const){
    ref?.forEach((task,k)=>{ if(task&&!now.has(k)) absent.push({from,task,phase:manualPhases.get(k)||resolve(task)}) })
  }
  return {rows,absent,dd}
}
export type Tracker=ReturnType<typeof buildTracker>
export type TrackerRow=Tracker['rows'][number]
export function groupRows(rows:TrackerRow[],plan:PhasePlan) {
  const grouped = new Map<string,TrackerRow[]>(plan.names.map(name=>[name,[]]))
  for(const r of rows) {
    if(!grouped.has(r.phase)) grouped.set(r.phase,[])
    grouped.get(r.phase)!.push(r)
  }
  return Array.from(grouped,([name,items])=>({name,items}))
}
export function metrics(rows:TrackerRow[]) {
  const count=(fn:(r:TrackerRow)=>boolean)=>rows.filter(fn).length
  return {
    total:rows.length, complete:count(x=>x.complete), milestones:count(x=>x.milestone),
    ofci:count(x=>x.area==='OFCI'), cfci:count(x=>x.area==='CFCI'),
    delivered:count(x=>x.delivery&&x.complete), outstanding:count(x=>x.delivery&&!x.complete),
    negative:count(x=>(x.tf??0)<0), later:count(x=>(x.deltaBL??0)<0),
    waiting:count(x=>x.ready), upcoming:count(x=>x.upcoming), unassigned:count(x=>x.phase==='Unassigned'),
  }
}

export function displayDate(iso?:string) {
  if(!iso)return '—'
  const [year,month,day]=iso.slice(0,10).split('-')
  const m='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[+month-1]
  return m && day ? day+' '+m+' '+year.slice(-2) : '—'
}
