// Run with node tests/team-actions.cjs. No project data, account or network required.
process.env.TZ = 'America/New_York'
const assert = require('node:assert/strict')
const fs = require('node:fs'), ts = require('typescript')
require.extensions['.ts'] = (mod, file) => mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
}).outputText, file)
const { actionDay, recordAction, actionItems, findActions, actionDraft, draftLinks } = require('../src/lib/teamActions')
const { teamActionWorkbook } = require('../src/lib/teamActionWorkbook')
const { buildTracker } = require('../src/lib/projectTracker')

const day = '2026-12-31'
assert.equal(actionDay('2027-01-01T04:59:59Z'), day)
assert.equal(actionDay('2027-01-01T05:00:00Z'), '2027-01-01')
assert.equal(actionDay('2026-07-01T04:00:00Z'), '2026-07-01')
assert.equal(actionDay('invalid'), '')
assert.equal(actionDay(), '')

const me = {id:'u1', displayName:'Lee'}, colleague = {id:'u2', displayName:'Pat'}
const legacy = Object.freeze({note:'Check the permit', owner:'GC', due:'2026-12-23', state:'Open'})
const save = (old, fields, user, at) => recordAction(old, fields, user, 'Original permit', 'East', 'Update 1', at)
const yesterday = '2026-12-31T04:59:59Z', midnight = '2026-12-31T05:00:00Z'
const first = save(undefined, legacy, me, yesterday)
assert.deepEqual(first.createdBy, me)
assert.equal(first.createdAt, yesterday)
assert.equal(save(undefined, {...legacy,note:'  '}, me, midnight), undefined)
assert.equal(save(first, {...legacy,note:' Check the permit ',owner:'GC '}, colleague, midnight), first)
assert.equal(save(first, {...legacy,note:'  '}, colleague, midnight), first)
const changed = save(legacy, {...legacy, state:'Blocked'}, me, midnight)
assert.equal(changed.createdBy, undefined)
assert.equal(changed.createdAt, undefined)
assert.deepEqual(changed.history, [legacy])
assert.deepEqual(changed.updatedBy, me)
assert.equal(save(undefined, legacy, undefined, midnight).updatedBy, undefined)

const mine = save(first, {...legacy, note:'Confirm RFI #22 & drawings',state:'Blocked'}, me, midnight)
const current = save(mine, {...legacy, note:'Received',owner:'Design',state:'Closed'}, colleague,'2027-01-01T04:30:00Z')
assert.deepEqual(current.createdBy, me)
assert.deepEqual(current.updatedBy, colleague)
assert.equal(current.createdAt, yesterday)
assert.deepEqual(current.history.map(r=>r.note), [mine.note,first.note])
assert.ok(current.history.every(r=>!r.history))
assert.equal(mine.history.length, 1)

// Use the same uniqueness and activity code normalization as the tracker.
const tasks = ['0007','A-1',' a–1 ','','LATEST'].map((task_code,i)=>({
  task_id:String(i+1),task_code,task_name:'Building permit '+i,task_type:'TT_Task',status_code:'TK_NotStart',
  wbs_path:['Work','Construction'],clndr_id:'1',target_drtn_hr_cnt:'8'
}))
const actions = {
  '0007':current, 'A-1':changed, RETIRED:legacy, '':{...legacy,due:''},
  LATEST:save(undefined,{...legacy, due:day},colleague,midnight),
  OLD:save(undefined,{...legacy,due:'2026-12-20'},me,yesterday), EMPTY:{...legacy,note:'  '}
}
const {rows} = buildTracker({tasks,actions,plan:{label:'Project',names:['Whole project']},network:new Map(),
  analysis:{dataDate:'2025-09-01',calendars:{'1':{day_hr_cnt:'8'}}}})
const items = actionItems(JSON.parse(JSON.stringify(actions)),rows,day,me.id)
const codes = list => list.map(x=>x.key).sort()
assert.deepEqual(actionItems(undefined,rows,day,me.id),[])
assert.deepEqual(codes(items.filter(x=>x.unmatched)),['','A-1','OLD','RETIRED'])
assert.ok(items.filter(x=>x.unmatched).every(x=>x.task===undefined))
assert.equal(items.find(x=>x.key==='A-1').name,'Original permit')
assert.equal(items.find(x=>x.key==='RETIRED').author,'')
assert.equal(items.find(x=>x.key==='RETIRED').created,'')
assert.deepEqual(codes(findActions(items,'all')),['','0007','A-1','LATEST','OLD','RETIRED'])
assert.deepEqual(codes(findActions(items,'today')),['0007','A-1','LATEST'])
assert.deepEqual(codes(findActions(items,'mine')),['0007','A-1'])
assert.deepEqual(findActions(actionItems(actions,rows,day),'mine'),[])
assert.deepEqual(findActions(items,'overdue').map(x=>x.due),['2026-12-20','2026-12-23','2026-12-23'])
assert.deepEqual(codes(findActions(items,'all','Closed','  DESIGN  pat ')),['0007'])
assert.deepEqual(findActions(items,'today','','RFI'),[])
const matches = findActions(items,'mine','Blocked','  GC   Rfi   0007 ')
assert.equal(matches.length,1)
assert.equal(matches[0].task,'1')
assert.equal(matches[0].newer,true)
assert.equal(matches[0].note,mine.note)
assert.equal(matches[0].editor,me.displayName)
assert.equal(findActions(items,'all','Closed')[0].note,current.note)

const {subject,body} = actionDraft('Project + 12 & test',day,matches)
assert.ok(body.includes(mine.note) && body.includes('0007') && !body.includes(current.note))
const special = body+'\n# + &to=someone@example.org &bcc=x@example.org? 📋'
const short = draftLinks(subject+'\r\nmore',special)
assert.equal(short.paste,false)
const long = draftLinks(subject,special.repeat(30))
assert.equal(long.paste,true)
for (const provider of ['gmail','outlook','mail']) {
  const url = new URL(short[provider]), fallback = new URL(long[provider])
  const title = provider==='gmail'?'su':'subject'
  assert.equal(url.searchParams.get(title),subject+' more')
  assert.equal(url.searchParams.get('body'),special.replace(/\n/g,'\r\n'))
  assert.equal(fallback.searchParams.has('body'),false)
  assert.equal(fallback.searchParams.get(title),subject)
  for(const u of [url,fallback]) {
    if(provider==='mail')assert.equal(u.pathname,'')
    for(const field of ['to','cc','bcc'])assert.equal(u.searchParams.has(field),false)
  }
}

async function checkWorkbook(){
  const meta={project:'Project <12>',scope:'My actions',day}
  await assert.rejects(teamActionWorkbook([],meta))
  const rows=[{...matches[0],note:'=SUM(7,8) & <action>',due:day},items.find(x=>x.key==='RETIRED')]
  const blob=await teamActionWorkbook(rows,meta)
  // The shared tracker XLSX writer uses uncompressed OOXML entries.
  const xml=Buffer.from(await blob.arrayBuffer()).toString('utf8')
  assert.match(xml,/sheet name="Team actions"/)
  assert.match(xml,/state="frozen"/)
  assert.match(xml,/autoFilter ref="A1:M3"/)
  assert.match(xml,/<c r="A2" t="inlineStr"[^>]*><is><t[^>]*>0007<\/t>/)
  assert.match(xml,/<c r="C2" t="inlineStr"[^>]*><is><t[^>]*>=SUM\(7,8\) &amp; &lt;action&gt;<\/t>/)
  assert.doesNotMatch(xml,/<f[ >]/)
  assert.ok(xml.includes('<c r="E2" s="4"><v>'+(Date.parse(day)/86400000+25569)+'</v>'))
  assert.match(xml,/<c r="H3"\/>/)
  assert.match(xml,/Missing or duplicate activity ID/)
  assert.match(xml,/Project &lt;12&gt;/)
}
checkWorkbook().then(()=>console.log('PASS team action history, local days, identity, filters, unmatched IDs, safe drafts and Excel'))
  .catch(error=>{console.error(error);process.exitCode=1})
