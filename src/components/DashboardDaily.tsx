'use client'

import {useMemo,useState} from 'react'
import Link from 'next/link'
import {ArrowUpRight,GitFork} from 'lucide-react'
import {displayDate as date,type TrackerRow} from '@/lib/projectTracker'
import {defaultNearDays,eventIn,fmt,sectionHealth,type SectionIndex} from '@/lib/projectDashboard'

type DailyProps={
  rows:TrackerRow[]; start:string; end:string; caption:string; today:boolean
  select:(title:string,rows:TrackerRow[],subtitle?:string)=>void
}
type EventProps=DailyProps & {
  source:string; dd:string; rule:string; unavailable:boolean; canEdit:boolean
  open:(r:TrackerRow)=>void; follow:(id:string)=>void
}
function floatText(row:TrackerRow){
  if(row.tf===null)return '—'
  const raw=Number(row.t.total_float_hr_cnt)
  if(row.tf===0&&raw!==0)return raw<0?'−'+Math.abs(raw)+' h':raw+' h'
  return row.tf+' d'
}
export function CriticalEvents({rows,start,end,caption,today,source,dd,rule,unavailable,select,open,follow,canEdit}:EventProps){
  const [expanded,expand]=useState(false)
  const dates=source+' · Data date '+date(dd)
  const title=today?'Today’s critical starts and finishes':'Critical starts and finishes'
  const full=expanded||rows.length<=5
  return <section className="pd-panel dd-events" aria-label="Critical starts and finishes">
    <div className="pd-title"><h2>{title} <span className="pd-count">{unavailable?'—':fmt(rows.length)}</span></h2>
      {!!rows.length&&<button onClick={()=>select(title,rows,caption+' · '+dates+' · '+rule)}>View all in tracker <ArrowUpRight size={15}/></button>}
    </div>
    <p className="dd-source"><strong>{caption}</strong> · {dates}</p>
    <div className="dd-context">{rule}</div>
    {!rows.length?<div className="pd-quiet">{unavailable?'Criticality data unavailable.':'No critical starts or finishes in this period.'}</div>:
      <div className="dd-scroll">
        <table aria-label="Scheduled critical events"><thead><tr>
          <th>Activity / group</th><th>Start</th><th>Finish</th><th>Float</th><th>Path</th><th>Team action</th>
        </tr></thead>
        <tbody>{(full?rows:rows.slice(0,5)).map(r=>{
          const key=r.t.task_id
          const name=r.t.task_name||r.code
          const meta=[r.t.task_code,r.phase,r.status].filter(Boolean).join(' · ')
          const allowed=r.unique&&(canEdit||!!r.action)
          return <tr key={key}>
            <td><button onClick={()=>open(r)} title={name}>{name}</button><small title={meta}>{meta}</small></td>
            {(['start','finish'] as const).map(event=>{
              const value=r[event],hit=eventIn(value,start,end)
              return <td key={event} data-label={event==='start'?'Start':'Finish'}>
                {value?<time className={hit?'dd-hit':''} dateTime={value}>{date(value)}
                  {hit&&<span className="sr-only"> in selected period</span>}</time>:'—'}
              </td>
            })}
            <td data-label="Float" className="dd-float">{floatText(r)}</td>
            <td><button onClick={()=>open(r)} aria-label={'Trace '+name}><GitFork size={14} aria-hidden/>Trace</button></td>
            <td>{allowed?<button className="dd-action" aria-label={'Team action for '+name} onClick={()=>follow(key)}>{r.action?.state||'+ Action'}</button>:
              <span title={r.unique?'Read-only access':'Check the activity ID'}>—</span>}</td>
          </tr>
        })}</tbody></table>
      </div>}
    {rows.length>5&&<button className="dd-more" aria-expanded={expanded} onClick={()=>expand(!expanded)}>
      {expanded?'Show first 5':'Show all '+fmt(rows.length)+' activities'}</button>}
  </section>
}

const limits=[1,2,3,5,7,10,14,15,20,21,30]
function readLimit(key:string) {
  try {
    const value=Number(window.localStorage.getItem(key))
    if(limits.includes(value))return value
  }catch{/* Storage may be unavailable in this browser. */}
  return defaultNearDays
}
type HealthProps=DailyProps & {projectId:string;index:SectionIndex}
export function SectionHealth({projectId,index,rows,start,end,caption,today,select}:HealthProps){
  const key='cpmreview:floatWindow:'+projectId
  const [limit,setLimit]=useState(()=>readLimit(key))
  function changeLimit(value:number) {
    setLimit(value)
    try{window.localStorage.setItem(key,String(value))}catch{/* Keep this session's choice. */}
  }
  const groups=useMemo(()=>sectionHealth(rows,index,start,end,limit),[rows,index,start,end,limit])
  const unknown=groups.some(g=>g.unknown.length)
  const bands=([
    {id:'critical',label:'Critical',rule:'Total float ≤ 0'},
    {id:'near',label:'Near critical',rule:'Positive float up to '+limit+' working days'},
    {id:'noncritical',label:'Non-critical',rule:'Total float above '+limit+' working days'},
    {id:'unknown',label:'Unclassified',rule:'Total float unavailable'}
  ] as const).filter(b=>unknown||b.id!=='unknown')
  const period=today?'Today':'In period'
  const active='Open critical work spanning '+caption
  return <section className="pd-panel dd-health" aria-label="Schedule health by section">
    <div className="pd-title"><h2>Schedule health by section</h2>
      <Link href="/dashboard/tracker">Explore WBS <ArrowUpRight size={15}/></Link>
    </div>
    <p>Each bar shows all open activities in one WBS section.</p>
    <div className="dd-legend">
      <span className="dd-critical">Critical ≤ 0 d</span>
      <label className="dd-near" title="Positive float up to the selected working-day limit">Near critical
        <select value={limit} aria-label="Near-critical limit in working days" onChange={e=>changeLimit(Number(e.target.value))}>
          {limits.map(n=><option key={n} value={n}>up to {n} d</option>)}
        </select>
      </label>
      <span className="dd-noncritical">Non-critical &gt; {limit} d</span>
      {unknown&&<span className="dd-unknown">Unclassified</span>}
    </div>
    {groups.length?<><div className="dd-scroll">
      <table aria-label="Open activities by section and total float">
        <thead><tr><th>WBS section</th><th>Open</th>{bands.map(b=><th key={b.id} title={b.rule}>{b.label}</th>)}
          <th title={active}>Critical<br/>{period.toLowerCase()}</th></tr></thead>
        <tbody>{groups.map(g=>{
          const n=g.open.length
          function drill(label:string,items:TrackerRow[],description:string) {
            return ()=>select(g.name+' · '+label,items,description+' · '+fmt(items.length)+' of '+fmt(n)+' open')
          }
          const all=drill('Open',g.open,'All open activities')
          return <tr key={g.id}>
            <th scope="row">
              <button className="dd-name" title={g.name} onClick={all}>{g.name}</button>
              <div className="dd-bar">{bands.map(b=>{
                const items=g[b.id],share=items.length/n*100
                if(!items.length)return null
                const tip=g.name+' · '+b.label+' · '+fmt(items.length)+' of '+fmt(n)+' ('+share.toLocaleString('en-US',{maximumFractionDigits:2})+'%)'
                return <button key={b.id} className={'dd-'+b.id} style={{width:share+'%'}} title={tip}
                  aria-label={tip} onClick={drill(b.label,items,b.rule)}/>
              })}</div>
            </th>
            <td data-label="Open"><button aria-label={g.name+' · '+fmt(n)+' open'} onClick={all}>{fmt(n)}</button></td>
            {bands.map(b=><td key={b.id} data-label={b.label} className={'dd-'+b.id}>
              <button aria-label={g.name+' · '+fmt(g[b.id].length)+' '+b.label} onClick={drill(b.label,g[b.id],b.rule)}>{fmt(g[b.id].length)}</button>
            </td>)}
            <td data-label={'Critical '+period.toLowerCase()} className="dd-subset"><button title={active}
              aria-label={g.name+' · '+fmt(g.period.length)+' critical active · '+caption}
              onClick={drill('Critical active',g.period,active)}>{fmt(g.period.length)}</button></td>
          </tr>
        })}</tbody>
      </table>
    </div><div className="dd-note">Float is in working days. Critical {period.toLowerCase()} includes ongoing work · {caption}</div></>:
      <div className="pd-quiet">No open activities in this selection.</div>}
  </section>
}
