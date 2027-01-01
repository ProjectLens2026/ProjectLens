'use strict'
// node tests/starter-schedule.cjs
const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript')
const Module=require('node:module'),path=require('node:path')
const resolve=Module._resolveFilename
Module._resolveFilename=function(name,...args){
  return resolve.call(this,name.startsWith('@/')?path.join(__dirname,'../src',name.slice(2)):name,...args)
}
require.extensions['.ts']=require.extensions['.tsx']=(mod,file)=>mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{
  compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}
}).outputText,file)
// Resolve TypeScript before stylesheet stubs on case-insensitive volumes.
// StarterDashboard.tsx and starterDashboard.css share a stem on Windows.
require.extensions['.css']=()=>{}
assert.equal(path.extname(require.resolve('../src/components/StarterDashboard')),'.tsx','StarterDashboard must resolve to the React component')
const {readStarterSchedule:read,compareStarter:compare,checkUpdate,starterWindow,validSnapshot}=require('../src/lib/starterSchedule')

const xer=(project,day,...rows)=>[
  '%T\tPROJECT','%F\tproj_id\tproj_short_name\tlast_recalc_date','%R\t'+project+'\tExample\t'+day,
  '%T\tTASK','%F\ttask_id\ttask_code\ttask_name\ttask_type\tstatus_code\tearly_start_date\tearly_end_date\ttotal_float_hr_cnt',
  ...rows.map(([uid,code,date,tf='0',status='TK_NotStart',type='TT_FinMile'])=>
    ['%R',uid,code,'Activity '+uid,type,status,date,date,tf].join('\t'))
].join('\r\n')
assert.throws(()=>read('native.mpp','not a supported export'),/XML/)
assert.throws(()=>read('mux.xer',xer('1','2027-01-01',[5,'F','2027-03-01']).replace('%T\tTASK','%R\t2\tAnother\t2027-01-01\n%T\tTASK')),/multiple projects/)
const baseline=read('A.xer',xer('1','2026-12-01',
  [1,'A','2027-05-08'],[2,'B','2027-05-10'],[3,'C','2027-05-08'],[4,'D','2027-05-03'],
  [5,'E','2027-04-29'],[6,'E','2027-04-29'],[7,'F','2027-04-29']
)).snapshot
const latest=read('B.XER',xer('42','2027-05-02',
  [50,'a','2027-05-15'],[20,'B','2027-05-06'],[25,'C','2027-05-14','0','TK_Complete'],
  [23,'E','2027-05-13'],[33,'F','2027-05-16','0','TK_NotStart','TT_Mile'],[9,'G','2027-05-22']
)).snapshot
assert(validSnapshot(baseline)&&validSnapshot(latest))
assert(!validSnapshot({...latest,rows:[{name:'bad row'}]}))
assert.equal(baseline.date,'2026-12-01')
assert.equal(latest.rows.find(r=>r.id==='F').finish,'')
assert.equal(latest.rows[0].start,'')
const project={baseline,latest}
const c=checkUpdate(project,latest)
assert.deepEqual([c.matched,c.added,c.removed,c.review,c.delays,c.top[0].days],[2,1,1,2,1,7])
assert.throws(()=>checkUpdate(project,{...latest,date:'2027-04-01'}),/earlier/)
assert.throws(()=>checkUpdate(project,{...latest,source:'XML'}),/format/)
assert.throws(()=>checkUpdate(project,{...latest,rows:latest.rows.filter(r=>r.id==='G')}),/match/)
assert.throws(()=>read('empty.xer','bad export'),/No tasks/)
assert.throws(()=>read('duplicate.xer',xer(1,'',[2,'A','2027-05-01'],[2,'B','2027-05-02'])),/duplicate/)
assert.throws(()=>read('multi.xer',xer(1,'',[1,'A','2027-05-01'])+'\n'+xer(2,'',[2,'B','2027-05-01'])),/multiple projects/)
assert.throws(()=>read('unsafe.xml','<!DOCTYPE foo>'),/entity/)
const repeats={...latest,rows:[...latest.rows,latest.rows.find(r=>r.id==='a')]}
assert.equal(compare(baseline,repeats).delays,0)
const many=Array.from({length:8},(_,i)=>[i+1,'ID'+i,'2027-05-01'])
const m=read('pre.xer',xer(1,'',...many)).snapshot
const n=read('post.xer',xer(2,'',...many.map(([i,c])=>[i,c,'2027-05-0'+(i+1)]))).snapshot
assert.equal(compare(m,n).delays,8)
assert.deepEqual(compare(m,n).top.map(d=>d.days),[8,7,6,5,4])

const win=starterWindow(read('w.xer',xer('1','',
  [1,'A','2027-12-25','-0.1','TK_NotStart','TT_Task'],
  [2,'B','2027-12-25','0','TK_Active','TT_Task'],
  [3,'C','2027-12-25',''],[4,'D','2027-12-25','0.01'],[5,'E','2027-12-24'],
  [6,'F','2028-01-07'],[7,'G','2028-01-08'],[8,'H','2027-12-25','0','TK_Complete'],
  [9,'I','2027-12-25','0','invalid']
)).snapshot,'2027-12-25')
assert.equal(win.last,'2028-01-07')
assert.deepEqual([win.critical.length,win.events.length,win.unknown],[3,6,1])
assert.equal(win.events.find(e=>e.row.id==='C').row.critical,null)
assert.deepEqual(win.critical.filter(e=>e.row.id==='B').map(e=>e.label),['Finish'])

// Supply just the DOM methods the shared MSPDI importer needs on Node.
// The real parser, field selection, and date comparison run unmodified.
const el=(localName,content)=>({localName,children:Array.isArray(content)?content:[],textContent:typeof content==='string'?content:''})
global.DOMParser=class{
  parseFromString(text){
    const uid='815', date=text==='v1'?'2027-05-08':'2027-05-15'
    const fields={UID:uid,WBS:text==='v1'?'1.2':'4.3',Name:'Planned finish',Milestone:'1',Start:date,Finish:date}
    const task=el('Task',Object.entries(fields).map(([key,val])=>el(key,val)))
    const root=el('Project',[el('CurrentDate','2027-04-01'),el('Tasks',text==='duplicate'?[task,task]:[task])])
    return {documentElement:root,getElementsByTagName:()=>[]}
  }
}
const xml=read('p.xml','v1').snapshot
assert(validSnapshot(xml))
assert.equal(xml.date,'')
assert.equal(xml.rows[0].id,'815')
assert.equal(xml.rows[0].critical,null)
assert.equal(compare(xml,read('p.xml','v2').snapshot).top[0].days,7)
assert.throws(()=>read('p.xml','duplicate'),/UIDs/)
delete global.DOMParser
const view=require('../src/components/StarterDashboard').default
const output=require('react-dom/server').renderToStaticMarkup(require('react').createElement(view,{sample:true}))
for(const s of ['Riverside Medical Center','Sample project','08 May 2027','15 May 2027','7 days later','/start','Showing 5 of 6 delayed'])assert(output.includes(s),s)
assert(!output.includes('type="file"'))
console.log('PASS | Free schedule parsing, dates, ID matching, lookahead, saved data checks and sample rendering')
