'use client'
import {Printer} from 'lucide-react'
import {openReport,NativeReport} from '@/components/ReportPrint'
import {dashboardReport,reportDate} from '@/lib/dashboardPrint'

import {useMemo,useState,useEffect} from 'react'
import {useSearchParams, useRouter} from 'next/navigation'
import {ClipboardList} from 'lucide-react'
import MeetingBrief from './MeetingBrief'
import Link from 'next/link'
import {ArrowUpRight,CalendarDays,BellRing,TriangleAlert,Flag,ListChecks,Unlink,Clock3,Layers} from 'lucide-react'
import type {ScheduleVersion} from '@/lib/projectStore'
import type {DashboardSource} from './ProjectTracker'
import {scheduleDataDate,compareScheduleVersions} from '@/lib/versionBrowser'
import {sourceDay} from '@/lib/sourceScheduleDate'
import {displayDate as date,type TrackerRow} from '@/lib/projectTracker'
import {ageLabel,changeLabel,dashboardSections,dashboardWindow,fmt,localDay,movement,rollup,type CompareKey,type DashboardList as Selection} from '@/lib/projectDashboard'
import TrackerActivityPanel from './TrackerActivityPanel'
import DashboardList from './DashboardList'
import {CriticalEvents,SectionHealth} from './DashboardDaily'
import TeamActions from './TeamActions'
import {actionItems,actionStamp,userSaveToday} from '@/lib/teamActions'
import {useDashboardMilestoneAlerts} from './DashboardMilestoneAlerts'
import {ScheduleCurve,LookaheadBars} from './DashboardCharts'
import SubmissionHistory from './SubmissionHistory'

const label=(v?:ScheduleVersion)=>v?.versionLabel||v?.fileName||'Schedule'
const title=(v?:ScheduleVersion)=>v?label(v)+' · '+date(scheduleDataDate(v)):'None'
const readable=(day:string)=>new Date(day+'T00:00Z').toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})
const id=(r:TrackerRow)=>r.t.task_id
const arrow=<ArrowUpRight size={16} aria-hidden="true"/>

export default function ProjectDashboard(p:DashboardSource){
  const router=useRouter(), query=useSearchParams()
  const brief=query.get('brief')==='1'
  function change(view:boolean){
    const params=new URLSearchParams(query.toString())
    if(view)params.set('brief','1')
    else params.delete('brief')
    const url='/dashboard/overview'+(params.size?'?'+params.toString():'')
    if(view)router.push(url)
    else router.replace(url)
  }
  return brief?<MeetingBrief p={p} onClose={()=>change(false)}/>:<DailyDashboard {...p} openBrief={()=>change(true)}/>
}
function DailyDashboard(p:DashboardSource & {openBrief:()=>void}){
  const {project,version,tracker,plan,tree,analysis,base,prior,choices,hasBaseline,hasPrevious}=p
  const {rows,dd,absent}=tracker
  const [today,setToday]=useState(localDay),[period,periodTo]=useState('today'),[custom,pickDay]=useState('')
  const [phase,phaseTo]=useState(''),[section,sectionTo]=useState('')
  const [list,setList]=useState<Selection|null>(null),[path,trace]=useState<string[]>([])
  const [panelKey,bump]=useState(0),[history,showHistory]=useState(false)
  const savedActions=Object.values(project.controlBasis?.trackerActions||{})
  const myCount=savedActions.filter(a=>a?.note&&userSaveToday(a,today,p.actor?.id)).length
  const [reference,setRef]=useState<CompareKey>()
  const [actionId,openAction]=useState(''),[actionsView,reveal]=useState(0)
  const focusPanel=useSearchParams().get('focus')
  useEffect(()=>{
    if(focusPanel==='actions')reveal(n=>n+1)
    if(focusPanel==='alerts')document.getElementById('milestone-alerts')?.scrollIntoView({block:'center'})
  },[focusPanel])
  function goToAction(key:string){openAction(key);trace([key])}
  const [milestoneGroup,setGroup]=useState('')
  useEffect(()=>{
    const tick=()=>setToday(localDay())
    const timer=window.setInterval(tick,60000)
    window.addEventListener('focus',tick)
    return ()=>{clearInterval(timer);window.removeEventListener('focus',tick)}
  },[])
  const ref=reference||(base?'bl':prior?'ls':'bl'),compare=ref==='bl'?base:prior
  const ready=ref==='bl'?hasBaseline:hasPrevious
  const newest=project.versions.filter(v=>!v.archivedAt&&!v.deletedAt&&v.scheduleType!=='fragnet').sort(compareScheduleVersions)[0]
  const {start,end,days}=dashboardWindow(period,today,custom)
  const when=days?'next '+days+' days':period==='tomorrow'?'tomorrow':period==='custom'?date(start):'today'
  const caption=days?date(start)+' – '+date(end):readable(start)
  const index=useMemo(()=>dashboardSections(tree,rows),[tree,rows])
  const groups=useMemo(()=>Array.from(new Set([...plan.names,...rows.map(r=>r.phase)])),[rows,plan])
  const byId=useMemo(()=>new Map(rows.map(r=>[id(r),r])),[rows])
  const scoped=useMemo(()=>rows.filter(r=>(!phase||phase===r.phase)&&(!section||index.byId.get(id(r))===section)),[rows,index,phase,section])
  const summary=useMemo(()=>rollup(scoped,index,analysis,start,end),[scoped,index,analysis,start,end])
  const stats=useMemo(()=>movement(scoped,ref),[scoped,ref])
  const removed=absent.filter(a=>a.from===(ref==='bl'?'Baseline':'Previous')&&(!phase||phase===a.phase))
  const current=byId.get(path[path.length-1])
  const {critical,windowCritical,active,open,focus,verify,missing,atRisk,rule,next,busiest,completed,milestones}=summary
  const linked=summary.relationships
  const noCriticalData=open.length>0&&summary.unknownFloat.length===open.length
  const select=(title:string,rows:TrackerRow[],subtitle='')=>{setList({title,rows,subtitle});bump(n=>n+1)}
  const show=(row:TrackerRow)=>trace([id(row)])
  const note=[project.name,'Selected schedule · '+title(version),'Baseline · '+title(base),'Previous · '+title(prior)]
  const info=summary.unknownFloat.length?' · '+fmt(summary.unknownFloat.length)+' without criticality data':''
  const tiles=[
    {name:days?'Next '+days+' days':'Scheduled '+when,items:active,icon:CalendarDays,tone:'blue',hint:fmt(summary.starts.length)+' starts · '+fmt(summary.finishes.length)+' finishes',desc:'Open items spanning '+caption+'. Start and finish milestones count only on their event side.'},
    {name:'Critical '+when,items:windowCritical,icon:BellRing,tone:'red',hint:fmt(focus.length)+' start or finish',desc:rule.label+' · '+caption+info,unknown:noCriticalData},
    {name:'Overall critical',items:critical,icon:TriangleAlert,tone:'red',hint:'of '+fmt(open.length)+' open activities',desc:rule.label+info,unknown:noCriticalData},
    {name:'Negative-float milestones',items:atRisk,icon:Flag,tone:'red',hint:'of '+fmt(milestones.length)+' open milestones',desc:'Open milestones with negative float.'+(summary.riskUnknown.length?' Float unavailable for '+fmt(summary.riskUnknown.length)+'.':''),unknown:milestones.length>0&&milestones.length===summary.riskUnknown.length},
    {name:'Starts to verify',items:verify,icon:ListChecks,tone:'blue',hint:'All predecessors complete',desc:'Unstarted work with completed predecessors, excluding milestones. Verify progress, constraints and remaining holds.',unknown:!linked},
    {name:'Missing drivers',items:missing,icon:Unlink,tone:'teal',hint:'No predecessor links',desc:'Open activities with no predecessor links. An existing link alone does not prove that the predecessor drives the start.',unknown:!linked},
  ]
  const upcoming=next.flatMap(d=>[...d.first,...d.last])
  function look(dateKey:string,type:'start'|'finish'|'both'){
    const dates=next.filter(d=>!dateKey||d.date===dateKey)
    const picks=dates.flatMap(d=>type==='start'?d.first:type==='finish'?d.last:[...d.first,...d.last])
    select(type==='start'?'Scheduled starts':type==='finish'?'Scheduled finishes':'Upcoming activities',Array.from(new Set(picks)),
      dateKey?date(dateKey):date(next[0].date)+' – '+date(next[6].date))
  }
  function chooseComparison(value:string){
    if(value.startsWith('b:')){p.setBase(value.slice(2));setRef('bl')}
    else if(value.startsWith('p:')){p.setPrior(value.slice(2));setRef('ls')}
  }
  const keyMilestones=milestones.filter(r=>!milestoneGroup||r.phase===milestoneGroup)
  const dated=keyMilestones.filter(r=>!!r.event)
  const priority=dated.filter(r=>!!r.target)
  const visibleMilestones=(priority.length?priority:dated).slice(0,3)
  const pct=scoped.length?(completed.length/scoped.length*100).toFixed(1)+'%':'—'
  const alerts=useDashboardMilestoneAlerts({
    version,scoped,rows,today,project,base,prior,critical:rule.check,rule:rule.label,open:show,follow:goToAction,canEdit:p.canEdit
  })
  function dashboardDocument(){
    const projectName=project.projectId||project.name
    const comparison=ready?[
      fmt(stats.later.length)+' later',fmt(stats.earlier.length)+' earlier',fmt(stats.same.length)+' unchanged',
      fmt(stats.added.length)+' added',!section&&fmt(removed.length)+' removed',fmt(stats.excluded.length)+' to verify'
    ].filter(Boolean).join(' · '):'No comparison data available.'
    const printPeriod=start===end?reportDate(start):reportDate(start)+' – '+reportDate(end)
    const freshness=ageLabel(dd,today).split(' · ')[1]
    const filtered=!!(phase||section)
    const scopedIds=new Set(scoped.map(id))
    const actions=actionItems(project.controlBasis?.trackerActions,rows,today,p.actor?.id)
      .filter(a=>a.state!=='Closed'&&(!filtered||!!a.task&&scopedIds.has(a.task)))
      .sort((a,b)=>Number(b.overdue)-Number(a.overdue)||(a.due||'9999').localeCompare(b.due||'9999'))
    return dashboardReport({
      project:projectName,version:label(version),dataDate:reportDate(dd),
      subtitle:[printPeriod,phase||'All groups',index.labels.get(section)||'All sections'].join(' · '),
      period:printPeriod,rule:rule.label+info,unavailable:noCriticalData,
      alerts:alerts.printData(),comparison:[compare&&(ref==='bl'?'Baseline':'Previous update'),compare&&label(compare),compare&&reportDate(scheduleDataDate(compare)),comparison].filter(Boolean).join(' · '),
      actionScope:['Open and blocked',filtered?'Matched activities in scope':'All schedule versions',reportDate(today)].join(' · '),
      actions:actions.map(a=>({
        code:a.code,name:a.name,group:a.group,note:a.note,owner:a.owner,due:a.due,status:a.state,overdue:a.overdue,
        saved:[a.editor?.replace(/^(?:control[\s-]*lens|cpmreview)\s+support$/i,'CPMreview Support'),a.time&&actionStamp(a.time)].filter(Boolean).join(' · '),
        unmatched:a.unmatched
      })),
      events:focus.map(r=>({
        code:r.code,name:r.t.task_name,group:r.phase,status:r.status,start:r.start,finish:r.finish,
        float:r.tf===null?'—':r.tf===0&&Number(r.t.total_float_hr_cnt)?r.t.total_float_hr_cnt+' h':String(r.tf)
      })),
      summary:{
        complete:[pct+' complete',fmt(completed.length)+' of '+fmt(scoped.length)+' activities',
          freshness&&'Schedule age as of '+reportDate(today)+' · '+freshness].filter(Boolean).join(' · '),
        tiles:tiles.map(t=>({label:t.name,value:t.unknown?'—':fmt(t.items.length),hint:t.unknown?'Data unavailable':t.hint})),
        milestoneGroup:phase||milestoneGroup||'All groups',milestoneCount:dated.length,
        milestones:visibleMilestones.map(r=>({
          code:r.code,name:r.t.task_name,group:r.phase,date:r.event,change:ready?changeLabel(r[ref].deltaEvent):'—'
        })),
        week:next.map(d=>({date:d.date,starts:d.starts,finishes:d.finishes,critical:noCriticalData?undefined:d.criticalEnds.length})),
        groups:summary.groups.map(g=>({name:g.name,critical:g.all.length,period:g.period.length}))
      }
    })
  }
  function printDashboard(){openReport(dashboardDocument())}
  const overview=<section className="pd-summary" aria-label="Progress and key milestones">
    <button className="pd-complete" onClick={()=>select('Completed activities',completed,'Each completed activity counts once, including milestones.')}>
      <svg width="46" height="46" viewBox="0 0 48 48" aria-hidden="true">
        <circle cx="24" cy="24" r="19" stroke="#d8f0ed" fill="none" strokeWidth="6"/>
        <circle cx="24" cy="24" r="19" stroke="#069b8d" fill="none" strokeWidth="6" pathLength="100" strokeDasharray={(scoped.length?completed.length/scoped.length*100:0)+' 100'} transform="rotate(-90 24 24)"/>
      </svg>
      <span><b>{pct} complete</b><small>{fmt(completed.length)} of {fmt(scoped.length)} activities</small></span>
    </button>
    <div className="pd-keys"><button onClick={()=>select('Key milestones',keyMilestones,'Open milestones in the selected scope.')}>Key milestones {arrow}</button>
      {!phase&&groups.length>1&&<select aria-label="Milestone group" value={milestoneGroup} onChange={e=>setGroup(e.target.value)} data-navigation-controls>
        <option value="">All groups</option>{groups.map(g=><option key={g}>{g}</option>)}</select>}
    </div>
    <div className="pd-key-row">
      {visibleMilestones.map(r=>{
        const delta=r[ref].deltaEvent
        const change=changeLabel(delta)
        const basis=ref==='bl'?'baseline':'previous update'
        return <button className="pd-key" key={id(r)} onClick={()=>show(r)} title={r.t.task_name+(ready&&delta!==null?' · '+change+' (calendar days vs. '+basis+')':'')}>
          <b>{r.t.task_name}</b>
          <span>{date(r.event)}{ready&&<em className={delta===null||!delta?'':delta<0?'pd-later':'pd-earlier'}>
            {change}{delta!==null&&' vs. '+(ref==='bl'?'BL':'prev.')}
          </em>}</span>
        </button>
      })}
      {!visibleMilestones.length&&<small>No dated open milestones</small>}
    </div>
  </section>
  return <><NativeReport document={dashboardDocument}/><div className="pd-wrap">
    <div className="pd-top" data-navigation-controls>
      <div><h1>Project dashboard</h1><div className="pd-heading"><span>{caption}</span>
        <span className={today!==dd?'pd-age':''}><Clock3 size={14}/>{ageLabel(dd,today)}</span></div></div>
      <div className="pd-options">
        <button type="button" className="pd-actions-jump" onClick={printDashboard} title="Print dashboard indicators, filtered milestone alerts, open and blocked actions, and all critical starts and finishes"><Printer size={16}/>Print / PDF</button>
        <button className="pd-actions-jump" onClick={p.openBrief}><ClipboardList size={16}/>Meeting brief</button>
        <button className="pd-actions-jump" onClick={()=>reveal(n=>n+1)}>
          <ListChecks size={16}/>Team actions <b>{myCount?fmt(myCount)+' mine today':fmt(savedActions.length)}</b>
        </button>
        <label><Layers size={15}/><select aria-label="Filter dashboard by group" value={phase} onChange={e=>{phaseTo(e.target.value);setGroup('')}}>
          <option value="">All groups</option>{groups.map(g=><option key={g}>{g}</option>)}</select></label>
        <select aria-label="Filter dashboard by section" value={section} onChange={e=>sectionTo(e.target.value)}>
          <option value="">All sections</option>{Array.from(index.labels,([k,name])=><option key={k} value={k}>{name}</option>)}</select>
        <div className="pd-days">{[['today','Today'],['tomorrow','Tomorrow'],['week','Next 7 days'],['fortnight','Next 14 days'],['threeWeeks','Next 21 days']].map(([key,text])=>
          <button key={key} aria-pressed={period===key} onClick={()=>periodTo(key)}>{text}</button>)}
          <label title="Choose a day" className={period==='custom'?'selected':''}><CalendarDays size={16}/>
            <input type="date" aria-label="Choose a dashboard date" value={period==='custom'?custom:''} onChange={e=>{
              const v=sourceDay(e.target.value);if(v){pickDay(v);periodTo('custom')}
            }}/></label>
        </div>
      </div>
    </div>
    <div className="pd-cards">
      {tiles.map(({icon:Icon,name,items,hint,desc,tone,unknown})=><button key={name} className={'pd-kpi pd-'+tone}
        onClick={()=>select(name,items,unknown?'The selected file does not include enough data to calculate this indicator.':desc)}>
        <span><i><Icon size={17}/></i>{name}{arrow}</span><strong>{unknown?'—':fmt(items.length)}</strong><small>{unknown?'Data unavailable':hint}</small>
      </button>)}
    </div>
    {!!summary.unresolved.length&&<button className="pd-link" onClick={()=>select('Unresolved predecessors',summary.unresolved,'A predecessor is outside the available activity records.')}>
      {fmt(summary.unresolved.length)} open items with unresolved predecessors {arrow}</button>}
    {overview}
    {alerts.panel}
    <TeamActions schedule={title(version)} key={actionsView} project={project} rows={rows} userId={p.actor?.id} reveal={actionsView} onOpen={goToAction}/>
    <div className="pd-grid">
      <CriticalEvents key={[start,end,phase,section,version.id].join('|')} rows={focus} start={start} end={end}
        today={period==='today'} caption={caption} source={label(version)} dd={dd} rule={rule.label}
        unavailable={noCriticalData} select={select} open={show} follow={goToAction} canEdit={p.canEdit}/>
      <SectionHealth key={project.id} projectId={project.id} rows={scoped} index={index} start={start} end={end}
        today={period==='today'} caption={caption} select={select}/>
      <section className="pd-panel">
        <div className="pd-title"><h2>Schedule trend</h2><button onClick={()=>showHistory(true)}>Changes by submission {arrow}</button></div>
        <div className="pd-ref" data-navigation-controls>
          <span>{ready?'Cumulative dates · '+fmt(stats.events.length)+' matched IDs':'Compare with'}</span>
          {choices.bases.length+choices.updates.length>0&&<select aria-label="Compare dashboard against" value={compare?(ref==='bl'?'b:':'p:')+compare.id:''} onChange={e=>chooseComparison(e.target.value)}>
            {!compare&&<option value="">Select a reference</option>}
            {choices.bases.length>0&&<optgroup label="Baselines">{choices.bases.map(v=><option key={v.id} value={'b:'+v.id}>{title(v)}{v.id===p.assignedBaselineId?' · Approved':''}</option>)}</optgroup>}
            {choices.updates.length>0&&<optgroup label="Previous submissions">{choices.updates.map(v=><option key={v.id} value={'p:'+v.id}>{title(v)}</option>)}</optgroup>}
          </select>}
        </div>
        {ready?<><ScheduleCurve events={stats.events} dataDate={dd} referenceLabel={ref==='bl'?'Baseline':'Previous submission'} currentLabel={newest?.id===version.id?'Latest submission':'Selected submission'}/>
          <div className="pd-moves">
            {([['later',stats.later],['earlier',stats.earlier],['unchanged',stats.same],['added',stats.added]] as const).map(([name,items])=>
              <button key={name} onClick={()=>select('Activities · '+name,items,'Compared with '+title(compare))}>{fmt(items.length)} {name}</button>)}
            {!section&&<button onClick={()=>{bump(n=>n+1);setList({title:'Removed IDs',subtitle:'Reference · '+title(compare),rows:[],removed})}}>{fmt(removed.length)} removed</button>}
            {!!stats.excluded.length&&<button onClick={()=>select('Check matching',stats.excluded,'Ambiguous ID or no comparable event date.')}>{fmt(stats.excluded.length)} to check</button>}
          </div></>:<div className="pd-quiet">{compare?'Waiting for reference details.':'Select or upload another schedule to compare activity dates.'}
            <Link className="pd-link" href="/dashboard/schedules">Versions &amp; uploads {arrow}</Link></div>}
      </section>
      <section className="pd-panel">
        <div className="pd-title"><h2>{days?'Seven-day lookahead':'Next 7 days'}</h2><button onClick={()=>select('Upcoming work',Array.from(new Set(upcoming)),date(next[0].date)+' – '+date(next[6].date))}>View lookahead {arrow}</button></div>
        <p>{date(next[0].date)} – {date(next[6].date)} · Scheduled starts and finishes</p>
        <LookaheadBars days={next} onDay={look}/>
        <div className="pd-moves">{busiest.finishes>0?<button onClick={()=>select('Critical finishes',busiest.criticalEnds,date(busiest.date))}>
          <CalendarDays size={16}/> {date(busiest.date)} · {busiest.criticalEnds.length} of {busiest.finishes} finishes flagged critical {arrow}</button>:<span>No finishes in this period</span>}</div>
      </section>
    </div>
    <div className="pd-foot">
      {stats.latest&&<button onClick={()=>show(stats.latest!)}>Last milestone · {stats.latest.t.task_name} · {date(stats.latest.event)} {ready&&changeLabel(stats.latest[ref].deltaEvent)} {arrow}</button>}
      <span>Activity spans include nonworking dates. Float is in working days. Trends use finish dates or start milestones.</span>
      <Link href="/dashboard/approval">Schedule Check {arrow}</Link>
    </div>
    {list&&<DashboardList key={panelKey} selection={list} reference={ref} hasReference={ready} onClose={()=>setList(null)} onPick={key=>trace([key])}/>}
    {current&&<TrackerActivityPanel key={id(current)} row={current} tree={tree} byId={byId} plan={plan} project={project} version={version}
      actor={p.actor} startOnAction={actionId===id(current)}
      viewActions={()=>{openAction('');trace([]);setList(null);reveal(n=>n+1)}}
      canEdit={p.canEdit} saving={p.saving} commit={p.commit} reference={ref} notes={note}
      onPick={key=>{if(key!==id(current)&&byId.has(key))trace(old=>[...old,key])}}
      onBack={path.length>1?()=>trace(path.slice(0,-1)):undefined}
      onHome={path.length>2?()=>trace([path[0]]):undefined}
      onClose={()=>{openAction('');trace([])}} onBranch={key=>{
        openAction('')
        const branch=tree.nodes.get(key)
        trace([])
        select(branch?.name||'All sections',branch?rows.filter(r=>tree.nodes.get(tree.byTask.get(id(r))||'')?.trail.includes(key)):rows,'All activities in this WBS branch')
      }}/>}
    {history&&<SubmissionHistory project={project} version={version} keep={[version.id,base?.id,prior?.id].filter((x):x is string=>!!x)} load={p.load} onClose={()=>showHistory(false)}/>}
  </div></>
}
