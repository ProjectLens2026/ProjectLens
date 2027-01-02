// Dashboard reports are built from selected records, never a screenshot of the mobile UI.
import type {ReportDocument} from '../components/ReportPrint'
import {sourceDay} from './sourceScheduleDate'

type Heading = {project:string; version:string; dataDate:string; subtitle:string}
type Fact = {label:string;value:string;hint?:string}
type Activity = {code:string;name?:string;group?:string}
type Alert = Activity & {
  date:string;timing:string;critical:boolean;overdue?:boolean;action?:string
  evidence?:string[]
}
type Action = Activity & {
  owner:string;due:string;status:string;note:string;overdue:boolean
  saved?:string;unmatched?:boolean
}
export type AlertSelection = {
  label:string;caption:string;items:Alert[]
  references?:string[]; priority?:string
}
type Summary = {
  complete:string; tiles:Fact[]
  milestones:(Activity & {date:string;change:string})[]
  milestoneGroup:string;milestoneCount:number
  week:{date:string;starts:number;finishes:number;critical?:number}[]
  groups:{name:string;critical:number;period:number}[]
}
export type DashboardReport = Heading & {
  alerts:AlertSelection;actions:Action[];actionScope:string
  comparison:string;rule:string; period:string
  events:(Activity & {start:string;finish:string;status:string;float:string})[]
  unavailable:boolean;summary?:Summary
  sourceNote?:string
}

const escaped=(s:unknown)=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
  .replace(/"/g,'&quot;').replace(/'/g,'&#39;')
const show=(s:unknown)=>escaped(s)||'—'
const count=(n:number)=>n.toLocaleString('en-US')
export function reportDate(value?:string){
  const iso=sourceDay(value)
  if(!iso)return '—'
  const [year,month,day]=iso.split('-')
  return day+' '+'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[Number(month)-1]+' '+year
}

const css=`<style>
.crp-body table.dashp-grid{width:100%;table-layout:fixed;border-collapse:collapse;overflow-wrap:anywhere}
.crp-body .dashp-grid th,.crp-body .dashp-grid td{padding:3.5pt 4pt;vertical-align:top;text-align:left}
.crp-body .dashp-grid tr{break-inside:avoid}
.crp-body .dashp-grid thead{display:table-header-group}
.crp-body .dashp-grid tbody tr:nth-child(even){background:#f6f9fc}
.crp-body .dashp-grid b{font-weight:700;color:#153e64}
.crp-body .dashp-grid small,.crp-body .dashp-caption{font-size:7.7pt;line-height:1.32;color:#475f77}
.crp-body .dashp-grid small{display:block;margin:1.5pt 0 0}
.crp-body .dashp-note{white-space:pre-wrap;overflow-wrap:anywhere}
.crp-body .dashp-caption{margin:3pt 0 5pt;break-inside:avoid;break-after:avoid}
.crp-body .dashp-flag{font-weight:700;color:#aa2539}
.crp-body .dashp-section{break-inside:avoid;break-after:avoid}
.crp-body .dashp-section h2{margin-bottom:3pt}
.crp-body .dashp-gap{break-inside:avoid}
.crp-body .dashp-kpi small{display:block;font-size:7.5pt;line-height:1.25;color:#53667e;margin:2pt 0}
.crp-body .dashp-week td,.crp-body .dashp-week th{text-align:center}
.crp-body .dashp-week td:first-child,.crp-body .dashp-week th:first-child{text-align:left}
</style>`

function heading(title:string,caption='') {
  return '<div class="dashp-section"><h2>'+escaped(title)+'</h2>'+
    (caption?'<p class="dashp-caption">'+escaped(caption)+'</p>':'')+'</div>'
}
const empty=(s:string)=>'<p class="crp-muted">'+escaped(s)+'</p>'
const muted=(s:string)=>s?'<small>'+escaped(s)+'</small>':''
const warning=(s:string)=>'<span class="dashp-flag">'+escaped(s)+'</span>'
function grid(labels:string[],widths:number[],rows:string[][],extra=''){
  return '<table class="dashp-grid '+extra+'"><colgroup>'+widths.map(w=>'<col style="width:'+w+'%">').join('')+
    '</colgroup><thead><tr>'+labels.map(l=>'<th scope="col">'+escaped(l)+'</th>').join('')+'</tr></thead><tbody>'+
    rows.map(cells=>'<tr>'+cells.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table>'
}
const name=(a:Activity)=>'<b>'+show(a.code)+'</b>'+muted(a.name||'')
function kpis(facts:Fact[]){
  return '<div class="crp-kpis">'+facts.map(t=>'<div class="dashp-kpi"><strong>'+show(t.value)+'</strong><span>'+
    escaped(t.label)+'</span>'+muted(t.hint||'')+'</div>').join('')+'</div>'
}

function alertTable(selection:AlertSelection){
  const {items,caption,label,priority,references}=selection
  const title=heading('Milestone alerts · '+count(items.length),[label,caption,priority,...(references||[])].filter(Boolean).join(' · '))
  if(!items.length)return title+empty('No matching milestones.')
  const activityNames=items.some(a=>a.name), actions=items.some(a=>a.action)
  const data=items.map(a=>[
    name(a)+(a.evidence||[]).map(muted).join(''),show(a.group),reportDate(a.date),
    a.overdue?warning(a.timing):show(a.timing),a.critical?warning('Critical'):'—',
    ...(actions?[show(a.action)]:[])
  ])
  return title+grid([activityNames?'Milestone':'Activity ID','Group','Due date','Timing','Criticality',...(actions?['Action']:[])],
    actions?[31,13,16,16,13,11]:activityNames?[37,14,16,19,14]:[21,19,20,23,17],data)
}

export function milestoneAlertReport(header:Heading,selection:AlertSelection):ReportDocument{
  return {...header,title:'Milestone alerts',body:css+alertTable(selection)}
}
function actionTable(items:Action[],scope:string){
  const title=heading('Team actions · '+count(items.length),scope)
  if(!items.length)return title+empty('No open or blocked actions in this scope.')
  return title+grid(['Activity','Follow-up','Owner','Due date','Status'],[22,39,10,16,13],items.map(a=>[
    name(a)+muted(a.group||'')+muted(a.unmatched?'Verify ID':''),
    '<span class="dashp-note">'+show(a.note)+'</span>'+muted(a.saved||''),show(a.owner||'Unassigned'),
    reportDate(a.due)+(a.overdue?'<br>'+warning('Overdue'):''),
    a.status==='Blocked'?warning(a.status):show(a.status)
  ]))
}

// Dashboard controls define the criticality rule and the time window. The print
// layer presents the computed results without inventing a zero for missing data.
export function dashboardReport(data:DashboardReport):ReportDocument{
  const {project,version,dataDate,subtitle,summary,alerts,actions,events,period,rule,unavailable}=data
  const blocks=[css]
  if(summary){
    blocks.push(heading('Schedule overview',summary.complete))
    for(let i=0;i<summary.tiles.length;i+=3)blocks.push(kpis(summary.tiles.slice(i,i+3)))
  }else{
    blocks.push(kpis([
      {label:'Milestone alerts',value:count(alerts.items.length)},
      {label:'Critical starts or finishes',value:unavailable?'—':count(events.length)},
      {label:'Overdue actions',value:count(actions.filter(a=>a.overdue).length)}
    ]))
  }
  blocks.push('<p class="dashp-caption">'+escaped(data.comparison)+'</p>')
  if(summary){
    const {milestones,milestoneGroup,milestoneCount,week}=summary
    const size=milestones.length!==milestoneCount?' · '+count(milestones.length)+' of '+count(milestoneCount)+' dated milestones':''
    blocks.push(heading('Key milestones',milestoneGroup+size))
    blocks.push(milestones.length?grid(['Milestone','Group','Current date','Change'],[43,19,18,20],
      milestones.map(a=>[name(a),show(a.group),reportDate(a.date),show(a.change)])):empty('No dated open milestones.'))
    if(week.length){
      blocks.push(heading('Seven-day lookahead',reportDate(week[0].date)+' – '+reportDate(week[week.length-1].date)))
      blocks.push(grid(['Event',...week.map(d=>reportDate(d.date).slice(0,6))],[23,...week.map(()=>77/week.length)],[
        ['Starts',...week.map(d=>count(d.starts))],['Finishes',...week.map(d=>count(d.finishes))],
        ['Critical finishes',...week.map(d=>d.critical===undefined?'—':count(d.critical))]
      ],'dashp-week'))
    }
  }
  blocks.push(actionTable(actions,data.actionScope))
  blocks.push(alertTable(alerts))
  if(events.length){
    blocks.push(heading('Critical starts and finishes · '+count(events.length),period+' · '+rule+' · Float in working days unless marked h.'))
    blocks.push(grid(['Activity','Group','Start','Finish','Status','Float'],[31,13,16,16,15,9],events.map(r=>[
      name(r),show(r.group),reportDate(r.start),reportDate(r.finish),show(r.status),show(r.float)
    ])))
  }else{
    blocks.push('<div class="dashp-gap">'+heading('Critical starts and finishes',period+' · '+rule)+
      empty(unavailable?'Criticality data unavailable.':'No critical starts or finishes in the selected period.')+'</div>')
  }
  if(summary){
    blocks.push(heading('Open critical activities by section',rule))
    blocks.push(summary.groups.length?grid(['WBS section','Overall','In period'],[61,19,20],summary.groups.map(g=>[
      show(g.name),count(g.critical),count(g.period)
    ])):empty(unavailable?'Criticality data unavailable.':'No critical activities in this scope.'))
  }
  if(data.sourceNote)blocks.push('<p class="crp-muted">'+escaped(data.sourceNote)+'</p>')
  return {project,version,dataDate,subtitle,title:'Project dashboard',body:blocks.join('')}
}
