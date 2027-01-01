'use strict'
const assert=require('node:assert/strict'), fs=require('node:fs'), ts=require('typescript')
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{
  compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}
}).outputText,file)
const {printSelection,printMarkup}=require('../src/lib/schedulePrint')
const selection={
  title:'Tracker <script>',meta:['Project 1','Revision 1','</title><x>'],
  columns:Array.from({length:15},(_,i)=>'Column '+i),
  rows:Array.from({length:63},(_,i)=>({
    id:'A-'+i,item:'Task '+i,values:[i,'<a href=x>abc</a>',null,...Array(11).fill(i),'end-cell-'+i],
    band:i===4?'Section & Area':undefined,
    span:{start:i===62?'2026-07-02':'2026-01-02',finish:'2026-07-02',tf:i%3===0?-1:1,milestone:i===62},
  })),
}
const html=printMarkup(selection)
assert.equal(html.match(/<section>/g).length,3)
assert.equal(html.match(/Task 62</g).length,3)
assert.equal(html.match(/end-cell-62</g).length,1)
assert.equal(html.match(/class="rail"/g).length,63)
assert.equal(html.match(/class="dot"/g).length,1)
assert.match(html,/Jan<small>2026/)
assert.match(html,/Jul<small>2026/)
assert.equal(html.match(/>A-62</g).length,3)
assert.equal(html.match(/<th>Activity ID<\/th>/g).length,3)
assert.match(html,/Column set 3 of 3/)
assert.match(html,/Project 1 · Revision 1/)
assert.match(html,/Section &amp; Area/)
assert.doesNotMatch(html,/<script>|<a href|<x>|undefined|NaN|Infinity/)
assert.match(html,/&lt;a href=x&gt;abc&lt;\/a&gt;/)
assert.match(html,/letter landscape/)
assert.match(html,/break-before:page/)
assert.match(html,/table-header-group/)
assert.throws(()=>printMarkup({...selection,rows:[]}),/at least one row/)
assert.doesNotMatch(printMarkup({...selection,rows:[{item:'Item',values:[0]}]}),/Gantt/)
const sample={
 title:'Longest path',project:'Warehouse <&>',version:'Revision 02',dataDate:'2026-12-18',
 meta:['Entire project','1 path'],columns:['Start','Finish','Total float (wd)','Original duration (wd)'],
 notice:'Showing a connected sequence of marked activities. Driving status unconfirmed. Each activity appears once. Restore default grouping to see the original paths.',
 rows:[{id:'<ID1>',item:'Install & test',values:['2026-12-18','2026-12-19',-12,2],span:{start:'2026-12-18',finish:'2026-12-19',tf:-12}},
       {id:'ID2',item:'Ready',values:[null,'2027-02-04',0,0],span:{start:'',finish:'2027-02-04',milestone:true,tf:0}}]
}
const report=printMarkup(sample)
assert.match(report,/Warehouse &lt;&amp;&gt;/)
assert.match(report,/Data date<\/small>18 Dec 2026/)
assert.match(report,/&lt;ID1&gt;<\/td><td class="item">Install &amp; test/)
assert.match(report,/Dec<small>2026.*Jan<small>2027.*Feb<small>2027/)
assert.match(report,/negative">-12</)
assert.match(report,/class="bar" style="left:18.88889%;width:2.22222%/)
assert.match(report,/class="dot" style="left:clamp\(4pt,72.77778%/)
assert.match(report,/Driving status unconfirmed/)
assert.doesNotMatch(report,/Restore default grouping|Showing a connected|<ID1>|NaN|Infinity/)
const single=printMarkup({...sample,rows:[sample.rows[1]]})
assert.match(single,/4 Feb<small>2027/)
assert.match(single,/class="dot" style="left:clamp\(4pt,50%/)
const unc=printMarkup({...sample,rows:[
 {id:'ID',item:'A',values:[null,null,0,0],span:{start:'2021-02-29',finish:'',tf:null}},
 {id:'ID2',item:'B',values:[null,null,null,2],span:{start:'2024-02-29',finish:'2037-01-01',tf:null}},
 {id:'ID3',item:'C',values:[0],span:{start:'2025-01-01',finish:'2025-01-02',tf:0,status:'Completed'}}
]})
assert.match(unc,/Float unavailable/)
assert.match(unc,/Completed/)
assert.doesNotMatch(unc,/NaN|Infinity|Zero or negative float/)
assert.equal(unc.match(/class="rail"/g).length,2)
const wide=printMarkup({...sample,columns:Array(18).fill('Activity status'),rows:sample.rows.map(r=>({...r,span:undefined,values:Array(18).fill('Active')}))})
assert.equal(wide.match(/>Active</g).length,36)
assert.equal(wide.match(/>ID2</g).length,3)
assert.doesNotMatch(wide,/class="chart"/)
let prints=0,removed=0,error=''
const iframe={
  setAttribute(){},style:{},remove(){removed++},
  contentWindow:{addEventListener(){},focus(){},print(){prints++}}
}
global.window={setTimeout:fn=>fn()}
global.document={createElement(tag){assert.equal(tag,'iframe');return iframe},body:{appendChild(frame){frame.onload()}}}
printSelection(selection,message=>error=message)
assert.equal(prints,1)
assert.equal(error,'')
assert.equal(removed,1)
assert.equal(iframe.srcdoc,html)
iframe.contentWindow=null
printSelection(selection,message=>error=message)
assert.match(error,/print dialog/)
for(const [file,source] of [['TrackerBoard','filtered.map'],['MilestoneVariance','found.map'],['MilestoneTrend','visible.map'],['ProjectFilters','result.groups.flatMap']]){
 const code=fs.readFileSync(require.resolve('../src/components/'+file+'.tsx'),'utf8')
 assert(code.includes(source+'('),file)
 assert(code.includes('printSelection('),file)
 assert(code.includes('onClick={printRows}'),file)
}
console.log('Schedule print checks passed')
