'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { getActiveProject, getVisibleVersions, loadVersionAnalysis, type Project, type ScheduleVersion } from '@/lib/projectStore'
import { analysisDataDate, sourceDay, versionDataDate } from '@/lib/sourceScheduleDate'
import { printReport } from '@/lib/printReport'
import { usePermissions } from '@/lib/usePermissions'
import { useProjectWorkspace } from './useProjectWorkspace'

type V = ScheduleVersion
export const versionName = (v?: V) => v?.versionLabel || v?.fileName || 'Schedule'
export function shortDate(s?: string) {
  const d = sourceDay(s)
  return d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}) : '—'
}
export function scopeVersions(project: Project | null, trends = false) {
  if (!project || project.deletedAt || ['Archived','Deleted'].includes(project.status || '')) return []
  return getVisibleVersions(project).filter(v=>!trends || v.scheduleType !== 'fragnet').sort((a,b)=>
    (versionDataDate(a)||'9999-99-99').localeCompare(versionDataDate(b)||'9999-99-99') ||
    (a.sequenceNumber ?? 0)-(b.sequenceNumber ?? 0) || a.id.localeCompare(b.id))
}
export function initialTrendIds(versions:V[],selected:string) {
  const i = versions.findIndex(v=>v.id===selected)
  if(i<0) return []
  const day=versionDataDate(versions[i])
  return versions.filter((v,k)=>k===i || (day && versionDataDate(v) && k<i)).map(v=>v.id)
}
export function ChangesNav({active}:{active:'changes'|'trend'|'report'}) {
  return <nav aria-label="Changes and trends" className="flex flex-wrap gap-2 text-xs font-semibold print:hidden">
    {([['changes','Compare versions','/dashboard/changes'],['trend','Trends','/dashboard/trend'],['report','Trend report','/dashboard/reports/trend']] as const).map(([id,label,path])=>
      <Link key={id} href={path} aria-current={id===active?'page':undefined} className={'rounded-md border px-3 py-2 '+(id===active?'border-blue-600 bg-blue-600 text-white':'border-slate-200 bg-white text-slate-700 hover:bg-blue-50')}>{label}</Link>)}
  </nav>
}
export async function detailedVersion(projectId:string,id:string,activeId:string) {
  function current() {
    const project=getActiveProject()
    return project?.id===projectId ? scopeVersions(project).find(v=>v.id===id) : undefined
  }
  const v=current()
  if (!v) throw Error('The selected version is no longer available in this project.')
  const loaded=v.analysis?.traceTasks && !['summary','loading','error'].includes(v.analysisState||'')
    ? v : await loadVersionAnalysis(v.id,{retainWith:[activeId]})
  if(!current() || !loaded || loaded.id!==id || loaded.analysisState==='error' || !Object.keys(loaded.analysis?.traceTasks||{}).length)
    throw Error('Cannot load activity details for '+versionName(v)+'. Check the original file in Versions & uploads.')
  return loaded
}

type Measure=number|null
const finite=(x:unknown):Measure=>typeof x==='number' && Number.isFinite(x)?x:null
export function trendPoint(v:V) {
  const a=v.analysis
  const tasks:any[]=Object.values(a?.traceTasks||{})
  const dd=analysisDataDate(a)
  if(!dd || !tasks.length)throw Error(versionName(v)+' needs a source data date and activity details. Deselect it or upload a corrected file.')
  const known=tasks.every(t=>['TK_Complete','TK_NotStart','TK_Active'].includes(t.status_code))
  const open=tasks.filter(t=>t.status_code!=='TK_Complete')
  const complete=known?tasks.length-open.length:null
  const floats=open.filter(t=>String(t.total_float_hr_cnt??'').trim()!=='' && Number.isFinite(Number(t.total_float_hr_cnt)))
  const critical=known && floats.length===open.length && a.sourceFormat!=='MS_PROJECT_XML'
    ? floats.filter(t=>Number(t.total_float_hr_cnt)<=0).length : null
  return {
    id:v.id, name:versionName(v), file:v.fileName, date:dd, number:v.sequenceNumber||0,
    finish:sourceDay(a.projectedEnd), total:tasks.length,
    pct:complete===null?null:Math.round(1000*complete/tasks.length)/10,
    negative:known && floats.length===open.length ? floats.filter(t=>Number(t.total_float_hr_cnt)<0).length : null,
    critical, oos:Array.isArray(a.outOfSequence)?a.outOfSequence.length:null,
    longLead:Array.isArray(a.longLeadItems) ? finite(a.longLeadAtRisk) : null,
    health:finite(a.healthScore), ties:Array.isArray(a.noTies)?a.noTies.length:null,
  }
}
type Point=ReturnType<typeof trendPoint>
function shift(a:string,b:string):Measure {
  return a && b ? (Date.parse(b)-Date.parse(a))/86400000 : null
}
export function trendRows(points:Point[]) {
  const sorted=[...points].sort((a,b)=>a.date.localeCompare(b.date)||a.number-b.number||a.id.localeCompare(b.id))
  return sorted.map((p,i)=>({...p,move:shift(sorted[0].finish,p.finish),prior:i?shift(sorted[i-1].finish,p.finish):null}))
}
type Row=ReturnType<typeof trendRows>[number]
const show=(v:Measure,s='')=>v===null?'—':v+s
const delta=(n:Measure)=>n===null?'—':(n>0?'+':'')+n+'d'
const columns=['Version','Data date','Finish','From first','From prior','Activities','Complete','Negative float','Out of sequence']
const cells=(p:Row)=>[p.name,shortDate(p.date),shortDate(p.finish),delta(p.move),delta(p.prior),String(p.total),show(p.pct,'%'),show(p.negative),show(p.oos)]
const basis='Dates come from the selected files. Finish movement uses calendar days from the first and preceding selections. Positive values mean later. Completion counts finished activities, with equal weight per activity. A dash means unavailable.'
export async function trendDocument(name:string,rows:Row[]) {
  const {Document,Paragraph,HeadingLevel,Packer}=await import('docx')
  const heading=(text:string)=>new Paragraph({text,heading:HeadingLevel.HEADING_1})
  const doc=new Document({creator:'CPMreview',title:name+' · Schedule trends',sections:[{children:[
    heading('CPMreview · Schedule trends'),new Paragraph(name),new Paragraph(basis),
    ...rows.flatMap(p=>[heading(p.name+' · '+shortDate(p.date)),new Paragraph(p.file),
      new Paragraph(cells(p).slice(2).map((value,i)=>columns[i+2]+' '+value).join('  ·  ')),
      new Paragraph('Open at or below zero float '+show(p.critical)+'  ·  Open ends '+show(p.ties)+'  ·  Long-lead items at risk '+show(p.longLead)+'  ·  Health '+show(p.health,'/100'))])
  ]}]})
  return Packer.toBlob(doc)
}

function Chart({label,values,unit='',color}:{label:string;values:Measure[];unit?:string;color:string}) {
  const valid=values.filter((v):v is number=>v!==null)
  const min=Math.min(...valid,0),max=Math.max(...valid,0)
  const x=(i:number)=>10+260*i/(values.length-1)
  const y=(v:number)=>63-53*(v-min)/(max-min||1)
  const path=values.map((v,i)=>v===null?'':(i&&values[i-1]!==null?'L':'M')+x(i)+' '+y(v)).join(' ')
  return <figure className="break-inside-avoid rounded-lg border bg-white p-3">
    <figcaption className="flex flex-wrap justify-between gap-1 text-xs font-semibold text-slate-700">{label}<span>{show(values[0],unit)} → {show(values[values.length-1],unit)}</span></figcaption>
    <svg role="img" aria-label={label+' by version · '+values.map(v=>show(v,unit)).join(', ')} viewBox="0 0 280 75" className="w-full">
      <path d={'M10 '+y(0)+' H270'} stroke="#cbd5e1" strokeDasharray="3 3"/>
      <path d={path} stroke={color} fill="none" strokeWidth="2"/>
      {values.map((v,i)=>v===null?null:<circle key={i} cx={x(i)} cy={y(v)} r="3" stroke={color} fill="white"><title>{i+1} · {show(v,unit)}</title></circle>)}
    </svg>
  </figure>
}

function Results({project,points}:{project:Project;points:Point[]}) {
  const [error,setError]=useState('')
  const rows=trendRows(points)
  const first=rows[0], last=rows[rows.length-1]
  async function word(){
    try {
      const blob=await trendDocument(project.name,rows)
      const a=document.createElement('a')
      a.href=URL.createObjectURL(blob)
      a.download='CPMreview_Trends_'+last.date+'.docx'
      a.click()
      setTimeout(()=>URL.revokeObjectURL(a.href),1000)
    } catch {setError('Word export failed. Use Print / PDF or retry.')}
  }
  return <section id="schedule-trend-output" className="space-y-4 rounded-xl border bg-white p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="font-bold text-lg text-slate-900">CPMreview · {project.name} · Schedule trends</h2>
      <p className="text-xs text-slate-600">{rows.length} versions · {shortDate(first.date)} – {shortDate(last.date)} · {shift(first.date,last.date)} calendar days</p></div>
      <div className="flex gap-2 text-xs font-semibold print:hidden">
        <button onClick={word} className="rounded border px-3 py-2">Download Word</button>
        <button onClick={()=>printReport('schedule-trend-output',{title:project.name+' · Schedule trends',footerLabel:'CPMreview'})} className="rounded bg-blue-600 px-3 py-2 text-white">Print / PDF</button>
      </div>
    </div>
    {error&&<p role="alert" className="text-red-700 print:hidden">{error}</p>}
    <p className="my-2 text-xs text-slate-600">{basis} Charts follow the rows in order, one point per submission.</p>
    <div className="my-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-2">
      <Chart label="Finish vs first" values={rows.map(r=>r.move)} unit="d" color="#b91c1c"/>
      <Chart label="Activities complete" values={rows.map(r=>r.pct)} unit="%" color="#047857"/>
      <Chart label="Negative float" values={rows.map(r=>r.negative)} color="#b91c1c"/>
      <Chart label="Out of sequence" values={rows.map(r=>r.oos)} color="#b45309"/>
      <Chart label="Long-lead items at risk" values={rows.map(r=>r.longLead)} color="#b45309"/>
      <Chart label="Schedule health" values={rows.map(r=>r.health)} unit="/100" color="#2563eb"/>
    </div>
    <div className="overflow-auto print:overflow-visible">
      <table className="w-full text-right text-xs print:text-[9px]"><thead><tr>{columns.map((c,i)=><th key={c} className={'bg-slate-100 p-2 print:p-1 '+(i?'':'text-left')}>{c}</th>)}</tr></thead>
        <tbody>{rows.map((p,n)=><tr key={p.id} className="break-inside-avoid border-b">{cells(p).map((v,i)=><td key={i} className={'p-2 print:p-1 '+(!i?'text-left font-semibold text-slate-900':i===3||i===4?v.startsWith('+')?'text-red-700':v.startsWith('-')?'text-emerald-700':'':'')}>
          {!i&&String(n+1)+'. '}{v}{!i&&p.file!==p.name&&<span className="block text-[10px] font-normal text-slate-500">{p.file}</span>}
        </td>)}</tr>)}</tbody>
      </table>
    </div>
    <div className="mt-3 space-y-1 text-xs text-slate-600">{rows.map((p,i)=><p key={p.id}>{i+1}. {p.name} · Health {show(p.health,'/100')} · Long-lead items at risk {show(p.longLead)} · Open ends {show(p.ties)} · Open activities with zero or negative float {show(p.critical)}</p>)}</div>
  </section>
}

function Selection({project,active}:{project:Project;active:string}) {
  const versions=scopeVersions(project,true)
  const key='cpmr:trend:'+project.id+':'+active
  const [picked,setPicked]=useState<string[]>(()=>{
    try {
      const saved=JSON.parse(sessionStorage.getItem(key)||'null')
      if(Array.isArray(saved) && saved.includes(active) && saved.every(id=>versions.some(v=>v.id===id)))return saved
    } catch {}
    return initialTrendIds(versions,active)
  })
  const [revision,retry]=useState(0)
  const [result,setResult]=useState<{token:string;points?:Point[];error?:string}>()
  const token=JSON.stringify([project.id,active,picked,revision])
  useEffect(()=>{
    let live=true
    if(picked.length<2)return
    async function calculate(){
      const points:Point[]=[]
      try{
        for(const id of picked){
          const v=await detailedVersion(project.id,id,active)
          if(!live)return
          points.push(trendPoint(v))
        }
        setResult({token,points})
      }catch(e){if(live)setResult({token,error:e instanceof Error?e.message:'Unable to load the selected versions.'})}
    }
    const timer=setTimeout(calculate,150)
    return ()=>{live=false;clearTimeout(timer)}
  },[token,picked,active,project.id])
  const update=(ids:string[])=>{
    setPicked(ids)
    try{sessionStorage.setItem(key,JSON.stringify(ids))}catch{}
  }
  if(!versions.some(v=>v.id===active))return <p>Select a baseline or update in the project header to see trends.</p>
  return <>
    <div className="rounded-xl border bg-white p-4 text-xs print:hidden" data-navigation-controls>
      <div className="flex flex-wrap items-center gap-3">
        <strong className="text-sm">{picked.length} of {versions.length} versions</strong>
        <button className="text-blue-700" onClick={()=>update(versions.map(v=>v.id))}>Select all</button>
        <button className="text-blue-700" onClick={()=>update(initialTrendIds(versions,active))}>Through selected version</button>
        <button className="text-blue-700" onClick={()=>update([active])}>Clear others</button>
      </div>
      <p className="my-2 text-slate-600">Choose any baseline and updates. Change the pinned version in the project header. Fragnets are excluded.</p>
      <div className="grid max-h-52 gap-2 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
        {versions.map(v=><label key={v.id} className={'flex items-center gap-2 rounded-md border p-2 '+(picked.includes(v.id)?'border-blue-200 bg-blue-50':'')}>
          <input type="checkbox" disabled={v.id===active} checked={picked.includes(v.id)} onChange={e=>update(e.target.checked?[...picked,v.id]:picked.filter(id=>id!==v.id))}/>
          <span className="break-all"><strong>{shortDate(versionDataDate(v))}</strong> · {versionName(v)}{v.id===active?' · Pinned':''}</span>
        </label>)}
      </div>
    </div>
    {picked.length<2?<p className="rounded-lg bg-blue-50 p-4 text-sm">Select at least two dated versions to see the trend.</p>
      :result?.token!==token?<p role="status">Loading selected schedules…</p>
      :result.error?<p role="alert" className="text-sm text-red-700">{result.error} <button className="underline" onClick={()=>retry(n=>n+1)}>Retry</button></p>
      :result.points?<Results project={project} points={result.points}/>:null}
  </>
}
export default function VersionTrends({report=false}:{report?:boolean}) {
  const {project,version,ready}=useProjectWorkspace()
  const perms=usePermissions()
  const versions=scopeVersions(project,true)
  const selection=JSON.stringify([project?.id,version?.id,versions.map(v=>v.id).sort()])
  return <div className="mx-auto max-w-7xl space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3 print:hidden"><h1 className="text-xl font-bold">{report?'Trend report':'Changes & Trends'}</h1>
      <ChangesNav active={report?'report':'trend'}/>
    </div>
    {!ready||perms.loading?<p>Loading project…</p>:!perms.can.runAdvancedAnalytics?<p>Your workspace role does not include trend analysis.</p>
    :!project||!version||!versions.length?<Link className="text-blue-700" href="/dashboard/workspace">Select a project with an available baseline or update.</Link>
    :<Selection key={selection} project={project} active={version.id}/>}
  </div>
}
