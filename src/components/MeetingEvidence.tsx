'use client'

import {ArrowUpRight,CalendarRange,Check,FileText,GitFork,Plus,ScanSearch} from 'lucide-react'
import type {BriefFinding,BriefProps} from '@/lib/meetingTypes'
import type {TrackerRow} from '@/lib/projectTracker'
import type {TrackerLink} from '@/lib/trackerLogic'
import {evidenceDate as date,evidenceName as name,evidencePath,predecessorChanges,traceStep,traceTitle,linkedHeading,eventChange,movement} from '@/lib/meetingEvidence'
import {Back,Foot,Pill,Role} from './MeetingParts'

type Props=BriefProps & {item:BriefFinding;chosen:boolean;toggle:()=>void;agenda:()=>void}
type Data=Pick<Props,'item'|'input'|'open'>
const code=(r:TrackerRow)=>r.t.task_code||r.code||'Missing ID'
const dayCount=(d:number|null)=>d===null?'—':d+' d'
const color=(d:number|null)=>d===null||d===0?'':d<0?'later':'me-early'

function LinkedDeliveries({item,input,open,rows}:Data & {rows:TrackerRow[]}){
  const check=new Set(item.checkIds)
  const {comparison,referenceLabel,versionLabel}=input
  const area=rows.every(r=>r.area===rows[0].area)&&rows[0].area!=='Unclassified'?rows[0].area+' ':''
  return <>
    <div className="padded"><h2>{linkedHeading(rows)}</h2>
      <p>{area}finish dates{comparison?' · Changes in calendar days':''}</p>
    </div>
    <div className="scopetable" role="group" aria-label="Linked schedule activities">
      <div className="srow col">
        <span>Phase / ID</span><span>{comparison?referenceLabel:'Start'}</span><span>{versionLabel}</span>
        <span>{comparison?'Change':'Float'}</span><span>In issue title?</span>
      </div>
      {rows.map(r=>{
        const id=r.t.task_id,verify=check.has(id),delta=eventChange(r,comparison)
        const old=comparison?(r.bl.match==='Matched'?r.bl.finish:''):r.start
        return <button key={id} className={'srow me-open'+(verify?' verify':'')} type="button" onClick={()=>open(r)} title={name(r)}>
          <span><b>{r.phase}</b><small>{code(r)}</small></span>
          <span data-label={comparison?referenceLabel:'Start'}>{date(old)}</span>
          <strong data-label={versionLabel}>{date(r.finish)}</strong>
          <span data-label={comparison?'Change':'Float'} className={color(comparison?delta:r.tf)}>{comparison?movement(delta):dayCount(r.tf)}</span>
          <span data-label="In issue title?">{verify?<Pill tone="orange">Verify</Pill>:<span className="inScope"><Check size={15}/> Yes</span>}</span>
        </button>
      })}
    </div>
  </>
}

function ActivityDates({input,item}:Data){
  const {comparison,referenceLabel,versionLabel}=input
  const {row:r,removed}=item
  const c=r.bl
  const ref=comparison&&(removed||c.match==='Matched')
  const comparable=ref&&!removed&&!c.typeChanged
  const changes=predecessorChanges(item,input)
  const oldDuration=c.duration??(removed?r.duration:null)
  const stats=[
    ['Start',date(c.start||(removed?r.start:'')),date(r.start),c.deltaStart],
    ['Finish',date(c.finish||(removed?r.finish:'')),date(r.finish),c.deltaFinish],
    ['Status',c.status||(removed?r.status:'—'),r.status,null],
    ['Original duration',dayCount(oldDuration),dayCount(r.duration),null],
    ['Total float',removed?dayCount(r.tf):'—',dayCount(r.tf),null]
  ] as const
  return <>
    <div className="padded"><h2>Activity details</h2>
      <p>{name(r)}</p>
    </div>
    <div className="me-compare" data-reference={comparison}>
      <div className="me-values col"><span>Field</span>{comparison&&<span>{referenceLabel}</span>}<span>{versionLabel}</span></div>
      {stats.map(([label,old,current,delta])=>
        <div className="me-values" key={label}><b>{label}</b>{comparison&&<span>{ref?old:'—'}</span>}
          <span>{removed?'—':current}{comparable&&delta!==null&&<small className={color(delta)}>{movement(delta)}</small>}</span>
        </div>)}
    </div>
    {!!changes.length&&<div className="me-compare">
      <div className="me-values col"><span>Predecessor</span><span>{referenceLabel}</span><span>{versionLabel}</span></div>
      {changes.map(({code,prior,current})=><div className="me-values" key={code}><b>{code}</b><span>{prior||'No link'}</span><span>{current||'No link'}</span></div>)}
    </div>}
    <p className="me-note">{comparison?(removed?'ID absent from the selected schedule. Verify a rename or scope change.':
      c.match==='Ambiguous'?'No unique activity ID match. Verify the comparison.':
      c.match!=='Matched'?'No matching ID in the reference schedule.':
      c.typeChanged?'Activity type changed. Check dates separately.':'Date changes use calendar days.'):'No comparison schedule selected.'}
      {' '}Duration and float use working days.{(r.assumedHours||c.assumedHours)&&' Missing calendar hours use 8 h/day.'}
    </p>
  </>
}

function Neighbors({input,item,open}:Data){
  const row=item.row
  const byId=new Map(input.tracker.rows.map(t=>[t.t.task_id,t]))
  function list(heading:string,links:TrackerLink[],before:boolean){
    return <div className="me-neighbors"><h3>{heading} · {links.length}</h3>
      {!links.length&&<p className="me-note">No {heading.toLowerCase()} in this export.</p>}
      {links.map((link,i)=>{
        const next=link.task&&byId.get(link.id)
        const start=link.type[before?0:1]==='S'
        const event=next&&(start?next.start:next.finish)
        const lag=Number.isFinite(link.lag)?(link.lag>0?'+':'')+link.lag+' h':'unknown lag'
        return <button key={i} type="button" className="me-open me-row" disabled={!next} onClick={()=>next&&open(next)}>
          <span><b>{next?name(next):'Unresolved activity'}</b>
            <small>{next?code(next):link.id} · {link.type||'Unknown link'} · {lag}</small></span>
          <span>{next&&<><b>{date(event||next.event)}</b><small>{event?(start?'Start':'Finish'):'Event'} · {next.status}</small></>}</span>
        </button>
      })}
    </div>
  }
  return <section className="box">
    <div className="padded">
      <div className="boxhead"><h2>{item.removed?'Check the missing activity':'Direct relationships'}</h2>
        {!item.removed&&<button className="link" onClick={()=>open(row)}>Trace <GitFork size={16}/></button>}
      </div>
      <p>{item.request}</p>
    </div>
    {!item.removed&&<>
      {list('Predecessors',row.preds,true)}
      {list('Successors',row.succs,false)}
    </>}
  </section>
}

function Trace({input,item,open,trace}:Data & {trace:NonNullable<ReturnType<typeof evidencePath>>}){
  const {path,end,allFS}=trace
  const delta=eventChange(end,input.comparison)
  const change=delta===null?'':delta===0?' is unchanged':' moved '+Math.abs(delta)+' calendar '+(Math.abs(delta)===1?'day':'days')+(delta<0?' later':' earlier')
  return <section className="box trace">
    <div className="padded"><div className="boxhead"><h2>Path to {traceTitle(end)}</h2>
      <button type="button" className="link" onClick={()=>open(end)}>Trace <GitFork size={16}/></button>
    </div><p>{allFS?'Finish-to-start links':'Linked activities'} in {input.versionLabel}</p></div>
    <div className="path">
      {path.map((r,i)=><button type="button" key={r.t.task_id} className={'me-open step'+(r===end?' end':'')}
        onClick={()=>open(r)} title={name(r)}>
        <span className="node"/>
        <span><b>{!i&&item.kind==='scope'?item.title:traceStep(r)}</b><small>{code(r)}</small></span>
        <strong>{date(r.event)}</strong>
      </button>)}
    </div>
    <div className={'delta'+(delta===null||delta===0?' me-neutral':delta>0?' me-better':'')}>
      <div><b>{traceStep(end)}{change}</b>
        <p>{delta!==null&&<>{date(end.base)} &nbsp; → &nbsp; </>}{date(end.event)}</p>
      </div><CalendarRange size={25}/>
    </div>
  </section>
}

export default function MeetingEvidence(props:Props){
  const {item,p,exit,open,chosen,toggle,agenda,input}=props
  const {row,removed}=item
  const trace=evidencePath(item)
  const rows=item.kind==='scope'&&item.linked?.length&&item.checkIds?.length?item.linked:null
  const source=name(row),letter=source.match(/\bDelay Letter\s*#?\s*\d+\b/i)?.[0]
  const sourceLabel=letter?source.slice(source.indexOf(letter)+letter.length).replace(/^\s*[-–—:]\s*/,''):source
  const instruction=trace?'Schedule links show a possible impact. The XER alone cannot establish how much delay an issue caused.':
    'Confirm field progress and actual constraints before assigning responsibility.'
  return <section className="evidence">
    <div className="title">
      <div><div className="line"><h1>{item.title}</h1><Pill tone="blue">{removed?'Missing ID':row.status}</Pill></div>
        <div className="note"><Back onClick={exit}/><i>/</i><b>{code(row)}</b><i>·</i>{row.area}<i>·</i>{input.versionLabel}</div>
      </div>
      <div className="buttons">
        {!removed&&<button type="button" className="bt" onClick={()=>open(row)}>Open in tracker <ArrowUpRight size={17}/></button>}
        {(chosen||p.canEdit)&&<button type="button" className="bt primary" disabled={p.saving} onClick={chosen?agenda:toggle}
          title={chosen?'Review agenda':'Add to meeting agenda'}>
          {chosen?<Check size={17}/>:<Plus size={17}/>} {chosen?'On agenda':'Add to agenda'}
        </button>}
      </div>
    </div>
    <div className="callout orange">
      <span className="square"><ScanSearch size={24}/></span>
      <div><h3>{item.question}</h3><p>{item.detail}</p></div><Role audience={item.audience}/>
    </div>
    <div className="cols">
      <section className="box">
        {rows?<LinkedDeliveries {...props} rows={rows}/>:<ActivityDates {...props}/>}
        <div className="source"><FileText size={16}/>
          <div>Source · {code(row)}{letter&&<> &nbsp; / &nbsp; {letter}</>}
            <br/><b>{rows?sourceLabel:row.wbs||source}</b>
          </div>
        </div>
      </section>
      {trace?<Trace {...props} trace={trace}/>:<Neighbors {...props}/>}
    </div>
    <Foot text={instruction} other={input.comparison?input.referenceLabel+' → '+input.versionLabel:input.versionLabel}/>
  </section>
}
