'use client'

import {printSelection} from '../lib/schedulePrint'

import {Fragment,useMemo,useRef,useState,type CSSProperties} from 'react'
import {AlertTriangle, CalendarClock, Database, Download, FileSearch, FileSpreadsheet, Flag, Info,
  LayoutGrid, LineChart, List, MessageSquareText, RotateCcw, Search, SlidersHorizontal, Table2} from 'lucide-react'
import type {TrackerRow} from '@/lib/projectTracker'
import {date,num,order,register,summaryText,resolveSelection,variance,type Milestone,type Selection} from '@/lib/milestoneVariance'
import {saveMilestoneVariance, type MilestoneVarianceSettings, type Project,type ScheduleVersion} from '@/lib/projectStore'
import {scheduleDataDate} from '@/lib/versionBrowser'
import {milestoneWorkbook} from '@/lib/milestoneWorkbook'
import {Choose,GroupEditor,Select,Sources,scheduleName,scheduleTitle} from './MilestoneControls'
import MilestoneDetail from './MilestoneDetail'
import MilestoneTrend from './MilestoneTrend'

type Props={
  project:Project; version:ScheduleVersion; versionKey:string; base?:ScheduleVersion; approved?:string
  selectBase:(id:string)=>void; choices:ScheduleVersion[]; canEdit:boolean; rows:TrackerRow[]; baseRows:TrackerRow[]
}
type Mode='matrix'|'list'|'trend'
type Modal='columns'|'sources'|'group'|'detail'
const initial={phase:'',type:'',cut:'',search:'',sort:'phase',status:'',scope:'all',expanded:false}
const checks:[string,string][]=[['','All variances'],['late','Late'],...[7,14,30,60,90,120].map(n=>[String(n),n+'+ days late'] as [string,string]),
  ['early','Early'],['on','On time'],['issue','Dates to verify'],['negative','Negative float'],['missing','No comparison'],['new','Added in update'],['note','With notes']]
const options=(values:string[],label:string):[string,string][]=>[['',label],...Array.from(new Set(values)).sort(order).map(v=>[v,v] as [string,string])]
const tone=(v:number|null)=>v==null?'neutral':v<0?'bad':v>0?'good':'ok'
const heading=(m:Milestone)=>m.phase==='Project'?m.type:m.phase+' · '+m.type
const cell=(phase:string,k:string)=>JSON.stringify([phase,k])
const empty:MilestoneVarianceSettings={}

function Summary({selected,columns,phase,type,open,select,hasBase}:{
  selected:Milestone[]; columns:string[]; phase:string;type:string;open:(m:Milestone)=>void
  select:(field:'phase'|'type'|'cut',value:string)=>void;hasBase:boolean
}){
  const measured=selected.map(variance).filter((v):v is number=>v!=null)
  const late=measured.filter(v=>v<0).length, high=measured.filter(v=>v<=-90).length
  const max=measured.reduce((a,v)=>Math.max(a,-v),4), unit=max>80?10:max>20?5:1, scale=Math.ceil(max/(4*unit))*4*unit
  const grouped=selected.some(m=>m.phase!=='Project')
  const visible=grouped?Array.from(new Set(selected.map(m=>m.phase))):columns
  const prefix=visible[0]?.match(/^(.*?)(\d+)$/)?.[1]||''
  const shared=grouped&&prefix&&visible.every(p=>p.startsWith(prefix)&&/^\d+$/.test(p.slice(prefix.length)))
  const cells=new Map(selected.map(m=>[cell(m.phase,m.type),m]))
  return <section className="box" id="summary" aria-label="Variance overview">
    <div className="metrics">
      <div className="mtitle"><Flag className="ic" size={18}/>Late milestones</div>
      <button className="nlate" onClick={()=>select('cut','late')} title="Late out of selected milestones with both dates">
        <b>{late}</b><span>/ {measured.length}</span><em>{measured.length?Math.round(late/measured.length*100)+'% late':'No match'}</em></button>
      <button className="mini" onClick={()=>select('cut','90')}><CalendarClock className="ic" size={17}/>90+ days late<b>{high}</b></button>
      <button className="mini amber" onClick={()=>select('cut','issue')}><AlertTriangle className="ic" size={17}/>Dates to verify<b>{selected.filter(m=>m.issue).length}</b></button>
    </div>
    <div className="chart">
      <div className="charthead"><div><strong>{grouped?'Days late by phase':'Days late by milestone'}</strong><span>vs baseline</span></div>
        {grouped&&<div className="legend">{columns.map((k,i)=><button key={k} onClick={()=>select('type',k)} title={k}
          className={'tone'+(i%6)+(type===k?' on':'')} aria-label={'Filter '+k}><i/><span>{k}</span></button>)}</div>}
      </div>
      <div className="mv-plotwrap"><div className="plot" style={{minWidth:visible.length*(grouped?Math.max(columns.length*13+12,shared?42:90):105)}}>
        {[0,1,2,3,4].map(n=><div key={n} className="gridline" style={{bottom:n*25+'%'}}><span>{n*scale/4}</span></div>)}
        {visible.map(p=><div key={p} className={'cluster'+(phase===p?' chosen':'')}>
          <div className="barset">{(grouped?columns:[p]).map((k,i)=>{
            const m=cells.get(cell(grouped?p:'Project',k))
            return m?<button key={k} className={'bar tone'+(i%6)} onClick={()=>open(m)} title={heading(m)+' · '+summaryText(m)}
              aria-label={heading(m)+', '+summaryText(m)} style={{'--size':Math.max(0,-(variance(m)??0))/scale*100+'%'} as CSSProperties}><i/></button>:
              <span key={k} className="bar"/>
          })}</div>
          <button className="axlabel" onClick={()=>select(grouped?'phase':'type',p)} title={p} aria-label={'Filter '+p}>{shared?p.slice(prefix.length):p}</button>
        </div>)}
        {!measured.length&&<div className="nodates">{hasBase?'No matching dates for these milestones.':'Choose a baseline to compare dates.'}</div>}
      </div></div>
      <span className="axisname">{shared?prefix:''}</span>
    </div>
  </section>
}
const labelFor=(v:ScheduleVersion)=>v.scheduleType==='baseline'||v.scheduleType==='rebaseline'?'P6 baseline':'Update'
export function download(blob:Blob,filename:string){
  const url=URL.createObjectURL(blob)
  const link=document.createElement('a')
  link.href=url;link.download=filename.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,155)+'.xlsx'
  document.body.appendChild(link);link.click();link.remove()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}
export default function MilestoneVariance({project,version,versionKey,base,approved,selectBase,choices,canEdit,rows,baseRows}:Props) {
  const settings=project.controlBasis?.milestoneVariance||empty
  const notes=settings.notes?.[versionKey]||{}
  const reg=useMemo(()=>register(rows,settings),[rows,settings])
  const [temporary,pick]=useState<Selection>(),[mode,switchMode]=useState<Mode>('matrix'),[filters,filter]=useState(initial)
  const [modal,show]=useState<Modal>(),[detail,setDetail]=useState(''),[queue,setQueue]=useState<string[]>([])
  const [trendFocus,focusTrend]=useState(''),[saving,setSaving]=useState(false),[error,setError]=useState('')
  const [exporting,setExporting]=useState(false),[exportError,failed]=useState('')
  const busy=useRef(false), trendExport=useRef<HTMLButtonElement>(null), trendPrint=useRef<HTMLButtonElement>(null)
  const choice=temporary||settings
  const hasGroups=reg.phases.some(k=>k!=='Project')
  const {selected,columns,eventKeys}=useMemo(()=>resolveSelection(reg,
    !hasGroups&&!choice.columns&&!choice.eventKeys?{columns:reg.families}:choice),[reg,choice,hasGroups])
  const title=project.projectId||project.name, dd=scheduleDataDate(version)
  const versionLabel=labelFor(version)
  const list=mode==='list',trend=mode==='trend', scope=list&&filters.scope==='all'?reg.all:selected
  const withPhase=scope.some(m=>m.phase!=='Project')
  const flat=!withPhase&&!list&&!trend
  const item=reg.all.find(m=>m.key===detail)
  const byKey=new Map(reg.all.map(m=>[m.key,m]))
  const ordered=queue.map(k=>byKey.get(k)).filter((m):m is Milestone=>!!m)
  const found=scope.filter(m=>{
    const {phase,type,search,status,cut}=filters, v=variance(m)
    if(phase&&phase!==m.phase||type&&type!==m.type||status&&status!==m.status)return false
    if(search&&![m.id,m.type,m.name,m.row.wbs,m.phase].join(' ').toLowerCase().includes(search.trim().toLowerCase()))return false
    if(!cut)return true
    if(cut==='issue')return !!m.issue
    if(cut==='negative')return (m.tf??0)<0
    if(cut==='new')return m.row.bl.match==='New ID'
    if(cut==='note')return !!notes[m.key]
    if(cut==='missing')return v==null
    if(v==null)return false
    return cut==='late'?v<0:cut==='early'?v>0:cut==='on'?v===0:v<=-Number(cut)
  })
  if(filters.sort==='late')found.sort((a,b)=>(variance(a)??Infinity)-(variance(b)??Infinity))
  if(filters.sort==='date')found.sort((a,b)=>(a.current||'9999').localeCompare(b.current||'9999'))
  if(filters.sort==='tf')found.sort((a,b)=>(a.tf??Infinity)-(b.tf??Infinity))
  function reset(){filter(initial)}
  function cut(field:'phase'|'cut'|'type',key:string){
    switchMode('matrix')
    filter({...initial,[field]:filters[field]===key?'':key,expanded:field==='type'&&filters.type!==key})
  }
  function open(m:Milestone){
    setQueue((found.includes(m)?found:selected.includes(m)?selected:reg.all).map(r=>r.key))
    setDetail(m.key);show('detail')
  }
  function close(){show(undefined);setError('')}
  function history(m?:Milestone){close();focusTrend(m?.key||'');switchMode('trend')}
  async function write(next:MilestoneVarianceSettings){
    if(!canEdit||busy.current)return false
    busy.current=true;setSaving(true);setError('')
    try{
      const ok=await saveMilestoneVariance(project.id,{milestoneVariance:next},project)
      if(!ok)setError('Save could not be confirmed. Reload the latest project and try again.')
      return ok
    }catch{setError('Could not save. Check your connection and try again.');return false}
    finally{setSaving(false);busy.current=false}
  }
  async function saveNote(m:Milestone,value:string) {
    if(!m.unique)return false
    const next={...notes}
    if(value)next[m.key]=value
    else delete next[m.key]
    return write({...settings,notes:{...settings.notes,[versionKey]:next}})
  }
  async function saveGroup(phase:string,type:string,restore:boolean) {
    if(!item?.unique)return
    const groups={...settings.groups}
    if(restore)delete groups[item.row.code]
    else groups[item.row.code]={phase,type}
    const next={...settings,groups}
    if(await write(next)){
      const moved=register(rows,next).all.find(m=>m.key===detail)
      if(eventKeys&&!choice.eventKeys)pick({eventKeys})
      else if(moved&&!eventKeys&&!columns.includes(moved.type))pick({columns:[moved.type,...columns]})
      reset();close()
    }
  }
  function printRows(){
    failed('')
    if(trend){trendPrint.current?.click();return}
    printSelection({
      title:'Milestone Variance · '+(list?'Milestone list':flat?'Selected milestones':'By phase'),
      project:title,version:scheduleName(version),dataDate:dd,
      meta:[base?'Baseline · '+scheduleTitle(base):'No baseline selected',
        filters.phase,filters.type,filters.status,checks.find(([key])=>key===filters.cut)?.[1],
        'Baseline minus selected date in calendar days · Negative means later · A means actual'],
      first:'Milestone',
      columns:[...(withPhase?['Phase']:[]),'Type','Baseline','Selected','Variance (cd)','Float (wd)','Status','Review'],
      rows:found.map(m=>({id:m.id,item:m.name,detail:m.kind,
        values:[...(withPhase?[m.phase]:[]),m.type,date(m.baseline,true),date(m.current,true)+(m.row.complete&&m.current?' A':''),num(variance(m)),m.tf,m.status,m.issue]}))
    },failed)
  }
  async function handleExport() {
    if(trend){trendExport.current?.click();return}
    setExporting(true);failed('')
    try{
      const file=await milestoneWorkbook(found,{scope:scope===selected?'Selected milestones':'Milestone list',
        project:title,version:scheduleName(version),baseline:base?scheduleName(base):'None selected',
        dataDate:dd,baselineDate:base?scheduleDataDate(base):'',notes})
      download(file,title+' - Milestone variance '+dd)
    } catch {failed('Could not create the workbook. Reduce the selection or shorten long notes and retry.')}
    finally{setExporting(false)}
  }
  function delta(m:Milestone){
    const d=variance(m)
    return <button className={'delta '+tone(d)} data-open={m.id} onClick={()=>open(m)}
      aria-label={'Open '+m.name+' variance, '+(d==null?'no matched date':num(d)+' calendar days')}
      title={m.id+' · '+(m.issue||summaryText(m))}>{num(d)}{d!=null&&' d'}{notes[m.key]&&<MessageSquareText className="ic" size={15}/>}</button>
  }
  const cells=new Map(found.map(m=>[cell(m.phase,m.type),m]))
  const visibleCols=filters.type?[filters.type]:columns
  const extra=[filters.type,filters.search,filters.status].filter(Boolean).length
  const baselineDate=base?scheduleDataDate(base):''
  const hasUpdates=choices.some(v=>v.scheduleType==='update'||!v.scheduleType)
  const [trendReady,setTrendReady]=useState(false)
  const phaseCount=reg.phases.filter(k=>k!=='Project').length
  const selfReference=trend&&versionLabel==='P6 baseline'
  return <main className="mv-root"><div className="wrap">
    <section className="head">
      <div><h1>Milestone variance</h1>
        <div className="sub"><FileSpreadsheet className="ic" size={17}/><span className="mv-ellipsis" title={version.fileName}>{scheduleName(version)}</span>
          <span className="sep"/>Data date {date(dd,true)}<span className="sep"/>{phaseCount?phaseCount+(phaseCount===1?' phase':' phases'):'Project'}</div>
      </div>
      <div className="actions">
        <button className="btn" id="choose" disabled={!reg.all.length} onClick={()=>show('columns')}><Table2 size={17}/>Choose milestones</button>
        <button className="btn" id="sources" onClick={()=>show('sources')}><Database size={17}/>Data sources</button>
        <button type="button" className="btn" disabled={exporting||(trend?!trendReady:!found.length)} onClick={printRows} title="Print all filtered milestones">Print / PDF</button>
        <button className="btn primary" id="export" disabled={exporting||(trend?!trendReady:!found.length)} onClick={handleExport}><Download size={17}/>Export Excel</button>
      </div>
    </section>
    {!trend&&<Summary selected={selected} phase={filters.phase} type={filters.type} columns={columns} hasBase={!!base} open={open} select={cut}/>}
    <section className="box register">
      <div className="options" data-navigation-controls>
        <div className="seg" aria-label="Display" role="group">
          <button aria-pressed={mode==='matrix'} onClick={()=>{if(mode!=='matrix'){switchMode('matrix');reset()}}}><LayoutGrid className="ic" size={17}/>{selected.some(m=>m.phase!=='Project')?'By phase':'Selected'}</button>
          <button aria-pressed={list} onClick={()=>{if(!list){switchMode('list');reset()}}}><List className="ic" size={17}/>Milestone list</button>
          <button aria-pressed={trend} onClick={()=>{if(!trend)history()}}><LineChart className="ic" size={17}/>Trend</button>
        </div>
        <div className="basis"><span>Baseline</span>
          <Select id="mv-base" label="Comparison baseline" value={base?.id||''} set={selectBase}
            items={[[ '', selfReference?scheduleTitle(version):'Choose baseline'],...choices.map(v=>[v.id,(v.id===approved?'Approved · ':v.scheduleType==='update'?'Update · ':'')+scheduleTitle(v)] as [string,string])]}/>
        </div>
        {!trend&&<div className="filt">
          {withPhase&&<Select id="phase" label="Phase" value={filters.phase} items={options(scope.map(m=>m.phase),'All phases')} set={phase=>filter({...filters,phase})}/>}
          <Select id="vf" label="Variance filter" value={filters.cut} items={checks} set={cut=>filter({...filters,cut})}/>
          {!list&&<button className="btn fil" aria-expanded={filters.expanded} onClick={()=>filter({...filters,expanded:!filters.expanded})}><SlidersHorizontal className="ic" size={16}/>Filters{extra>0&&<span id="fcount">{extra}</span>}</button>}
        </div>}
      </div>
      {!trend&&base&&dd&&baselineDate>dd&&<p className="mv-info" role="status">The reference data date is later than the selected schedule. Check the version order.</p>}
      {!base&&!trend&&<p className="mv-info">{choices.length?'Select a baseline above to calculate variance.':'Upload another schedule to compare dates.'}
        {hasUpdates&&version.scheduleType!=='update'&&<button className="textbtn" onClick={()=>history()}>View updates from this baseline</button>}</p>}
      {exportError&&<p role="alert" className="bad">{exportError}</p>}
      {!trend&&(list||filters.expanded)&&<div id="filters" data-navigation-controls>
        {list&&<Select label="Milestone scope" value={filters.scope} set={scope=>filter({...initial,scope})}
          items={[['all','All milestones ('+reg.all.length+')'],['selected','Selected milestones ('+selected.length+')']]}/>}
        <Select label="Milestone type" value={filters.type} set={type=>filter({...filters,type})} items={options(scope.map(m=>m.type),'All types')}/>
        {list&&<><Select label="Activity status" value={filters.status} set={status=>filter({...filters,status})} items={options(scope.map(m=>m.status),'All statuses')}/>
          <Select label="Sort register" value={filters.sort} set={sort=>filter({...filters,sort})} items={[['phase',withPhase?'Phase order':'Schedule order'],['late','Most late first'],['date','P6 date'],['tf','Lowest float']]}/></>}
        <label className="search"><Search size={16}/><input aria-label="Search milestones" type="search" placeholder="Search by ID, milestone or WBS" value={filters.search} onChange={e=>filter({...filters,search:e.target.value})}/></label>
        <button className="textbtn" onClick={reset}><RotateCcw size={16}/>Reset</button>
      </div>}
      {!trend&&<>
        {!found.length?<div className="empty"><FileSearch className="ic"/><b>{!reg.all.length?'No P6 start or finish milestones were found in this version.':!scope.length?'The selected milestones are unavailable in this version.':'No milestones match these filters.'}</b>
          {reg.all.length>0&&<button className="textbtn" onClick={scope.length?reset:()=>show('columns')}>{scope.length?'Clear filters':'Choose milestones'}</button>}</div>:
          <div className="scrollbox" key={JSON.stringify([mode,visibleCols,filters.phase])}>
            {list||flat?<table className="listtable" aria-label={flat?'Selected milestones':'Milestone register'}>
              <thead><tr>{['Milestone / ID',...(withPhase?['Phase']:[]),'Baseline',versionLabel,'Variance','Float (wd)','Review','Trend'].map(x=><th key={x} className={x==='Baseline'?'picked':''}>{x}</th>)}</tr></thead>
              <tbody>{found.map(m=><tr key={m.key}>
                <td><button className="rowname" onClick={()=>open(m)}>{m.name}<small>{m.id} · {m.kind} · {m.status}</small></button></td>
                {withPhase&&<td data-label="Phase">{m.phase}</td>}<td data-label="Baseline">{date(m.baseline)}</td>
                <td className="curr" data-label={versionLabel}>{date(m.current)}{m.row.complete&&m.current&&<span className="actual"> A</span>}</td>
                <td data-label="Variance">{delta(m)}</td><td data-label="Float (wd)">{num(m.tf)}</td>
                <td data-label="Review">{m.issue?<span className="issue" title={m.issue}><AlertTriangle className="ic" size={16}/>{m.row.bl.match==='New ID'?'New ID':'Verify'}</span>:'—'}</td>
                <td data-label="History"><button className="textbtn mv-trendbtn" disabled={!m.unique} onClick={()=>history(m)} aria-label={'Trend for '+m.name}><LineChart size={17}/>Trend</button></td>
              </tr>)}</tbody></table>:
              <table className="matrix" data-wide={visibleCols.length>3} style={{'--matrix-width':(155+visibleCols.length*325)+'px'} as CSSProperties} aria-label="Selected milestones by phase"><thead>
                <tr><th rowSpan={2}>Phase</th>{visibleCols.map(k=><th colSpan={3} key={k} className={'typehead tone'+(columns.indexOf(k)%6)}><span title={k}><i/><b>{k}</b></span></th>)}</tr>
                <tr>{visibleCols.map(k=><Fragment key={k}><th className="edge">Baseline</th><th>{versionLabel}</th><th>Variance</th></Fragment>)}</tr>
              </thead><tbody>{Array.from(new Set(found.map(m=>m.phase))).map(p=><tr key={p}>
                <th scope="row" data-label={'Baseline / '+versionLabel+' / Variance'}>{p}</th>
                {visibleCols.map(k=>{
                  const m=cells.get(cell(p,k))
                  return m?<Fragment key={k}><td className="edge" data-label={k}>{date(m.baseline)}</td><td className="curr">{date(m.current)}</td><td>{delta(m)}</td></Fragment>:<td colSpan={3} key={k} className="edge dim">—</td>
                })}
              </tr>)}</tbody></table>}
          </div>}
        <div className="foot"><span id="count"><b>{found.length} of {scope.length}</b> {scope===selected?'selected milestones':'milestones'}
          {(extra>0||filters.cut||filters.phase)&&<button className="textbtn" onClick={reset}>Clear filters</button>}</span>
          <span className="hint"><Info className="ic" size={16}/>Select a variance to see dates, logic and changes.</span></div>
      </>}
    </section>
    {trend&&<MilestoneTrend key={base?.id||'default'} project={project} version={version} base={base}
      focusKey={trendFocus} selected={selected} exact={!!eventKeys} exportRef={trendExport} printRef={trendPrint} onReady={setTrendReady} onDownload={download}/>}
    {!trend&&<div className="bottomline">Variance = baseline date − P6 date in calendar days. Negative values mean later dates.<span>{title} · {date(dd)}</span></div>}
    {modal==='columns'&&<Choose reg={reg} columns={columns} selected={selected} eventKeys={eventKeys} canEdit={canEdit} saving={saving} error={error} close={close}
      apply={async(next,persist)=>{
        if(persist){
          const updated={...settings}
          delete updated.columns
          delete updated.eventKeys
          if(!await write({...updated,...next}))return
        }
        pick(next);reset();focusTrend('');close()
        if(!trend)switchMode('matrix')
      }}/>}
    {modal==='sources'&&<Sources reg={reg} version={version} base={base} approved={approved} close={close}
      missing={missingBaseline(rows,baseRows)}/>}
    {modal==='group'&&item&&canEdit&&<GroupEditor reg={reg} item={item} close={close} saving={saving} error={error} apply={saveGroup}/>}
    {modal==='detail'&&item&&<MilestoneDetail item={item} queue={ordered} selected={selected} columns={columns}
      onOpen={m=>{setDetail(m.key);if(!ordered.includes(m))setQueue(selected.map(k=>k.key))}} onClose={close} onEdit={()=>show('group')}
      onTrend={history} canEdit={canEdit} saving={saving} notes={notes} onNote={saveNote} rows={rows} baseRows={baseRows}
      version={versionLabel} baseline="Baseline" project={title} dataDate={dd}/>}
  </div></main>
}
function missingBaseline(rows:TrackerRow[],baseRows:TrackerRow[]){
  const current=new Set(rows.map(r=>r.code))
  return register(baseRows).all.filter(m=>m.unique&&!current.has(m.row.code))
}
