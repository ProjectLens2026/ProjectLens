// Run with node tests/filter-columns.cjs. This suite loads only the pure
// column model, without a browser or an uploaded project.
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const ts = require('typescript')

const code = fs.readFileSync(path.join(__dirname, '../src/lib/filterColumns.ts'), 'utf8')
const { outputText, diagnostics } = ts.transpileModule(code, {
  fileName: 'filterColumns.ts',
  reportDiagnostics: true,
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
})
assert.deepEqual(diagnostics?.map((d) => d.messageText) || [], [])
const m = {}
Function('exports', outputText)(m)

const expected = [
  'code name status wbs group calendar',
  'original remaining actual atCompletion start finish earlyStart earlyFinish lateStart lateFinish actualStart actualFinish tf freeFloat',
  'blStart blFinish blDuration blFloat prevStart prevFinish prevDuration prevFloat',
  'blStartVar blFinishVar blDurationVar blFloatVar prevStartVar prevFinishVar prevDurationVar prevFloatVar',
  'activityPct physicalPct preds succs constraints floatPath floatOrder startOutcome finishOutcome',
]
  .join(' ')
  .split(' ')
assert.equal(m.catalog.length, 45)
assert.equal(m.byKey.size, 45)
assert.deepEqual(Array.from(m.byKey.keys()).sort(), expected.slice().sort())
for (const c of m.catalog) {
  assert(c.label && c.short && c.group)
  assert.equal(c.width, m.colWidth(c.key, c.width))
  assert.equal(c.variance, c.key.endsWith('Var'))
  assert.equal(m.byKey.get(c.key), c)
  assert.equal(m.showValue(null, c), '—')
  assert.equal(m.showValue(undefined, c), '—')
  assert.equal(m.showValue('', c), '—')
}
assert.deepEqual(
  m.layouts.map((v) => v.name),
  [
    'All Activities',
    'Standard',
    'Critical Path Review',
    'Forensic Analysis',
    'Progress Review',
    'Baseline vs. Update',
    'Planned vs. Achieved',
    'Variance',
  ],
)
for (const { layout } of m.layouts) {
  assert.deepEqual(m.cleanLayout(layout), layout)
  assert.equal(m.frozenCount(layout), 2)
  assert.deepEqual(layout.keys.slice(0, 2), ['code', 'name'])
  assert.deepEqual(
    m.layoutColumns(layout).map((c) => c.key),
    layout.keys,
  )
}
assert.deepEqual(m.layouts[0].layout.keys, 'code name start finish original remaining tf'.split(' '))
assert.equal(m.layouts[0].layout.allActivities, true)
assert.equal(m.layouts[m.standardIndex].name, 'Standard')
assert.equal(m.standard().allActivities, undefined)
for (const key of ['earlyStart', 'earlyFinish', 'lateStart', 'lateFinish']) {
  const col = m.byKey.get(key)
  assert.equal(col.kind, 'date')
  assert.equal(col.group, 'Dates')
  assert(m.layouts.every((l) => !l.layout.keys.includes(key)))
  assert.equal(m.showValue('2028-02-29', col), '29 Feb 28')
  assert(m.validRule({ key, op: 'On or before', value: '2028-02-29', end: '' }))
  assert(!m.validRule({ key, op: 'On or before', value: '2027-02-29', end: '' }))
}
assert.deepEqual(m.standard().keys, ['code', 'name', 'start', 'finish', 'tf'])
assert(m.standard(true).keys.includes('wbs'))
assert.deepEqual(
  m.layouts[7].layout.keys.slice(2),
  m.catalog.filter((c) => c.variance).map((c) => c.key),
)
assert(m.layouts[2].layout.keys.includes('floatPath'))
assert(m.layouts[3].layout.keys.includes('prevFloatVar'))
assert(m.layouts[4].layout.keys.includes('atCompletion'))
assert(m.layouts[5].layout.keys.includes('blFinishVar'))
for (const key of 'code name blStart actualStart startOutcome blFinish actualFinish finishOutcome status'.split(' ')) {
  assert(m.layouts[6].layout.keys.includes(key), 'Planned vs. Achieved missing ' + key)
}

// Restoration from browser storage should accept only catalog keys,
// clamp widths and keep frozen identifiers in front of scrollable columns.
for (const malformed of [null, {}, [], { keys: 'name' }, { keys: [] }, { keys: [0, 'unknown', '__proto__'] }])
  assert.equal(m.cleanLayout(malformed), null)
const inputLayout = {
  keys: ['start', 'name', 'name', '__proto__', 'tf', 'code', 'unknown', 'status'],
  widths: { name: 900, code: -2, start: 25, tf: 93.6, status: Infinity, unknown: 250 },
  freeze: true,
}
const pinned = m.cleanLayout(inputLayout)
assert.deepEqual(pinned, {
  keys: ['name', 'code', 'start', 'tf', 'status'],
  widths: { name: 580, code: 76, start: 89, tf: 94 },
  freeze: true,
})
assert.deepEqual(
  m.layoutColumns(pinned).map((c) => c.width),
  [580, 76, 89, 94, m.byKey.get('status').width],
)
assert.equal(m.colWidth('start', NaN), m.byKey.get('start').width)
assert.equal(m.frozenCount(m.cleanLayout({ keys: ['tf', 'name'], freeze: true })), 1)
assert.equal(m.frozenCount(m.cleanLayout({ keys: ['tf'], freeze: true })), 0)
assert.equal(m.frozenCount({ ...pinned, freeze: false }), 0)
const prior = JSON.stringify(pinned)
assert.equal(m.reposition(pinned, 'tf', 'code'), pinned)
assert.equal(m.reposition(pinned, 'name', 'tf'), pinned)
assert.equal(m.reposition(pinned, 'tf', 'missing'), pinned)
assert.equal(m.reposition(pinned, 'start', 'start'), pinned)
assert.deepEqual(m.reposition(pinned, 'code', 'name').keys, ['code', 'name', 'start', 'tf', 'status'])
assert.deepEqual(m.reposition(pinned, 'start', 'status').keys, ['name', 'code', 'tf', 'status', 'start'])
assert.deepEqual(m.reposition({ ...pinned, freeze: false }, 'tf', 'name').keys, [
  'tf',
  'name',
  'code',
  'start',
  'status',
])
assert.equal(JSON.stringify(pinned), prior)
assert.equal(inputLayout.keys[0], 'start')

// Text, dates, integers, percentages and float all have distinct semantics.
// Missing float and missing reference dates must never appear as zero.
const rule = (key, op, value = '', end = '') => ({ key, op, value, end })
const cases = [
  ['name', 'Contains', 'STEEL', '', 'Set steel frame', 'Frame'],
  ['name', 'Does not contain', 'steel', '', 'Frame', 'Set Steel'],
  ['name', 'Equals', ' step 1 ', '', 'Step 1', 'Step 10'],
  ['name', 'Does not equal', 'STEP 1', '', 'Step 2', 'Step 1'],
  ['name', 'Starts with', 'set', '', 'Set pump', 'Pump set'],
  ['code', 'Ends with', '-a', '', 'ID-A', 'ID-B'],
  ['start', 'On or after', '2024-02-29', '', '2024-02-29', '2024-02-28'],
  ['blFinish', 'On or before', '2027-01-31', '', '2027-01-31', '2027-02-01'],
  ['prevStart', 'Between', '2026-12-31', '2027-01-01', '2027-01-01', '2027-01-02'],
  ['tf', 'Between', '-10.5', '-2', -10.5, -1],
  ['blDurationVar', '≤', '-1.5', '', -1.5, 0],
  ['prevFloatVar', '≥', '-5', '', 0, -6],
  ['remaining', '>', '2', '', 10, 2],
  ['floatPath', '<', '10', '', 2, 10],
  ['activityPct', 'Between', '20', '80', 80, 81],
  ['physicalPct', 'Equals', '0', '', 0, 1],
  ['original', 'Does not equal', '1', '', 2, 1],
]
for (const [key, op, value, end, hit, miss] of cases) {
  const r = rule(key, op, value, end)
  assert(m.validRule(r), JSON.stringify(r))
  assert(m.matches(hit, r))
  assert(!m.matches(miss, r))
  for (const b of ['', null, undefined]) assert(!m.matches(b, r))
}
for (const c of m.catalog) {
  const yes = rule(c.key, 'Is blank'),
    no = rule(c.key, 'Is not blank')
  assert(m.validRule(yes) && m.validRule(no))
  assert(m.noValue(yes.op) && m.noValue(no.op))
  for (const b of ['', null, undefined]) assert(m.matches(b, yes) && !m.matches(b, no))
  assert(!m.matches(0, yes) && m.matches(0, no))
}
for (const bad of [
  null,
  {},
  rule('unknown', 'Equals', '1'),
  rule('code', 'Before', '1'),
  rule('tf', 'Contains', '5'),
  rule('name', 'Contains', ' '),
  rule('tf', 'Equals', 'Infinity'),
  rule('tf', 'Equals', 'abc'),
  rule('tf', 'Between', '10', '2'),
  rule('original', 'Between', '2'),
  rule('finish', 'Equals', 'not a date'),
  rule('finish', 'Equals', '2027-02-29'),
  rule('prevFinish', 'Between', '2027-02-01', '2027-02-30'),
  rule('blStart', 'On or before', '2027-04-31'),
  rule('finish', 'Between', '2027-02-01', '2027-01-31'),
])
  assert.equal(m.validRule(bad), false)
const positive = rule('tf', '>', '0')
assert.deepEqual(
  m.cleanQuery(
    {
      rules: [positive, rule('wbs', 'Contains', 'abc'), rule('tf', 'Contains', '1'), null],
      sort: { key: 'name', desc: 'false' },
    },
    m.standard(),
  ),
  { rules: [positive], sort: { key: 'name', desc: false } },
)
assert.equal(m.cleanQuery({ rules: [], sort: { key: 'wbs', desc: true } }, m.standard()).sort, undefined)

const show = (k, x) => m.showValue(x, m.byKey.get(k))
assert.equal(show('blFinish', '2027-03-01'), '01 Mar 27')
assert.equal(show('activityPct', 35.5), '35.5%')
assert.equal(show('tf', 0), '0')
assert.equal(show('prevFloat', 2), '+2')
assert.equal(show('blDurationVar', -1.25), '−1.25')
assert.equal(show('code', '001'), '001')

// A task may occur on multiple paths. Keep path order and occurrences in
// export, count unique tasks and suppress connectors for gaps and reordering.
const values = new Map([
  ['a', { code: 'ID-10', tf: 1, status: 'Open' }],
  ['b', { code: 'ID-2', tf: null, status: 'Open' }],
  ['c', { code: 'ID-1', tf: -10, status: 'Open' }],
  ['d', { code: 'ID-3', tf: 2, status: 'Complete' }],
  ['e', { code: 'ID-12', tf: 2, status: 'Open' }],
])
const group = (key, ids) => ({
  key,
  label: key,
  name: key,
  linked: true,
  tf: -10,
  rows: Array.from(ids, (id) => ({ id })),
})
const input = {
  groups: [group('p1', 'abc'), group('p2', 'dec')],
  count: 5,
  trace: true,
  desc: 'Candidate logic traces · 2 paths',
}
const original = JSON.stringify([input, Array.from(values)])
const ids = (o) => o.groups.map((g) => g.rows.map((r) => r.id).join(''))
const view = (rules = [], sort) => m.visibleOutput(input, values, { rules, sort })
assert.equal(m.visibleOutput(input, values, m.clearColumns()), input)
const asc = view([], { key: 'tf', desc: false }),
  desc = view([], { key: 'tf', desc: true })
assert.deepEqual(ids(asc), ['cab', 'cde'])
assert.deepEqual(ids(desc), ['acb', 'dec'])
assert.deepEqual(ids(view([], { key: 'code', desc: false })), ['cba', 'cde'])
assert(asc.groups.every((g) => !g.linked))
assert.equal(asc.count, 5)
const filtered = view([rule('tf', 'Is not blank')])
assert.deepEqual(ids(filtered), ['ac', 'dec'])
assert.equal(filtered.count, 4)
assert(!filtered.groups[0].linked)
assert.equal(filtered.groups[0].tf, undefined)
assert(filtered.groups[1].linked)
assert.equal(filtered.groups[1].tf, -10)
assert.deepEqual(
  m.exportRows(filtered, values).map((v) => v.code),
  ['ID-10', 'ID-1', 'ID-3', 'ID-12', 'ID-1'],
)
const one = view([positive, rule('status', 'Equals', 'Complete')])
assert.equal(one.count, 1)
assert.deepEqual(ids(one), ['d'])
assert(one.desc.endsWith('1 path'))
const none = view([rule('code', 'Contains', 'absent')])
assert.equal(none.count, 0)
assert.deepEqual(none.groups, [])
assert.deepEqual(m.exportRows(none, values), [])
assert.equal(JSON.stringify([input, Array.from(values)]), original)
console.log(
  'PASS 45 columns, 8 presets, safe layout restore, frozen reordering, typed rules, grouped sorting, path gaps and ordered export',
)
