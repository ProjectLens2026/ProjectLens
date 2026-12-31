'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { sourceDay } from '@/lib/sourceScheduleDate'

const blue = '#2464e6', teal = '#079e91', ink = '#29415c', muted = '#596f88'
const ms = 86400000, bottom = 167, height = 200
const fmt = (n:number) => n.toLocaleString('en-US')
const month = new Intl.DateTimeFormat('en-GB', { month:'short', timeZone:'UTC' })
const standard = new Intl.DateTimeFormat('en-GB', { day:'numeric', month:'short', year:'numeric', timeZone:'UTC' })
const stamp = (s:string) => Date.parse(sourceDay(s)) / ms
const legend = {display:'flex', alignItems:'center', gap:16, margin:'12px 0 4px', fontSize:13, minHeight:26, color:ink}

// Match the SVG coordinate system to the panel so text remains legible at narrow widths.
function usePlot() {
  const ref = useRef<HTMLDivElement>(null)
  const [width,setWidth] = useState(580)
  useEffect(()=>{
    const node = ref.current
    if (!node) return
    const measure = () => {
      if (node.clientWidth) setWidth(Math.max(260, node.clientWidth))
    }
    measure()
    if (typeof ResizeObserver==='undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return ()=>observer.disconnect()
  },[])
  return {ref,width}
}

function GridLine({y,left,right,label}:{y:number;left:number;right:number;label:string}) {
  return <g>
    <line x1={left} x2={right} y1={y} y2={y} stroke="#dce5f0" strokeDasharray={y===bottom?undefined:'3 4'}/>
    <text x={left-8} y={y+4} textAnchor="end" fill={muted} fontSize={12}>{label}</text>
  </g>
}

type CurveProps = {
  events:{before:string;after:string}[]
  dataDate:string
  referenceLabel:string
  currentLabel:string
}
export function ScheduleCurve({events,dataDate,referenceLabel,currentLabel}:CurveProps) {
  const {ref,width} = usePlot()
  const gradient = 'pd-curve-'+useId().replace(/:/g,'')
  const {before,after} = useMemo(()=>{
    const before:number[]=[], after:number[]=[]
    for (const pair of events) {
      const a = stamp(pair.before), b = stamp(pair.after)
      if (Number.isFinite(a) && Number.isFinite(b)) {before.push(a);after.push(b)}
    }
    return {before:before.sort((a,b)=>a-b), after:after.sort((a,b)=>a-b)}
  },[events])
  const total = before.length
  if (!total) return <div ref={ref} style={{padding:'28px 0',textAlign:'center',color:muted}}>
    No matching activity dates are available for this comparison.
  </div>
  const first = Math.min(before[0],after[0]), last = Math.max(before[total-1],after[total-1])
  // Always retain one day of padding for a single shared milestone date.
  const padding = Math.max(1,Math.ceil((last-first)*0.025))
  const start = first-padding, end = last+padding
  const left = 43, right = width-9, top = 31
  const x = (day:number) => left+(right-left)*(day-start)/(end-start)
  const y = (n:number) => bottom-(bottom-top)*n/total
  // One vertical step for all activities on a date. No day-by-day loop over the project.
  const trace = (series:number[]) => {
    let path = 'M'+left+' '+bottom
    series.forEach((day,i)=>{
      if (day!==series[i+1]) path+='H'+x(day).toFixed(2)+'V'+y(i+1).toFixed(2)
    })
    return path+'H'+right
  }
  const marker = stamp(dataDate), showMarker = marker>=first && marker<=last
  const count = (dates:number[])=>dates.reduce((n,d)=>n+Number(d<=marker),0)
  const pc = (n:number)=>(100*n/total).toFixed(1)+'%'
  const r = count(before), c = count(after)
  const leftText = x(marker)>right-67
  const dateX = Math.min(right-48,Math.max(left+48,x(marker)))
  const gap = Math.abs(y(r)-y(c))<19
  const series = [
    {label:referenceLabel || 'Reference',count:r,color:teal,path:trace(before)},
    {label:currentLabel || 'Current',count:c,color:blue,path:trace(after)},
  ]
  const tickStart = Math.max(x(first),left+40), tickEnd = Math.min(x(last),right-40)
  const ticks = Math.min(last-first,Math.max(1,Math.floor((tickEnd-tickStart)/(last-first<365?96:82))))
  const description = 'Cumulative scheduled finishes for '+fmt(total)+' matched activities. '+
    standard.format(first*ms)+' through '+standard.format(last*ms)+'. '+
    (showMarker ? standard.format(marker*ms)+'. '+series.map(s=>s.label+' '+pc(s.count)).join(', ') : '')
  return <div ref={ref} style={{minWidth:0}}>
    <div style={legend}>
      {series.map((s,i)=><span key={i} title={s.label} style={{display:'inline-flex',alignItems:'center',gap:6,minWidth:0}}>
        <i style={{background:s.color,width:18,height:3,borderRadius:3,flexShrink:0}}/>
        <span style={{overflow:'hidden',whiteSpace:'nowrap',textOverflow:'ellipsis'}}>{s.label}</span>
      </span>)}
    </div>
    <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={description}>
      <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor={blue} stopOpacity=".14"/><stop offset="100%" stopColor={blue} stopOpacity=".015"/>
      </linearGradient></defs>
      {[0,25,50,75,100].map(p=><GridLine key={p} y={y(p*total/100)} left={left} right={right} label={p+'%'}/>)}
      {Array.from({length:ticks+1},(_,i)=>{
        const day = ticks ? Math.round(first+(last-first)*i/ticks) : first
        const date = new Date(day*ms)
        return <text key={day} x={!ticks?x(day):!i?left:i===ticks?right:x(day)} y={191} fill={muted} fontSize={12}
          textAnchor={!ticks?'middle':!i?'start':i===ticks?'end':'middle'}>
          {last-first<365 ? standard.format(date) : month.format(date)+' '+date.getUTCFullYear()}
        </text>
      })}
      <path d={series[1].path+'V'+bottom+'H'+left+'Z'} fill={'url(#'+gradient+')'}/>
      {series.map((s,i)=><path key={i} d={s.path} stroke={s.color} strokeWidth={2.7} fill="none"
        strokeDasharray={i===1&&s.path===series[0].path?'6 6':undefined} strokeLinejoin="round"/>)}
      {showMarker && <g>
        <line x1={x(marker)} x2={x(marker)} y1={23} y2={bottom} stroke="#879eb9" strokeDasharray="4 4"/>
        <rect x={dateX-48} y={2} width={96} height={22} rx={5} fill="#edf2f8"/>
        <text x={dateX} y={17} fontSize={12} fill={ink} fontWeight={600} textAnchor="middle">{standard.format(marker*ms)}</text>
        {series.map((s,i)=>{
          const high = i===0?r>=c:c>r
          const ty = y(s.count)+(gap?(high?-7:12):4)
          return <g key={i}>
            <circle cx={x(marker)} cy={y(s.count)} r={5} stroke="#fff" strokeWidth={2} fill={s.color}/>
            <text x={x(marker)+(leftText?-9:9)} y={Math.max(31,Math.min(177,ty))} textAnchor={leftText?'end':'start'}
              fill={i===0?'#007970':'#1854cc'} stroke="white" strokeWidth={3} paintOrder="stroke" fontSize={13} fontWeight={700}>
              {pc(s.count)}
            </text>
          </g>
        })}
      </g>}
    </svg>
  </div>
}

type LookaheadProps={
  days:{date:string;starts:number;finishes:number}[]
  onDay:(date:string,type:'start'|'finish'|'both')=>void
}
const short = new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:1})
export function LookaheadBars({days,onDay}:LookaheadProps) {
  const {ref,width} = usePlot()
  const max = Math.max(1,...days.map(d=>Math.max(d.starts,d.finishes)))
  const factor = 10**Math.floor(Math.log10(max/4))
  const step = Math.max(1,[1,2,2.5,5,10].map(m=>factor*m).find(n=>Number.isInteger(n)&&4*n>=max) || Math.ceil(max/4))
  const levels = Math.ceil(max/step)
  const left = max>=1000?50:34, right=width-3, pitch = (right-left)/Math.max(days.length,1)
  const y=(n:number)=>bottom-(bottom-30)*n/(step*levels)
  const series = [
    {key:'starts',type:'start',color:blue},
    {key:'finishes',type:'finish',color:teal},
  ] as const
  const trigger=(label:string,date:string,type:'start'|'finish'|'both')=>({
    role:'button',tabIndex:0,'aria-label':label,
    onClick:()=>onDay(date,type),
    onKeyDown:(e:React.KeyboardEvent<SVGGElement>)=>{
      if(e.key==='Enter'||e.key===' '){e.preventDefault();onDay(date,type)}
    }
  })
  return <div ref={ref} className="pd-bars" style={{minWidth:0}}>
    <style>{`
      .pd-bars button:hover {text-decoration:underline}
      .pd-bars g[role=button]{cursor:pointer}
      .pd-bars g[role=button]:hover .pd-hit,.pd-bars g[role=button]:focus-visible .pd-hit{fill:#edf4ff;stroke:#759cdc}
      .pd-bars g[role=button]:focus-visible{outline:none}
    `}</style>
    <div style={legend}>
      {series.map(s=><button type="button" key={s.key} onClick={()=>onDay('',s.type)}
        style={{display:'inline-flex',alignItems:'center',gap:5,cursor:'pointer'}}>
        <i style={{width:11,height:11,borderRadius:2,background:s.color}}/>
        <strong>{fmt(days.reduce((n,d)=>n+d[s.key],0))}</strong> {s.key}
      </button>)}
    </div>
    <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} role="group" aria-label="Scheduled starts and finishes by day">
      {Array.from({length:levels+1},(_,i)=><GridLine key={i} left={left} right={right} y={y(i*step)} label={short.format(i*step)}/>)}
      {days.map((d,i)=>{
        const cx = left+pitch*(i+.5), dt = new Date(d.date+'T00:00:00Z')
        const title = standard.format(dt)
        const barWidth = Math.min(18,pitch*.34)
        const dx = Math.min(15,pitch*.24)
        return <g key={d.date}>
          <g {...trigger(title+', '+fmt(d.starts)+' starts and '+fmt(d.finishes)+' finishes',d.date,'both')}>
            <title>{title+' · All starts and finishes'}</title>
            <rect x={cx-pitch/2+1} y={!d.starts&&!d.finishes?2:bottom+2} width={pitch-2}
              height={!d.starts&&!d.finishes?195:28} className="pd-hit" fill="transparent" rx={4}/>
            {!d.starts&&!d.finishes&&<text x={cx} y={bottom-8} fill={muted} textAnchor="middle" fontSize={12}>0</text>}
            <text x={cx} y={188} textAnchor="middle" fontSize={pitch<55?11:12.5} fill={muted}>
              {pitch<46 ? dt.getUTCDate() : month.format(dt)+' '+dt.getUTCDate()}
            </text>
          </g>
          {series.map((s,j)=>{
            const value = d[s.key]
            if (!value) return null
            const px = cx+(j?dx:-dx), barY=y(value)
            const txt=short.format(value)
            const tight = dx*2<Math.max(short.format(d.starts).length,short.format(d.finishes).length)*7+2
            const highBar = d.finishes>=d.starts?1:0
            const offset = tight && j===highBar && Math.abs(y(d.starts)-y(d.finishes))<15 ? 15:0
            const fontSize = pitch<60?11:12.5
            const labelSpace = Math.max(0,pitch/2-txt.length*fontSize*.3-1)
            return <g key={s.type} {...trigger(title+', '+fmt(value)+' '+s.key,d.date,s.type)}>
              <title>{title+' · '+fmt(value)+' '+s.key}</title>
              <rect className="pd-hit" x={cx+(j?0:-pitch/2)+1} y={2} width={pitch/2-2} height={bottom-2} rx={4} fill="transparent"/>
              <rect x={px-barWidth/2} y={barY} width={barWidth} height={bottom-barY} rx={3} fill={s.color}/>
              <text x={cx+(j?1:-1)*Math.min(dx,labelSpace)} y={barY-6-offset} textAnchor="middle" fill={ink}
                stroke="white" strokeWidth={2} paintOrder="stroke" fontWeight={650} fontSize={fontSize}>{txt}</text>
            </g>
          })}
        </g>
      })}
    </svg>
  </div>
}
