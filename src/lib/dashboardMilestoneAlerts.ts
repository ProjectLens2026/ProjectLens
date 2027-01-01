import {candidate,days,isMilestone,normalizeCode,type TrackerRow} from './projectTracker'
import type {ContractDates} from './projectStore'
import {sourceDay} from './sourceScheduleDate'

// All dates are calendar days. Parsing normalized YYYY-MM-DD inputs at UTC
// midnight keeps daylight saving changes out of the window and variance math.
function referenceDate(row:TrackerRow, key:'bl'|'ls') {
  const comparison=row[key]
  if(!row.unique || comparison.match!=='Matched' || comparison.typeChanged)return ''
  return sourceDay(key==='bl' ? row.base : row.prior)
}

function windows(offset:number|null) {
  const within=(n:number)=>offset!==null && offset>=0 && offset<=n
  return {0:within(0),7:within(7),14:within(14),21:within(21)}
}

function alertFor(row:TrackerRow, day:string, critical:boolean) {
  const current=sourceDay(row.event)
  const contract=row.unique ? sourceDay(row.target) : ''
  const baseline=referenceDate(row,'bl'), previous=referenceDate(row,'ls')
  const deltaContract=days(contract,current)
  const deltaBaseline=days(baseline,current)
  const deltaPrevious=days(previous,current)
  const later=[deltaContract,deltaBaseline,deltaPrevious].some(n=>n!==null && n<0)
  // References explain movement. Only this submission determines the daily list.
  const currentIn=windows(days(current,day))
  return {
    row,current,contract,baseline,previous,deltaContract,deltaBaseline,deltaPrevious,
    critical,later,mapped:!!contract,missing:!current,currentIn,
    pastDue:!!(current && day && current<day),
    contractPast:!!(contract && day && contract<day),
    today:currentIn[0], next7:currentIn[7], next14:currentIn[14], next21:currentIn[21],
  }
}

export type MilestoneAlert=ReturnType<typeof alertFor>

function priority(a:MilestoneAlert,b:MilestoneAlert) {
  return (a.current || '9999-12-31').localeCompare(b.current || '9999-12-31') ||
    Number(b.critical)-Number(a.critical) || Number(b.mapped)-Number(a.mapped) ||
    a.row.code.localeCompare(b.row.code,undefined,{numeric:true})
}

export function milestoneAlerts(rows:readonly TrackerRow[], today:string, isCritical:(row:TrackerRow)=>boolean) {
  const day=sourceDay(today)
  const all=rows.filter(r=>r.milestone && !r.complete)
    .map(r=>alertFor(r,day,isCritical(r))).sort(priority)
  return {
    all, pastDue:all.filter(m=>m.pastDue), today:all.filter(m=>m.today),
    next7:all.filter(m=>m.next7), next14:all.filter(m=>m.next14), next21:all.filter(m=>m.next21),
    later:all.filter(m=>m.later), contractPast:all.filter(m=>m.contractPast),
    critical:all.filter(m=>m.critical), mapped:all.filter(m=>m.mapped), missing:all.filter(m=>m.missing),
  }
}

// A contract date without a single mapped P6 activity is still useful for
// follow-up. Never use a fuzzy name, a contract term or a nearby WBS as proof.

export function unlinkedDates(dates:ContractDates|undefined,rows:readonly TrackerRow[]) {
  const linked=new Set(rows.filter(r=>r.unique&&r.target).map(r=>r.code))
  const entries=dates?.contractMilestones||[]
  const datesToCheck=entries.filter(m=>!linked.has(normalizeCode(m.mappedActivityCode))).map(m=>({
    name:m.name||m.acronym||m.mappedActivityCode||'Contract milestone',
    date:sourceDay(m.currentDate)||sourceDay(m.date), group:m.phaseOrArea||''
  }))
  const completion=[
    {name:'Substantial completion',date:sourceDay(dates?.currentSubstantialCompletion)||sourceDay(dates?.substantialCompletion),group:''},
    {name:'Final completion',date:sourceDay(dates?.currentFinalCompletion)||sourceDay(dates?.originalContractCompletion),group:''}
  ]
  for(const d of completion)if(d.date&&!entries.some(m=>
    normalizeCode(m.name)===normalizeCode(d.name)&&(sourceDay(m.currentDate)||sourceDay(m.date))===d.date))datesToCheck.push(d)
  return datesToCheck.filter(m=>m.date).sort((a,b)=>a.date.localeCompare(b.date))
}

export function alertReason(m:MilestoneAlert,today:string) {
  const n=days(m.current,sourceDay(today))
  if(n===null)return 'Check date'
  if(!n)return 'Due today'
  const length=Math.abs(n)+(Math.abs(n)===1?' day':' days')
  return n<0?length+' past due':'Due in '+length
}

type WorkEvent={row:TrackerRow; event:'Start'|'Finish'; date:string}
type RiskEvidence=WorkEvent & {confirmed:boolean}

// Show one actionable upstream event per milestone. Traverse the selected
// submission's full network, even when the milestone list is filtered by WBS.
// An exported driving path wins over a closer, inferred path. Within a pass,
// breadth-first search favors the nearest work, then the earliest date.
export function milestoneRisks(alerts:readonly MilestoneAlert[], rows:readonly TrackerRow[],
                               today:string, horizon:7|14|21, isCritical:(r:TrackerRow)=>boolean) {
  const day=sourceDay(today)
  const evidence=new Map<string,RiskEvidence>()
  if(!day)return evidence
  const upcoming=new Set(alerts.filter(m=>m.current>=day).map(m=>m.row.t.task_id))
  if(!upcoming.size)return evidence
  const pending=new Map<string,TrackerRow>()
  const work:WorkEvent[]=[]
  for(const row of rows) {
    if(row.complete||row.t.act_end_date||row.status==='Review'||!row.t.task_id)continue
    pending.set(row.t.task_id,row)
    if(row.milestone)continue
    const check=(event:WorkEvent['event'],date:string)=>{
      const distance=days(sourceDay(date),day)
      if(distance!==null && (distance<0 || (distance<=horizon && isCritical(row))))
        work.push({row,event,date})
    }
    if(row.status==='Not started'&&!row.t.act_start_date)check('Start',row.start)
    check('Finish',row.finish)
  }
  work.sort((a,b)=>a.date.localeCompare(b.date)||a.row.code.localeCompare(b.row.code))
  for(const confirmed of [true,false]) {
    const seen=new Set<string>()
    const queue=work.map(item=>({node:item.row,viaStart:item.event==='Start',item}))
    for(let i=0;i<queue.length;i++) {
      const {node,viaStart,item}=queue[i]
      // A finish constraint cannot establish a path to a start-side successor.
      const key=(viaStart?'S':'F')+node.t.task_id
      if(seen.has(key))continue
      seen.add(key)
      for(const link of node.succs) {
        if(!link.task||!candidate(link)||(confirmed&&link.status!=='Driving'))continue
        if(!/^[FS][FS]$/.test(link.type)||(!viaStart&&link.type[0]==='S'))continue
        const next=pending.get(link.id)
        if(!next||link.id===node.t.task_id)continue
        const start=link.type[1]==='S'||isMilestone(next.t)
        if(start&&(next.t.act_start_date||next.status==='In progress'))continue
        if(upcoming.has(link.id)&&!evidence.has(link.id))evidence.set(link.id,{...item,confirmed})
        queue.push({node:next,viaStart:start,item})
      }
    }
  }
  return evidence
}
