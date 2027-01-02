// Run from the application checkout with node tests/dashboard-print.cjs
const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript')
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}
}).outputText,file)
const {dashboardReport,reportDate,milestoneAlertReport}=require('../src/lib/dashboardPrint')
assert.equal(reportDate('2024-02-29'),'29 Feb 2024')
assert.equal(reportDate('2025-02-29'),'—')
assert.equal(reportDate(''),'—')
assert.equal(reportDate('2026-12-31T23:00:00-05:00'),'31 Dec 2026')
const header={project:'Depot',version:'Revision 04',dataDate:'01 Feb 2027',subtitle:'01 Feb 2027 · All groups'}
const alerts={
 label:'Next 21 days',caption:'01 Feb 2027 – 22 Feb 2027 inclusive',priority:'Critical',
 references:['Previous update <estimate>'],
 items:Array.from({length:125},(_,i)=>({
   code:'ALERT-'+i,name:'Mobilize <script>',group:'A & B',timing:'Due in 1 day',critical:true,date:'2027-02-02',
   evidence:['Potential path · A < B','Previous 30 Jan 2027 · 3 days later']
 }))
}
const data={
 ...header,alerts,comparison:'Previous update · 2 later',rule:'Zero or negative float',period:'01 Feb 2027',unavailable:false,
 actions:[{code:'A01',name:'Walk',group:'West',owner:'M&E',due:'2027-01-31',status:'Open',overdue:true,
   note:'Test <style> body </style> <img src=x onerror=alert(1)> "late" & early',saved:'Owner <abc>'}],
 actionScope:'Open and blocked',
 events:Array.from({length:109},(_,i)=>({code:'SITE-'+i,name:'Inspect',group:'East',start:'',finish:'2027-02-01',status:'Started',float:'-1 h'}))
}
const output=dashboardReport(data)
assert.equal(output.version,'Revision 04')
assert.equal(output.dataDate,'01 Feb 2027')
assert.equal(output.title,'Project dashboard')
assert.match(output.body,/M&amp;E/)
assert.match(output.body,/Overdue/)
assert.match(output.body,/&lt;img src=x onerror=alert\(1\)&gt;/)
assert.match(output.body,/31 Jan 2027/)
assert.match(output.body,/02 Feb 2027/)
assert.match(output.body,/>-1 h</)
assert.match(output.body,/Previous 30 Jan 2027/)
assert.match(output.body,/Potential path · A &lt; B/)
assert.equal((output.body.match(/ALERT-\d+</g)||[]).length,125)
assert.equal((output.body.match(/SITE-\d+</g)||[]).length,109)
assert.doesNotMatch(output.body,/<script>|<img |<button|<input|<abc>|NaN|undefined/)
const same=milestoneAlertReport(header,alerts)
assert.match(same.body,/ALERT-124/)
assert.doesNotMatch(same.body,/SITE-|<script>|<estimate>/)
const empty=dashboardReport({...data,unavailable:true,events:[],actions:[],alerts:{...alerts,items:[]},
 summary:{
  complete:'100% complete',tiles:[{label:'Overall critical',value:'—',hint:'Data unavailable'}],
  milestoneGroup:'All groups',milestoneCount:45,
  milestones:[{code:'M1',date:'2027-02-18',change:'2 d later'}],
  week:[{date:'2027-02-03',starts:1,finishes:2}],groups:[]
 }})
assert.match(empty.body,/Criticality data unavailable/)
assert.match(empty.body,/No matching milestones/)
assert.match(empty.body,/1 of 45 dated milestones/)
assert.match(empty.body,/2 d later/)
assert.match(empty.body,/No open or blocked actions/)
assert.doesNotMatch(empty.body,/NaN|undefined|No critical starts or finishes/)
const app=fs.readFileSync(require.resolve('../src/components/ProjectDashboard.tsx'),'utf8')
assert.match(app,/NativeReport document=\{dashboardDocument\}/)
assert.match(app,/openReport\(dashboardDocument\(\)\)/)
assert.match(app,/alerts:alerts\.printData\(\)/)
assert.match(app,/events:focus\.map\(/)
assert.match(app,/a\.state!=='Closed'/)
console.log('Dashboard report checks passed for all matching alerts, open actions, dates, critical events and unavailable data.')
