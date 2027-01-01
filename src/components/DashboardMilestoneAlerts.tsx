'use client'

import {useMemo,useState} from 'react'
import Link from 'next/link'
import {BellRing,ArrowUpRight,ChevronDown} from 'lucide-react'
import type {Project,ScheduleVersion} from '@/lib/projectStore'
import {displayDate as date,type TrackerRow} from '@/lib/projectTracker'
import {changeLabel,fmt,dayOffset} from '@/lib/projectDashboard'
import {alertReason,milestoneAlerts,unlinkedDates,type MilestoneAlert} from '@/lib/dashboardMilestoneAlerts'
import {register} from '@/lib/milestoneVariance'

type Props={
  project:Project; scoped:TrackerRow[]; rows:TrackerRow[]; today:string; base?:ScheduleVersion; prior?:ScheduleVersion
  critical:(r:TrackerRow)=>boolean; rule:string; canEdit:boolean; open:(r:TrackerRow)=>void; follow:(id:string)=>void
}
const versionName=(v?:ScheduleVersion)=>v?.versionLabel||v?.fileName||'Unavailable'
function RefDate({value,delta,title}:{value:string;delta:number|null;title:string}) {
  return <td data-field={title}>{value?<>{date(value)}
    <small className={delta===null?'':delta<0?'ma-bad':delta>0?'ma-good':''}>{changeLabel(delta)}</small></>:'—'}</td>
}
export default function DashboardMilestoneAlerts({project,scoped,rows,today,base,prior,critical,rule,canEdit,open,follow}:Props) {
  const [only,limit]=useState(''),[mode,select]=useState('priority')
  const [windowDays,span]=useState<7|14|21>(21)
  const [more,expand]=useState(false)
  const [versus,setVersus]=useState<'deltaContract'|'deltaBaseline'|'deltaPrevious'|''>('')
  const settings=project.controlBasis?.milestoneVariance
  const chosen=useMemo(()=>{
    if(!settings?.eventKeys&&!settings?.columns?.length)return null
    const exact=settings.eventKeys?new Set(settings.eventKeys):null
    const columns=new Set(settings.columns)
    return new Set(register(rows,settings).all.filter(m=>exact?exact.has(m.key):columns.has(m.type)).map(m=>m.row.t.task_id))
  },[rows,settings])
  const reminders=useMemo(()=>unlinkedDates(project.contractDates,rows),[project.contractDates,rows])
  const results=useMemo(()=>milestoneAlerts(scoped,today,critical),[scoped,today,critical])
  const selected=(m:MilestoneAlert)=>!!chosen?.has(m.row.t.task_id)
  const all=results.all.filter(m=>only==='mapped'?m.mapped:only==='critical'?m.critical:only==='chosen'?selected(m):true)
  const upcoming=(m:MilestoneAlert)=>m.currentIn[windowDays]||m.referenceIn[windowDays]
  const passed=(m:MilestoneAlert)=>m.pastDue||m.contractPast
  const risk=(m:MilestoneAlert)=>m.mapped||m.critical||selected(m)
  const priority=all.filter(m=>upcoming(m)||passed(m)||m.later||m.missing)
  const buckets=[
    {id:'priority',label:'Alerts',items:priority},
    {id:'today',label:'Today',items:all.filter(m=>m.today)},
    {id:'soon',label:'Next '+windowDays+' days',items:all.filter(upcoming)},
    {id:'later',label:'Moved later',items:all.filter(m=>m.later)},
    {id:'past',label:'Past due',items:all.filter(passed)},
    {id:'all',label:'All open',items:all}
  ]
  const weight=(m:MilestoneAlert)=>m.today?0:passed(m)&&m.mapped?1:upcoming(m)&&risk(m)?2:
    m.mapped&&m.later?3:passed(m)?4:upcoming(m)?5:m.missing?6:7
  const sources=([
    ['deltaContract','Contract',results.mapped.length>0],
    ['deltaBaseline','Baseline',!!base],
    ['deltaPrevious','Previous update',!!prior]
  ] as const).filter(([, ,on])=>on)
  const compare=mode==='later'&&sources.length>1&&sources.some(s=>s[0]===versus)?versus:''
  const visible=(buckets.find(b=>b.id===mode)?.items||[]).filter(m=>!compare||(m[compare]??0)<0).sort((a,b)=>
    (compare?(a[compare]??0)-(b[compare]??0):0)||
    weight(a)-weight(b)||Number(b.mapped)-Number(a.mapped)||Number(selected(b))-Number(selected(a))||Number(b.critical)-Number(a.critical))
  const end=dayOffset(today,windowDays)
  const unlinkedDue=reminders.filter(m=>m.date<=end)
  const cols={contract:results.mapped.length>0,baseline:!!base,previous:!!prior}
  const showTable=visible.length>0
  return <section className="ma-card" aria-label="Milestone alerts" data-navigation-controls>
    <div className="ta-bar">
      <h2><BellRing size={18} aria-hidden/>Milestone alerts</h2>
      <div className="ta-tabs">{buckets.map(b=><button key={b.id} aria-pressed={mode===b.id} onClick={()=>{select(b.id);setVersus('')}}>
        {b.label} <b>{fmt(b.items.length)}</b></button>)}</div>
      <div className="ta-tools">
        <select aria-label="Milestone lookahead" value={windowDays} onChange={e=>{span(Number(e.target.value) as 7|14|21);select('soon')}}>
          {[7,14,21].map(d=><option key={d} value={d}>{d}-day window</option>)}</select>
        <select aria-label="Milestone priority" value={only} onChange={e=>{limit(e.target.value);select('all')}}>
          <option value="">All milestones</option>
          <option value="critical">Critical ({results.critical.length})</option>
          {cols.contract&&<option value="mapped">Contract ({results.mapped.length})</option>}
          {chosen&&<option value="chosen">Saved selection ({results.all.filter(selected).length})</option>}
        </select>
        <Link className="ma-link" href="/dashboard/milestone-variance">Variance <ArrowUpRight size={15}/></Link>
      </div>
    </div>
    {reminders.length>0&&<details className="ma-unlinked">
      <summary>Contract dates to verify · {reminders.length} without a unique P6 match
        {!!unlinkedDue.length&&<strong> · {unlinkedDue.length} dated on or before {date(end)}</strong>}</summary>
      <p>These project dates have no confirmed activity match. Verify completion separately. They are excluded from the alert counts.</p>
      {reminders.map((m,i)=><div key={i}><b>{date(m.date)}</b> · {m.name}{m.group?' · '+m.group:''} {m.date===today?' · Today':m.date<today?' · Date passed':m.date<=end?' · Within window':''}</div>)}
    </details>}
    {mode==='later'&&sources.length>1&&<div className="ma-refs ta-tabs">
      <span>Later than</span>
      <button aria-pressed={!compare} onClick={()=>setVersus('')}>Any reference <b>{fmt(all.filter(m=>m.later).length)}</b></button>
      {sources.map(([k,name])=><button key={k} aria-pressed={k===compare} onClick={()=>setVersus(k)}>
        {name} <b>{fmt(all.filter(m=>(m[k]??0)<0).length)}</b>
      </button>)}
    </div>}
    {showTable?<div className="ma-scroll" data-expanded={more} key={[mode,only,windowDays,compare].join('-')}>
      <table aria-label="Open milestone dates and variances">
        <thead><tr><th>Milestone</th><th>Follow-up</th><th>P6 forecast</th>
          {cols.contract&&<th>Contract</th>}{cols.baseline&&<th title={versionName(base)}>Baseline</th>}
          {cols.previous&&<th title={versionName(prior)}>Previous update</th>}<th>Team action</th></tr></thead>
        <tbody>{visible.map(m=>{
          const r=m.row
          return <tr key={r.t.task_id}>
            <td><button className="ta-activity" title="Open activity and trace paths" onClick={()=>open(r)}>{r.t.task_name||r.code}</button>
              <small>{[r.t.task_code,r.phase!=='Whole project'&&r.phase!=='Unassigned'&&r.phase].filter(Boolean).join(' · ')}
                {m.critical&&<strong title={rule}>Critical</strong>}{m.mapped&&<strong>Contract</strong>}{selected(m)&&<strong>Saved</strong>}</small></td>
            <td><b className={m.today?'ma-now':passed(m)||m.later?'ma-bad':''}>{alertReason(m,today,windowDays)}</b>
              {m.missing&&<small>Forecast unavailable</small>}</td>
            <td data-field="P6 forecast"><b>{date(m.current)}</b></td>
            {cols.contract&&<RefDate title="Contract" value={m.contract} delta={m.deltaContract}/>}
            {cols.baseline&&<RefDate title="Baseline" value={m.baseline} delta={m.deltaBaseline}/>}
            {cols.previous&&<RefDate title="Previous update" value={m.previous} delta={m.deltaPrevious}/>}
            <td>{r.unique&&(r.action||canEdit)?<button className="ma-action" aria-label={'Team action for '+r.code} title={r.action?.note||'Add a team action'}
                onClick={()=>follow(r.t.task_id)}>{r.action?r.action.state+' ↗':'+ Action'}</button>:!r.unique?'Check ID':'—'}</td>
          </tr>
        })}</tbody>
      </table>
    </div>:<div className="ta-empty">{results.all.length?'No matching milestones.':'No open milestones in this scope.'}
      {!!results.all.length&&<button onClick={()=>{limit('');select('all')}}> Show all open</button>}</div>}
    <div className="ta-footer">
      <span>{fmt(visible.length)} shown · Window from {date(today)} to {date(end)} includes P6 and reference dates. Changes use calendar days.</span>
      {visible.length>3&&<button onClick={()=>expand(v=>!v)} aria-expanded={more}>{more?'Compact view':'Expand list'} <ChevronDown size={13}/></button>}
    </div>
  </section>
}
