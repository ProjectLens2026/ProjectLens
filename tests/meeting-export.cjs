const fs=require('node:fs'),ts=require('typescript'),assert=require('node:assert/strict')
require.extensions['.ts']=(mod,p)=>mod._compile(ts.transpileModule(fs.readFileSync(p,'utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}
}).outputText,p)
const {agendaRows,agendaEmail,meetingDate,sameAction}=require('../src/lib/meetingExport')
const {draftLinks}=require('../src/lib/teamActions')
const items=['gc','sub','client','sub'].map((audience,i)=>({
  title:'Topic '+i,audience,question:'Question for '+audience+'?',request:'Documents '+i,action:'Internal #'+i,
  detail:'Internal notes',row:{t:{task_code:'AC'+i},action:{note:'Secret'}},
}))
const email=agendaEmail('One\nTwo','Retained version','2028-02-29',items,'sub')
assert.doesNotMatch(email.subject,/[\r\n]/)
assert.match(email.body,/29 Feb 2028/)
assert.match(email.body,/AC1/)
assert.match(email.body,/AC3/)
assert.doesNotMatch(email.body,/AC0|AC2|Secret|Internal/)
assert.equal(agendaEmail('P','V','2028-02-29',items.slice(0,1),'client'),null)
assert.equal(agendaEmail('P','V','2028-02-29',items,'all'),null)
assert.doesNotMatch(JSON.stringify(agendaRows(items,'client')),/gc|sub|Internal|Secret/)
assert.equal(agendaRows(items,'all').length,4)
const legacy={...items[0],kind:'follow-up',request:'Secret'}
assert.doesNotMatch(JSON.stringify(agendaRows([legacy],'gc')),/Secret/)
assert.doesNotMatch(agendaEmail('P','V','2028-02-29',[legacy],'gc').body,/Secret/)
assert.equal(meetingDate('2027-02-29'),'Date to confirm')
assert.equal(draftLinks(email.subject,email.body.repeat(50)).paste,true)
const a={owner:'Site lead',note:'Request drawing',state:'Open',due:'2028-02-01'}
assert.ok(sameAction(a,{...a,carry:true}))
for(const k of Object.keys(a))assert.ok(!sameAction(a,{...a,[k]:'another'}))
console.log('PASS agenda, audience privacy, exact meeting date, long email fallback and live action checks')
