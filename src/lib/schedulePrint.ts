// Render the complete data selection, independent of the screen's paging and scroll position.
// Project data is always escaped. All dimensions come from calculated numbers.
import {printBrand} from './printBrand'
import {sourceDay} from './sourceScheduleDate'
type Cell = string | number | null | undefined
export type PrintRow = {
  id?:string
  item:string
  detail?:string
  values:Cell[]
  band?:string
  span?:{start:string;finish:string;milestone?:boolean;tf?:number|null;status?:string}
}
export type PrintSelection = {
  title:string
  project?:string
  version?:string
  dataDate?:string
  meta:Cell[]
  notice?:string
  columns:string[]
  rows:PrintRow[]
  first?:string
  activityCount?:number
}
function text(value:Cell) {
  return String(value==null || value===''?'—':value).replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')
}

const css=`
@page{size:letter landscape;margin:.35in .4in .43in;
  @bottom-right{content:"Page " counter(page) " of " counter(pages);font:7.5pt Arial;color:#586e82}
  @bottom-left{content:"CPMreview     /     Nobel Project Management Services";font:7.5pt Arial;color:#586e82}}
*{box-sizing:border-box;print-color-adjust:exact;-webkit-print-color-adjust:exact}
body{margin:0;background:white;color:#17314b;font:8pt/1.26 Arial,sans-serif;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
section+section{break-before:page}
table{table-layout:fixed;width:100%;border-collapse:separate;border-spacing:0;font:inherit}
thead{display:table-header-group}tfoot{display:table-footer-group}tfoot td{height:auto;padding:0;border:0}tr{break-inside:avoid}
th,td{padding:4pt 5pt;text-align:left;vertical-align:middle;white-space:pre-wrap}
.report{padding:0;white-space:normal;font-weight:normal}
header,.title,.stats,.brand,.key,.labels{display:flex;align-items:center}
header{padding:0 0 8pt;gap:17pt;border-bottom:.7pt solid #bdcddc}
.brand{margin-right:auto}
.field{padding-left:12pt;border-left:.6pt solid #cfdae4;font-size:9pt;font-weight:bold;max-width:33%}
.field small,.stats small{display:block;color:#506983;letter-spacing:.58pt;font-size:6.7pt;text-transform:uppercase;margin-bottom:2pt;font-weight:bold}
.title{justify-content:space-between;gap:12pt;padding:10pt 0}
h1{font-size:19pt;letter-spacing:-.55pt;line-height:1.12;margin:0;color:#102c48}
p{font-size:8.4pt;margin:4pt 0 0;color:#435e77}
.stats{flex-shrink:0;font-size:15pt;font-weight:bold;text-align:right;line-height:1.1}
.stats div{padding:0 13pt;border-left:.65pt solid #d2dce7}
.stats div:first-child{border:0}.stats div:last-child{padding-right:0}
.stats small{margin:3pt 0 0}
.head th{border-top:1.4pt solid #174c83;border-bottom:.65pt solid #b5c7d7;background:#eaf1f8;color:#112f4f;font-size:7.6pt;height:27pt}
.head th small{display:block;font-size:7pt;font-weight:normal;color:#415b74}
tbody tr:nth-child(even){background:#f7f9fc}
td{border-bottom:.5pt solid #dbe4ed;height:21pt}
tbody tr:last-child td{border-bottom:.9pt solid #9db3ca}
td.id{font-size:7.65pt;font-weight:bold;color:#224e79}
td.item{font-weight:500;color:#102f4d}
td.item small{font-size:7.4pt;display:block;color:#56697e;margin-top:2pt}
.mile .item{font-weight:bold}
.center{text-align:center}.negative{color:#b2293b;font-weight:bold}
.missing{color:#768a9e}
.band td{background:#deebfa;color:#143f69;font-weight:bold;break-after:avoid;height:17pt}
.band{break-after:avoid}
.chart{padding:0;border-right:.55pt solid #d0deea;border-left:.55pt solid #c6d6e5;position:relative}
.axis{height:100%;display:flex;align-items:center}
.axis div{height:100%;min-height:26pt;display:flex;flex-direction:column;justify-content:center;align-items:center;overflow-wrap:normal;font-size:7.6pt}
.axis div+div{border-left:.6pt solid #c3d2df}
.grid{position:absolute;inset:0}
.grid i{position:absolute;top:0;bottom:0;border-left:.6pt solid #dce5ed}
.rail{position:relative;height:10pt}
.bar,.dot{position:absolute;top:50%;height:0;border-top:5pt solid;min-width:1.25pt;transform:translateY(-50%);border-radius:.9pt}
.dot{transform:translate(-50%,-50%) rotate(45deg);width:5.4pt;border-top-width:5.4pt;border-radius:.45pt}
.key{justify-content:space-between;gap:8pt;padding-top:8pt;break-inside:avoid;color:#40586f;font-size:7.7pt;line-height:1.4}
.labels{gap:4pt 12pt;flex-wrap:wrap}.labels span{display:inline-flex;align-items:center}
.labels i{display:inline-block;width:11pt;border-top:4pt solid;margin-right:4pt;border-radius:.6pt}
.labels i.symbol{width:5pt;border-top-width:5pt;margin:0 5pt 0 1pt;transform:rotate(45deg)}
.note{max-width:47%;text-align:right}
.warn{font-size:8pt;text-align:left;margin:0 0 7pt;color:#783e13}
`

const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
const dateText=(value:Cell,full=false)=>{
  if(typeof value!=='string'||value.length!==10||!sourceDay(value))return text(value)
  const [year,month,date]=value.split('-')
  return date+' '+months[Number(month)-1]+' '+(full?year:year.slice(2))
}
const DAY=86400000
const day=(v:string)=>Date.parse(sourceDay(v))/DAY
const pct=(n:number)=>Number(n.toFixed(5))+'%'
function bounds(row:PrintRow){
  const s=row.span
  if(!s)return
  const a=day(s.start||s.finish), b=day(s.finish||s.start)
  if(Number.isFinite(a+b)&&a<=b)return {a,b}
}
const tones={
  negative:['#c32e44','Zero or negative float'],
  positive:['#08775b','Positive float'],
  done:['#235fc4','Completed'],
  unknown:['#738599','Float unavailable']
}
function tone(s:NonNullable<PrintRow['span']>):keyof typeof tones{
  return s.status==='Completed'?'done':s.tf==null||!Number.isFinite(s.tf)?'unknown':s.tf<=0?'negative':'positive'
}

// All rows share the same UTC scale. Use whole months whenever possible so a
// milestone near a page boundary and its date label stay inside the print area.
function calendar(min:number,max:number){
  const head=new Date(min*DAY), tail=new Date(max*DAY)
  const start=head.getUTCFullYear()*12+head.getUTCMonth()
  const end=tail.getUTCFullYear()*12+tail.getUTCMonth()
  const length=end-start+1
  const ticks:{a:number;b:number;label:string;year:string}[]=[]
  if(max-min<28){
    const step=Math.max(1,Math.ceil((max-min+1)/6))
    for(let d=min;d<=max;d+=step){
      const dt=new Date(d*DAY)
      ticks.push({a:d,b:d+step,label:dt.getUTCDate()+' '+months[dt.getUTCMonth()],year:String(dt.getUTCFullYear())})
    }
  }else{
    const interval=length<=8?1:length<=21?3:length<=42?6:12*Math.ceil(length/72)
    const monthDay=(m:number)=>Date.UTC(Math.floor(m/12),m%12,1)/DAY
    for(let m=Math.floor(start/interval)*interval;m<=end;m+=interval){
      const yr=Math.floor(m/12), mo=m%12
      const label=interval===1?months[mo]:interval===3?'Q'+(1+mo/3):interval===6?'H'+(1+mo/6):String(yr)
      const year=interval<12?String(yr):interval===12?'':'– '+(yr+interval/12-1)
      ticks.push({a:monthDay(m),b:monthDay(m+interval),label,year})
    }
  }
  const left=ticks[0].a, days=ticks[ticks.length-1].b-left
  const pos=(d:number)=>pct(100*(d-left)/days)
  const axis=ticks.map(t=>'<div style="width:'+pct(100*(t.b-t.a)/days)+'">'+text(t.label)+(t.year?'<small>'+text(t.year)+'</small>':'')+'</div>').join('')
  const grid='<div class="grid">'+ticks.slice(1).map(t=>'<i style="left:'+pos(t.a)+'"></i>').join('')+'</div>'
  function render(row:PrintRow){
    const r=bounds(row),s=row.span
    if(!s||!r)return grid+'<div class="center missing">—</div>'
    const style=s.milestone?'left:clamp(4pt,'+pos(r.a+.5)+',calc(100% - 4pt))':
      'left:'+pos(r.a)+';width:'+pct(100*(r.b-r.a+1)/days)
    return grid+'<div class="rail"><i class="'+(s.milestone?'dot':'bar')+'" style="'+style+';border-color:'+tones[tone(s)][0]+'"></i></div>'
  }
  return {axis,render}
}
function cleanNotice(value:string){
  return value
    .replace('Showing a connected sequence of marked activities.','')
    .replace('Each activity appears once. Restore default grouping to see the original paths.','')
    .replace('Sorting hides dependency lines. Clear sort fields to restore path order.','Activities are sorted separately from the path order.')
    .replace('The search reached a limit. Refine the scope to inspect other paths.','Path search limit reached.')
    .replace('Only matching activities are visible. Links on partial paths are hidden.','Partial paths shown.')
    .replace(' Review Sort and Group.','').replace(/\s+/g,' ').trim()
}
function heading(label:string){
  return text(label.replace(/^Original duration /,'Orig. dur. ').replace(/^Remaining duration /,'Rem. dur. '))
    .replace(/ \((wd|cd)\)$/,'<small>($1)</small>')
}
const metric=(n:number,name:string)=>'<div>'+n.toLocaleString('en-US')+'<small>'+name+'</small></div>'
const field=(name:string,value:string)=>'<div class="field"><small>'+name+'</small>'+value+'</div>'
function cell(name:string,value:Cell){
  const numeric=typeof value==='number'||/\((wd|cd)\)$/.test(name)
  const missing=value==null||value===''||value==='—'
  const style=(numeric || missing || /^(?:(?:early|late|baseline|previous(?: update)?) )?(start|finish|selected|baseline|target|action due)$/i.test(name)?'center ':'')+
    (missing?'missing':numeric&&Number(String(value).replace('−','-'))<0?'negative':'')
  const display=typeof value==='number'&&Number.isFinite(value)
    ? value.toLocaleString('en-US',{maximumFractionDigits:3}) : dateText(value)
  return '<td class="'+style.trim()+'">'+display+'</td>'
}
export function printMarkup(data:PrintSelection){
  const {title,project,version,dataDate,meta,columns,rows,first='Activity name'}=data
  if(!rows.length)throw Error('Choose at least one row to print.')
  let min=Infinity,max=-Infinity,milestones=0
  const used=new Set<keyof typeof tones>()
  for(const row of rows){
    const r=bounds(row)
    if(row.span?.milestone)milestones++
    if(r&&row.span){min=Math.min(min,r.a);max=Math.max(max,r.b);used.add(tone(row.span))}
  }
  const timeline=min<=max?calendar(min,max):null
  const hasId=rows.some(r=>r.id!=null)
  const note=cleanNotice(data.notice||'')
  const count=data.activityCount??rows.length
  const summary=metric(count,first==='Milestone'?(count===1?'Milestone':'Milestones'):count===1?'Activity':'Activities')+
    (count!==rows.length?metric(rows.length,'Rows'):milestones?metric(milestones,milestones===1?'Milestone':'Milestones'):'')
  const html=['<!doctype html><html lang="en"><meta charset="utf-8"><title>',[project,title,'CPMreview'].filter(Boolean).map(text).join(' · '),'</title><style>',css,'</style><body>']
  // Reserve space for the timeline only in the first column set.
  const firstSize=timeline?5:8
  const parts=1+Math.max(0,Math.ceil((columns.length-firstSize)/8))
  for(let part=0;part<parts;part++){
    const offset=part?firstSize+(part-1)*8:0
    const names=columns.slice(offset,offset+(part?8:firstSize))
    const chart=!part?timeline:null
    const colspan=names.length+1+Number(hasId)+Number(!!chart)
    const idWidth=hasId?11:0, nameWidth=chart?25:Math.max(22,66-names.length*6)
    const chartWidth=chart?(names.length===5?31:Math.min(52,64-names.length*7.1)):0
    const weights=names.map(n=>/^(Total float|Float|Original duration|Remaining duration) \(wd\)$/.test(n) ? 0.84 : /^(WBS|Review flags|Next action)$/.test(n)?1.5:1)
    const weight=weights.reduce((x,y)=>x+y,0)
    const available=100-idWidth-nameWidth-chartWidth
    const legend:string[]=[]
    if(chart){
      for(const t of Array.from(used))legend.push('<span><i style="border-color:'+tones[t][0]+'"></i>'+tones[t][1]+'</span>')
      if(milestones)legend.push('<span><i class="symbol"></i>Milestone</span>')
    }
    if(names.some(n=>n.includes('(wd)')))legend.push('<span>wd = working days</span>')
    if(names.some(n=>n.includes('(cd)')))legend.push('<span>cd = calendar days</span>')
    const context=[...meta,parts>1?'Column set '+(part+1)+' of '+parts:''].filter(Boolean).map(text).join(' · ')
    html.push('<section><table><colgroup>',hasId?'<col style="width:11%">':'',
      '<col style="width:'+pct(names.length?nameWidth:100-idWidth-chartWidth)+'">',
      weights.map(w=>'<col style="width:'+pct(available*w/weight)+'">').join(''),
      chart?'<col style="width:'+pct(chartWidth)+'">':'','</colgroup><thead><tr><th class="report" colspan="'+colspan+'">',
      '<header>',printBrand,project?field('Project',text(project)):'',version?field('Schedule version',text(version)):'',
      dataDate!=null?field('Data date',dateText(dataDate,true)):'','</header>',
      '<div class="title"><div><h1>',text(title),'</h1>',context?'<p>'+context+'</p>':'','</div><div class="stats">',summary,'</div></div>',
      note.length>75?'<div class="warn">'+text(note)+'</div>':'','</th></tr><tr class="head">',
      hasId?'<th>Activity ID</th>':'','<th>'+text(first)+'</th>',
      names.map(n=>'<th class="'+(/start|finish|\((wd|cd)\)|^selected$|^baseline$|^target$|^action due$/i.test(n)?'center':'')+'">'+heading(n)+'</th>').join(''),
      chart?'<th class="chart"><div class="axis">'+chart.axis+'</div></th>':'','</tr></thead><tbody>')
    for(const row of rows){
      if(row.band)html.push('<tr class="band"><td colspan="'+colspan+'">'+text(row.band)+'</td></tr>')
      html.push('<tr'+(row.span?.milestone?' class="mile"':'')+'>',hasId?'<td class="id">'+text(row.id)+'</td>':'',
        '<td class="item">'+text(row.item)+(row.detail?'<small>'+text(row.detail)+'</small>':'')+'</td>',
        names.map((n,i)=>cell(n,row.values[offset+i])).join(''),chart?'<td class="chart">'+chart.render(row)+'</td>':'','</tr>')
    }
    html.push('</tbody>')
    if(legend.length||note&&note.length<=75)html.push('<tfoot><tr><td colspan="'+colspan+'"><div class="key"><div class="labels">'+legend.join('')+'</div>',
      note&&note.length<=75?'<div class="note">'+text(note)+'</div>':'','</div></td></tr></tfoot>')
    html.push('</table></section>')
  }
  return html.join('')+'</body></html>'
}
export function printSelection(data:PrintSelection,fail:(s:string)=>void){
  const frame=document.createElement('iframe')
  const unavailable='Could not open the print dialog. Check your browser settings or try a smaller selection.'
  try{
    const html=printMarkup(data)
    frame.setAttribute('aria-hidden','true')
    frame.style.cssText='position:fixed;left:-12000px;top:0;width:1056px;height:816px;border:0;pointer-events:none;'
    frame.onload=()=>{
      frame.onload=null
      const doc=frame.contentWindow
      if(!doc){frame.remove();fail(unavailable);return}
      const cleanup=()=>{window.setTimeout(()=>frame.remove(),500)}
      doc.addEventListener('afterprint',cleanup,{once:true})
      window.setTimeout(()=>{
        try{doc.focus();doc.print();window.setTimeout(()=>frame.remove(),300000)}
        catch{cleanup();fail(unavailable)}
      },80)
    }
    frame.srcdoc=html
    document.body.appendChild(frame)
  }catch{frame.remove();fail(unavailable)}
}
