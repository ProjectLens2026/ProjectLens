'use client'
import {useMemo,useState} from 'react'
import {displayDate as date,isMilestone,type TrackerRow} from '@/lib/projectTracker'
import {traceNetwork,traceRoute,type TraceEdge,type TraceSide} from '@/lib/trackerTrace'
import {downloadOverviewXlsx,type ExcelSheet} from '@/lib/overviewXlsx'
import {shift,shiftClass,type ReferenceKey} from './TrackerVariance'

type Index=Map<string,TrackerRow>
type Side='pred'|'succ'
type Props={row:TrackerRow;byId:Index;pick:(id:string)=>void;notes:string[];reference:ReferenceKey}
const fmt=(n:number)=>n.toLocaleString('en-US')
const hours=(n:number|null)=>n!==null&&Number.isFinite(n)?Number(n.toFixed(2))+' h':'—'
const code=(index:Index,id:string)=>index.get(id)?.t.task_code||id
function excelDate(iso?:string){
  if(!iso||!Number.isFinite(Date.parse(iso)))return ''
  return {value:Math.round(Date.parse(iso)/86400000)+25569,format:'date' as const}
}
const span=(row:TrackerRow)=>[row.start,row.finish].filter(Boolean).map(date).join(' → ')||'Undated'
const meaning='Driving uses an explicit relationship flag. Potential means zero working time between linked dates on the same calendar with zero lag.'
function traceSheet(name:string,side:TraceSide,row:TrackerRow,byId:Index,ref:ReferenceKey,notes:string[]):ExcelSheet{
  return {name,notes:[...notes,'Focus · '+row.code+' · '+row.t.task_name,meaning,
    'Selected · '+span(row)+' · Float '+(row.tf===null?'unavailable':row.tf+' wd')+' · '+row.wbs,
    'All reachable links · '+(ref==='bl'?'Baseline':'Previous update')+' minus selected date, in calendar days. Negative means later.',
    side.cycles?'Circular logic detected. Review this network.':'No circular logic detected in this direction.'],
    headers:['Level','From ID','From activity','To ID','To activity','Type','Lag (hours)','Gap (hours)','Link evidence','Path evidence','Linked ID','Status','Start','Finish','Float (wd)','Reference start','Reference finish','Start Δ','Finish Δ','Group','WBS','P6 path flag','Float path','Path order'],
    widths:[9,19,52,19,52,10,14,14,18,18,18,16,14,14,13,18,18,12,12,17,72,14,12,12],
    rows:side.edges.map(e=>{
      const far=byId.get(e.far),c=far?.[ref]
      return [e.depth,code(byId,e.from),byId.get(e.from)?.t.task_name||'Unresolved',code(byId,e.to),byId.get(e.to)?.t.task_name||'Unresolved',
        e.link.type,Number.isFinite(e.link.lag)?e.link.lag:null,e.link.gap,e.link.status,e.strength,code(byId,e.far),
        far?.status||'Unresolved',excelDate(far?.start),excelDate(far?.finish),far?.tf??null,excelDate(c?.start),excelDate(c?.finish),c?.deltaStart??null,c?.deltaFinish??null,
        far?.phase||'',far?.wbs||'',far?.t.driving_path_flag||'',far?.t.float_path||'',far?.t.float_path_order||'']
    })}
}
// Only extend an unambiguous sequence. Never choose a "winner" from tied drivers.
function initialRoute(s:TraceSide,root:string,policy:string,depth:number){
  const neighbors=new Map<string,TraceEdge[]>()
  for(const e of s.edges){
    if(e.strength==='Other'||(policy==='flag'&&e.strength!=='Driving'))continue
    if(!neighbors.has(e.near))neighbors.set(e.near,[])
    neighbors.get(e.near)!.push(e)
  }
  const seen=new Set([root]),out:TraceEdge[]=[]
  let next=root
  while(neighbors.has(next)&&(!depth||out.length<depth)){
    const choices=neighbors.get(next)!
    if(choices.length!==1||seen.has(choices[0].far))break
    const e=choices[0];out.push(e);seen.add(e.far);next=e.far
  }
  return out
}
function PathStrip({root,back,ahead,byId,pick}:{root:string;back:TraceEdge[];ahead:TraceEdge[];byId:Index;pick:Props['pick']}){
  const chain=back.slice().reverse().concat(ahead)
  if(!chain.length)return null
  const ids=[chain[0].from,...chain.map(e=>e.to)]
  return <div className="pt-route" aria-label="Connected route">
    {ids.map((id,i)=>{
      const r=byId.get(id),e=chain[i]
      return <div className="pt-segment" key={i}>
        <button data-focus={id===root} disabled={!r||id===root} onClick={()=>pick(id)} title={r?.wbs}>
          <b>{code(byId,id)}</b><span>{r?.t.task_name||'Unresolved activity'}</span>
          <small>{date(r?.event)}{r?.tf!=null?' · '+r.tf+' wd':''}</small>
        </button>
        {e&&<span className="pt-arrow" data-evidence={e.link.status}>{e.link.type} →<br/>{e.link.status}</span>}
      </div>
    })}
  </div>
}
type ListProps={side:TraceSide;direction:Side;byId:Index;pick:Props['pick'];reference:ReferenceKey;policy:string;depth:number;term:string;milestones:boolean;mark?:TraceEdge;onMark:(e:TraceEdge)=>void}
function LinkList({side,direction,byId,pick,reference,policy,depth,term,milestones,mark,onMark}:ListProps){
  const [page,setPage]=useState(0),limit=16
  const edges=useMemo(()=>side.edges.filter(e=>{
    if(depth&&e.depth>depth)return false
    if(policy==='flag'&&e.strength!=='Driving'||policy==='candidates'&&e.strength==='Other')return false
    const r=byId.get(e.far)
    if(milestones&&(!r||!isMilestone(r.t)))return false
    if(!term)return true
    const text=[r?.t.task_code,r?.t.task_name,r?.phase,r?.wbs,r?.action?.owner,e.link.status,e.link.type].join(' ').toLowerCase()
    return term.split(/\s+/).every(w=>text.includes(w))
  }),[side,policy,depth,term,milestones,byId])
  const max=Math.max(0,Math.ceil(edges.length/limit)-1),current=Math.min(max,page)
  const isBack=direction==='pred'
  return <div className="pt-side" data-side={direction}>
    <div className="pt-side-title"><h3>{isBack?'← Backward':'Forward →'}</h3>
      <span>{fmt(edges.length)} of {fmt(side.edges.length)} links · {fmt(side.routes.size)} {isBack?'upstream':'downstream'} IDs</span></div>
    {side.cycles&&<p className="pt-warning">Circular logic detected. Review the links in P6.</p>}
    {!edges.length&&<p className="pt-notice">{!side.edges.length?'No '+(isBack?'predecessors':'successors')+' in this file.':'No results for these trace filters.'}</p>}
    {edges.slice(current*limit,current*limit+limit).map((e,i)=>{
      const far=byId.get(e.far),l=e.link
      return <div key={current*limit+i} className="pt-edge" data-connected={e.strength} data-active={e===mark}>
        <div className="pt-edge-info">
          <span>{e.depth===1?'Direct':'Level '+e.depth}</span>
          <span className="pt-tag" data-evidence={l.status}>{l.status}</span>
          <span>{l.type} · lag {hours(l.lag)} · gap {hours(l.gap)}</span>
          <button className="pt-link" onClick={()=>onMark(e)} aria-pressed={e===mark}>{e===mark?'Unpin':'Route'}</button>
        </div>
        <button className="pt-node" disabled={!far} title={far?.wbs} onClick={()=>pick(e.far)}>
          <b>{code(byId,e.far)}</b> · {far?.t.task_name||'Unresolved endpoint'} {far?'↗':''}</button>
        {far&&<div className="pt-edge-meta">{span(far)} · {far.status} · Float {far.tf===null?'—':far.tf+' wd'}
          {far[reference].deltaEvent!==null&&<> · <span className={shiftClass(far[reference].deltaEvent)}>{shift(far[reference].deltaEvent)}</span></>}
          {far.t.driving_path_flag==='Y'&&<b> · P6 path</b>}
          {far.t.float_path&&<b> · Float path {far.t.float_path}</b>}
        </div>}
        <div className="pt-edge-foot"><span>{code(byId,e.from)} → {code(byId,e.to)}</span>
          {e.strength!=='Other'&&<span>{e.strength==='Driving'?'Driving chain':'Potential chain'}</span>}</div>
      </div>
    })}
    {max>0&&<div className="pt-pager"><button disabled={!current} onClick={()=>setPage(current-1)} aria-label={'Earlier '+direction+' links'}>‹</button>
      {current+1} / {max+1}
      <button disabled={current>=max} onClick={()=>setPage(current+1)} aria-label={'More '+direction+' links'}>›</button></div>}
  </div>
}
export default function TrackerTrace({row,byId,pick,notes,reference}:Props){
  const root=row.t.task_id,network=useMemo(()=>traceNetwork(byId,root),[byId,root])
  const [direction,setDirection]=useState<Side|'both'>('both')
  const [policy,setPolicy]=useState('all'),[depth,setDepth]=useState(0),[query,setQuery]=useState('')
  const [milestones,setMilestones]=useState(false)
  const [pins,setPins]=useState<Partial<Record<Side,TraceEdge>>>({})
  const [error,setError]=useState('')
  const term=query.trim().toLowerCase()
  const parents=network.pred.edges.filter(e=>e.depth===1&&e.strength!=='Other')
  const flagged=parents.filter(e=>e.strength==='Driving')
  const hasExplicit=network.pred.edges.some(e=>e.link.status==='Driving'||e.link.status==='Non-driving')||
    network.succ.edges.some(e=>e.link.status==='Driving'||e.link.status==='Non-driving')
  const paths=useMemo(()=>{
    function route(key:Side){
      if(direction!=='both'&&direction!==key)return []
      const e=pins[key]
      return e?traceRoute(network[key],e):initialRoute(network[key],root,policy,depth)
    }
    return {back:route('pred'),ahead:route('succ')}
  },[direction,pins,network,root,policy,depth])
  function exportLogic(){
    setError('')
    try{
      const out=[traceSheet('Backward',network.pred,row,byId,reference,notes),traceSheet('Forward',network.succ,row,byId,reference,notes)]
      const chain=paths.back.slice().reverse().concat(paths.ahead)
      if(chain.length)out.push({...traceSheet('Selected route',{...network.pred,edges:chain},row,byId,reference,notes),
        notes:[...notes,'Selected route through '+row.code+' · in relationship order. Check each link for gaps or missing driving evidence.',meaning]})
      downloadOverviewXlsx(out,('Trace_'+(row.code||root)).replace(/[^a-zA-Z0-9_.-]/g,'_')+'.xlsx')
    }catch(e){setError(e instanceof Error?e.message:'Trace export failed')}
  }
  function pin(key:Side,e:TraceEdge){
    setPins({...pins,[key]:pins[key]===e?undefined:e})
    requestAnimationFrame(()=>{
      const modal=document.querySelector<HTMLDialogElement>('dialog.pt-dialog[open]')
      const path=modal?.querySelector<HTMLElement>('.pt-path-anchor')
      if(modal&&path){
        const header=modal.querySelector('header')?.offsetHeight||0
        modal.scrollTop+=path.getBoundingClientRect().top-modal.getBoundingClientRect().top-header-12
      }
    })
  }
  return <div className="pt-network" data-navigation-controls>
    <div className="pt-lead">
      <strong>{flagged.length?'Driving links from P6':parents.length?'Potential drivers':'No direct driving link identified'}</strong>
      <div>{(flagged.length?flagged:parents).map((e,i)=>
        <button className="pt-link" key={i} disabled={!byId.has(e.far)} onClick={()=>pick(e.far)}>{code(byId,e.far)} · {byId.get(e.far)?.t.task_name||'Missing task'}</button>)}
        {!parents.length&&(row.preds.length?'Check the predecessor dates, lags and constraints.':'This export contains no predecessors for the selection.')}</div>
      {!hasExplicit&&<small>No relationship driving flags in this trace. Potential drivers are inferred from dates.</small>}
    </div>
    <div className="pt-trace-tools">
      <div className="pt-toggle">{(['both','pred','succ'] as const).map((key,i)=>
        <button key={key} aria-pressed={direction===key} onClick={()=>setDirection(key)}>{['Both','Backward','Forward'][i]}</button>)}</div>
      <select value={policy} aria-label="Trace evidence" onChange={e=>{setPolicy(e.target.value);setPins({})}}>
        <option value="all">All links</option><option value="candidates">Driving + potential</option><option value="flag">P6 driving only</option></select>
      <select value={depth} aria-label="Trace depth" onChange={e=>{setDepth(+e.target.value);setPins({})}}>
        <option value={0}>All levels</option><option value={1}>Direct only</option><option value={3}>3 levels</option><option value={5}>5 levels</option><option value={10}>10 levels</option></select>
      <input type="search" placeholder="Search the trace" aria-label="Search the trace" value={query} onChange={e=>setQuery(e.target.value)}/>
      <label className="pt-milestone"><input type="checkbox" checked={milestones} onChange={e=>setMilestones(e.target.checked)}/> Milestones only</label>
      <button className="pt-button" onClick={exportLogic}>Export full trace ↓</button>
    </div>
    {error&&<div className="pt-warning" role="alert">{error}</div>}
    <div className="pt-path-anchor">
      {milestones&&<p>Showing links to P6 milestone endpoints. Choose Route to see the work in between.</p>}
      <small>All WBS branches · {reference==='bl'?'Baseline':'Previous update'} comparison · Choose Route to pin a branch on either side. Click an activity to trace from there.</small>
      {(paths.back.length>0||paths.ahead.length>0)&&<details open={!!(pins.pred||pins.succ)||paths.back.length+paths.ahead.length<=5}>
        <summary>{pins.pred||pins.succ?'Selected route':'Connected links up to the first branch'} · {paths.back.length+paths.ahead.length} links</summary>
        {[...paths.back,...paths.ahead].some(edge=>edge.strength==='Other')&&<p>At least one link lacks driving evidence. This route shows a dependency only.</p>}
        <PathStrip root={root} {...paths} byId={byId} pick={pick}/>
        {(pins.pred||pins.succ)&&<button className="pt-link" onClick={()=>setPins({})}>Clear pinned route</button>}
      </details>}
    </div>
    <div className="pt-sides" data-dir={direction}>
      {(['pred','succ'] as const).filter(k=>direction==='both'||direction===k).map(k=>
        <LinkList key={[k,policy,depth,term,milestones].join('-')} side={network[k]} byId={byId} direction={k} pick={pick} reference={reference}
          policy={policy} depth={depth} term={term} milestones={milestones} mark={pins[k]} onMark={e=>pin(k,e)}/>)}
    </div>
    <details className="pt-evidence"><summary>How to read the trace</summary>
      <p>{meaning} Gap and overlap describe date spacing. Actual marks work that has already started or finished. Review includes different calendars, nonzero lag or missing data.</p>
      <p>Levels count links from the selected activity. A route follows the strongest available chain and breaks ties by shortest distance. Search filters the lists. Route context can extend outside those results. The export includes both complete lists.</p>
      <p>Activity path flags and negative float do not prove which relationship drives this date. This view follows submitted logic without rescheduling the project. Confirm any delay cause with the project team.</p></details>
  </div>
}
