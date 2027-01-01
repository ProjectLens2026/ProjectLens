'use client'

import {useEffect, useId, useMemo, useRef, useState, type KeyboardEvent} from 'react'
import {TrendingUp, X} from 'lucide-react'
import {date, num} from '@/lib/milestoneVariance'
import type {TrendRow} from '@/lib/milestoneTrend'

type Props={
  rows:TrendRow[]
  versions:{label:string;dataDate:string;fileName:string}[]
  mode:'delta'|'change'
  onRemove:(key:string)=>void
  onPoint:(row:TrendRow,index:number)=>void
}
type Dot={x:number;y:number;row:number;index:number}
type Hint={key:string;index:number;left:number;top:number;above:boolean}
const colors=['#236ce2','#07867e','#8054c9','#c46510','#c03369']
const lineColor=(i:number)=>colors[i%colors.length]
const height=218, inset=14
const shift=(n:number|null)=>n==null?'—':num(n)+' d'
const isoDate=(iso:string)=>/^\d{4}-\d\d-\d\d/.test(iso)?date(iso):iso
const name=(r:TrendRow)=>[r.id,r.name].filter(Boolean).join(' · ')
const source=(v:Props['versions'][number],i:number)=>v.label||v.fileName||(i?'Update '+i:'Baseline')
function layout(rows:TrendRow[],count:number,mode:Props['mode'],width:number){
  // There is no prior schedule for the baseline, so it has no point in change mode.
  const first=mode==='change'?1:0
  const columns=Math.max(1,count-first)
  const stepX=width/columns
  const x=(index:number)=>(index-first+.5)*stepX
  const value=(r:TrendRow,index:number)=>{
    const p=r.points[index]
    return p?.date&&Number.isFinite(p[mode])?p[mode]:null
  }
  let low=0,high=0,missing=false
  for(let i=first;i<count;i++)for(const row of rows){
    const n=value(row,i)
    if(n===null)missing=true
    else {low=Math.min(n,low);high=Math.max(n,high)}
  }
  if(low===high){high=2;low=-2}
  const rough=Math.max(1,(high-low)/5)
  const base=10**Math.floor(Math.log10(rough))
  const step=base*([1,2,3,5,10].find(interval=>interval*base>=rough)||10)
  const top=Math.ceil(high/step)*step, bottom=Math.floor(low/step)*step
  const y=(day:number)=>inset+(height-inset*2)*(top-day)/(top-bottom)
  const ticks=Array.from({length:Math.round((top-bottom)/step)+1},(_,i)=>({n:top-i*step,y:y(top-i*step)}))
  const series=rows.map(()=>new Map<number,Dot>())
  let plotted=0
  for(let i=first;i<count;i++){
    const points:Dot[]=[]
    rows.forEach((row,k)=>{
      const n=value(row,i)
      if(n!==null)points.push({x:x(i),y:y(n),row:k,index:i})
    })
    // Fan out markers horizontally only where they would hide each other. The
    // vertical position always represents the exact signed calendar-day value.
    points.sort((a,b)=>a.y-b.y)
    for(let start=0;start<points.length;){
      let end=start+1
      while(end<points.length&&points[end].y-points[end-1].y<22)end++
      points.slice(start,end).sort((a,b)=>a.row-b.row).forEach((p,k)=>{
        p.x+=22*(k-(end-start-1)/2)
        series[p.row].set(i,p)
        plotted++
      })
      start=end
    }
  }
  return {series,ticks,plotted,first,stepX,x,missing}
}
export default function MilestoneTrendChart({rows,versions,mode,onRemove,onPoint}:Props){
  const id=useId()
  const viewport=useRef<HTMLDivElement>(null)
  const outer=useRef<HTMLElement>(null)
  const [area,setArea]=useState(0)
  const [hint,setHint]=useState<Hint>()
  const [highlight,setHighlight]=useState<string>()
  const count=versions.length
  const width=Math.max(area,120*Math.max(1,count-(mode==='change'?1:0)))
  const plot=useMemo(()=>layout(rows,count,mode,width),[rows,count,mode,width])
  const active=rows.findIndex(r=>r.key===hint?.key)
  const focus=hint&&active>=0?rows[active].points[hint.index]:undefined
  const version=hint&&versions[hint.index]
  const emphasis=highlight??(hint&&rows[active]?.key)
  const title=mode==='delta'?'Variance from baseline':'Change from previous schedule'
  useEffect(()=>{
    const node=viewport.current
    if(!node)return
    const measure=()=>{setArea(node.clientWidth);setHint(undefined);node.scrollLeft=node.scrollWidth}
    measure()
    if(typeof ResizeObserver==='undefined')return
    const observer=new ResizeObserver(measure)
    observer.observe(node)
    return ()=>observer.disconnect()
  },[plot.plotted>0])
  useEffect(()=>{
    const node=viewport.current
    if(node)node.scrollLeft=node.scrollWidth
  },[mode,count])
  useEffect(()=>{setHint(undefined);setHighlight(undefined)},[mode,count,rows.map(r=>r.key).join('|')])
  function reveal(target:HTMLButtonElement,row:TrendRow,i:number){
    if(!outer.current)return
    const box=outer.current.getBoundingClientRect(), dot=target.getBoundingClientRect()
    const left=dot.left+dot.width/2-box.left, top=dot.top+dot.height/2-box.top
    const tip=Math.min(332,box.width-24)
    setHint({key:row.key,index:i,left:Math.max(10,Math.min(left-tip/2,box.width-tip-14)),top,
      above:top>196||window.innerHeight-dot.bottom<190&&dot.top>190})
  }
  function stepFocus(e:KeyboardEvent<HTMLButtonElement>,p:Dot){
    if(e.key==='Escape'){setHint(undefined);return}
    const horizontal=e.key==='ArrowLeft'||e.key==='ArrowRight'
    if(!horizontal&&e.key!=='ArrowUp'&&e.key!=='ArrowDown')return
    e.preventDefault()
    const inc=e.key==='ArrowLeft'||e.key==='ArrowUp'?-1:1
    let row=p.row,index=p.index
    while(true){
      if(horizontal)index+=inc
      else row+=inc
      if(row<0||row>=rows.length||index<plot.first||index>=count)return
      if(plot.series[row].has(index)){
        viewport.current?.querySelector<HTMLButtonElement>('[data-trend-point="'+row+'-'+index+'"]')?.focus()
        return
      }
    }
  }
  return <section ref={outer} className="box mv-trend-chart" aria-label={title}>
    <div className="mv-tc-heading">
      <h3><TrendingUp size={19} aria-hidden="true"/>{title}</h3>
      <span>Calendar days · Negative values mean later dates</span>
    </div>
    {rows.length>0&&<div className="mv-tc-legend" aria-label="Charted milestones">
      {rows.map((r,k)=><div className="mv-tc-key" key={r.key} title={name(r)}
        onMouseEnter={()=>setHighlight(r.key)} onMouseLeave={()=>setHighlight(undefined)}>
        <i style={{background:lineColor(k)}}/><span>{r.id&&<b>{r.id} · </b>}{r.name}</span>
        <button aria-label={'Remove '+name(r)+' from chart'} title="Remove from chart"
          onClick={()=>{setHighlight(undefined);setHint(undefined);onRemove(r.key)}}><X size={14}/></button>
      </div>)}
    </div>}
    {!plot.plotted?<p className="none">{!rows.length?'Choose milestones to chart their dates.':
      'No comparable dates in the selected schedules.'}</p>:<>
      <div className="mv-tc-bounds">
        <div className="mv-tc-axis" aria-hidden="true">
          {plot.ticks.map(t=><span key={t.n} style={{top:t.y}}>{num(t.n)}</span>)}
        </div>
        <div className="mv-tc-viewport" ref={viewport} onScroll={()=>setHint(undefined)}>
          <div className="mv-tc-canvas" style={{width}}>
            <svg width={width} height={height} aria-hidden="true">
              {plot.ticks.map(t=><line key={t.n} x1={0} x2={width} y1={t.y} y2={t.y}
                stroke={t.n?'#dbe5ef':'#91a9c0'} strokeDasharray={t.n?'3 4':undefined}/>)}
              {versions.map((v,i)=>i>=plot.first&&<line key={i}
                x1={plot.x(i)} x2={plot.x(i)} y1={inset} y2={height-inset} stroke="#e8eff6"/>)}
              {plot.series.map((points,k)=>{
                // Restart the line after every gap. Do not imply a continuous
                // forecast when a version has no valid comparison.
                const d=Array.from(points.values(),p=>(points.has(p.index-1)?'L':'M')+p.x+' '+p.y).join(' ')
                return <path key={rows[k].key} d={d} stroke={lineColor(k)} fill="none" strokeWidth={2.4}
                  strokeLinecap="round" strokeLinejoin="round" opacity={!emphasis||emphasis===rows[k].key?1:.22}/>
              })}
            </svg>
            {plot.series.map((points,k)=>Array.from(points.values(),p=>{
              const r=rows[k], i=p.index, q=r.points[i], v=versions[i]
              const hot=hint?.key===r.key&&hint.index===i
              const description=[name(r),source(v,i),q.actual?'Actual':'Forecast',date(q.date,true),
                'vs baseline '+shift(q.delta),'vs previous '+shift(q.change)].join(' · ')
              return <button key={r.key+'-'+i} data-trend-point={k+'-'+i} className="mv-tc-dot"
                data-active={hot} data-actual={q.actual} aria-label={description} aria-describedby={hot?id:undefined}
                style={{left:p.x,top:p.y,color:lineColor(k),opacity:!emphasis||emphasis===r.key?1:.5}}
                onMouseEnter={e=>reveal(e.currentTarget,r,i)} onMouseLeave={()=>setHint(undefined)}
                onFocus={e=>reveal(e.currentTarget,r,i)} onBlur={()=>setHint(undefined)} onKeyDown={e=>stepFocus(e,p)}
                onClick={e=>{reveal(e.currentTarget,r,i);onPoint(r,i)}}><i/></button>
            }))}
            <div className="mv-tc-labels">
              {versions.map((v,i)=>i>=plot.first&&<div key={i} style={{width:plot.stepX}}
                title={[source(v,i),v.fileName,isoDate(v.dataDate)].filter(Boolean).join(' · ')}>
                <b>{i?'Update '+i:'Baseline'}</b><span>{isoDate(v.dataDate)||source(v,i)}</span>
              </div>)}
            </div>
          </div>
        </div>
      </div>
      <div className="mv-tc-guide">
        <span><i/>Forecast</span><span><i/>Actual</span>
        {plot.missing&&<span>Gaps indicate missing comparisons.</span>}
        <span>Select a point to inspect its dates.</span>
      </div>
      {hint&&focus&&version&&<div className="mv-tc-tip" role="tooltip" id={id}
        style={{left:hint.left,top:hint.top,transform:hint.above?'translateY(calc(-100% - 14px))':'translateY(14px)'}}>
        <strong>{name(rows[active])}</strong>
        <small>{source(version,hint.index)}{version.dataDate&&' · '+isoDate(version.dataDate)}</small>
        <div><span>{focus.actual?'Actual':'Forecast'} {rows[active].kind.toLowerCase()}</span><b>{date(focus.date,true)}</b></div>
        <div><span>Vs baseline</span><b>{shift(focus.delta)}</b></div>
        <div><span>Vs previous schedule</span><b>{shift(focus.change)}</b></div>
      </div>}
    </>}
  </section>
}
