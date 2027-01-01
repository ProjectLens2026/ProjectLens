import type {MilestoneVarianceSettings, Project, ScheduleVersion} from './projectStore'
import type {XERAnalysis} from './xerParser'
import {buildTracker, days, isMilestone, normalizeCode, trackerTasks} from './projectTracker'
import {detectPhases, validatePhases} from './trackerPhase'
import {order, register} from './milestoneVariance'
import {sourceDay} from './sourceScheduleDate'
import {scheduleDataDate} from './versionBrowser'

export type TrendPoint = {
  date:string; actual:boolean; issue:string; delta:number|null; change:number|null
}
export type TrendRow = {
  key:string; id:string; name:string; phase:string; type:string
  kind:'Start'|'Finish'; points:TrendPoint[]
}
type Event = Omit<TrendRow,'points'> & {
  code:string; unique:boolean; date:string; actual:boolean; issue:string
}
export type TrendSnapshot = {
  events:Event[]
  ids:Set<string>
  duplicates:Set<string>
}

// Source dates establish chronology. Keep revisions on the same date separate.
// Place undated legacy submissions by upload order without treating their upload
// timestamps as P6 data dates or reordering schedules with known data dates.
export function updateSequence(versions:ScheduleVersion[],base:ScheduleVersion):ScheduleVersion[] {
  const start=scheduleDataDate(base)
  const dated:ScheduleVersion[]=[], undated:ScheduleVersion[]=[]
  const upload=(a:ScheduleVersion,b:ScheduleVersion)=>(a.uploadedAt||'').localeCompare(b.uploadedAt||'')
  const revision=(a:ScheduleVersion,b:ScheduleVersion)=>
    (a.sequenceNumber!=null&&b.sequenceNumber!=null?a.sequenceNumber-b.sequenceNumber:0)||upload(a,b)
  for(const v of versions) {
    if(v.id===base.id||v.archivedAt||v.deletedAt||(v.scheduleType&&v.scheduleType!=='update'))continue
    const day=scheduleDataDate(v)
    if(start&&day) {
      if(day<start||day===start&&revision(v,base)<0)continue
    } else if(v.uploadedAt&&base.uploadedAt&&upload(v,base)<0)continue
    if(day)dated.push(v)
    else undated.push(v)
  }
  dated.sort((a,b)=>scheduleDataDate(a).localeCompare(scheduleDataDate(b))||revision(a,b)||order(a.id,b.id))
  undated.sort((a,b)=>upload(a,b)||revision(a,b)||order(a.id,b.id))
  for(const v of undated) {
    const at=v.uploadedAt?dated.findIndex(d=>d.uploadedAt&&upload(v,d)<0):-1
    dated.splice(at<0?dated.length:at,0,v)
  }
  return dated
}

// Never retain the full analysis, calendars, relationships or tracker rows when
// reading multiple submissions. IDs also distinguish a missing activity from
// an activity converted to a regular task with the same public ID.
export function trendSnapshot(a:XERAnalysis, settings:MilestoneVarianceSettings={}, plan?:Project['controlBasis']):TrendSnapshot {
  const tasks=trackerTasks(a)
  const ids=new Set<string>(), duplicates=new Set<string>()
  for(const t of tasks) {
    const code=normalizeCode(t.task_code)
    if(!code)continue
    if(ids.has(code))duplicates.add(code)
    ids.add(code)
  }
  const saved=plan?.trackerPlan
  const grouping=saved&&!validatePhases(saved)?saved:detectPhases(tasks)
  const {rows}=buildTracker({analysis:a,tasks:tasks.filter(isMilestone),plan:grouping,network:new Map()})
  // A milestone sharing an ID with an ordinary task must not be matched.
  for(const row of rows)if(duplicates.has(row.code))row.unique=false
  const events=register(rows,settings).all.map(m=>{
    const {key,id,name,phase,type,kind,unique,issue}=m
    const task=m.row.t
    const actual=sourceDay(kind==='Start'?task.act_start_date:task.act_end_date)
    return {key,id,name,phase,type,kind,unique,issue,code:m.row.code,
      date:unique?m.current:'',actual:unique&&!!actual}
  })
  return {events,ids,duplicates}
}

// Column 0 is the baseline. For each column compare to that fixed reference
// and independently to the adjacent submission, never to the last known date.
export function trendRows(snapshots:(TrendSnapshot|null)[]):TrendRow[] {
  const series=new Map<string,{label:Event; cells:Map<number,Event>}>()
  const latest=new Map<string,Event>()
  snapshots.forEach((snap,i)=>{
    for(const m of snap?.events||[]) {
      // P6 task_id is internal to one export. A missing activity code can
      // never establish continuity across files, even with the same task_id.
      const id=m.code?m.kind+':'+m.code:'missing:'+i+':'+m.key
      let row=series.get(id)
      if(!row){row={label:m,cells:new Map()};series.set(id,row)}
      row.cells.set(i,m)
      if(m.unique) {
        row.label=m
        latest.set(m.code,m)
      }
    }
  })
  const rows:TrendRow[]=[]
  for(const [seriesId,{label,cells}] of Array.from(series)) {
    const {code,id,name,phase,type,kind}=label
    const key=latest.get(code)===label?label.key:'history:'+seriesId
    const points:TrendPoint[]=[]
    for(let i=0;i<snapshots.length;i++) {
      const snapshot=snapshots[i]
      const item=cells.get(i)
      const issue=!snapshot?'Schedule unavailable.':
        snapshot.duplicates.has(code)?'Duplicate P6 activity ID.':
        item?item.issue:snapshot.ids.has(code)?'Activity type differs.':'Milestone absent from this schedule.'
      const date=issue?'':item?.date||''
      points.push({date,issue,actual:!!date&&!!item?.actual,
        delta:days(i===0?date:points[0].date,date),
        change:days(points[i-1]?.date||'',date)})
    }
    rows.push({key,id,name,phase,type,kind,points})
  }
  return rows.sort((a,b)=>order(a.phase,b.phase)||order(a.type,b.type)||order(a.id,b.id)||order(a.kind,b.kind))
}
