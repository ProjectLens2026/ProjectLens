'use strict'
const fs=require('node:fs'), path=require('node:path'),assert=require('node:assert/strict')
const ts=require('typescript')
require.extensions['.ts']=require.extensions['.tsx']=(mod,file)=>mod._compile(
  ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{
    target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX
  }}).outputText,file)
const {printBrand}=require('../src/lib/printBrand')
const {openReport,reportHTML}=require('../src/components/ReportPrint')
assert.match(printBrand,/class="brand"/)
assert.equal((printBrand.match(/<rect /g)||[]).length,4,'Keep original schedule bars')
assert.match(printBrand,/CPM<span[^>]+>review<\/span>/)
const doc={title:'Project dashboard',version:'Update <2>',project:'P&J "</div>',dataDate:'2026-12-18',
 subtitle:'<button>Not markup</button>',body:'<p>Daily review</p>',footer:'Page <script>'}
const raw=reportHTML(doc)
assert.ok(raw.includes(printBrand))
for(const s of ['P&amp;J &quot;&lt;/div&gt;', 'Update &lt;2&gt;', '18 Dec 2026','Daily review','counter(pages)','table-header-group'])assert.ok(raw.includes(s),s)
assert.doesNotMatch(raw,/<button|<script|<iframe|<input/i)
assert.doesNotThrow(()=>openReport(doc)) // No browser in server components.
const events=new Map(),children=new Set(),attrs=new Map()
const body={
 setAttribute:(a,b)=>attrs.set(a,b),removeAttribute:a=>attrs.delete(a),
 appendChild:n=>children.add(n),
 querySelector:selector=>Array.from(children).find(n=>!selector.includes('choice')||n['data-crp-document']==='choice')
}
const makeNode=()=>{const n={setAttribute:(a,b)=>{n[a]=b},remove:()=>{children.delete(n)}};return n}
global.document={title:'Source title',body,createElement:makeNode}
let notices=0,prints=0
global.window={
 addEventListener:(k,fn)=>events.set(k,fn),removeEventListener:k=>events.delete(k),
 print:()=>{prints++;assert.ok(attrs.has('data-crp-extra'));assert.equal(children.size,1)},
 alert:()=>notices++
}
function restored(){
 assert.equal(children.size,0);assert.equal(attrs.size,0)
 assert.equal(events.size,0);assert.equal(document.title,'Source title')
}
openReport(doc)
openReport({...doc,title:'Replaced'})
assert.match(document.title,/Replaced/)
assert.ok([...children][0].innerHTML.includes('Replaced'))
events.get('afterprint')();restored()
for(const why of ['pointerdown','pagehide']){openReport(doc);events.get(why)();restored()}
assert.equal(prints,4)
window.print=()=>{throw Error('Unavailable')}
openReport(doc);restored();assert.equal(notices,1)
console.log('PASS | CPMreview logo, print header, escaped fields, mobile print selection, retry and cleanup')
