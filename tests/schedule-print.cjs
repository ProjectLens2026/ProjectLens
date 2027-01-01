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
    item:'Task '+i,values:[i,'<a href=x>abc</a>',null,...Array(11).fill(i),'end-cell-'+i],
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
assert.match(html,/2026-01-02 to 2026-07-02/)
assert.match(html,/Project 1 · Revision 1/)
assert.match(html,/Section &amp; Area/)
assert.doesNotMatch(html,/<script>|<a href|<x>|undefined|NaN|Infinity/)
assert.match(html,/&lt;a href=x&gt;abc&lt;\/a&gt;/)
assert.match(html,/letter landscape/)
assert.match(html,/break-before:page/)
assert.match(html,/table-header-group/)
assert.throws(()=>printMarkup({...selection,rows:[]}),/at least one row/)
assert.doesNotMatch(printMarkup({...selection,rows:[{item:'Item',values:[0]}]}),/Gantt/)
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
