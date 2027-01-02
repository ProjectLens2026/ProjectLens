'use client'

import {useMemo,useState} from 'react'
import Link from 'next/link'
import {openReport} from '@/components/ReportPrint'
import {milestoneAlertReport,reportDate,type AlertSelection} from '@/lib/dashboardPrint'
import {BellRing,ArrowUpRight,ChevronDown,Printer} from 'lucide-react'
import type {Project,ScheduleVersion} from '@/lib/projectStore'
import {displayDate as date,type TrackerRow} from '@/lib/projectTracker'
import {changeLabel,fmt,dayOffset} from '@/lib/projectDashboard'
import {alertReason,milestoneAlerts,milestoneRisks,unlinkedDates,type MilestoneAlert} from '@/lib/dashboardMilestoneAlerts'
import {register,resolveSelection} from '@/lib/milestoneVariance'
import {scheduleDataDate} from '@/lib/versionBrowser'

type Props={
  project:Project; scoped:TrackerRow[]; rows:TrackerRow[]; today:string
  version:ScheduleVersion; base?:ScheduleVersion; prior?:ScheduleVersion
  critical:(r:TrackerRow)=>boolean; rule:string; canEdit:boolean; open:(r:TrackerRow)=>void; follow:(id:string)=>void
}
function source(role:string,v:ScheduleVersion) {
  const name=v.versionLabel||v.fileName||v.id
  const heading=role+' · Data date '+date(scheduleDataDate(v))
  const label=heading+' · '+name
  return {
    label,
    header:<th scope="col" title={v.fileName&&v.fileName!==name?label+' · '+v.fileName:label}>
      {heading}<small>{name}</small></th>
  }
}
function RefDate({value,delta,title,passed}:{value:string;delta:number|null;title:string;passed?:boolean}) {
  return <td data-field={title}>{value?<>{date(value)}
    <small className={delta===null?'':delta<0?'ma-bad':delta>0?'ma-good':''}>{changeLabel(delta)}</small>
    {passed&&<small className="ma-bad">Contract date passed</small>}</>:'—'}</td>
}
export function useDashboardMilestoneAlerts({project,scoped,rows,today,version,base,prior,critical,rule,canEdit,open,follow}:Props) {
  const [only,limit]=useState(''),[mode,select]=useState('soon')
  const [windowDays,span]=useState<7|14|21>(21)
  const [more,expand]=useState(false)
  const [versus,setVersus]=useState<'deltaContract'|'deltaBaseline'|'deltaPrevious'|''>('')
  const settings=project.controlBasis?.milestoneVariance
  const chosen=useMemo(()=>{
    if(!settings?.eventKeys&&!settings?.columns?.length)return null
    return new Set(resolveSelection(register(rows,settings),settings,false).selected.map(m=>m.row.t.task_id))
  },[rows,settings])
  const reminders=useMemo(()=>unlinkedDates(project.contractDates,rows),[project.contractDates,rows])
  const results=useMemo(()=>milestoneAlerts(scoped,today,critical),[scoped,today,critical])
  const risks=useMemo(()=>milestoneRisks(results.all,rows,today,windowDays,critical),[results,rows,today,windowDays,critical])
  const selected=(m:MilestoneAlert)=>!!chosen?.has(m.row.t.task_id)
  const contract=results.mapped.length>0
  const priority=(!contract&&only==='mapped')||(!chosen&&only==='chosen')?'':only
  const all=results.all.filter(m=>priority==='mapped'?m.mapped:priority==='critical'?m.critical:priority==='chosen'?selected(m):true)
  const riskFor=(m:MilestoneAlert)=>risks.get(m.row.t.task_id)
  const buckets=[
    {id:'today',label:'Today',items:all.filter(m=>m.today)},
    {id:'soon',label:'Next '+windowDays+' days',items:all.filter(m=>m.currentIn[windowDays])},
    {id:'past',label:'Past due',items:all.filter(m=>m.pastDue)},
    {id:'risk',label:'At risk',items:all.filter(m=>riskFor(m)).sort((a,b)=>riskFor(a)!.date.localeCompare(riskFor(b)!.date))},
    {id:'later',label:'Moved later',items:all.filter(m=>m.later)},
    {id:'all',label:'All open',items:all}
  ]
  const sources=([
    ['deltaBaseline','Baseline',!!base],
    ['deltaPrevious','Previous update',!!prior],
    ['deltaContract','Contract',results.mapped.length>0]
  ] as const).filter(([, ,on])=>on)
  const moved=mode==='later', risk=mode==='risk'
  const compare=moved&&sources.some(s=>s[0]===versus)?versus:''
  const visible=(buckets.find(b=>b.id===mode)?.items||[]).filter(m=>!compare||(m[compare]??0)<0)
  if(moved){
    const delta=(m:MilestoneAlert)=>compare?m[compare]??0:Math.min(m.deltaBaseline??0,m.deltaPrevious??0,m.deltaContract??0)
    visible.sort((a,b)=>delta(a)-delta(b))
  }
  const end=dayOffset(today,windowDays)
  const unlinkedDue=reminders.filter(m=>m.date<=end)
  const current=source('Selected schedule',version)
  const showRefs=moved||mode==='all'
  const baseline=showRefs&&base&&source('Baseline',base)
  const previous=showRefs&&prior&&source('Previous update',prior)
  const caption=mode==='today'?'Due '+date(today):mode==='soon'?date(today)+' – '+date(end)+' inclusive':
    mode==='past'?'Open before '+date(today)+' in the selected schedule':
    risk?'Past-due work or critical starts and finishes through '+date(end)+'. Verify potential paths.':
    moved?'Change from each reference to the selected schedule in calendar days.':'Open milestones in the selected schedule.'
  // Both print routes use this same filtered and sorted set, independent of
  // the on-screen scroll position and collapsed rows.
  function printData():AlertSelection{
    const label=buckets.find(b=>b.id===mode)?.label||''
    const filter=sources.find(s=>s[0]===compare)?.[1]
    const priorityLabel=priority==='chosen'?'Saved selection':priority==='critical'?'Critical':priority==='mapped'?'Contract':'All milestones'
    const relative=(role:string,value:string,delta:number|null)=>role+' '+(value?reportDate(value)+' · '+changeLabel(delta):'—')
    return {
      label,caption:caption.replace(date(today),reportDate(today)).replace(date(end),reportDate(end)),
      priority:[priorityLabel,filter&&'Compared with '+filter].filter(Boolean).join(' · '),
      references:[baseline&&base&&['Baseline',base.versionLabel||base.fileName||base.id,reportDate(scheduleDataDate(base))].join(' · '),
        previous&&prior&&['Previous update',prior.versionLabel||prior.fileName||prior.id,reportDate(scheduleDataDate(prior))].join(' · ')].filter((s):s is string=>!!s),
      items:visible.map(m=>{
        const r=m.row,driver=risk?riskFor(m):undefined
        return {
          code:r.code,name:r.t.task_name,group:r.phase,date:m.current,timing:alertReason(m,today),
          critical:m.critical,overdue:m.pastDue,action:r.action?.state,
          evidence:[baseline&&relative('Baseline',m.baseline,m.deltaBaseline),
            previous&&relative('Previous update',m.previous,m.deltaPrevious),
            showRefs&&contract&&relative('Contract',m.contract,m.deltaContract),
            driver&&[driver.confirmed?'Driving path':'Potential path',driver.row.code,driver.row.t.task_name,driver.event,reportDate(driver.date)].join(' · ')
          ].filter((s):s is string=>!!s)
        }
      })
    }
  }
  function printAlerts(){
    openReport(milestoneAlertReport({
      project:project.projectId||project.name,version:version.versionLabel||version.fileName||version.id,
      dataDate:reportDate(scheduleDataDate(version)),subtitle:reportDate(today)+' · '+rule
    },printData()))
  }
  const panel=<section id="milestone-alerts" className="ma-card"  aria-label="Milestone alerts" data-navigation-controls>
    <div className="ta-bar">
      <h2><BellRing size={18} aria-hidden/>Milestone alerts</h2>
      <div className="ta-tabs">{buckets.map(b=><button key={b.id} aria-pressed={mode===b.id} onClick={()=>{select(b.id);setVersus('')}}>
        {b.label} <b>{fmt(b.items.length)}</b></button>)}</div>
      <div className="ta-tools">
        <select aria-label="Milestone lookahead" value={windowDays} onChange={e=>{span(Number(e.target.value) as 7|14|21);if(!risk)select('soon')}}>
          {[7,14,21].map(d=><option key={d} value={d}>{d}-day window</option>)}</select>
        <select aria-label="Milestone priority" value={priority} onChange={e=>limit(e.target.value)}>
          <option value="">All milestones</option>
          <option value="critical">Critical ({results.critical.length})</option>
          {contract&&<option value="mapped">Contract ({results.mapped.length})</option>}
          {chosen&&<option value="chosen">Saved selection ({results.all.filter(selected).length})</option>}
        </select>
        <button className="ta-btn" title="Print all matching milestone alerts" onClick={printAlerts}><Printer size={14}/>Print / PDF</button>
        <Link className="ma-link"  href="/dashboard/milestone-variance">Variance <ArrowUpRight size={15}/></Link>
      </div>
    </div>
    {reminders.length>0&&<details className="ma-unlinked">
      <summary>Contract dates to verify · {reminders.length} without a unique P6 match
        {!!unlinkedDue.length&&<strong> · {unlinkedDue.length} dated on or before {date(end)}</strong>}</summary>
      <p>These project dates have no confirmed activity match. Verify completion separately. They are excluded from the alert counts.</p>
      {reminders.map((m,i)=><div key={i}><b>{date(m.date)}</b> · {m.name}{m.group?' · '+m.group:''} {m.date===today?' · Today':m.date<today?' · Date passed':m.date<=end?' · Within window':''}</div>)}
    </details>}
    {moved&&sources.length>1&&<div className="ma-refs ta-tabs">
      <span>Later than</span>
      <button aria-pressed={!compare} onClick={()=>setVersus('')}>Any reference <b>{fmt(all.filter(m=>m.later).length)}</b></button>
      {sources.map(([k,name])=><button key={k} aria-pressed={k===compare} onClick={()=>setVersus(k)}>
        {name} <b>{fmt(all.filter(m=>(m[k]??0)<0).length)}</b>
      </button>)}
    </div>}
    {visible.length?<div className="ma-scroll" data-mode={mode} data-expanded={more} key={[mode,only,windowDays,compare].join('-')}>
      <table aria-label="Open milestone dates and variances">
        <thead><tr><th>Milestone</th><th>Timing</th>{current.header}
          {risk&&<th>Work to check</th>}
          {baseline&&baseline.header}{previous&&previous.header}{showRefs&&contract&&<th>Contract date</th>}
          <th>Team action</th></tr></thead>
        <tbody>{visible.map(m=>{
          const r=m.row,driver=risk?riskFor(m):undefined
          return <tr key={r.t.task_id}>
            <td><button className="ta-activity" title="Open activity and trace paths" onClick={()=>open(r)}>{r.t.task_name||r.code}</button>
              <small>{[r.t.task_code,r.phase!=='Whole project'&&r.phase!=='Unassigned'&&r.phase].filter(Boolean).join(' · ')}
                {m.critical&&<strong title={rule}>Critical</strong>}{m.mapped&&<strong>Contract</strong>}{selected(m)&&<strong>Saved</strong>}</small></td>
            <td><b className={m.today?'ma-now':m.pastDue?'ma-bad':''}>{alertReason(m,today)}</b></td>
            <td data-field={current.label}><b>{date(m.current)}</b></td>
            {driver&&<td className="ma-driver" data-field="Work to check">
              <button className="ta-activity" title="Trace upstream work" onClick={()=>open(driver.row)}>
                {driver.row.code} · {driver.row.t.task_name} ↗</button>
              <small>{driver.confirmed?'Driving path':'Potential path'} · {driver.event} {date(driver.date)}
                <strong className="ma-bad">{driver.date<today?'Past due':'Critical'}</strong></small>
            </td>}
            {baseline&&<RefDate title={baseline.label} value={m.baseline} delta={m.deltaBaseline}/>}
            {previous&&<RefDate title={previous.label} value={m.previous} delta={m.deltaPrevious}/>}
            {showRefs&&contract&&<RefDate title="Contract date" value={m.contract} delta={m.deltaContract} passed={m.contractPast}/>}
            <td>{r.unique&&(r.action||canEdit)?<button className="ma-action" aria-label={'Team action for '+r.code} title={r.action?.note||'Add a team action'}
                onClick={()=>follow(r.t.task_id)}>{r.action?r.action.state+' ↗':'+ Action'}</button>:!r.unique?'Check ID':'—'}</td>
          </tr>
        })}</tbody>
      </table>
    </div>:<div className="ta-empty">{!results.all.length?'No open milestones in this scope.':risk?'No qualifying linked work found.':
      moved&&!sources.length?'No comparison source available.':'No matching milestones.'}
      {!!results.all.length&&<button onClick={()=>{limit('');select('all')}}> Show all open</button>}</div>}
    <div className="ta-footer">
      <span>{fmt(visible.length)} shown · {caption}{!visible.length&&' · '+current.label}</span>
      {visible.length>3&&<button onClick={()=>expand(v=>!v)} aria-expanded={more}>{more?'Compact view':'Expand list'} <ChevronDown size={13}/></button>}
    </div>
  </section>
  return {panel,printData}
}
