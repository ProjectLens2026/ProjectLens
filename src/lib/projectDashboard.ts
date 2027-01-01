import type {TrackerRow,Tracker} from './projectTracker'
import {isMilestone,days,displayDate} from './projectTracker'
import type {WbsTree} from './trackerWbs'
import type {XERAnalysis} from './xerParser'

export const fmt=(n:number)=>n.toLocaleString('en-US')
export function dayOffset(iso:string,n:number){
  const d=new Date(iso+'T00:00:00Z')
  d.setUTCDate(d.getUTCDate()+n)
  return d.toISOString().slice(0,10)
}
export function localDay(){
  const d=new Date()
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
export function criticalRule(a:XERAnalysis){
  const type=a.projectSettings?.critical_path_type || ''
  const value=String(a.projectSettings?.critical_drtn_hr_cnt??'').trim()
  const threshold=value&&Number.isFinite(Number(value))?Number(value):0
  if(/long/i.test(type))return {
    label:'Open activities on the exported longest path',
    check:(r:TrackerRow)=>!r.complete&&r.t.driving_path_flag==='Y',
    known:(r:TrackerRow)=>/^[YN]$/.test(r.t.driving_path_flag||'')
  }
  return {
    label:threshold===0?'Open activities with zero or negative total float':'Open activities with total float ≤ '+threshold+' h',
    check:(r:TrackerRow)=>!r.complete&&r.tf!==null&&Number(r.t.total_float_hr_cnt)<=threshold,
    known:(r:TrackerRow)=>r.tf!==null
  }
}
export function dashboardSections(tree:WbsTree,rows:TrackerRow[]){
  const byId=new Map<string,string>(), labels=new Map<string,string>()
  const root=tree.roots.length===1?tree.nodes.get(tree.roots[0]):null
  for(const r of rows){
    const leaf=tree.nodes.get(tree.byTask.get(r.t.task_id)||'')
    const key=leaf?.trail[root&&leaf.trail[0]===root.id&&leaf.trail.length>1?1:0]
    const node=key?tree.nodes.get(key):null
    const id=node?.id||'@none'
    byId.set(r.t.task_id,id)
    if(!labels.has(id))labels.set(id,node?.name||node?.code||'Unassigned WBS')
  }
  const seen=new Set<string>(),dupe=new Set<string>()
  labels.forEach(label=>{if(seen.has(label))dupe.add(label);seen.add(label)})
  labels.forEach((v,k)=>{if(dupe.has(v))labels.set(k,v+' · '+(tree.nodes.get(k)?.code||k))})
  return {byId,labels}
}
export type SectionIndex=ReturnType<typeof dashboardSections>
export const byFloat=(a:TrackerRow,b:TrackerRow)=>(a.tf??Infinity)-(b.tf??Infinity)||a.code.localeCompare(b.code)
const byEvent=(a:TrackerRow,b:TrackerRow)=>(a.event||'9999').localeCompare(b.event||'9999')||byFloat(a,b)
export const eventIn=(value:string,start:string,end:string)=>!!value&&value>=start&&value<=end
export function dashboardWindow(period:string,today:string,custom:string) {
  const days=period==='week'?7:period==='fortnight'?14:period==='threeWeeks'?21:0
  const start=period==='tomorrow'?dayOffset(today,1):period==='custom'&&custom?custom:today
  return {start,end:days?dayOffset(start,days):start,days}
}
const spans=(r:TrackerRow,start:string,end:string)=>
  (r.start||r.finish)<=end && (r.finish||r.start)>=start

// Same initial tolerance as the multiple float paths view. Use unrounded hours
// so a short positive float does not get rounded to zero and flagged critical.
export const defaultNearDays=5
type SectionHealth={
  id:string; name:string; open:TrackerRow[]; critical:TrackerRow[]; near:TrackerRow[]
  noncritical:TrackerRow[]; unknown:TrackerRow[]; period:TrackerRow[]
}
export function sectionHealth(rows:TrackerRow[],index:SectionIndex,start:string,end:string,limit=defaultNearDays) {
  const groups=new Map<string,SectionHealth>()
  for(const row of rows){
    if(row.complete)continue
    const id=index.byId.get(row.t.task_id)??'@none'
    let group=groups.get(id)
    if(!group){
      group={id,name:index.labels.get(id)||'Unassigned WBS',open:[],critical:[],near:[],noncritical:[],unknown:[],period:[]}
      groups.set(id,group)
    }
    group.open.push(row)
    const raw=String(row.t.total_float_hr_cnt??'').trim()
    const hours=raw?Number(raw):NaN
    if(!Number.isFinite(hours)||row.tf===null)group.unknown.push(row)
    else if(hours<=0){
      group.critical.push(row)
      if(spans(row,start,end))group.period.push(row)
    }else if(hours<=limit*row.dayHours)group.near.push(row)
    else group.noncritical.push(row)
  }
  return Array.from(groups.values()).sort((a,b)=>b.critical.length-a.critical.length||
    b.open.length-a.open.length||a.name.localeCompare(b.name))
}
export function rollup(rows:TrackerRow[],index:SectionIndex,a:XERAnalysis,start:string,end:string){
  const rule=criticalRule(a)
  const open=rows.filter(r=>!r.complete),completed=rows.filter(r=>r.complete)
  // Activity spans include intervening dates, with one dated event for one-sided milestones.
  const active=open.filter(r=>spans(r,start,end))
  const starts=active.filter(r=>eventIn(r.start,start,end))
  const finishes=active.filter(r=>eventIn(r.finish,start,end))
  const critical=open.filter(rule.check),windowCritical=active.filter(rule.check)
  const focus=windowCritical.filter(r=>eventIn(r.start,start,end)||eventIn(r.finish,start,end)).sort(byFloat)
  const milestones=open.filter(r=>r.milestone).sort(byEvent)
  const atRisk=milestones.filter(r=>r.tf!==null&&Number(r.t.total_float_hr_cnt)<0)
  const relationships=Array.isArray(a.traceRelationships)&&a.traceRelationships.length>0
  const verify=relationships?open.filter(r=>r.ready&&!isMilestone(r.t)):[]
  const missing=relationships?open.filter(r=>!r.preds.length):[]
  const unresolved=open.filter(r=>r.preds.some(p=>!p.task))
  const unknownFloat=open.filter(r=>!rule.known(r))
  const riskUnknown=milestones.filter(r=>r.tf===null)
  const sections=new Map<string,{id:string;name:string;all:TrackerRow[];period:TrackerRow[]}>()
  for(const r of rows){
    const id=index.byId.get(r.t.task_id)!
    if(!sections.has(id))sections.set(id,{id,name:index.labels.get(id)!,all:[],period:[]})
  }
  for(const r of critical)sections.get(index.byId.get(r.t.task_id)!)!.all.push(r)
  for(const r of windowCritical)sections.get(index.byId.get(r.t.task_id)!)!.period.push(r)
  const groups=Array.from(sections.values()).filter(s=>s.all.length).sort((a,b)=>b.all.length-a.all.length||a.name.localeCompare(b.name))
  const next=Array.from({length:7},(_,i)=>{
    const date=dayOffset(start,i+(start===end?1:0))
    const first=open.filter(r=>r.start===date),last=open.filter(r=>r.finish===date)
    return {date,starts:first.length,finishes:last.length,first,last,criticalEnds:last.filter(rule.check)}
  })
  const busiest=next.slice().sort((a,b)=>b.criticalEnds.length-a.criticalEnds.length||b.finishes-a.finishes)[0]
  return {open,completed,active,starts,finishes,critical,windowCritical,focus,milestones,atRisk,verify,missing,unresolved,
    unknownFloat,riskUnknown,rule,groups,next,busiest,relationships}
}
export type CompareKey='bl'|'ls'
export function movement(rows:TrackerRow[],key:CompareKey){
  const matches=rows.filter(r=>r[key].match==='Matched'&&r[key].deltaEvent!==null)
  const events=matches.map(r=>({before:key==='bl'?r.base:r.prior,after:r.event}))
  const later=matches.filter(r=>r[key].deltaEvent!<0)
  const earlier=matches.filter(r=>r[key].deltaEvent!>0)
  const same=matches.filter(r=>r[key].deltaEvent===0)
  const added=rows.filter(r=>r[key].match==='New ID')
  const excluded=rows.filter(r=>r[key].match==='Ambiguous'||r[key].match==='Matched'&&r[key].deltaEvent===null)
  const latest=rows.filter(r=>r.milestone&&r.event).sort(byEvent).pop()
  return {events,later,earlier,same,added,excluded,matches,latest}
}
export function changeLabel(delta:number|null){
  if(delta===null)return '—'
  if(!delta)return 'On date'
  return fmt(Math.abs(delta))+' d '+(delta<0?'later':'earlier')
}
export function ageLabel(dd:string,today:string){
  if(!dd)return 'Schedule data date unavailable'
  const n=days(today,dd)!
  return 'Data date '+displayDate(dd)+(n>0?' · '+fmt(n)+' '+(n===1?'day':'days')+' old':n<0?' · future date':' · today')
}
export type DashboardList={title:string;subtitle:string;rows:TrackerRow[];removed?:Tracker['absent']}
