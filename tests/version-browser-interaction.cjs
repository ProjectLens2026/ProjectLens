// Local verification harness. Run with CPM_TEST_TOOLS pointing to a directory
// containing React 18 and react-test-renderer 18. No account or database access.
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const assert = require('node:assert/strict')
const ts = require('typescript')
const tooling = process.env.CPM_TEST_TOOLS
if (!tooling) throw new Error('Set CPM_TEST_TOOLS to the test tooling node_modules directory.')
const React = require(path.join(tooling, 'react'))
const Renderer = require(path.join(tooling, 'react-test-renderer'))
const root = path.resolve(__dirname, '..')
const requests = []
const mutations = []
let rejectMutation = false
const permissions = { user: { email: 'test@example.invalid', orgName: 'Test enterprise' }, can: { uploadSchedule: true } }
const storage = new Map()
const fakeStorage = { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) }
function compile(file, dependencies) {
  const exports = {}
  const result = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX } })
  vm.runInNewContext(result.outputText, { exports, URLSearchParams, Date, localStorage: fakeStorage, require: id => {
    if (id === 'react') return React
    if (id === 'react/jsx-runtime') return require(path.join(tooling, 'react/jsx-runtime'))
    if (id in dependencies) return dependencies[id]
    throw new Error(`Unexpected import ${id}`)
  } })
  return exports
}
const dateHelpers = compile('src/lib/versionBrowser.ts', {'./sourceScheduleDate':compile('src/lib/sourceScheduleDate.ts',{})})
const Browser = compile('src/components/ProjectVersionBrowser.tsx', {
  'next/link': { default: ({ children, ...props }) => React.createElement('a', props, children) },
  'next/navigation': { useSearchParams: () => new URLSearchParams() },
  '@/lib/projectStore': { getProjectStatus: p => p.status || 'Active', manageProjectItem: async(...args)=>{if(rejectMutation)throw Error('Cloud denied save');mutations.push(args)}, getVisibleVersions: p => p.versions.filter(v => !v.deletedAt && !v.archivedAt) },
  '@/lib/versionBrowser': dateHelpers,
  './VersionNavigation': { useVersionNavigation: () => ({ request: (...args) => requests.push(args), opening: false }) },
  '@/lib/usePermissions': { usePermissions: () => permissions },
}).default
const v = (id, dataDate, extra = {}) => ({ id, dataDate, versionLabel: id, fileName: `${id}.xer`, uploadedAt: '2026-11-01', analysis: { totalActivities: 12 }, ...extra })
const projects = [{ id: 'p1', projectId: 'P1', name: 'Test Project', versions: [v('older', '2026-10-17'), v('latest', '2026-10-24'), v('revision', '2026-10-24', { sequenceNumber: 2 }), v('missing', undefined), v('deleted', '2026-11-01', { deletedAt: '2026-11-02' })] }]
let tree
Renderer.act(() => { tree = Renderer.create(React.createElement(Browser, { projects })) })
const buttons = () => tree.root.findAllByType('button')
const label = node => node.children.map(c => typeof c === 'string' ? c : label(c)).join('')
const button = text => buttons().find(b => label(b).includes(text))
assert.equal(tree.root.findAllByType('tr').filter(r => r.props.tabIndex === 0).length, 0)
Renderer.act(() => button('P1').props.onClick())
let versions = tree.root.findAllByType('tr').filter(r => r.props.tabIndex === 0)
assert.equal(versions.length, 4)
assert.ok(label(versions[0]).includes('revision.xer'))
assert.ok(label(versions[3]).includes('Not reported'))
Renderer.act(() => versions[0].props.onClick())
assert.equal(requests.length, 0, 'selecting must not load or switch')
Renderer.act(() => button('Open Version').props.onClick())
assert.deepEqual(requests[0], ['p1', 'revision','/dashboard/tracker'])
Renderer.act(() => versions[0].props.onDoubleClick())
Renderer.act(() => versions[0].props.onKeyDown({key:'Enter',target:versions[0],currentTarget:versions[0]}))
Renderer.act(() => versions[0].findAllByType('button').find(b=>label(b)==='Open').props.onClick({stopPropagation(){}}))
assert.equal(requests.length,4)
for (const request of requests)assert.deepEqual(request,['p1','revision','/dashboard/tracker'])
Renderer.act(() => versions[1].findAllByType('button').find(b=>label(b).includes('latest.xer')).props.onClick({stopPropagation(){}}))
assert.deepEqual(requests.at(-1),['p1','latest','/dashboard/tracker'],'the clicked filename opens its own schedule, regardless of the selected row')
assert.ok(tree.root.findAllByType('a').some(a => a.props.href === '/dashboard/upload?mode=existing&project=p1'))
Renderer.act(() => tree.root.findAllByType('input').find(i => i.props.placeholder === 'Search…').props.onChange({ target: { value: 'older.xer' } }))
versions = tree.root.findAllByType('tr').filter(r => r.props.tabIndex === 0)
assert.equal(versions.length, 1)
assert.equal(button('Open Version').props.disabled, true, 'hidden selection cannot be opened')
Renderer.act(() => button('Columns').props.onClick())
const uploaded = tree.root.findAllByType('label').find(l => label(l) === 'Uploaded')
Renderer.act(() => uploaded.findByType('input').props.onChange())
assert.ok(storage.get('cpmreview:project-columns:test@example.invalid').includes('Uploaded'))
permissions.can.uploadSchedule = false
Renderer.act(() => tree.update(React.createElement(Browser, { projects })))
assert.ok(!tree.root.findAllByType('a').some(a => a.props.href.includes('mode=existing')))
Renderer.act(() => tree.unmount())
console.log('PASS: expand, select without switching, explicit open, same-date versions, hidden deleted versions, upload target, search, column persistence, viewer upload visibility')
;(async()=>{
  permissions.can.deleteVersion=true
  permissions.can.archiveProject=true
  permissions.can.softDeleteProject=true
  permissions.can.restoreProject=true
  await Renderer.act(async()=>{tree=Renderer.create(React.createElement(Browser,{projects}))})
  Renderer.act(()=>button('P1').props.onClick())
  const row=()=>tree.root.findAllByType('tr').find(r=>r.props.tabIndex===0)
  const rowButton=text=>row().findAllByType('button').find(b=>label(b)===text)
  Renderer.act(()=>rowButton('Delete').props.onClick())
  assert.equal(mutations.length,0,'opening confirmation cannot write')
  rejectMutation=true
  await Renderer.act(async()=>{await button('Confirm').props.onClick()})
  assert.ok(tree.root.findAllByProps({role:'alert'}).some(n=>label(n).includes('Cloud denied save')))
  assert.equal(mutations.length,0)
  rejectMutation=false
  await Renderer.act(async()=>{await button('Confirm').props.onClick()})
  assert.equal(mutations[0][1],'delete')
  assert.ok(mutations[0][2],'version ID required')
  Renderer.act(()=>button('Deleted items').props.onClick())
  assert.ok(JSON.stringify(tree.toJSON()).includes('deleted.xer'))
  assert.ok(tree.root.findAllByType('button').some(b=>label(b)==='Restore'))
  assert.ok(tree.root.findAllByType('a').some(a=>label(a).includes('All projects')&&a.props.href==='/dashboard/projects'))
  Renderer.act(()=>tree.unmount())
  console.log('PASS: confirmation, cloud-error display, retry, deleted tab, restore and return-to-projects link')
})().catch(e=>{console.error(e);process.exitCode=1})
