// No project, provider, database, TypeScript compiler or file upload required.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const row = (id, overrides = {}) => ({
  id,
  code: 'ID-' + id,
  name: 'Activity ' + id,
  group: 'Stage',
  wbs: 'Work',
  status: 'Not started',
  start: '2026-02-01',
  finish: '2026-02-10',
  tf: null,
  ...overrides,
})
const edge = (from, to, driving = null, type = 'FS') => ({ from, to, type, lag: 0, driving })
const whole = { scope: 'Entire project', mode: 2, dir: 'Backward', cap: 5 }
const at = (target, dir = 'Backward', mode = 2) => ({ scope: 'Activity or milestone', mode, target, dir, cap: 5 })
function validate(data, result) {
  const links = new Map()
  for (const e of data.edges) {
    if (!links.has(e.from)) links.set(e.from, new Set())
    links.get(e.from).add(e.to)
  }
  for (const p of result.paths) {
    assert.equal(p.ids.length, new Set(p.ids).size)
    assert(p.tf === null || Number.isFinite(p.tf))
    for (let i = 1; i < p.ids.length; i++) assert(links.get(p.ids[i - 1])?.has(p.ids[i]), 'Invented relationship')
  }
}
async function run() {
  const source = fs.readFileSync(path.join(__dirname, '../src/lib/filterPaths.js'))
  const { tracePaths: trace } = await import('data:text/javascript;base64,' + source.toString('base64'))
  const data = {
    rows: [
      row('a', { tf: -6, code: 'REPEAT', start: '2026-01-01', longest: true }),
      row('b', { tf: -18, code: 'REPEAT', name: 'Select me', start: '2025-12-01' }),
      row('c', { tf: -80, longest: true }),
      row('d', { tf: -80, milestone: true, start: '', finish: '2026-03-18', longest: true }),
      row('e', { finish: '2026-03-15' }),
      row('island', { finish: '2028-01-15' }),
    ],
    edges: [
      edge('a', 'c', null, 'SS'),
      edge('a', 'c', true),
      edge('b', 'c', false),
      edge('c', 'd', true, 'FF'),
      edge('c', 'e', null, 'SF'),
    ],
  }
  const original = JSON.stringify(data)
  let r = trace(data, at('d'))
  validate(data, r)
  assert.deepEqual(
    r.paths.map((x) => x.ids),
    [
      ['a', 'c', 'd'],
      ['b', 'c', 'd'],
    ],
  )
  assert.deepEqual(
    r.paths.map((x) => x.tf),
    [-6, -18],
  )
  assert.deepEqual(
    r.paths.map((x) => x.driving),
    [true, false],
  )
  assert.match(r.notice, /non-driving/i)
  assert.equal(trace(data, at('d', 'Backward', 0)).paths[0].driving, true)
  r = trace(data, at('c', 'Both'))
  assert.deepEqual(
    r.paths.map((x) => x.direction),
    ['Backward', 'Forward', 'Backward', 'Forward'],
  )
  assert.equal(r.paths[3].driving, null)
  assert.deepEqual(r.paths[1].ids, ['c', 'd'])
  assert.match(r.notice, /unconfirmed/i)
  assert.equal(trace(data, at('c', 'Both', 1)).paths.length, 2)
  assert.equal(trace(data, at('c', 'Both', 0)).paths.length, 2)
  r = trace(data, { ...whole, mode: 1 })
  assert.match(r.method, /P6 longest/)
  assert.deepEqual(r.paths[0].ids, ['a', 'c', 'd'])
  assert.equal(r.paths[0].reported, 'longest')
  r = trace(data, { ...whole, cap: 1, query: 'SElect Me' })
  assert.deepEqual(r.paths[0].ids, ['b', 'c', 'd'])
  assert.equal(r.limited, true)
  assert.equal(trace(data, { ...whole, query: 'not present' }).paths.length, 0)
  assert.equal(JSON.stringify(data), original)
  r = trace({ rows: data.rows.map((x) => ({ ...x, longest: null })), edges: data.edges }, { ...whole, mode: 1 })
  assert.match(r.method, /candidate/i)
  assert.equal(r.paths[0].reported, null)
  r = trace(data, at('island', 'Both'))
  assert.deepEqual(r.paths[0].ids, ['island'])
  assert.match(r.notice, /no eligible/i)
  assert.equal(trace(data, at('missing')).paths.length, 0)
  assert.equal(trace({ rows: [], edges: [] }, whole).paths.length, 0)
  // A non-driving alternative hidden upstream in the first branch must
  // never outrank a wholly driving route through the next branch.
  const alternatives = {
    rows: ['first', 'next', 'merge', 'side', 'finish'].map((id) => row(id)),
    edges: [
      edge('first', 'merge', true),
      edge('next', 'merge', false),
      edge('merge', 'finish', true),
      edge('side', 'finish', true),
    ],
  }
  r = trace(alternatives, at('finish'))
  assert.deepEqual(
    r.paths.map((p) => p.driving),
    [true, true, false],
  )
  assert.deepEqual(
    trace(alternatives, { ...at('finish'), cap: 2 }).paths.map((p) => p.driving),
    [true, true],
  )
  validate(alternatives, r)
  // Preserve imported rank even when TF, title order or the file order differ.
  const ranked = {
    rows: [
      row('z', { floatPath: 1, floatOrder: 2, tf: 5 }),
      row('r', { floatPath: 5, floatOrder: 1, tf: -2 }),
      row('q', { floatPath: 1, floatOrder: 1, tf: 5 }),
      row('s', { floatPath: 5, floatOrder: 2, tf: 12 }),
      row('no-rank'),
    ],
    edges: [edge('q', 'z'), edge('r', 'z'), edge('s', 'z')],
  }
  r = trace(ranked, { ...whole, mode: 3 })
  assert.deepEqual(
    r.paths.map((x) => x.n),
    [1, 5, 5],
  )
  assert.deepEqual(
    r.paths.map((x) => x.ids),
    [['q', 'z'], ['r'], ['s']],
  )
  assert.match(r.notice, /disconnect/i)
  validate(ranked, r)
  r = trace(ranked, { ...at('z', 'Backward', 3) })
  assert.equal(r.paths[0].n, 1)
  assert.equal(r.paths.length, 3)
  validate(ranked, r)
  r = trace(data, at('d', 'Backward', 3))
  assert.match(r.method, /candidate/i)
  assert.equal(r.paths[0].tf, -18)
  assert.equal(r.paths[0].n, undefined)
  // Internal ID collisions and cycles must not introduce a sequence.
  const broken = {
    rows: [row('a'), row('a'), row('b'), row('c'), row('d'), row('e')],
    edges: [edge('a', 'b'), edge('b', 'c'), edge('c', 'b'), edge('d', 'd'), edge('d', 'e'), edge('missing', 'd')],
  }
  r = trace(broken, whole)
  assert.match(r.notice, /duplicate/i)
  assert.match(r.notice, /cycle/i)
  assert.match(r.notice, /self-link/i)
  assert.match(r.notice, /external/i)
  assert.deepEqual(
    r.paths.map((x) => x.ids),
    [['d', 'e']],
  )
  assert.equal(trace(broken, at('a')).paths.length, 0)
  // Long linear chains must not use the JS call stack. Numeric ID zero is valid.
  const linear = {
    rows: Array.from({ length: 12500 }, (_, i) => row(i)),
    edges: Array.from({ length: 12499 }, (_, i) => edge(i, i + 1, true)),
  }
  r = trace(linear, at(0, 'Forward'))
  assert.equal(r.paths[0].ids.length, 12500)
  validate(linear, r)
  // 2^75 distinct traces. The cap is applied while walking, never afterwards.
  const diamonds = { rows: [row(0)], edges: [] }
  for (let j = 0; j < 75; j++) {
    const a = j * 3
    diamonds.rows.push(row(a + 1), row(a + 2), row(a + 3))
    diamonds.edges.push(edge(a, a + 1), edge(a, a + 2), edge(a + 1, a + 3), edge(a + 2, a + 3))
  }
  r = trace(diamonds, { scope: 'Entire project', mode: 2 })
  assert.equal(r.paths.length, 5)
  assert(r.limited)
  r = trace(diamonds, { ...whole, cap: 500 })
  assert.equal(r.paths.length, 100)
  assert(r.limited)
  assert.equal(new Set(r.paths.map((p) => JSON.stringify(p.ids))).size, 100)
  validate(diamonds, r)
  assert.equal(trace(diamonds, { ...whole, query: 'absent term' }).paths.length, 0)
  console.log(
    'PASS project-wide and scoped traces, flagged longest path, rank/order, branch float, evidence, ambiguous IDs, cycles, 12,500 tasks, bounded 100-path search',
  )
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
