'use client'

import {printSelection} from '../lib/schedulePrint'

import { useMemo, useState } from 'react'
import type { Project, ScheduleVersion } from '@/lib/projectStore'
import { displayDate as date, startDay, finishDay, groupRows, metrics, type Tracker, type TrackerRow } from '@/lib/projectTracker'
import { downloadOverviewXlsx } from '@/lib/overviewXlsx'
import { trackerSheets } from '@/lib/trackerWorkbook'
import type { PhasePlan } from '@/lib/trackerPhase'
import { type CommitTracker } from './ProjectTracker'
import TrackerDates from './TrackerDates'
import { allDates, describeDates, matchDates } from '@/lib/trackerDates'
import {changes,DateCell,shift,shiftClass,type ReferenceKey} from './TrackerVariance'
import {type WbsTree} from '@/lib/trackerWbs'
import TrackerWbs,{WbsTrail} from './TrackerWbs'
import ActivityPanel from './TrackerActivityPanel'
import TeamActions from './TeamActions'

type Props={
  actor?:import('@/lib/teamActions').ActionActor; actionsView:number; viewActions:()=>void
  tree:WbsTree; tracker:Tracker; plan:PhasePlan; canEdit:boolean; saving:boolean; commit:CommitTracker
  project:Project; version:ScheduleVersion; busy:boolean; notes:string[]; hasBaseline:boolean; hasPrevious:boolean
}
const fmt=(v:number)=>v.toLocaleString('en-US')
const flags:Record<string,(r:TrackerRow)=>boolean>={
  'Open milestones':r=>r.milestone&&!r.complete,
  'Open actions':r=>!!r.action&&r.action.state!=='Closed',
  'Blocked':r=>r.action?.state==='Blocked',
  'All actions':r=>!!r.action,
  'Next 14 days':r=>r.upcoming,
  'Open deliveries':r=>r.delivery&&!r.complete,
  'All deliveries':r=>r.delivery,
  'Negative float':r=>(r.tf??0)<0,
  'All predecessors complete':r=>r.ready,
  'Later than baseline':r=>(r.deltaBL??0)<0,
  'Later than previous':r=>(r.deltaLS??0)<0,
  'Later than contract':r=>(r.deltaTarget??0)<0,
  'New activity ID':r=>r.added,
  'On driving path in export':r=>r.t.driving_path_flag==='Y',
  'Unassigned groups':r=>r.phase==='Unassigned',
  'Review flags':r=>r.flags.length>0,
}
const empty={phase:'',status:'',flag:'',search:'',change:''}
const limit=30
const sorters:Record<string,(r:TrackerRow)=>string|number|null>={
  Activity:r=>r.code,Group:r=>r.phase,Start:r=>r.start,Finish:r=>r.finish,Baseline:r=>r.base,Previous:r=>r.prior,Current:r=>r.event,
  'vs BL':r=>r.deltaBL,'vs prev':r=>r.deltaLS,Float:r=>r.tf,'Action due':r=>r.action?.due||'',
}
export function delta(value:number|null) {
  return value===null?'—':<span className={value<0?'pt-bad':value>0?'pt-good':''}>{value>0?'+':''}{value}</span>
}
export default function TrackerBoard({actor,actionsView,viewActions,tree,tracker,plan,canEdit,saving,commit,project,version,busy,notes,hasBaseline,hasPrevious}:Props){
  const [dates,setDates]=useState(allDates)
  const headings=project.controlBasis?.trackerHeadings||[]
  const [editColumns,setColumns]=useState(false)
  const [text,setText]=useState('')
  const columns=Array.from(new Set(text.split(',').map(x=>x.trim()).filter(Boolean)))
  const [filter,setFilter]=useState(empty),[page,setPage]=useState(0),[detail,setDetail]=useState('')
  const [history,setHistory]=useState<string[]>([])
  const [showTree,setShowTree]=useState(true)
  const [actionId,openAction]=useState('')
  const [wbsKey,setWbsKey]=useState(0)
  const [nodeId,setNodeId]=useState('')
  const [direct,setDirect]=useState(false)
  const [compare,setCompare]=useState<ReferenceKey>('bl')
  const reference=compare==='bl'&&hasBaseline||!hasPrevious?'bl':'ls'
  const hasRef=hasBaseline||hasPrevious
  const selected=tree.nodes.get(nodeId)
  const [sort,setSort]=useState({column:'Current',asc:true})
  const [exportError,setExportError]=useState('')
  const patch=(change:Partial<typeof empty>)=>{setFilter(old=>({...old,...change}));setPage(0)}
  const {rows,absent}=tracker
  const byId=useMemo(()=>new Map(rows.map(r=>[r.t.task_id,r])),[rows])
  const {phase,search,status,flag,change}=filter
  function selectBranch(id:string){
    setDirect(false);setNodeId(id);setPage(0)
  }
  function reset(){setWbsKey(old=>old+1);patch(empty);setDates(allDates);setNodeId('');setDirect(false)}
  const scoped=useMemo(()=>!selected?rows:rows.filter(r=>{
    const id=tree.byTask.get(r.t.task_id)
    return id&&(direct?selected.id===id:tree.nodes.get(id)?.trail.includes(selected.id))
  }),[rows,tree,selected,direct])
  const dateRows=useMemo(()=>dates.period==='all'?scoped:scoped.filter(matchDates(dates,tracker.dd)),[scoped,dates,tracker.dd])
  const grouped=useMemo(()=>groupRows(dateRows,plan),[dateRows,plan])
  const phaseChoices=useMemo(()=>groupRows(rows,plan),[rows,plan])
  const inPhase=phase?grouped.find(g=>g.name===phase)?.items||[]:dateRows
  const totals=useMemo(()=>metrics(inPhase),[inPhase])
  const openActions=inPhase.filter(flags['Open actions']).length
  const groupSummary=useMemo(()=>grouped.map(({name,items})=>{
    const next=items.filter(x=>x.event&&x.milestone&&!x.complete).sort((a,b)=>a.event.localeCompare(b.event))[0]
    const pins=headings.map(key=>items.filter(r=>r.t.task_name.toLowerCase().includes(key.toLowerCase())))
    return {name,next,pins,...metrics(items),blocks:items.filter(flags.Blocked).length}
  }),[grouped,headings])
  const filtered=useMemo(()=>{
    const words=search.trim().toLowerCase().split(/\s+/)
    const subset=inPhase.filter(r=>{
      if((status&&r.status!==status)||(flag&&!flags[flag](r)))return false
      if(hasRef&&change&&!changes[change](r,reference))return false
      if(!search.trim())return true
      const haystack=[r.code,r.t.task_name,r.wbs,r.phase,r.area,r.action?.owner,r.action?.note].join(' ').toLowerCase()
      return words.every(w=>haystack.includes(w))
    })
    const val=sort.column==='Start Δ'?(r:TrackerRow)=>r[reference].deltaStart:
      sort.column==='Finish Δ'?(r:TrackerRow)=>r[reference].deltaFinish:sorters[sort.column]
    return subset.sort((a,b)=>{
      const x=val(a),y=val(b)
      if(x===y)return a.code.localeCompare(b.code)
      if(x===''||x===null)return 1
      if(y===''||y===null)return -1
      return (x<y?-1:1)*(sort.asc?1:-1)
    })
  },[inPhase,status,search,flag,sort,hasRef,reference,change])
  const picked=byId.get(detail)
  const summary=useMemo(()=>{
    const matched=filtered.filter(r=>r[reference].match==='Matched')
    const timeSpan=(field:'start'|'finish')=>{
      let before='',now=''
      for(const r of matched){
        const a=r[reference][field],b=r[field]
        if(!a||!b)continue
        if(!before||(field==='start'?a<before:a>before))before=a
        if(!now||(field==='start'?b<now:b>now))now=b
      }
      const n=before&&now?(Date.parse(before)-Date.parse(now))/86400000:null
      return {before,now,n}
    }
    return {starts:timeSpan('start'),finishes:timeSpan('finish'),matched:matched.length,later:matched.filter(r=>(r[reference].deltaEvent??0)<0).length,
      earlier:matched.filter(r=>(r[reference].deltaEvent??0)>0).length,newIds:filtered.filter(r=>r[reference].match==='New ID').length}
  },[filtered,reference])
  const maxPage=Math.max(0,Math.ceil(filtered.length/limit)-1), pageNum=Math.min(page,maxPage)
  const visible=filtered.slice(pageNum*limit,(pageNum+1)*limit)
  const hasOwner=rows.some(r=>r.area==='OFCI'), hasContractor=rows.some(r=>r.area==='CFCI')
  const milestonesOnly=filtered.length>0&&filtered.every(r=>r.milestone)
  const showBlocked=groupSummary.some(group=>group.blocks>0)
  const unmatched=Object.entries(project.controlBasis?.trackerActions||{}).filter(([key])=>!rows.some(r=>r.unique&&r.code===key))
  function printRows(){
    setExportError('')
    const actions=flag.includes('action')||flag==='Blocked'
    const compareName=reference==='bl'?'Baseline':'Previous'
    const criteria=[phase||'All groups',status,flag,search,hasRef&&change,selected?.path.join(' › '),selected&&direct&&'Direct activities only'].filter(Boolean).join(' · ')
    printSelection({
      title:'Project Tracker',
      project:project.projectId||project.name, version:version.versionLabel||version.fileName,dataDate:tracker.dd,
      meta:[...notes.slice(2),criteria,describeDates(dates,tracker.dd),hasRef?compareName+' comparison · Negative changes mean later dates':''],
      columns:['Start','Finish','Status','Float (wd)','Group','Links in / out','WBS','Review flags',
        ...(hasRef?[compareName+' start',compareName+' finish','Start Δ (cd)','Finish Δ (cd)','WBS change']:[]),
        ...(actions?['Owner','Action due','Next action']:[]),...(milestonesOnly?['Target','vs target (cd)']:[])],
      rows:filtered.map(r=>({id:r.t.task_code,item:r.t.task_name,detail:[r.area,r.action?.state].filter(Boolean).join(' · '),
        values:[date(r.start),date(r.finish),r.status,r.tf,r.phase,r.preds.length+' / '+r.succs.length,r.wbs,r.flags.join(' · '),
          ...(hasRef?[date(r[reference].start),date(r[reference].finish),r[reference].deltaStart,r[reference].deltaFinish,r[reference].wbsChange]:[]),
          ...(actions?[r.action?.owner,date(r.action?.due),r.action?.note]:[]),...(milestonesOnly?[date(r.target),r.deltaTarget]:[])]}))
    },setExportError)
  }
  function exportRows(){
    setExportError('')
    try {
      const criteria=[phase||'All groups',status,flag,search,hasRef&&change,selected?.path.join(' › '),selected&&direct&&'Direct activities only'].filter(Boolean).join(' · ')
      downloadOverviewXlsx(trackerSheets(filtered,plan,absent,[...notes,criteria,describeDates(dates,tracker.dd)],headings,{tree,reference,scope:selected?.id}),
        (project.projectId||project.name)+'_Tracker_'+(tracker.dd||'undated')+'.xlsx')
    }catch(e){setExportError(e instanceof Error?e.message:'Could not export the selection.')}
  }
  function order(column:string) {
    setSort({column,asc:sort.column===column?!sort.asc:true});setPage(0)
  }
  const head=(name:string,style='')=><th key={name} className={style} aria-sort={sort.column===name?(sort.asc?'ascending':'descending'):'none'}>
    <button onClick={()=>order(name)}>{name}{sort.column===name?(sort.asc?' ↑':' ↓'):''}</button></th>
  const cards=[
    ['Activities complete',fmt(totals.complete)+' / '+fmt(totals.total),'Completed',''],
    ['14 days from data date',tracker.dd?fmt(scoped.filter(r=>r.upcoming&&(!phase||r.phase===phase)).length):'—','','Next 14 days'],
    ['Open deliveries',fmt(totals.outstanding),'','Open deliveries'],
    ['Negative float',fmt(totals.negative),'','Negative float'],
    ['Open actions',fmt(openActions),'','Open actions'],
    ['Open milestones',fmt(inPhase.filter(flags['Open milestones']).length),'','Open milestones'],
  ]
  return <>
    {!!actionsView&&<TeamActions key={actionsView} reveal={actionsView} project={project} rows={rows} userId={actor?.id}
      onOpen={key=>{setHistory([]);openAction(key);setDetail(key)}}/>}
    <div data-navigation-controls><TrackerDates value={dates} dataDate={tracker.dd} onChange={next=>{setDates(next);setPage(0);if(flag==='Next 14 days')patch({flag:''})}}/></div>
    {((dates.field==='previous'&&!hasPrevious)||(dates.field==='baseline'&&!hasBaseline))&&dates.period!=='all'&&<p className="pt-warning">Choose a comparison schedule above or select another date field.</p>}
    <section className="pt-tiles"  aria-label="Project totals for selected group">
      {cards.map(([name,value,st,f],i)=><button key={name} data-tone={i} aria-pressed={flag===f&&status===st&&!search}
        onClick={()=>{if(f==='Next 14 days')setDates(allDates);patch({...empty,phase,...(flag===f&&status===st&&!search?{}:{flag:f,status:st})})}}>
        <span>{name}</span><strong>{value}</strong>
      </button>)}
    </section>
    <details className="pt-summary">
      <summary>Group overview <span>{plan.names.length} {plan.label} {plan.names.length===1?'group':'groups'} · {fmt(scoped.filter(r=>r.phase==='Unassigned').length)} unassigned</span></summary>
      <div className="pt-bar" data-navigation-controls>
        <span>Across all groups in the selected date range</span>
        {canEdit&&!editColumns&&<button className="pt-link" onClick={()=>{setText(headings.join(', '));setColumns(true)}}>Customize date columns</button>}
        {editColumns&&<div className="pt-filters"><input aria-label="Date column keywords" placeholder="Name keywords, separated by commas" value={text} maxLength={180} onChange={e=>setText(e.target.value)}/>
          <button className="pt-button" onClick={()=>setColumns(false)}>Cancel</button>
          <button className="pt-button pt-solid" disabled={saving||columns.length>6} onClick={async()=>{if(await commit({trackerHeadings:columns}))setColumns(false)}}>Save columns</button>
          <p>Enter up to six activity name phrases separated by commas. Use specific names to show a single date.</p></div>}
      </div>
      <div className="pt-scroll"><table><thead><tr><th>Group</th><th>Complete</th>{headings.map(h=><th key={h}>{h}</th>)}{hasOwner&&<th>OFCI</th>}{hasContractor&&<th>CFCI</th>}<th>Open deliveries</th><th>Negative float</th>{showBlocked&&<th>Blocked</th>}<th>Next open milestone</th><th>Forecast</th></tr></thead>
        <tbody>{groupSummary.map(g=><tr key={g.name}>
          <td><button className="pt-link" onClick={()=>patch({...empty,phase:g.name})}>{g.name}</button></td><td>{g.complete} / {g.total}</td>
          {g.pins.map((hits,i)=><td key={i}>{!hits.length?'—':hits.length===1?<button className="pt-link" title={hits[0].t.task_name} onClick={()=>setDetail(hits[0].t.task_id)}>{date(hits[0].event)}</button>:
            <button className="pt-link" onClick={()=>patch({...empty,phase:g.name,search:headings[i]})}>{hits.length} matches</button>}</td>)}
          {hasOwner&&<td>{g.ofci}</td>}{hasContractor&&<td>{g.cfci}</td>}<td>{g.outstanding}</td><td>{g.negative}</td>{showBlocked&&<td>{g.blocks}</td>}
          <td>{g.next?<button className="pt-link" onClick={()=>setDetail(g.next!.t.task_id)}>{g.next.t.task_name}</button>:'—'}</td><td>{date(g.next?.event)}</td>
        </tr>)}</tbody></table></div>
    </details>
    {unmatched.length>0&&<details className="pt-summary"><summary>{unmatched.length} saved actions have no unique activity match in this version</summary>
      {unmatched.map(([code,a])=><p key={code} className="pt-notice">{code} · {a.state} · {a.owner} · {date(a.due)} · {a.note}</p>)}</details>}
    <div className="pt-work" data-tree={showTree}>
    {showTree&&<TrackerWbs key={wbsKey} tree={tree} selected={selected} onSelect={selectBranch}/>}
    <section className="pt-register"  aria-label="Activity register">
      <div className="pt-location" data-navigation-controls>
        <button className="pt-button" onClick={()=>setShowTree(!showTree)} aria-expanded={showTree}>{showTree?'Hide WBS':'Show WBS'}</button>
        <WbsTrail tree={tree} selected={selected} onSelect={selectBranch}/>
        {selected&&<label><input type="checkbox" checked={direct} onChange={e=>{setDirect(e.target.checked);setPage(0)}}/> Direct only ({selected.direct.length})</label>}
      </div>
      <div className="pt-filters" data-navigation-controls>
        <select value={phase} aria-label="Group" onChange={e=>patch({phase:e.target.value})}>
          <option value="">All groups</option>{phaseChoices.map(g=><option key={g.name} value={g.name}>{g.name} ({g.items.length})</option>)}</select>
        <select aria-label="Progress" value={status} onChange={e=>patch({status:e.target.value})}>
          <option value="">All statuses</option>{['Not started','In progress','Completed','Review'].map(s=><option key={s}>{s}</option>)}</select>
        <select aria-label="Focus" value={flag} onChange={e=>patch({flag:e.target.value})}>
          <option value="">All indicators</option>{Object.keys(flags).map(k=><option key={k} disabled={(k==='Later than baseline'&&!hasBaseline)||(k==='Later than previous'&&!hasPrevious)||(k==='New activity ID'&&!hasBaseline&&!hasPrevious)}>{k}</option>)}</select>
        <input type="search" aria-label="Search activities" value={search} onKeyDown={e=>{if(e.key==='Enter'&&filtered.length===1){e.preventDefault();setDetail(filtered[0].t.task_id)}}} placeholder="Find an ID, task, owner or RFI" onChange={e=>patch({search:e.target.value})}/>
        <button className="pt-link" onClick={reset}>Reset</button>
      </div>
      {milestonesOnly&&<div className="pt-quick-milestones" data-navigation-controls>
        <label>Trace a milestone
          <select aria-label="Trace a milestone" value="" onChange={e=>{if(e.target.value)setDetail(e.target.value)}}>
            <option value="">Select a milestone</option>
            {filtered.map(r=><option key={r.t.task_id} value={r.t.task_id}>
              {r.t.task_name} · {r.t.task_code} · {date(r.event)}</option>)}
          </select>
        </label>
      </div>}
      {hasRef&&<div className="pt-compare" data-navigation-controls>
        <label>Compare with <select aria-label="Comparison schedule" value={reference} onChange={e=>{setCompare(e.target.value as ReferenceKey);setPage(0)}}>
          <option value="bl" disabled={!hasBaseline}>Baseline</option><option value="ls" disabled={!hasPrevious}>Previous update</option>
        </select></label>
        <select aria-label="Change filter" value={change} onChange={e=>patch({change:e.target.value})}>
          <option value="">All changes &amp; unchanged</option>
          {Object.keys(changes).map(s=><option key={s}>{s}</option>)}
        </select>
        <span title="Selected activities by finish date, or start date for start milestones">
          {fmt(summary.matched)} matched · <b className="pt-bad">{fmt(summary.later)} later</b> · <b className="pt-good">{fmt(summary.earlier)} earlier</b> · {fmt(summary.newIds)} new</span>
      </div>}
      {hasRef&&selected&&(summary.starts.now||summary.finishes.now)&&<div className="pt-extent">
        <b>Matched work · {reference==='bl'?'baseline':'previous'} → selected</b>
        {[summary.starts,summary.finishes].map(({before,now,n},i)=>now&&<span key={i}>
          {i?'Last finish':'First start'} · {date(before)} → {date(now)} <b className={shiftClass(n)}>{shift(n)}</b></span>)}
      </div>}
      <div className="pt-bar">
        <div><strong>{fmt(filtered.length)} {filtered.length===1?'activity':'activities'}</strong><span> · {phase||'All groups'}{flag&&' · '+flag}</span></div>
        <div className="pt-pager"><button disabled={pageNum===0} aria-label="Previous page" onClick={()=>setPage(pageNum-1)}>‹</button>{pageNum+1} / {maxPage+1}
        <button disabled={pageNum===maxPage} aria-label="Next page" onClick={()=>setPage(pageNum+1)}>›</button></div>
        <button type="button" className="pt-button" onClick={printRows} disabled={!filtered.length||busy} title="Print all filtered activities across all pages">Print / PDF</button>
        <button className="pt-button pt-solid" onClick={exportRows} disabled={!filtered.length||busy}>Export Excel ↓</button>
      </div>
      {exportError&&<div className="pt-warning" role="alert">{exportError}</div>}
      <div className="pt-scroll pt-table-wrap"><table className="pt-table"><thead><tr>
        {head('Activity','pt-sticky')}{head('Start')}{head('Finish')}<th>Trace logic</th><th>Status</th>{head('Float')}{head('Group')}
        {hasRef&&<>{head('Start Δ')}{head('Finish Δ')}<th>WBS change</th></>}
        {flag.includes('action')||flag==='Blocked'?<><th>Owner</th>{head('Action due')}<th>Next action</th></>:null}

        {milestonesOnly&&<><th>Contract</th><th>vs target</th></>}
        <th>Full WBS</th><th>Review flags</th>
        </tr></thead><tbody>{visible.map(r=><tr key={r.t.task_id}>
          <td className="pt-sticky"><button className="pt-row" title={r.wbs} onClick={()=>setDetail(r.t.task_id)}>
            <span>{r.t.task_code||'No ID'} · {r.area}{r.action?' · '+r.action.state:''}</span>{r.t.task_name||'Unnamed activity'}</button>
            <button className="pt-branch-link" title={r.wbs} onClick={()=>{setShowTree(true);selectBranch(tree.byTask.get(r.t.task_id)||'')}}>
              {tree.nodes.get(tree.byTask.get(r.t.task_id)||'')?.name||'View WBS'} ›</button></td>
          <DateCell row={r} reference={reference} field="start" compare={hasRef}/>
          <DateCell row={r} reference={reference} field="finish" compare={hasRef}/>
          <td><button className="pt-trace-open" aria-label={'Trace '+r.code} onClick={()=>setDetail(r.t.task_id)}>
            <strong>Trace ↗</strong><small>{r.preds.length} in · {r.succs.length} out</small></button></td>
          <td><span className="pt-status" data-status={r.status}>{r.status}</span></td><td>{delta(r.tf)}</td><td>{r.phase}</td>
          {hasRef&&<><td>{delta(r[reference].deltaStart)}</td><td>{delta(r[reference].deltaFinish)}</td><td>{r[reference].wbsChange}</td></>}
          {(flag.includes('action')||flag==='Blocked')&&<><td>{r.action?.owner||'—'}</td><td>{date(r.action?.due)}</td><td className="pt-wrap">{r.action?.note}</td></>}

          {milestonesOnly&&<><td>{date(r.target)}</td><td>{delta(r.deltaTarget)}</td></>}
          <td className="pt-wrap">{r.wbs}</td>
          <td className="pt-wrap">{r.flags.join(' · ')||'—'}</td>
        </tr>)}</tbody></table></div>
      {!visible.length&&<p className="pt-notice">No activities match these filters. <button className="pt-link" onClick={reset}>Reset filters</button></p>}
      <footer>Select an activity to trace both directions or record an action. Later and earlier counts use finish dates or start milestones. Negative Δ means later in calendar days. Float is in working days.</footer>
    </section>
    </div>
    {absent.length>0&&<details className="pt-summary"><summary>IDs absent from this schedule · all WBS <span>{fmt(absent.length)} comparison records</span></summary>
      <div className="pt-scroll pt-table-wrap"><table><thead><tr><th>Source</th><th>Group</th><th>Activity ID</th><th>Activity</th><th>Start</th><th>Finish</th><th>Original WBS</th></tr></thead>
        <tbody>{absent.map(({task,from,phase:area})=><tr key={from+task.task_id}><td>{from}</td><td>{area}</td><td>{task.task_code}</td><td>{task.task_name}</td><td>{date(startDay(task))}</td><td>{date(finishDay(task))}</td><td>{task.wbs_path?.join(' / ')||task.wbs_name||'—'}</td></tr>)}</tbody></table></div></details>}
    <details className="pt-summary"><summary>How to read this tracker</summary>
      <p className="pt-notice">Select a WBS branch to see its activities and all lower levels. Choose Direct only to exclude lower levels. Tiles follow WBS, group and date filters. The 14-day shortcut includes open events from the data date through day 13. Delivery counts include procurement activities with delivery or shipment wording. Completed activities are counted equally, regardless of cost or duration.</p>
      <p className="pt-notice">Comparisons use unique activity IDs. A blank comparison means no usable match or date. New IDs are compared with the previous update when available, otherwise the baseline. An absent ID may have changed. Contract dates come from explicitly mapped project milestones. Negative float and completed predecessors are review indicators. A recorded blocker requires a project team member to mark it blocked.</p></details>
    {picked&&<ActivityPanel key={picked.t.task_id} row={picked} plan={plan} project={project} version={version} canEdit={canEdit} saving={saving}
      actor={actor} startOnAction={actionId===detail} viewActions={()=>{openAction('');setDetail('');setHistory([]);viewActions()}}
      commit={commit} tree={tree} byId={byId} reference={reference} notes={notes}
      onBranch={id=>{openAction('');setShowTree(true);reset();selectBranch(id);setDetail('');setHistory([])}}
      onPick={id=>{if(id!==detail&&byId.has(id)){setHistory([...history,detail]);setDetail(id)}}}
      onBack={history.length?()=>{setDetail(history[history.length-1]);setHistory(history.slice(0,-1))}:undefined}
      onHome={history.length>1?()=>{setDetail(history[0]);setHistory([])}:undefined}
      onClose={()=>{openAction('');setDetail('');setHistory([])}}/>}
  </>
}
