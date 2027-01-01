'use client'

import {printSelection} from '../lib/schedulePrint'

import {useEffect,useMemo,useRef,useState,type RefObject} from 'react'
import {AlertTriangle, ArrowRight, Search, X} from 'lucide-react'
import {type Project,type ScheduleVersion,loadVersionAnalysis} from '@/lib/projectStore'
import {type Milestone, date, num, order} from '@/lib/milestoneVariance'
import {trendSnapshot,trendRows,updateSequence,type TrendSnapshot,type TrendRow} from '@/lib/milestoneTrend'
import {trendWorkbook} from '@/lib/milestoneWorkbook'
import {scheduleDataDate} from '@/lib/versionBrowser'
import {Select,scheduleName,scheduleTitle,Popover} from './MilestoneControls'
import MilestoneTrendChart from './MilestoneTrendChart'

type Props={
  project:Project;version:ScheduleVersion;base?:ScheduleVersion;selected:Milestone[];focusKey:string;exact:boolean
  printRef?:RefObject<HTMLButtonElement>;exportRef:RefObject<HTMLButtonElement>;onReady:(ready:boolean)=>void
  onDownload:(blob:Blob,name:string)=>void
}
const compact=(s:string)=>s.length<=19?s:s.slice(0,6)+'…'+s.slice(-10)
const shortName=(i:number)=>i?'Update '+i:'Baseline'
const shown=(n:number|null)=>n==null?'—':num(n)+' d'
const tone=(n:number|null)=>n===null?'neutral':n<0?'bad':n>0?'good':'ok'
const unique=(labels:string[])=>Array.from(new Set(labels)).sort(order)
const options=(keys:string[]):[string,string][]=>keys.map(k=>[k,k])
const eventLabel=(row:TrendRow)=>[row.phase,row.name,row.id].filter(Boolean).join(' · ')

// Read on demand and retain compact snapshots only. Keep the two primary schedules
// loaded while the project store rotates detailed records for earlier submissions.
function useTimeline(project:Project,sequence:ScheduleVersion[],active:string){
  const cache=useRef(new Map<string,TrendSnapshot|null>())
  const [revision,bump]=useState(0),[retry,again]=useState(0)
  const settings=project.controlBasis?.milestoneVariance
  const ids=JSON.stringify(sequence.map(v=>v.id))
  const scope=JSON.stringify([settings?.groups,project.controlBasis?.trackerPlan])
  useEffect(()=>{
    cache.current.clear()
  },[scope])
  useEffect(()=>{
    let cancelled=false
    const pinned=[active,sequence[0]?.id].filter(Boolean)
    async function read(){
      for(const v of sequence) {
        if(cancelled)return
        if(cache.current.has(v.id))continue
        try{
          const a=v.analysis
          const present=a&&(Object.keys(a.traceTasks||{}).length||a.allTasksForPaths?.length||
            a.finishedActivities?.length||a.notStartedActivities?.length||a.inProgressActivities?.length)
          const full=present?v:await loadVersionAnalysis(v.id,{retainWith:pinned})
          if(cancelled)return
          const analysis=full?.analysis
          cache.current.set(v.id,analysis&&(present||full.analysisState==='loaded')?
            trendSnapshot(analysis,settings,project.controlBasis):null)
        }catch{if(cancelled)return;cache.current.set(v.id,null)}
        bump(n=>n+1)
        // Yield between submissions, even when the data is already cached.
        await new Promise<void>(resolve=>setTimeout(resolve,0))
      }
    }
    void read()
    return ()=>{cancelled=true}
    // Hydration updates the project metadata. Only a new selection needs a new batch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[ids,active,retry,scope])
  const progress=sequence.filter(v=>cache.current.has(v.id)).length
  const failed=sequence.filter(v=>cache.current.get(v.id)===null)
  const complete=progress===sequence.length
  const rows=useMemo(()=>complete?trendRows(sequence.map(v=>cache.current.get(v.id)||null)):[],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ids,complete,revision])
  return {rows,failed,progress,complete,reload:()=>{
    failed.forEach(v=>cache.current.delete(v.id))
    again(n=>n+1)
  }}
}

export default function MilestoneTrend(p:Props){
  const {project,version,base,selected,focusKey,onReady}=p
  const baseline=base||(['baseline','rebaseline'].includes(version.scheduleType||'')?version:undefined)
  const updates=useMemo(()=>baseline?updateSequence(project.versions,baseline):[],[project.versions,baseline])
  const [end,through]=useState(version.id)
  const endIndex=updates.findIndex(v=>v.id===end)
  const limit=endIndex<0?updates.length:endIndex+1
  const sequence=baseline&&updates.length?[baseline,...updates.slice(0,limit)]:[]
  const {rows,progress,complete,failed,reload}=useTimeline(project,sequence,version.id)
  const [mode,chooseMode]=useState<'delta'|'change'>('delta')
  const [pins,pin]=useState<string[]|undefined>(focusKey?[focusKey]:undefined)
  const [query,search]=useState(''),[phase,setPhase]=useState(''),[type,setType]=useState('')
  const [scope,setScope]=useState(focusKey?'charted':'selected')
  const [error,setError]=useState(''),[working,setWorking]=useState(false)
  const [point,inspect]=useState<{row:TrendRow;index:number}>()
  const tray=useRef<HTMLDivElement>(null)
  const results=useRef<HTMLDivElement>(null)
  const typeKey=JSON.stringify([p.exact,focusKey,unique(selected.map(m=>p.exact?m.key:m.type))])
  const initialTypes=useRef(typeKey)
  useEffect(()=>{
    if(typeKey===initialTypes.current)return
    initialTypes.current=typeKey
    pin(undefined);setScope('selected');search('');setPhase('');setType('')
  },[typeKey])
  useEffect(()=>{
    const el=tray.current
    if(!el)return
    const reveal=()=>{
      const tab=el.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
      if(tab)el.scrollLeft=Math.max(0,tab.offsetLeft-el.clientWidth+tab.offsetWidth+12)
    }
    reveal()
    if(typeof ResizeObserver==='undefined')return
    const observer=new ResizeObserver(reveal)
    observer.observe(el)
    return ()=>observer.disconnect()
  },[limit])
  useEffect(()=>{
    const table=results.current
    if(table)table.scrollLeft=table.scrollWidth
  },[limit,complete])
  const chosen=new Set(selected.map(m=>m.key))
  const selectedTypes=new Set(selected.map(m=>m.type))
  const selectedRows=rows.filter(r=>chosen.has(r.key)||!p.exact&&selectedTypes.has(r.type))
  const check=(r:TrendRow)=>(!phase||phase===r.phase)&&(!type||type===r.type)&&
    (!query.trim()||(eventLabel(r)+' '+r.type).toLowerCase().includes(query.trim().toLowerCase()))
  const pool=scope==='selected'?selectedRows:rows
  const candidates=pool.filter(check)
  const plotted=pins?pins.map(k=>rows.find(r=>r.key===k)).filter((r):r is TrendRow=>!!r):
    candidates.filter(r=>r.points.some((x,i)=>i&&x[mode]!==null)).slice(0,3)
  const ids=plotted.map(r=>r.key)
  const visible=scope==='charted'?plotted.filter(check):candidates
  const versions=sequence.map(v=>({label:scheduleName(v),dataDate:scheduleDataDate(v),fileName:v.fileName}))
  const chartLabels=versions.map((v,i)=>({...v,label:shortName(i)}))
  function remove(key:string){
    const next=ids.filter(k=>k!==key)
    pin(next)
    if(!next.length&&scope==='charted')setScope('all')
  }
  function setScopeTo(next:string){
    if(scope==='charted'&&next==='selected'&&pins?.length===1&&pins[0]===focusKey)pin(undefined)
    setScope(next);setPhase('');setType('');search('')
  }
  const exportReady=complete&&!!visible.length&&!working
  useEffect(()=>{onReady(exportReady);return ()=>onReady(false)},[exportReady,onReady])
  function printRows(){
    if(!exportReady)return
    setError('')
    printSelection({
      title:'Milestone Variance · Trend',
      project:project.projectId||project.name,version:scheduleName(version),dataDate:scheduleDataDate(version),
      meta:[
        'Through '+scheduleTitle(sequence[limit]),mode==='delta'?'Variance from baseline':'Change from previous submission',
        'Negative means later in calendar days · A means actual',scope+' milestones',phase,type,
        failed.length?'Unavailable schedules · '+failed.map(scheduleName).join(', '):''],
      columns:versions.map((v,i)=>[shortName(i),v.label,date(v.dataDate,true)].join(' · ')),
      first:'Milestone',
      rows:visible.map(r=>({id:r.id,item:r.name,detail:[r.phase,r.kind].filter(Boolean).join(' · '),
        values:r.points.map((pt,i)=>date(pt.date,true)+(pt.actual?' A':'')+' · '+(pt.issue||(!i?'Baseline':shown(pt[mode]))))}))
    },setError)
  }
  async function save(){
    if(!exportReady)return
    setWorking(true);setError('')
    try{
      const label=project.projectId||project.name
      p.onDownload(await trendWorkbook(visible,{project:label,versions}),label+' - Milestone trend '+versions[limit].dataDate)
    }catch{setError('Could not export this selection. Try a smaller range.')}
    finally{setWorking(false)}
  }
  if(!baseline||!updates.length)return <div className="box none mv-space">
    {!baseline?'Choose a baseline above to see its updates.':'There are no updates following this baseline. Choose an earlier baseline or upload an update.'}
  </div>
  return <div className="mv-history" data-navigation-controls>
    <button hidden ref={p.printRef} onClick={printRows}>Print trend</button>
    <button hidden ref={p.exportRef} onClick={save}>Export trend</button>
    <section className="box mv-range">
      <div className="mv-line">
        <h3>Trend through {shortName(limit)} <span title={scheduleTitle(sequence[limit])}>{scheduleTitle(sequence[limit])}</span></h3>
        <div className="seg" role="group" aria-label="Trend comparison">
          <button aria-pressed={mode==='delta'} onClick={()=>chooseMode('delta')}>vs baseline</button>
          <button aria-pressed={mode==='change'} onClick={()=>chooseMode('change')}>vs previous</button>
        </div>
      </div>
      <div ref={tray} className="mv-path" aria-label="Choose the last update">
        <div title={scheduleTitle(baseline)}><strong>Baseline</strong><span>{date(scheduleDataDate(baseline))}</span></div>
        <ArrowRight size={17}/>
        {updates.map((v,i)=><button key={v.id} title={scheduleTitle(v)+' · '+v.fileName} data-included={i<limit}
          aria-label={'Through '+shortName(i+1)+' · '+scheduleTitle(v)} aria-pressed={i+1===limit}
          onClick={()=>through(v.id)}>
          <strong>{shortName(i+1)}</strong><span>{date(scheduleDataDate(v))}</span></button>)}
      </div>
      <p className="fine">Select an update to include every submission through it. Numbers show chronological order. Hover over a date for its P6 version.</p>
    </section>
    {!complete?<div className="box none" role="status">Reading schedules · {progress} of {sequence.length}</div>:<>
      {!!failed.length&&<div className="mv-info" role="alert">Could not read {failed.map(v=>scheduleName(v)).join(', ')}. Missing points stay blank.
        <button className="textbtn" onClick={reload}>Retry</button></div>}
      {error&&<p role="alert" className="bad">{error}</p>}
      <MilestoneTrendChart rows={plotted} versions={chartLabels} mode={mode} onRemove={remove} onPoint={(row,index)=>inspect({row,index})}/>
      <section className="box mv-history-table">
        <div className="options">
          <Select label="Trend scope" value={scope} set={setScopeTo}
            items={[['all','All milestones ('+rows.length+')'],['selected','Selected milestones ('+selectedRows.length+')'],['charted','Charted only ('+plotted.length+')']]}/>
          {(phase||pool.some(r=>r.phase!=='Project'))&&<Select label="Trend phase" value={phase} set={setPhase}
            items={[[ '', 'All phases'],...options(unique(pool.map(r=>r.phase)))]}/>}
          <Select label="Trend milestone type" value={type} set={setType}
            items={[[ '', 'All types'],...options(unique(pool.map(r=>r.type)))]}/>
          <label className="search"><Search size={16}/><input aria-label="Find milestones to chart" type="search"
            placeholder="Find an ID or milestone" value={query} onChange={e=>search(e.target.value)}/></label>
          <button className="textbtn" disabled={!ids.length} onClick={()=>{pin([]);if(scope==='charted')setScope('all')}}><X size={15}/>Clear chart</button>
        </div>
        <div className="foot"><span>{visible.length} {visible.length===1?'milestone':'milestones'} · Select up to five lines to chart together.</span>
          <span>Dates and {mode==='delta'?'variance from baseline':'change from previous submission'} · A = actual</span></div>
        {visible.length?<div ref={results} className="scrollbox">
          <table className="mv-grid" aria-label="Milestone trends by submission"><thead><tr>
            <th scope="col">Chart · Milestone</th>
            {sequence.map((v,i)=><th key={v.id} scope="col" title={scheduleTitle(v)+' · '+v.fileName}>
              {shortName(i)}<small>{compact(scheduleName(v))}</small><small>DD {date(scheduleDataDate(v))}</small>
            </th>)}
          </tr></thead><tbody>
            {visible.map(row=><tr key={row.key} data-pinned={ids.includes(row.key)}>
              <th scope="row"><label>
                <input type="checkbox" aria-label={'Chart '+eventLabel(row)} checked={ids.includes(row.key)}
                  disabled={!ids.includes(row.key)&&ids.length>=5} onChange={e=>e.target.checked?pin([...ids,row.key]):remove(row.key)}/>
                <span>{row.name}<small>{row.phase} · {row.id} · {row.kind}</small></span>
              </label></th>
              {row.points.map((pt,i)=><td key={sequence[i].id}>
                <button onClick={()=>inspect({row,index:i})} title={pt.issue||scheduleTitle(sequence[i])}>
                  {date(pt.date)}{pt.actual&&<span className="actual"> A</span>}
                  <small className={tone(pt[mode])}>{pt.issue?<><AlertTriangle size={13}/> Check</>:!i?'Baseline':shown(pt[mode])}</small>
                </button>
              </td>)}
            </tr>)}
          </tbody></table>
        </div>:<div className="empty"><b>No milestones match this selection.</b>
          <button className="textbtn" onClick={()=>setScopeTo('all')}>Show all milestones</button></div>}
      </section>
      {point&&<PointDialog {...point} sequence={sequence} close={()=>inspect(undefined)}/>}
    </>}
  </div>
}
function PointDialog({row,index,sequence,close}:{row:TrendRow;index:number;sequence:ScheduleVersion[];close:()=>void}){
  const point=row.points[index]
  return <Popover id="mv-point" title={shortName(index)+' · '+row.id} close={close}>
    <div className="mv-entry">
      <h3>{row.name}</h3><p className="fine">{row.phase} · {row.kind} milestone</p>
      <p>{scheduleTitle(sequence[index])}<br/>{sequence[index].fileName}</p>
      {point.issue&&<p className="mv-info">{point.issue}</p>}
      <div className="mv-pointdates">
        {Array.from(new Set([0,Math.max(index-1,0),index])).map(i=><div key={i}>
          <small>{shortName(i)}</small><b>{date(row.points[i].date,true)}</b>
          <span>{row.points[i].date?row.points[i].actual?'Actual':'Forecast':'Unavailable'}</span>
        </div>)}
      </div>
      {index>0&&<div className="mv-line"><span>Variance from baseline</span><strong className={tone(point.delta)}>{shown(point.delta)}</strong></div>}
      {index>0&&<div className="mv-line"><span>Change from {shortName(index-1)}</span><strong className={tone(point.change)}>{shown(point.change)}</strong></div>}
      <p className="fine">Calendar days · A negative number means the date moved later.</p>
    </div>
  </Popover>
}
