const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const source = (file) => fs.readFileSync(path.join(__dirname, '../src/lib', file), 'utf8')
const js = ts.transpileModule(source('filterDimensions.ts'), {
  fileName: 'filterDimensions.ts',
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
})
const out = {}
Function('exports', js.outputText)(out)
const { dimensions } = out
const labels = (d, id) => (d.paths.get(id) || []).map((b) => b.label)
async function run() {
  const { filtersData } = await import(
    'data:text/javascript;base64,' + Buffer.from(source('filtersData.js')).toString('base64')
  )
  const get = (p) => dimensions(p, filtersData(p))
  const base = {
    analysis: {
      traceTasks: [
        { task_id: 10, task_code: 'E', proj_id: 42, wbs_id: 3 },
        { task_id: 11, task_code: 'E', proj_id: 42, wbs_id: 4 },
        { task_id: 12, proj_id: 42, wbs_id: 5 },
      ],
      tables: {
        PROJWBS: [
          { wbs_id: 1, wbs_name: 'Root', proj_id: 42 },
          { wbs_id: 2, wbs_name: 'Phase A', parent_wbs_id: 1, seq_num: '2' },
          { wbs_id: 3, wbs_name: 'Floor', parent_wbs_id: 2 },
          { wbs_id: 4, wbs_name: 'Floor', parent_wbs_id: 2 },
          { wbs_id: 5, wbs_name: 'Phase B', parent_wbs_id: 1, seq_num: '0' },
        ],
        ACTVTYPE: [
          { actv_code_type_id: 1, actv_code_type: 'Trade', seq_num: 1 },
          { actv_code_type_id: 2, actv_code_type: 'Area', seq_num: 2 },
        ],
        ACTVCODE: [
          { actv_code_id: 4, actv_code_type_id: 1, actv_code_name: 'Utilities' },
          {
            actv_code_id: 5,
            parent_actv_code_id: 4,
            actv_code_type_id: 1,
            actv_code_name: 'Power / cabling',
            seq_num: 3,
          },
          { actv_code_id: 6, actv_code_type_id: 2, short_name: 'East' },
          { actv_code_id: 7, actv_code_type_id: 2, short_name: 'West' },
        ],
        TASKACTV: [
          { task_id: 10, actv_code_id: 5, actv_code_type_id: 1, proj_id: 42 },
          { task_id: 10, actv_code_id: 5, actv_code_type_id: 1, proj_id: 42 },
          { task_id: 11, actv_code_id: 6, proj_id: 42 },
          { task_id: 12, actv_code_id: 7, proj_id: 95 },
          { task_id: 21, actv_code_id: 7, proj_id: 42 },
        ],
      },
    },
  }
  const before = JSON.stringify(base)
  const { wbs, codes, warnings } = get(base)
  assert.equal(before, JSON.stringify(base))
  assert.deepEqual(warnings, [])
  assert.equal(wbs.key, 'wbs')
  assert.equal(wbs.levels, 3)
  assert.deepEqual(labels(wbs, '10'), ['Root', 'Phase A', 'Floor'])
  assert.equal(wbs.paths.get('10')[1].order, 2)
  assert.equal(wbs.paths.get('12')[1].order, 0)
  assert.notEqual(wbs.paths.get('10')[2].id, wbs.paths.get('11')[2].id)
  assert.deepEqual(
    codes.map((c) => c.key),
    ['code:trade', 'code:area'],
  )
  assert.deepEqual(labels(codes[0], '10'), ['Utilities', 'Power / cabling'])
  assert.equal(codes[0].levels, 2)
  assert.equal(codes[0].paths.get('10')[1].order, 3)
  assert.deepEqual(labels(codes[1], '11'), ['East'])
  assert.equal(codes[1].paths.size, 1)
  assert.equal(codes[0].paths.size, 1)
  const both = {
    ...base,
    tracker: {
      rows: [
        { t: { task_id: '10' }, wbs: 'Folder', activityCodes: { Trade: 'Power / cabling' } },
        { t: { task_id: '11' }, wbs: 'Floor' },
      ],
    },
  }
  const full = get(both)
  assert.deepEqual(labels(full.wbs, '10'), ['Root', 'Phase A', 'Floor'])
  assert.deepEqual(labels(full.codes[0], '10'), ['Utilities', 'Power / cabling'])
  const nested = get({
    tracker: {
      rows: [
        { t: { task_id: 1, wbsId: 's' }, activityCodes: new Map([['Region', 'South']]) },
        { t: { task_id: 2, wbsId: 'm' }, activityCodes: [{ typeName: 'Region', value: 'North' }] },
        { t: { task_id: 3 }, wbs: 'Phase 1 / M/E / Site' },
        {
          t: { task_id: 4 },
          wbsPath: [
            { id: 1, name: 'Land' },
            { id: 2, name: 'Floor / garage' },
          ],
        },
        { t: { task_id: 5 }, wbs: 'A / B / C / D / E / F / G / H' },
      ],
      wbsTree: [
        {
          id: 'root',
          name: 'Root',
          children: [
            { id: 's', name: 'Ground' },
            { id: 'm', name: 'Mezzanine' },
          ],
        },
      ],
    },
    analysis: { activityCodes: new Map([['2', { Discipline: 'Concrete' }]]) },
  })
  assert.deepEqual(labels(nested.wbs, '1'), ['Root', 'Ground'])
  assert.deepEqual(labels(nested.wbs, '2'), ['Root', 'Mezzanine'])
  assert.equal(nested.wbs.levels, 8)
  assert.deepEqual(labels(nested.wbs, '3'), ['Phase 1', 'M/E', 'Site'])
  assert.deepEqual(labels(nested.wbs, '4'), ['Land', 'Floor / garage'])
  const region = nested.codes.find((x) => x.key === 'code:region')
  assert.deepEqual(labels(region, '1'), ['South'])
  assert.deepEqual(labels(region, '2'), ['North'])
  assert.deepEqual(
    labels(
      nested.codes.find((x) => x.key === 'code:discipline'),
      '2',
    ),
    ['Concrete'],
  )
  const ambiguity = structuredClone(base)
  ambiguity.analysis.tables.TASKACTV.push({ task_id: 11, actv_code_id: 7, proj_id: 42 })
  ambiguity.analysis.tables.ACTVTYPE.push({ actv_code_type_id: 3, actv_code_type: 'Trade' })
  ambiguity.analysis.tables.ACTVCODE.push({ actv_code_id: 8, actv_code_type_id: 3, short_name: 'Work' })
  ambiguity.analysis.tables.TASKACTV.push({ task_id: 12, actv_code_id: 8 })
  const mixed = get(ambiguity)
  assert.equal(mixed.codes.length, 2)
  assert.equal(new Set(mixed.codes.map((d) => d.key)).size, 2)
  assert.equal(new Set(mixed.codes.map((d) => d.label)).size, 2)
  assert(mixed.warnings.some((w) => w.includes('Conflicting')))
  const cyclic = structuredClone(base)
  cyclic.analysis.tables.PROJWBS[0].parent_wbs_id = 2
  cyclic.analysis.tables.ACTVCODE[0].parent_actv_code_id = 5
  cyclic.analysis.tables.TASKACTV[2].actv_code_id = 99
  const invalid = get(cyclic)
  assert.equal(invalid.wbs.paths.size, 0)
  assert.equal(invalid.codes.length, 0)
  assert.match(invalid.warnings.join(' '), /circular/)
  const duplicateIds = structuredClone(base)
  duplicateIds.analysis.traceTasks.push({ task_id: '10', task_code: 'ZZ' })
  const dup = get(duplicateIds)
  assert.equal(dup.codes.length, 1)
  assert.deepEqual(
    dup.codes.map((d) => d.label),
    ['Area'],
  )
  const noCode = get({ tracker: { rows: [{ t: { task_id: '1' }, wbs: 'Trade/Workshop' }, { t: { task_id: '2' } }] } })
  assert.equal(noCode.codes.length, 0)
  assert.deepEqual(labels(noCode.wbs, '1'), ['Trade/Workshop'])
  assert.equal(noCode.wbs.paths.has('2'), false)
  const unclear = get({
    analysis: {
      traceTasks: [{ task_id: 2, wbs_name: 'Road / utility' }],
      TASKACTV: [
        { task_id: 2, proj_id: 8, type: 'Area', value: 'East' },
        { task_id: 2, proj_id: 4, type: 'Crew', value: 'B' },
      ],
    },
  })
  assert.equal(unclear.codes.length, 0)
  assert.match(unclear.warnings.join(' '), /single project/)
  assert.deepEqual(labels(unclear.wbs, '2'), ['Road / utility'])
  const rootWithEps = get({
    analysis: {
      traceTasks: [{ task_id: 2, wbs_id: 1 }],
      PROJWBS: [{ wbs_id: 1, proj_node_flag: 'Y', wbs_name: 'Site', parent_wbs_id: 19 }],
    },
  })
  assert.deepEqual(labels(rootWithEps.wbs, '2'), ['Site'])
  const noDims = get({})
  assert.equal(noDims.wbs.paths.size, 0)
  assert.equal(noDims.codes.length, 0)
  const deep = get({
    analysis: {
      PROJWBS: Array.from({ length: 1050 }, (_, i) => ({
        wbs_id: i + 1,
        parent_wbs_id: i,
        wbs_name: 'Level ' + (i + 1),
      })),
      traceTasks: [{ task_id: 1, wbs_id: 1050 }],
    },
  })
  assert.equal(deep.wbs.levels, 1050)
  const many = get({
    analysis: {
      traceTasks: Array.from({ length: 12000 }, (_, i) => ({ task_id: i, wbs_id: 1 })),
      PROJWBS: [{ wbs_id: 1, wbs_name: 'A' }],
    },
  })
  assert.equal(many.wbs.paths.size, 12000)
  console.log(
    'PASS project-scoped WBS trees, prepared and XER code assignments, ordering, duplicate names, incomplete links, cycles and 12,000 tasks',
  )
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
