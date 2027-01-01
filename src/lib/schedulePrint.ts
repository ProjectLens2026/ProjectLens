// Print the underlying selection rather than the visible, paginated DOM.
// All imported strings are text. Only calculated numbers feed inline styles.
import {sourceDay} from './sourceScheduleDate'
type Cell=string|number|null|undefined
export type PrintRow={
  item:string
  values:Cell[]
  band?:string
  span?:{start:string;finish:string;milestone?:boolean;tf?:number|null;status?:string}
}
export type PrintSelection={title:string;meta:Cell[];columns:string[];rows:PrintRow[];first?:string}
function text(value:Cell){
  return String(value==null||value===''?'—':value).replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')
}
const css=`
@page{size:letter landscape;margin:.42in .38in .55in;@bottom-right{content:"CPMreview   " counter(page) " / " counter(pages);font:8pt Arial;color:#37546f}}
*{box-sizing:border-box;print-color-adjust:exact;-webkit-print-color-adjust:exact}
body{margin:0;background:white;color:#162e47;font:9pt/1.3 Arial,sans-serif;overflow-wrap:anywhere}
section+section{break-before:page}header{border-bottom:2pt solid #2162c4;padding-bottom:5pt;break-after:avoid}
h1{font-size:15pt;margin:0 0 3pt}b{color:#1153b4}p{margin:3pt 0;color:#41576b}
table{table-layout:fixed;width:100%;border-collapse:collapse;font-size:8pt}thead{display:table-header-group}
tr{break-inside:avoid}td,th{border:.5pt solid #cad7e3;padding:4pt;text-align:left;vertical-align:top;white-space:pre-wrap}
th{color:#132e49;background:#e1ebf6}tbody tr:nth-child(even){background:#f5f8fc}td:first-child{font-weight:bold}
.band td{background:#c7def9;color:#0a457e;break-after:avoid}.band{break-after:avoid}
.rail{height:8pt;position:relative;background:#edf1f6;margin:2pt 0}.rail i{position:absolute;top:1pt;height:6pt;min-width:1pt;border-top:6pt solid}
.rail .dot{transform:translateX(-50%) rotate(45deg);width:5pt;height:5pt;border-top-width:5pt}`
const day=(v:string)=>Date.parse(sourceDay(v))/86400000
function bounds(row:PrintRow){
  const s=row.span
  if(!s)return
  const a=day(s.start||s.finish), b=day(s.finish||s.start)
  if(Number.isFinite(a+b) && a<=b)return {a,b}
}
export function printMarkup({title,meta,columns,rows,first='Activity / ID'}:PrintSelection){
  if(!rows.length)throw Error('Choose at least one row to print.')
  let min=Infinity,max=-Infinity
  for(const row of rows){
    const r=bounds(row)
    if(r){min=Math.min(min,r.a);max=Math.max(max,r.b)}
  }
  const timeline=min<=max, total=max-min+1
  const iso=(d:number)=>new Date(d*86400000).toISOString().slice(0,10)
  function draw(row:PrintRow){
    const r=bounds(row), s=row.span
    if(!s||!r)return '—'
    const x=100*(r.a-min+(s.milestone?.5:0))/total
    const width=s.milestone?'':'width:'+((r.b-r.a+1)*100/total)+'%;'
    const color=s.status==='Completed'?'#2563c9':s.tf==null?'#697a8d':s.tf<=0?'#ba283b':'#08775b'
    return '<div class="rail"><i class="'+(s.milestone?'dot':'')+'" style="left:'+x+'%;'+width+'border-color:'+color+'"></i></div>'
  }
  const chunk=timeline?6:8
  const parts=Math.max(1,Math.ceil(columns.length/chunk))
  const html=['<!doctype html><html lang="en"><meta charset="utf-8"><title>',text(title),' · CPMreview</title><style>',css,'</style><body>']
  for(let part=0;part<parts;part++){
    const offset=part*chunk, names=columns.slice(offset,offset+chunk)
    const showBar=timeline && !part
    const count=names.length+1+Number(showBar)
    html.push('<section><header><h1><b>CPMreview</b>　',text(title),'</h1><p>',meta.filter(Boolean).map(text).join(' · '),
      '</p><p>',rows.length.toLocaleString('en-US'),' rows',parts>1?' · Column set '+(part+1)+' of '+parts:'',
      showBar?' · Blue completed · Red zero or negative float · Green positive float · Gray unknown · ◆ milestone':'',
      '</p></header><table><thead><tr><th style="width:24%">',text(first),'</th>',names.map(n=>'<th>'+text(n)+'</th>').join(''),
      showBar?'<th style="width:22%">Gantt · '+iso(min)+' to '+iso(max)+'</th>':'','</tr></thead><tbody>')
    for(const row of rows){
      if(row.band)html.push('<tr class="band"><td colspan="'+count+'">'+text(row.band)+'</td></tr>')
      html.push('<tr><td>',text(row.item),'</td>',names.map((_,i)=>'<td>'+text(row.values[offset+i])+'</td>').join(''),
        showBar?'<td>'+draw(row)+'</td>':'','</tr>')
    }
    html.push('</tbody></table></section>')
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
