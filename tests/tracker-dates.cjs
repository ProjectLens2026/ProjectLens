// A local late-evening clock just before daylight saving time starts.
// UTC is already March 8 but the user in New York still sees March 7.
const assert = require('node:assert/strict')
const {loader,hooks,walk,button} = require('./report-test-tools.cjs')
process.env.TZ = 'America/New_York'
class Clock extends Date {
  constructor(...args) { super(...(args.length ? args : ['2026-03-08T04:30:00Z'])) }
}
const ui = hooks()
let timer, cancelled = 0
const load = loader({react:ui.api}, {Date:Clock,
  setTimeout:(fn,ms)=>{timer={fn,ms};return 1}, clearTimeout:()=>{cancelled++}})
const {allDates,dateWindow,matchDates,describeDates} = load('src/lib/trackerDates.ts')
const Dates = load('src/components/TrackerDates.tsx').default
const dd = '2024-02-29'
const check = (period,from,to,extra={})=>{
  const window = dateWindow({...allDates,period,...extra},dd)
  assert.equal(window.error,'')
  assert.deepEqual([window.from,window.to],[from,to],period)
}
check('today','2026-03-07','2026-03-07')
check('tomorrow','2026-03-08','2026-03-08')
check('week','2026-03-02','2026-03-08')
check('nextWeek','2026-03-09','2026-03-15')
check('throughNextWeek','2026-03-07','2026-03-15')
check('next7','2026-03-07','2026-03-13')
check('next14','2026-03-07','2026-03-20')
check('next30','2026-03-07','2026-04-05')
check('last20','2026-02-16','2026-03-07')
check('next','2024-02-29','2024-03-01',{days:'2',anchor:'dataDate'})
check('last','2024-02-28','2024-02-29',{days:'2',anchor:'dataDate'})
check('last','2026-03-07','2026-03-07',{days:'1'})
assert.equal(dateWindow({...allDates,period:'week',anchor:'dataDate'},'2027-01-03').from,'2026-12-28')
assert.equal(matchDates(allDates,dd)({}),true)
for (const invalid of [
  {period:'last',days:'0'},{period:'next',days:'1.5'},{period:'last',days:''},
  {period:'today',anchor:'dataDate'},{period:'custom',from:'2025-02-29',to:'2025-03-02'},
  {period:'custom',from:'2027-01-02',to:'2027-01-01'},
]) {
  const filter = {...allDates,...invalid}
  assert.ok(dateWindow(filter,'').error)
  assert.equal(matchDates(filter,'')({start:'2026-03-07'}),false)
}
const custom = {...allDates,period:'custom',from:'2026-06-21',to:'2026-06-24'}
const matches = matchDates(custom,dd)
assert(matches({start:'2026-05-20',finish:'2026-07-01'}))
assert(matches({finish:custom.from}))
assert(matches({start:custom.to}))
assert(matches({event:custom.to}))
assert(!matches({finish:'2026-06-20'}))
assert(!matches({start:'2026-06-25'}))
assert(!matches({}))
for (const [field,item] of [
  ['start',{start:custom.from}],['finish',{finish:custom.to}],
  ['actualStart',{t:{act_start_date:custom.to+' 12:00'}}],
  ['actual',{complete:true,t:{act_end_date:custom.from+' 07:00'}}],
  ['actual',{complete:true,t:{task_type:'TT_Mile',act_start_date:custom.from}}],
  ['due',{action:{due:custom.to}}],['baseline',{base:custom.from}],
  ['previous',{prior:custom.to}],['target',{target:custom.to}],
]) {
  const test = matchDates({...custom,field},dd)
  assert(test(item),field)
  assert(!test({t:{},event:custom.from,complete:true}),field)
}
assert(!matchDates({...custom,field:'actual'},dd)({complete:false,t:{act_end_date:custom.from}}))
assert.match(describeDates(custom,dd),/2026-06-21 to 2026-06-24/)

// Controlled selectors, rolling limits, range validation and local midnight refresh.
let value = allDates
const render = () => ui.render(()=>Dates({value,dataDate:dd,onChange:v=>{value=v}}))
const field = label=>walk(render(),n=>n.props?.['aria-label']===label)[0]
const change = (label,value)=>field(label).props.onChange({target:{value}})
change('Date range','next')
change('Number of days','2')
assert.equal(timer.ms,1800100)
assert.match(walk(render(),n=>n.props?.role==='status')[0].props.children.join(''),/Mar 8, 2026/)
change('Reference date','dataDate')
assert.equal(cancelled>0,true)
change('Date field','due')
assert.equal(value.field,'due')
change('Date range','custom')
assert.equal(value.from,dd)
change('To date','2024-02-01')
assert.equal(walk(render(),n=>n.props?.role==='alert').length,1)
button(render(),'Clear dates').props.onClick()
assert.equal(value,allDates)
ui.unmount()
console.log('PASS tracker date controls, local clock, DST, leap dates, rolling periods, overlap, milestones, actuals, action dates and comparisons')
