import type {ReportDocument} from '../components/ReportPrint'
import type {Advice,Metric} from './advisoryTypes'

type TaskDates = {
  task_code?:string
  task_name?:string
  act_start_date?:string
  act_end_date?:string
  early_start_date?:string
  early_end_date?:string
}
type Input = {
  project:string
  version?:string
  dataDate?:string
  reference?:string
  filter?:string
  rows:Advice[]
  tasks:Map<string,TaskDates>
  partial:boolean
  mode:'summary'|'all'|'dcma'
  metrics:Metric[]
  baseline:boolean
}
const labels:Record<Advice['group'],string>={
  logic:'Missing links',sequence:'Sequence',progress:'Progress logic',duration:'Duration',
  procurement:'Long-lead items',float:'Total float',dates:'Dates'
}
const count=(n:number)=>n.toLocaleString('en-US')
const esc=(v:unknown)=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
  .replace(/"/g,'&quot;').replace(/'/g,'&#39;')
const date=(v?:string)=>{
  const value=String(v||'').slice(0,10)
  const day=Date.parse(value+'T00:00:00Z')
  if(!Number.isFinite(day)||new Date(day).toISOString().slice(0,10)!==value)return ''
  const [year,month,d]=value.split('-')
  return d+' '+'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[+month-1]+' '+year
}
const css='<style>'+
  '.crp-body .rec-list{margin:0 0 10pt}.crp-body .rec-label{color:#1459ae;font-size:8pt;display:block;font-weight:bold}'+
  '.crp-body .rec-list td{vertical-align:top;overflow-wrap:anywhere}.crp-body .rec-list td small{display:block;margin-top:2pt;font-size:7.4pt;line-height:1.23;color:#4e647c}'+
  '.crp-body .rec-list tbody tr:nth-child(even){background:#f7f9fc}.crp-body .rec-list tr{break-inside:avoid}'+
  '.crp-body .rec-list .rec-link{text-align:center}.crp-body .rec-list .rec-gap{color:#a03a20}'+
  '.crp-body .rec-list td .rec-related{display:block;margin-top:3pt;font-size:7.7pt;color:#375575}'+
  '.crp-body .rec-lead{break-inside:avoid;break-after:avoid}.crp-body .rec-lead p{margin:4pt 0;font-size:8.6pt}'+
  '.crp-body .rec-lead .rec-context{font-size:7.9pt;color:#506881;margin-bottom:6pt}'+
  '.crp-body .rec-lead h2{margin:10pt 0 4pt;break-after:avoid}.crp-body .rec-callout{padding:5pt 7pt;border-left:2pt solid #115dce;background:#eef5ff}'+
  '.crp-body .rec-metric{color:#102d4b;font-weight:bold}.crp-body .rec-result{display:block;color:#104e96;margin-top:3pt}'+
  '.crp-body .rec-toolbar{margin:0 0 6pt;color:#425b77;font-size:8.2pt}.crp-body .rec-warning{color:#8b4613}'+
  '</style>'

function groupRows<T>(rows:T[], key:(t:T)=>string){
  const groups=new Map<string,T[]>()
  for(const row of rows){
    const k=key(row),group=groups.get(k)
    if(group)group.push(row)
    else groups.set(k,[row])
  }
  return Array.from(groups.values())
}
function dates(t?:TaskDates,skip=''){
  const start=skip==='start'?'':date(t?.act_start_date||t?.early_start_date)
  const end=skip==='finish'?'':date(t?.act_end_date||t?.early_end_date)
  const bits=[start&&(t?.act_start_date?'Actual start ':'Start ')+start,end&&(t?.act_end_date?'Actual finish ':'Finish ')+end]
  return bits.some(Boolean)?'<small>'+bits.filter(Boolean).join(' · ')+'</small>':''
}
function identity(r:{code:string;name:string}){
  return '<b class="rec-label">'+esc(r.code)+'</b>'+esc(r.name)
}
const table=(widths:number[],labels:string[],rows:string)=>
  '<table class="rec-list"><colgroup>'+widths.map(n=>'<col style="width:'+n+'%">').join('')+
  '</colgroup><thead><tr>'+labels.map(n=>'<th scope="col">'+esc(n)+'</th>').join('')+'</tr></thead><tbody>'+rows+'</tbody></table>'
const tr=(...contents:string[])=>'<tr>'+contents.map(x=>'<td>'+x+'</td>').join('')+'</tr>'

// Only compact the exact, known progress evidence format. Keep all supplied
// timestamps and lag. Any different wording falls back to the original text.
function progressCells(r:Advice,t?:TaskDates){
  const pred=r.links?.[0]
  if(!pred||r.links?.length!==1||!r.evidence.startsWith(r.code+' '))return
  const m=/^(started|finished) (\d{4}-\d\d-\d\d)(?: at (\d\dh\d\d))?\. (.+?) has (?:an actual (start|finish) of (\d{4}-\d\d-\d\d)(?: at (\d\dh\d\d))?|no recorded actual (start|finish))\. The link is ([FS]{2}) with (no|[-+]?\d+(?:\.\d+)? h) lag\.$/.exec(r.evidence.slice(r.code.length+1))
  if(!m||m[4]!==pred.code||pred.label!==m[9]+' predecessor'||!date(m[2])||(m[6]&&!date(m[6])))return
  const event=m[1]==='started'?'start':'finish',prev=m[5]||m[8]
  if(m[9]!==String(prev[0]+event[0]).toUpperCase())return
  const stamp=(label:string,day:string,time:string)=>'<b>'+esc(label==='start'?'Start':'Finish')+'</b><br>'+
    (day?date(day)+(time?'<br>'+esc(time.replace('h',':')):''):'<span class="rec-gap">Unrecorded</span>')
  return tr(identity(r)+dates(t,event)+'<small>'+esc(r.section)+'</small>',identity(pred),
    '<div class="rec-link"><b>'+m[9]+'</b><br>'+(m[10]==='no'?'0 h':esc(m[10]))+'</div>',
    stamp(prev,m[6],m[7]),stamp(event,m[2],m[3]))
}

function detail(group:Advice[],tasks:Input['tasks']){
  const first=group[0]
  const same=(field:'why'|'suggestion'|'basis')=>group.every(r=>r[field]===first[field])
  const why=same('why'),suggestion=same('suggestion'),basis=same('basis')
  const compact=first.group==='progress'&&why&&suggestion&&basis?group.map(r=>progressCells(r,tasks.get(r.id))):[]
  const lead='<div class="rec-lead"><h2>'+esc(first.title)+' · '+count(group.length)+'</h2>'+
    (suggestion?'<p class="rec-callout"><b>Recommendation</b>　'+esc(first.suggestion)+'</p>':'')+
    (why||basis?'<p class="rec-context">'+[why&&esc(first.why),basis&&esc(first.basis)].filter(Boolean).join(' · ')+'</p>':'')+
    '</div>'
  if(compact.length&&compact.every(Boolean))return lead+table([33,23,11,18,15],
    ['Activity / WBS','Predecessor','Link / lag','Predecessor actual','Activity actual'],compact.join(''))
  const heading=suggestion?['Activity / WBS','Schedule evidence']:['Activity / WBS','Schedule evidence','Recommendation']
  const body=group.map(r=>{
    const evidence=esc(r.evidence)+(r.links||[]).map(l=>
      '<span class="rec-related">'+esc(l.label)+' · <b>'+esc(l.code)+'</b> '+esc(l.name)+'</span>').join('')+
      (why?'':'<small>'+esc(r.why)+'</small>')+(basis?'':'<small>'+esc(r.basis)+'</small>')
    return tr(identity(r)+dates(tasks.get(r.id))+'<small>'+esc(r.section)+'</small>',evidence,...(suggestion?[]:[esc(r.suggestion)]))
  }).join('')
  return lead+table(suggestion?[38,62]:[32,34,34],heading,body)
}
function dcma(input:Input){
  return (input.baseline?'':'<p class="rec-toolbar">Baseline measures require a baseline comparison.</p>')+
    table([27,39,34],['Indicator / result','Calculation basis','Recommendation'],input.metrics.map((m,i)=>
      tr('<span class="rec-metric">'+(i+1)+'. '+esc(m.label)+'</span><b class="rec-result">'+esc(m.value)+'</b>',
        esc(m.basis)+(m.ids.length?'<small>Example activity IDs　'+m.ids.map(id=>esc(input.tasks.get(id)?.task_code||id)).join(', ')+'</small>':''),
        esc(m.suggestion))).join(''))
}
export function recommendationDocument(input:Input):ReportDocument{
  const {project,version,dataDate,reference,filter,rows,tasks,partial,mode}=input
  const subtitle=[reference&&'Comparison · '+reference,mode!=='dcma'&&filter].filter(Boolean).join('   /   ')
  const warning=partial?'<p class="rec-warning">Relationship data unavailable. Verify the source file before relying on logic or sequence findings.</p>':''
  const header={project,version,dataDate,subtitle}
  if(mode==='dcma')return {...header,title:'DCMA 14 schedule indicators',body:css+warning+dcma(input)}
  const flagged=new Set(rows.map(r=>r.id)).size
  const kpis='<div class="crp-kpis">'+[[tasks.size,'Schedule activities'],[flagged,'Activities with findings'],[rows.length,'Findings']].map(([n,s])=>'<div><strong>'+count(Number(n))+'</strong><span>'+s+'</span></div>').join('')+'</div>'
  const summary=mode==='summary'
  const title=summary?'Schedule check summary':'Schedule recommendations'
  let body=css+kpis+warning
  if(!rows.length)body+='<p>No findings match this selection.</p>'
  else if(summary){
    const groups=groupRows(rows,r=>r.group).sort((a,b)=>b.length-a.length)
    body+='<h2>Findings by category</h2><p class="rec-toolbar">Counts include every match. Each category shows its first matching finding.</p>'
    body+=table([22,35,43],['Category / count','Example activity','Recommended follow-up'],groups.map(group=>{
      const first=group[0]
      return tr('<b>'+esc(labels[first.group])+'</b><b class="rec-result">'+count(group.length)+'</b>',
        identity(first)+'<small>'+esc(first.title)+'</small>',esc(first.suggestion))
    }).join(''))
    if(rows.length>groups.length)body+='<p class="rec-toolbar">'+count(groups.length)+(groups.length===1?' example':' examples')+' from '+count(rows.length)+' findings. The full report includes the evidence for each activity.</p>'
  }else{
    const groups=groupRows(rows,r=>JSON.stringify([r.group,r.title]))
    body+=groups.map(group=>{
      const section=detail(group,tasks)
      return group.length<=5?'<div style="break-inside:avoid">'+section+'</div>':section
    }).join('')
  }
  return {...header,title,body}
}
