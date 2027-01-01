// The free workspace stores only the fields used by the two schedule snapshots.
// A P6 task_id can change on import. An MS Project outline number can change
// when the WBS is rearranged. Compare task_code and Task UID, respectively.
import { parseXER } from './xerParser'
import { parseMSProjectXML } from './msProjectXmlParser'
import { sourceDay } from './sourceScheduleDate'
import { normalizeCode, startDay, finishDay } from './projectTracker'
import { calendarDayDifference } from './calendarDate'

type Activity = {
  id:string; name:string; start:string; finish:string
  kind:'start'|'finish'|'task'
  status:'open'|'active'|'done'|'unknown'
  critical:boolean|null
}

export type Snapshot = { version:1; file:string; source:'XER'|'XML'; date:string; rows:Activity[] }
export type StarterProject = {
  user_id:string; project_name:string; baseline:Snapshot; latest:Snapshot|null; updated_at:string
}

export function validSnapshot(data:unknown):data is Snapshot {
  const value = data as Snapshot
  const date = (s:unknown) => typeof s==='string' && (!s || sourceDay(s)===s)
  return value?.version===1 && typeof value.file==='string' && ['XML','XER'].includes(value.source)
    && date(value.date) && Array.isArray(value.rows) && value.rows.length>0 && value.rows.length<=50000
    && value.rows.every(r=>r && typeof r.id==='string' && typeof r.name==='string' && date(r.start) && date(r.finish)
      && ['start','finish','task'].includes(r.kind) && ['open','active','done','unknown'].includes(r.status)
      && (r.critical===null || typeof r.critical==='boolean'))
}

// The common XML parser currently maps missing slack to a large default.
// Recover presence from the source so unreported criticality remains unknown.
// Check internal task keys before the shared parsers can collapse duplicates.
function xmlChecks(text:string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error('Use a Microsoft Project XML export without document type or entity declarations.')
  const root=new DOMParser().parseFromString(text,'application/xml').documentElement
  const get=(el:Element, key:string)=>Array.from(el.children).find(child=>child.localName===key)
  const value=(el:Element,key:string)=>get(el,key)?.textContent?.trim()||''
  const tasks=get(root,'Tasks')
  const flags=new Map<string,boolean|null>()
  if(tasks)for(const task of Array.from(tasks.children)){
    if(task.localName!=='Task')continue
    const uid=value(task,'UID')
    if(uid==='0')continue
    if(!uid || flags.has(uid))throw new Error('The XML has missing or repeated task UIDs. Check the export and try again.')
    const slack=value(task,'TotalSlack'), flag=value(task,'Critical')
    flags.set(uid,slack && Number.isFinite(Number(slack)) ? Number(slack)<=0 :
      /^(1|true|yes)$/i.test(flag)?true:/^(0|false|no)$/i.test(flag)?false:null)
  }
  return {flags, date:sourceDay(value(root,'StatusDate'))}
}

function checkXerKeys(text:string) {
  let table='', field=-1, projects=0
  const ids=new Set<string>()
  for(const line of text.split(/\r?\n/)){
    if(line.startsWith('%T')){table=line.split('\t')[1]?.trim();field=-1}
    if(table==='PROJECT'&&line.startsWith('%R')&&++projects>1)
      throw new Error('This export includes multiple projects. Export just one project in a single XER file.')
    if(table!=='TASK')continue
    if(line.startsWith('%F'))field=line.trim().split('\t').indexOf('task_id')
    if(line.startsWith('%R')){
      const id=line.split('\t')[field]?.trim()
      if(!id || ids.has(id))throw new Error('Missing or duplicate internal task IDs. Re-export one project from P6.')
      ids.add(id)
    }
  }
  if(!ids.size)throw new Error('No tasks found. Choose a Primavera P6 XER export.')
}

export function readStarterSchedule(file:string, text:string) {
  if(/\.mpp$/i.test(file))throw new Error('Microsoft Project files must be exported as XML. Choose File → Save As → XML and upload the .xml copy.')
  const xml=/\.xml$/i.test(file)
  if(!xml&&!/\.xer$/i.test(file))throw new Error('Choose a P6 XER or Microsoft Project XML file.')
  if(text.includes('\0'))throw new Error('Please export this schedule in UTF-8 format.')
  if(!xml)checkXerKeys(text)
  const xmlInfo=xml?xmlChecks(text):null
  const parsed=xml ? parseMSProjectXML(text) : parseXER(text)
  if(!parsed.tablesPresent?.includes('PROJECT') || (!xml&&!Object.keys(parsed.projectSettings).length))
    throw new Error('Missing project details. Export one project at a time.')
  const rows:Activity[]=[]
  for(const t of Object.values(parsed.tasks)){
    if(t.task_type==='TT_WBS')continue
    const id=xml?t.task_id.replace(/^MSP-TASK-/,''):(t.task_code||'').trim()
    const start=startDay(t), finish=finishDay(t)
    const kind=t.task_type==='TT_StartMile'||t.task_type==='TT_Mile'?'start':t.task_type==='TT_FinMile'?'finish':'task'
    const status=t.status_code==='TK_Complete'||sourceDay(t.act_end_date)|| (kind==='start'&&sourceDay(t.act_start_date))?'done':
      t.status_code==='TK_Active'||sourceDay(t.act_start_date)?'active':t.status_code==='TK_NotStart'?'open':'unknown'
    const raw=(t.total_float_hr_cnt||'').trim()
    const critical=xmlInfo ? xmlInfo.flags.get(id)??null : raw && Number.isFinite(Number(raw))?Number(raw)<=0:null
    rows.push({id,name:t.task_name?.trim()||'Untitled activity',kind,status,critical,start,finish})
  }
  if(!rows.length||!rows.some(r=>r.id&&(r.start||r.finish)))
    throw new Error('No dated activities with IDs found. Verify the export includes activity IDs and schedule dates.')
  const snapshot:Snapshot={version:1, file, source:xml?'XML':'XER', date:xmlInfo?.date??sourceDay(parsed.dataDate), rows}
  if(rows.length>50000 || new TextEncoder().encode(JSON.stringify(snapshot)).length>6*1024*1024)
    throw new Error('This schedule exceeds the free dashboard size limit. Contact CPMreview for help with large schedules.')
  const project=(parsed.projectName.trim()||file.replace(/\.(xer|xml)$/i,'')).slice(0,120)
  return {snapshot,project}
}

const key=(r:Activity)=>normalizeCode(r.id)
function byId(data:Snapshot){
  const index=new Map<string,Activity|null>()
  for(const row of data.rows){
    const id=key(row)
    if(id)index.set(id,index.has(id)?null:row)
  }
  return index
}
const open=(r:Activity)=>r.status==='open'||r.status==='active'
const milestone=(r:Activity)=>r.kind!=='task'
const event=(r:Activity)=>r.kind==='start'?r.start:r.finish
type Change={row:Activity; before:string; after:string; days:number}
export function compareStarter(baseline:Snapshot,latest:Snapshot){
  if(latest.source!==baseline.source)throw new Error('Upload the same file format as the baseline so activity IDs can be compared.')
  const base=byId(baseline), current=byId(latest)
  const moved:Change[]=[]
  let overlap=0, added=0, removed=0, review=0, matched=0
  for(const row of latest.rows){
    const id=key(row), original=base.get(id)
    if(original && current.get(id))overlap++
    if(!milestone(row) || row.status==='done')continue
    if(!id || !current.get(id) || original===null || !open(row)){review++;continue}
    if(!original){added++;continue}
    if(original.kind!==row.kind){review++;continue}
    const before=event(original), after=event(row)
    const days=calendarDayDifference(before,after)
    if(days===null){review++;continue}
    matched++
    if(days>0)moved.push({row,before,after,days})
  }
  for(const row of baseline.rows){
    if(milestone(row)&&base.get(key(row))&&!current.has(key(row)))removed++
  }
  moved.sort((a,b)=>b.days-a.days||a.after.localeCompare(b.after)||a.row.id.localeCompare(b.row.id))
  return {overlap,matched,added,removed,review,delays:moved.length,top:moved.slice(0,5)}
}

export function checkUpdate(project:StarterProject,next:Snapshot){
  const diff=compareStarter(project.baseline,next)
  if(!diff.overlap)throw new Error('No unique activity IDs match the baseline. Choose an update for this project.')
  const previous=project.latest?.date||project.baseline.date
  if(previous&&next.date&&next.date<previous)
    throw new Error('The data date is earlier than the schedule on file. Choose a newer update.')
  return diff
}

type PlanEvent={row:Activity; date:string; label:'Start'|'Finish'}
export function starterWindow(data:Snapshot,today:string){
  const end=new Date(today+'T00:00:00Z')
  end.setUTCDate(end.getUTCDate()+13)
  const last=end.toISOString().slice(0,10)
  const events:PlanEvent[]=[]
  let unknown=0
  for(const row of data.rows){
    if(row.status==='unknown'){unknown++;continue}
    if(!open(row))continue
    if(row.status==='open'&&row.start>=today&&row.start<=last)events.push({row,date:row.start,label:'Start'})
    if(row.finish>=today&&row.finish<=last)events.push({row,date:row.finish,label:'Finish'})
  }
  events.sort((a,b)=>a.date.localeCompare(b.date)||Number(b.row.critical)-Number(a.row.critical)||a.label.localeCompare(b.label)||a.row.id.localeCompare(b.row.id))
  const critical=events.filter(e=>e.date===today&&e.row.critical===true)
  return {events,last,critical,unknown}
}
