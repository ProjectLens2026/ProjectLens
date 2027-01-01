import {normalizeCode,type TrackerRow} from './projectTracker'
import type {ContractDates} from './projectStore'
import {sourceDay} from './sourceScheduleDate'

// All dates are calendar days. Parsing normalized YYYY-MM-DD inputs at UTC
// midnight keeps daylight saving changes out of the window and variance math.
function difference(reference:string, current:string) {
  return reference && current ? (Date.parse(reference)-Date.parse(current))/86400000 : null
}

function referenceDate(row:TrackerRow, key:'bl'|'ls') {
  const comparison=row[key]
  if(!row.unique || comparison.match!=='Matched' || comparison.typeChanged)return ''
  return sourceDay(key==='bl' ? row.base : row.prior)
}

function windows(offsets:(number|null)[]) {
  const within=(days:number)=>offsets.some(n=>n!==null && n>=0 && n<=days)
  return {0:within(0),7:within(7),14:within(14),21:within(21)}
}

function alertFor(row:TrackerRow, day:string, critical:boolean) {
  const current=sourceDay(row.event)
  const contract=row.unique ? sourceDay(row.target) : ''
  const baseline=referenceDate(row,'bl'), previous=referenceDate(row,'ls')
  const deltaContract=difference(contract,current)
  const deltaBaseline=difference(baseline,current)
  const deltaPrevious=difference(previous,current)
  const later=[deltaContract,deltaBaseline,deltaPrevious].some(n=>n!==null && n<0)
  // Keep a due reference visible even when the forecast moved outside the
  // window or is missing. Each milestone is counted once in any given window.
  const currentIn=windows([difference(current,day)])
  const referenceIn=windows([contract,baseline,previous].map(d=>difference(d,day)))
  return {
    row,current,contract,baseline,previous,deltaContract,deltaBaseline,deltaPrevious,
    critical,later,mapped:!!contract,missing:!current,currentIn,referenceIn,
    pastDue:!!(current && day && current<day),
    contractPast:!!(contract && day && contract<day),
    today:currentIn[0] || referenceIn[0],
    next7:currentIn[7] || referenceIn[7],
    next14:currentIn[14] || referenceIn[14],
    next21:currentIn[21] || referenceIn[21],
  }
}

export type MilestoneAlert=ReturnType<typeof alertFor>

function priority(a:MilestoneAlert,b:MilestoneAlert) {
  return Number(b.mapped)-Number(a.mapped) ||
    Number(b.critical)-Number(a.critical) ||
    Number(b.contractPast || b.pastDue)-Number(a.contractPast || a.pastDue) ||
    Number(b.today)-Number(a.today) ||
    (a.contract || a.current || '9999-12-31').localeCompare(b.contract || b.current || '9999-12-31') ||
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

export function alertReason(m:MilestoneAlert,today:string,horizon:7|14|21) {
  const dates=[['Contract',m.contract],['P6',m.current],['Baseline',m.baseline],['Previous',m.previous]]
  const due=dates.filter(([,d])=>d===today)
  if(due.length)return due.map(([label])=>label).join(' / ')+' today'
  if(m.contractPast)return 'Contract date passed'
  if(m.pastDue)return 'P6 date passed'
  if(m.missing)return 'Check P6 date'
  const next=dates.filter(([,d])=>d>today&&(difference(d,today)??Infinity)<=horizon).sort((a,b)=>a[1].localeCompare(b[1]))[0]
  if(next){
    const n=difference(next[1],today)!
    return next[0]+' in '+n+(n===1?' day':' days')
  }
  if(m.later)return m.deltaContract!==null&&m.deltaContract<0?'Beyond contract':
    m.deltaPrevious!==null&&m.deltaPrevious<0?'Later than previous':'Later than baseline'
  return m.critical?'Critical':'Upcoming'
}
