const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const vm = require('node:vm')

const source = path.join(__dirname, '../src/lib/trackerPhase.ts')
const lib = {}
const compiled = ts.transpileModule(fs.readFileSync(source, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
})
vm.runInNewContext(compiled.outputText, { exports: lib }, { filename: source })
const { detectPhases, makePhaseResolver, validatePhases } = lib
const task = (task_code, task_name, ...wbs_path) => ({ task_code, task_name, wbs_path })
const names = plan => Array.from(plan.names)

const generic = [task('100', 'Pull wiring', 'North Campus', 'Parcel-001'), task('200', 'Install lighting', 'North Campus', 'Parcel-003')]
const lots = detectPhases(generic)
assert.equal(lots.label, 'Parcel')
assert.deepEqual(names(lots), ['Parcel-001','Parcel-003'])
assert.deepEqual(Array.from(lib.phaseChoices(generic), p=>p.label), ['Parcel'])
const renamed = { ...lots, names: ['Main', 'Annex'], sourceNames: names(lots) }
assert.deepEqual(generic.map(makePhaseResolver(renamed)), ['Main','Annex'])
assert.equal(makePhaseResolver(renamed)(task('101','All parcels')), 'Shared')
assert.equal(makePhaseResolver(renamed)(task('102','Parcel-002')), 'Unassigned')
assert.ok(validatePhases({ ...renamed, sourceNames: ['Parcel-001'] }))
assert.ok(validatePhases({ ...renamed, names: ['Parcel-003','Annex'] }))
assert.equal(detectPhases([task('GEN01','Pour concrete'),task('GEN02','Finish')]).label,'Project')
assert.equal(detectPhases([task('10','Complete UNIT01'),task('20','Complete UNIT02')]).label,'UNIT')

const a = task('DL1-1010', 'Deliver racking', 'Project', 'OFCI DELIVERIES - ROMP01 - Level 02', 'Racks')
const b = task('OFCI-R07-1010', 'Delivery of transformers - ROMP07', 'OFCI DELIVERIES - ROMP07')
const c = task('DH12-1170', 'Ladder Tray Delivery', 'CFCI - ROMP12 - Level 01')
const plan = detectPhases([a, b, c])
assert.equal(plan.label, 'ROMP')
assert.deepEqual(names(plan), ['ROMP01', 'ROMP07', 'ROMP12'])
const assign = makePhaseResolver(plan)
assert.deepEqual([a,b,c].map(assign), names(plan))
assert.equal(assign(task('OFCI-R07-1010','Transformers')), 'ROMP07')
assert.equal(assign(task('MR1-1040','Cable busway (ROMP03–12)')), 'Shared')
assert.equal(assign(task('X','ROMP01 and ROMP07')), 'Shared')
assert.equal(assign(task('Y','Shared scope','ROMP01')), 'Shared')
assert.equal(assign(task('Z','Delivery ROMP12','ROMP07')), 'Unassigned')
assert.equal(assign(task('T','ROMP08')), 'Unassigned')
assert.equal(assign(task('S','Work order')), 'Unassigned')

const phases = detectPhases([
  task('PH01.OFCI.100','OFCI Deliver Generator','Phase 1 Procurement'),
  task('PH02L2.DH.340','Install racking','Level 2'),
  task('PH15.CFCI.120','OFCI Deliver Bus Duct','Phase 15 Procurement'),
])
assert.deepEqual(names(phases), ['Phase 1', 'Phase 2', 'Phase 15'])
const phase = makePhaseResolver(phases)
assert.equal(phase(task('PH01-1010','Procurement')), 'Phase 1')
assert.equal(phase(task('PH02L1.DH.170','Wall framing')), 'Phase 2')
assert.equal(phase(task('P1','Delivery PH1/2')), 'Shared')
assert.equal(phase(task('Q','Phases 1 through 15')), 'Shared')
assert.equal(phase(task('PH1', 'Phase 2')), 'Unassigned')

for (const [label, input, expected] of [
  ['Building', ['Bldg A', 'Building B'], ['Building A','Building B']],
  ['Zone', ['Zone East', 'Zone West'], ['Zone East','Zone West']],
  ['Area', ['Area B', 'Area A'], ['Area A','Area B']],
  ['Floor', ['2nd Floor', 'Floor 10'], ['Floor 2','Floor 10']],
  ['Level', ['Level 02','LVL-1'], ['Level 1','Level 2']],
  ['Cluster', ['Cluster-12', 'Cluster 3'], ['Cluster 3','Cluster-12']],
]) {
  const tasks = input.map(s => task('T','Install',s))
  const found = detectPhases(tasks, label)
  assert.equal(found.label, label)
  assert.deepEqual(names(found), expected)
  assert.deepEqual(tasks.map(makePhaseResolver(found)).sort(), expected.slice().sort())
}
assert.equal(detectPhases([a,c], 'Level').label,'Level')
const single = detectPhases([task('1020','Building permit'),task('2100','Final inspection')])
assert.equal(single.label,'Project')
assert.deepEqual(names(single),['Whole project'])
assert.equal(makePhaseResolver(single)(task('A','No code')), 'Whole project')
assert.equal(makePhaseResolver({ label: 'Project', names: ['One contract'] })(a), 'One contract')

const custom = {
  label:'Campus', names:['North Yard', 'East Yard'],
  overrides: { A: 'Shared', B: 'Unassigned', C: 'East Yard' },
}
assert.equal(validatePhases(custom), '')
const group = makePhaseResolver(custom)
assert.equal(group(task('D','Install North Yard doors')), 'North Yard')
assert.equal(group(task('D','Install','East Yard')), 'East Yard')
assert.equal(group(task('D','Install','Old East Yardhouse')), 'Unassigned')
assert.equal(group(task('A','Install','East Yard')), 'Shared')
assert.equal(group(task('B','Install','East Yard')), 'Unassigned')
assert.equal(group(task('c','Install','North Yard')), 'East Yard')
assert.equal(group(task('D','North Yard & East Yard')), 'Shared')
assert.equal(group(task('D','Campus 2')), 'Unassigned')
const numbered = { label:'Phase', names: Array.from({length:24}, (_, n) => 'Phase ' + (n + 1)) }
assert.equal(makePhaseResolver(numbered)(task('PH024.MS.20','Complete')), 'Phase 24')
for (const invalid of [
  null, {}, {label:'',names:['A']}, {label:'Area',names:[]}, {label:'Project',names:['A','B']},
  {label:'Phase',names:['Phase 1','PH01']}, {label:'Area',names:['North','NORTH']},
  {label:'Zone',names:['Shared']}, {label:'Zone',names:['unassigned']},
  {label:'Zone',names:['=1+2']}, {label:'ROMP',names:['ROMP01-03']},
  {...custom,overrides:{X:'Ghost'}}, {...custom,overrides:{A:'Shared',a:'Unassigned'}},
]) assert.ok(validatePhases(invalid), JSON.stringify(invalid))

// Optionally exercise real XERs without bundling site data. Pass paths as arguments.
for (const fixture of process.argv.slice(2)) {
  const wbs = new Map(), tasks = []
  let table = '', columns = []
  for (const line of fs.readFileSync(fixture,'latin1').split(/\r?\n/)) {
    const [type, ...values] = line.split('\t')
    if (type === '%T') table = values[0]
    if (type === '%F') columns = values
    if (type !== '%R' || !['PROJWBS','TASK'].includes(table)) continue
    const row = Object.fromEntries(columns.map((k,i) => [k,values[i]]))
    if (table === 'TASK') tasks.push(row)
    else wbs.set(row.wbs_id, row)
  }
  for (const row of tasks) {
    row.wbs_path = []
    const seen = new Set()
    for (let x = wbs.get(row.wbs_id); x && !seen.has(x); x = wbs.get(x.parent_wbs_id)) {
      seen.add(x)
      row.wbs_path.unshift(x.wbs_name)
    }
    row.wbs_name = row.wbs_path.at(-1)
  }
  const plan = detectPhases(tasks)
  assert.equal(validatePhases(plan),'')
  const resolve = makePhaseResolver(plan)
  const deliveries = tasks.filter(t => /^(?:OFCI DELIVERIES|CFCI) - ROMP/.test(t.wbs_name) || /^OFCI Deliver/.test(t.task_name))
  for (const row of deliveries) {
    const tag = row.wbs_name.match(/ROMP\d+/)?.[0]
    const ph = row.task_code.match(/^PH(\d+)/)?.[1]
    if (tag || ph) assert.equal(resolve(row),tag || 'Phase ' + Number(ph),row.task_code)
  }
  console.log(path.basename(fixture), plan.label, plan.names.length, 'groups,', deliveries.length, 'procurement activities checked')
}
console.log('PASS tracker phase detection, manual groups, shared scope, ambiguities and assignments')
