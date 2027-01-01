// Run with node tests/tracker-ui.cjs. No browser, account or network access.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const ts = require('typescript')
const React = require('react')

// Render each component with isolated hook slots, then exercise its actual handlers.
let active
const hooks = {
  ...React,
  useState(initial) {
    const i = active.index++, slots = active.slots
    if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial
    return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next }]
  },
  useMemo: fn => fn(), useDeferredValue: value => value,
  useEffect() {}, useRef: initial => hooks.useState({current: initial})[0],
}
function render(component) {
  const state = { slots: [], index: 0 }
  return props => { active = state; active.index = 0; return component(props) }
}

// Compile the actual local TS modules with a CommonJS cache for circular imports.
const cache = new Map()
function source(name) {
  const file = name + (fs.existsSync(name + '.tsx') ? '.tsx' : '.ts')
  if (cache.has(file)) return cache.get(file)
  const exports = {}
  cache.set(file, exports)
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    fileName: file, compilerOptions: {target:ts.ScriptTarget.ES2020, module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.ReactJSX},
  }).outputText
  const lookup = id => id === 'react' ? hooks : id.startsWith('@/') ? source(path.resolve(__dirname, '../src', id.slice(2)))
    : id.startsWith('.') ? source(path.resolve(path.dirname(file), id)) : require(id)
  new Function('exports', 'require', js)(exports, lookup)
  return exports
}
const component = name => source(path.resolve(__dirname,'../src/components',name)).default
const projectView = render(component('ProjectTracker')), Board = component('TrackerBoard')
const boardView = render(Board), Panel = component('TrackerActivityPanel')
const Wbs = component('TrackerWbs')
const PhaseSetup = component('TrackerPhaseSetup')
const nodes = tree => Array.isArray(tree) ? tree.flatMap(nodes) : tree?.props ? [tree, ...nodes(tree.props.children)] : []
const find = (tree, test) => { const el = nodes(tree).find(test); assert.ok(el, 'Missing element ' + test); return el }
const text = x => Array.isArray(x) ? x.map(text).join('') : x?.props ? text(x.props.children) : String(x ?? '')
const has = (tree, type) => nodes(tree).some(n => n.type === type)
const button = (tree, label) => find(tree, n => n.type === 'button' && text(n).startsWith(label))
const change = (el, value) => el.props.onChange({target:{value}})
const rows = tree => nodes(tree).filter(n => n.props.className === 'pt-row')
const sample = (id, name, attrs={}) => ({task_id:id, task_code:id, task_name:name, status_code:'TK_NotStart',
  task_type:'TT_Task', early_start_date:'2026-01-03', early_end_date:'2026-02-10', ...attrs})
const tasks = [
  sample('DL-1','OFCI generator delivery ROMP01',{total_float_hr_cnt:'-8',wbs_path:['Site','Purchasing','Owner']}),
  sample('DL-2','CFCI ladder tray delivery ROMP02',{wbs_path:['Site','Purchasing','Contractor']}),
  sample('M-1','NEA ROMP01',{task_type:'TT_FinMile',wbs_path:['Site','Key dates']}),
  sample('P-1','Design ROMP01',{status_code:'TK_Complete',act_end_date:'2026-01-02',wbs_path:['Site','Engineering']}),
]
function version(id, day, scheduleType='update', current=false) {
  const activities = current ? tasks : [{...tasks[0], early_end_date:day}]
  return {id,fileName:id+'.xer',scheduleType,analysis:{dataDate:day,
    traceTasks:Object.fromEntries(activities.map(t=>[t.task_id,t])),
    traceRelationships:current ? [
      {pred_task_id:'DL-1',task_id:'M-1',pred_type:'PR_FS',lag_hr_cnt:'0',driving_flag:'Y'},
      {pred_task_id:'P-1',task_id:'DL-1',pred_type:'PR_FS',lag_hr_cnt:'0'},
    ] : []}}
}
const current = version('current','2026-01-18','update',true)
const plan = {label:'ROMP',names:['ROMP01','ROMP02']}
const project = {id:'example',name:'Example',versions:[
  version('approved','2025-12-01','baseline'),current,version('last','2026-01-15'),
  version('newer','2026-01-22'),version('revision','2025-12-10','rebaseline'),
  version('impact','2026-01-17','fragnet'),{...version('archived','2026-01-16'),archivedAt:'2026-01-17'},
],controlBasis:{trackerPlan:plan}}
const writes = []
const props = {project,version:current,actor:{id:'pm-1',displayName:'Site PM'},assignedBaselineId:'approved',canEdit:true,
  save:async (...args)=>{writes.push(args); return true}}
const dashboard = () => projectView(props)
const config = () => find(dashboard(),n=>n.type===Board).props
const board = () => boardView(config())
const filter = (label,value) => change(find(board(),n=>n.props['aria-label']===label),value)

async function run() {
  const selectors = nodes(dashboard()).filter(n=>n.type==='select')
  assert.deepEqual(selectors.map(n=>n.props.value),['approved','last'])
  assert.deepEqual(nodes(selectors[1]).filter(n=>n.type==='option').map(n=>n.props.value),['','last'])
  const delivery = () => config().tracker.rows.find(r=>r.code==='DL-1')
  assert.equal(delivery().base,'2025-12-01')
  assert.equal(delivery().prior,'2026-01-15')
  change(selectors[0],'revision')
  change(selectors[1],'')
  assert.equal(delivery().base,'2025-12-10')
  assert.equal(delivery().deltaLS,null)

  button(dashboard(),'Edit groups').props.onClick()
  const setup = find(dashboard(),n=>n.type===PhaseSetup)
  const form = render(PhaseSetup)(setup.props)
  assert.match(text(form),/4 matched/)
  button(form,'Cancel').props.onClick()
  assert.equal(writes.length,0)
  const wbsView=render(Wbs)
  const branch=name=>button(wbsView(find(board(),n=>n.type===Wbs).props),name).props.onClick()
  assert.equal(nodes(board()).some(n=>n.props.className==='pt-tabs'),false)
  assert.doesNotMatch(text(board()),/All work/i)
  assert.equal(rows(board()).length,4)
  branch('Key dates')
  assert.equal(rows(board()).length,1)
  assert.match(text(rows(board())),/M-1/)
  assert.match(text(board()),/vs target/)
  filter('Trace a milestone','M-1')
  const milestonePanel=find(board(),n=>n.type===Panel).props
  assert.equal(milestonePanel.row.code,'M-1')
  milestonePanel.onClose()
  branch('Purchasing')
  assert.equal(rows(board()).length,2)
  assert.match(text(rows(board())),/DL-1/)
  assert.match(text(rows(board())),/DL-2/)
  assert.equal(nodes(board()).some(n=>n.props['aria-label']==='Trace a milestone'),false)
  branch('All activities')
  assert.equal(rows(board()).length,4)
  branch('Purchasing')
  filter('Group','ROMP02')
  assert.match(text(rows(board())),/DL-2/)
  filter('Focus','Negative float')
  assert.equal(rows(board()).length,0)
  filter('Group','ROMP01')
  filter('Search activities','generator DL-1')
  assert.equal(rows(board()).length,1)
  rows(board())[0].props.onClick()
  const detail = () => find(board(),n=>n.type===Panel).props
  assert.equal(detail().row.code,'DL-1')
  assert.equal(detail().row.preds[0].task.task_code,'P-1')
  assert.equal(detail().row.succs[0].status,'Driving')
  const panelView = render(Panel)
  const panel = () => panelView(detail())
  const links = find(panel(),n=>n.props.label==='Successors')
  const successors = links.type(links.props)
  assert.match(text(successors),/Driving/)
  button(successors,'M-1').props.onClick()
  assert.equal(detail().row.code,'M-1')
  detail().onClose()
  assert.equal(has(board(),Panel),false)
  rows(board())[0].props.onClick()

  change(find(panel(),n=>n.type==='textarea'),'  Confirm factory release  ')
  change(find(panel(),n=>n.type==='input' && !n.props.type),' Vendor ')
  change(find(panel(),n=>n.props.type==='date'),'2026-01-26')
  const fields = nodes(panel()).filter(n=>n.type==='select')
  change(fields[0],'Blocked')
  change(fields[1],'ROMP02')
  change(fields[2],'CFCI')
  find(panel(),n=>n.type==='form').props.onChange()
  assert.equal(button(panel(),'Save changes').props.disabled,false)
  await find(panel(),n=>n.type==='form').props.onSubmit({preventDefault(){}})
  assert.match(text(panel()),/Saved to Team actions/)
  button(panel(),'View team actions').props.onClick()
  assert.equal(has(board(),Panel),false)
  assert.equal(writes.length,1)
  const [projectId, edits, expected] = writes[0]
  assert.equal(projectId,project.id)
  assert.equal(expected,project.controlBasis)
  const action=edits.trackerActions['DL-1']
  assert.deepEqual(action.createdBy, props.actor)
  assert.deepEqual(action.updatedBy, props.actor)
  assert.ok(Date.parse(action.updatedAt))
  assert.equal(action.createdAt,action.updatedAt)
  assert.deepEqual({state:action.state,owner:action.owner,due:action.due,note:action.note},{
    state:'Blocked',owner:'Vendor',due:'2026-01-26',note:'Confirm factory release',
  })
  assert.equal(edits.trackerPlan.overrides['DL-1'],'ROMP02')
  assert.equal(edits.trackerCategories['DL-1'],'CFCI')
  project.controlBasis = {...expected,...edits}
  button(board(),'Reset').props.onClick()
  filter('Focus','Blocked')
  assert.equal(rows(board()).length,1)
  assert.match(text(rows(board())),/DL-1 · CFCI · Blocked/)
  assert.equal(delivery().phase,'ROMP02')
  assert.equal(delivery().event,'2026-02-10')

  props.canEdit = false
  rows(board())[0].props.onClick()
  assert.equal(find(panel(),n=>n.type==='fieldset').props.disabled,true)
  assert.equal(await config().commit({trackerPlan:plan}),false)
  assert.equal(writes.length,1)
  assert.equal(nodes(dashboard()).some(n=>n.type==='button' && text(n)==='Edit groups'),false)
  console.log('PASS tracker references, phase setup, filters, direct links, detail navigation, actions, group and scope changes, viewer permissions')
}
run().catch(e=>{console.error(e);process.exitCode=1})
