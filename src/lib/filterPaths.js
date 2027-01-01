// Version-local P6 logic. Only imported flags can verify a driving link.
// The fallback orders *recorded* chains for review; it never recalculates CPM,
// assumes a calendar, or invents links based on dates, float, codes or WBS.
const rank = (v) => (Number.isInteger(v) && v > 0 ? v : Infinity)
const float = (n) => (Number.isFinite(n?.row.tf) ? n.row.tf : Infinity)
const code = (n) => String(n.row.code || n.row.id)
const label = (n) => n.row.name || code(n)
const day = (d) => (typeof d === 'string' && /^\d{4}-\d\d-\d\d/.test(d) ? d.slice(0, 10) : '')
const finish = (n) => day(n.row.finish) || day(n.row.start)
const start = (n) => day(n.row.start) || day(n.row.finish)
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const tie = (a, b) => compare(code(a), code(b)) || compare(a.key, b.key)
const validId = (v) => v != null && String(v).trim() !== ''
const flagged = (n) => n.row.longest === true
const contains = (n, q) => !q || [code(n), n.row.name, n.row.group, n.row.wbs].join(' ').toLowerCase().includes(q)
const completed = (n) => n.row.status === 'Completed'
const evidence = (v) => (v === true ? 0 : v === false ? 2 : 1)
const ascending = (a, b) => a - b || 0 // Also handles the Infinity / Infinity tie.
const suffix = (direction, both) => (both ? direction + ' · ' : '')

// Iterative Kosaraju. Omit all intra-cycle links, rather than silently picking
// a break that could present a circular route as a controlling sequence.
function orderNodes(nodes, issues) {
  const seen = new Set(),
    order = []
  for (const a of nodes) {
    if (seen.has(a)) continue
    const stack = [{ n: a, i: 0 }]
    seen.add(a)
    while (stack.length) {
      const f = stack[stack.length - 1]
      if (f.i < f.n.out.length) {
        const child = f.n.out[f.i++].to
        if (!seen.has(child)) {
          seen.add(child)
          stack.push({ n: child, i: 0 })
        }
      } else {
        order.push(f.n)
        stack.pop()
      }
    }
  }
  order.reverse()
  let cyclic = 0
  for (const n of order) {
    if (n.component) continue
    const stack = [n],
      component = []
    n.component = component
    while (stack.length) {
      const here = stack.pop()
      component.push(here)
      for (const { from } of here.in) {
        if (!from.component) {
          from.component = component
          stack.push(from)
        }
      }
    }
    if (component.length > 1) {
      cyclic += component.length
      for (const x of component) {
        x.in = x.in.filter((e) => e.from.component !== component)
        x.out = x.out.filter((e) => e.to.component !== component)
      }
    }
  }
  if (cyclic) issues.add('Cycle links within ' + cyclic + ' activities were excluded.')
  return order
}

function network(data, issues) {
  const map = new Map(),
    ambiguous = new Set()
  for (const row of data.rows || []) {
    if (!validId(row?.id)) {
      issues.add('Activities without an internal ID were excluded.')
      continue
    }
    const key = String(row.id)
    if (ambiguous.has(key)) continue
    if (map.has(key)) {
      map.delete(key)
      ambiguous.add(key)
      issues.add('Duplicate internal IDs were excluded.')
    } else map.set(key, { key, row, in: [], out: [], pairs: new Map() })
  }
  for (const e of data.edges || []) {
    const from = validId(e?.from) && map.get(String(e.from))
    const to = validId(e?.to) && map.get(String(e.to))
    if (!from || !to) {
      issues.add('Missing or external links were skipped.')
      continue
    }
    if (from === to) {
      issues.add('Self-links were excluded.')
      continue
    }
    const best = evidence(e.driving)
    // Two relationship types may connect the same pair. Display one activity
    // sequence. A single confirmed driving link suffices for that pair.
    const pair = from.pairs.get(to)
    if (pair) {
      pair.level = Math.min(best, pair.level)
      pair.distance = null
      continue
    }
    const edge = { from, to, level: best, distance: null }
    if (best === 1 && e.lag === 0 && ['FS', 'SS', 'SF', 'FF'].includes(e.type)) {
      const p = e.type[0] === 'S' ? day(from.row.start) : day(from.row.finish)
      const s = e.type[1] === 'S' ? day(to.row.start) : day(to.row.finish)
      if (p && s) edge.distance = Math.abs(Date.parse(s) - Date.parse(p))
    }
    from.pairs.set(to, edge)
    from.out.push(edge)
    to.in.push(edge)
  }
  const order = orderNodes(map.values(), issues)
  return { map, order }
}

function describe(nodes, direction, both, reported, n) {
  const first = nodes[0],
    last = nodes[nodes.length - 1]
  // Show branch float immediately before a merge or after a split. For a
  // simple chain, show the smallest known activity float. Never sum float.
  let level = 0,
    min = Infinity,
    branch
  for (let j = 0; j < nodes.length; j++) {
    const v = nodes[j]
    min = Math.min(min, float(v))
    if (!j) continue
    const prev = nodes[j - 1]
    level = Math.max(level, prev.pairs.get(v)?.level ?? 1)
    if (direction === 'Forward') {
      if (!branch && prev.out.length > 1) branch = v
    } else if (v.in.length > 1) branch = prev
  }
  const tf = branch ? float(branch) : min
  const name =
    direction === 'Forward'
      ? label(last)
      : direction === 'Project' && first !== last
        ? label(first) + ' → ' + label(last)
        : label(first)
  const driving = nodes.length < 2 || level === 1 ? null : level === 0
  return {
    name: suffix(direction, both) + name,
    ids: nodes.map((v) => v.row.id),
    tf: Number.isFinite(tf) ? tf : null,
    ...(Number.isFinite(n) ? { n } : {}),
    direction,
    driving,
    reported,
  }
}

// P6 float path number and order are data, not a total-float calculation.
// A discontinuity splits a reported group into fragments with the SAME rank.
function reportedGroups(order, q, take, issues) {
  const byRank = new Map(),
    pos = new Map()
  for (const node of order) {
    const n = rank(node.row.floatPath)
    if (!Number.isFinite(n)) continue
    if (!byRank.has(n)) byRank.set(n, [])
    byRank.get(n).push(node)
    pos.set(node, pos.size)
  }
  const paths = []
  for (const n of Array.from(byRank.keys()).sort(ascending)) {
    const members = byRank.get(n)
    if (!members.some((v) => contains(v, q))) continue
    const orders = new Set(members.map((v) => v.row.floatOrder))
    if (
      members.length > 1 &&
      (orders.size !== members.length ||
        !members.every((v) => Number.isInteger(v.row.floatOrder) && v.row.floatOrder >= 0))
    ) {
      issues.add('Missing or tied path order was resolved from the network.')
      members.sort((a, b) => pos.get(a) - pos.get(b))
    } else members.sort((a, b) => a.row.floatOrder - b.row.floatOrder)
    let part = []
    for (const node of members) {
      if (part.length && !part[part.length - 1].out.some((e) => e.to === node)) {
        issues.add('Disconnected portions of a rank are shown separately.')
        paths.push(describe(part, 'Project', false, 'float', n))
        if (paths.length >= take) return paths
        part = []
      }
      part.push(node)
    }
    if (part.length) paths.push(describe(part, 'Project', false, 'float', n))
    if (paths.length >= take) break
  }
  return paths
}

// Dynamic programming computes reachability and a preference for every
// branch once. A bounded, iterative walk then materializes at most cap+1
// paths. No all-paths expansion even with long chains of split/rejoin pairs.
function walk(order, seed, direction, mode, q, take, both, onlyLongest, issues, ceiling = 2) {
  const forward = direction === 'Forward'
  const next = (e) => (forward ? e.to : e.from)
  const rootEdge = forward ? 'in' : 'out',
    travel = forward ? 'out' : 'in'
  const firstOnly = mode === 0 || mode === 1
  const eligible = (n) => !onlyLongest || flagged(n)
  const allow = (e) => eligible(e.from) && eligible(e.to) && (!firstOnly || e.level !== 2)
  const meta = new Map()
  const before = (a, b) => (forward ? compare(b, a) : compare(a || '9999-12-31', b || '9999-12-31'))
  const prefer = (a, b) => {
    if (mode === 3) {
      const r = ascending(a.pathRank, b.pathRank)
      if (r) return r
      const f = ascending(float(a.node), float(b.node))
      if (f) return f
    }
    const verified = ascending(a.worst, b.worst) || ascending(a.immediate, b.immediate)
    if (verified) return verified
    if (mode === 1) {
      // A long elapsed span can simply contain a long wait. For two
      // unconfirmed, zero-lag alternatives compare observed event separation
      // before the elapsed-span tie-break. It is not CPM free float.
      if (a.distance !== b.distance) return ascending(a.distance ?? Infinity, b.distance ?? Infinity)
      if (a.worst !== 0 && float(a.node) !== float(b.node)) return ascending(float(a.node), float(b.node))
      const length = before(a.date, b.date)
      if (length) return length
    }
    return (
      ascending(float(a.node), float(b.node)) ||
      ascending(rank(a.node.row.floatPath), rank(b.node.row.floatPath)) ||
      before(a.date, b.date) ||
      tie(a.node, b.node)
    )
  }
  for (let idx = 0; idx < order.length; idx++) {
    const node = order[forward ? order.length - 1 - idx : idx]
    if (!eligible(node)) continue
    const hit = contains(node, q),
      children = []
    let realEnd = true
    for (const e of node[travel]) {
      if (!allow(e)) continue
      realEnd = false
      if (e.level > ceiling) continue
      const child = meta.get(next(e))
      if (!child) continue
      children.push({
        node: child.node,
        child,
        immediate: e.level,
        distance: e.distance,
        worst: Math.max(e.level, child.worst),
        date: child.date,
        pathRank: child.pathRank,
      })
    }
    // A filtered edge is never a new endpoint for a higher-priority trace.
    if (!children.length && !realEnd) continue
    children.sort(prefer)
    const best = children[0]
    const date = best?.date || (forward ? finish(node) : start(node))
    const pathRank = rank(node.row.floatPath)
    const reachable = hit || children.some((x) => x.child.reachable)
    meta.set(node, {
      node,
      hit,
      children,
      reachable,
      worst: best?.worst ?? 0,
      date,
      pathRank: Number.isFinite(pathRank) ? pathRank : (best?.pathRank ?? Infinity),
    })
  }
  let seeds
  if (seed) {
    if (!meta.has(seed)) return []
    seeds = [meta.get(seed)]
  } else {
    seeds = Array.from(meta.values()).filter(
      (m) => m.reachable && !m.node[rootEdge].some(allow) && (onlyLongest || m.children.length > 0),
    )
    seeds.sort(
      (a, b) =>
        Number(completed(a.node)) - Number(completed(b.node)) ||
        (mode === 3 ? ascending(a.pathRank, b.pathRank) : 0) ||
        compare(finish(b.node), finish(a.node)) ||
        ascending(a.worst, b.worst) ||
        ascending(float(a.node), float(b.node)) ||
        before(a.date, b.date) ||
        tie(a.node, b.node),
    )
  }
  const out = []
  for (const root of seeds) {
    if (!root.reachable) continue
    if (!root.children.length && seed && both) continue
    const stack = [{ m: root, cursor: 0, hit: root.hit }]
    while (stack.length) {
      const frame = stack[stack.length - 1],
        children = frame.m.children
      if (!children.length) {
        if (frame.hit) {
          const nodes = stack.map((f) => f.m.node)
          if (!forward) nodes.reverse()
          // From the free end back to the selected task. This avoids
          // assigning the shared task's rank to every outgoing branch.
          let rankNo
          if (mode === 3)
            for (let i = stack.length - 1; i >= 0; i--) {
              const candidate = rank(stack[i].m.node.row.floatPath)
              if (Number.isFinite(candidate)) {
                rankNo = candidate
                break
              }
            }
          const path = describe(nodes, direction, both, onlyLongest ? 'longest' : null, rankNo)
          if (nodes.length === 1 && seed) issues.add('No eligible links in this direction.')
          out.push(path)
          if (out.length >= take) return out
        }
        stack.pop()
      } else if (frame.cursor >= children.length) stack.pop()
      else {
        const m = children[frame.cursor++].child
        if (frame.hit || m.reachable) stack.push({ m, cursor: 0, hit: frame.hit || m.hit })
      }
    }
  }
  return out
}

export function tracePaths(data, options = {}) {
  const issues = new Set(),
    { map, order } = network(data, issues)
  const mode = Number(options.mode)
  const project = options.scope !== 'Activity or milestone'
  const dir = options.dir === 'Forward' || options.dir === 'Both' ? options.dir : 'Backward'
  const both = !project && dir === 'Both'
  const multi = mode === 2 || mode === 3
  const cap = multi ? Math.max(1, Math.min(100, Math.trunc(Number(options.cap)) || 5)) : both ? 2 : 1
  const q = String(options.query || '')
    .trim()
    .toLowerCase()
  const seed = project ? null : map.get(String(options.target))
  const none = (why) => ({ paths: [], method: 'No path', notice: [why, ...issues].join(' '), limited: false })
  if (!project && !seed) return none('Select a unique activity in this version.')
  if (!order.length) return none('No activities to trace.')
  const hasRank = mode === 3 && order.some((v) => Number.isFinite(rank(v.row.floatPath)))
  const onlyLongest = mode === 1 && order.some(flagged) && (project || flagged(seed))
  let paths = [],
    method,
    limited = false
  if (hasRank && project) {
    paths = reportedGroups(order, q, cap + 1, issues)
    method = 'P6 float paths'
    if (order.some((v) => !Number.isFinite(rank(v.row.floatPath)))) issues.add('Only ranked activities are included.')
  } else {
    const take = multi ? cap + 1 : 1
    const collect = (direction) => {
      const run = (level) => walk(order, seed, direction, mode, q, take, both, onlyLongest, issues, level)
      if (mode !== 2) return run(2)
      // Always prefer a wholly verified route to an unconfirmed alternative
      // hiding deeper in the previous branch. Three bounded passes at most.
      const found = []
      const levels = new Set()
      for (const n of order) for (const edge of n.out) levels.add(edge.level)
      if (!levels.size) return run(2)
      for (const level of [0, 1, 2]) {
        if (!levels.has(level)) continue
        for (const p of run(level)) {
          if (p.ids.length === 1 ? found.length === 0 : evidence(p.driving) === level) found.push(p)
          if (found.length >= take) return found
        }
      }
      return found
    }
    if (project) paths = collect('Project')
    else if (!both) paths = collect(dir)
    else {
      const back = collect('Backward'),
        front = collect('Forward')
      for (let i = 0; i < Math.max(back.length, front.length); i++) {
        if (back[i]) paths.push(back[i])
        if (front[i]) paths.push(front[i])
      }
      if (!back.length && !front.length && contains(seed, q)) {
        paths.push(describe([seed], 'Backward', false, onlyLongest ? 'longest' : null))
        issues.add('No eligible links in either direction.')
      } else if (!back.length || !front.length)
        issues.add('No matching ' + (!back.length ? 'predecessor' : 'successor') + ' path.')
    }
    if (onlyLongest) {
      method = 'P6 longest-path flags'
      issues.add('Showing a connected sequence of marked activities.')
    } else if (mode === 3) {
      method = hasRank ? 'Logic traces with P6 ranks' : 'Candidate float traces'
      issues.add(
        hasRank
          ? 'Ranks are imported. Scoped traces follow links.'
          : 'P6 float ranks unavailable. Ordered by branch float.',
      )
    } else if (mode === 1) {
      method = 'Candidate completion trace'
      issues.add('No applicable longest-path flags. Ranked by dates and driving evidence.')
    } else {
      method =
        paths.length && paths.slice(0, cap).every((p) => p.driving === true)
          ? 'Reported driving links'
          : 'Candidate logic traces'
    }
  }
  limited = paths.length > cap
  paths = paths.slice(0, cap)
  if (!paths.length) return none(q ? 'No path matches the search.' : 'No eligible linked activities.')
  if (paths.some((p) => p.driving === false)) issues.add('Some traces include non-driving links.')
  if (paths.some((p) => p.driving === null && p.ids.length > 1)) issues.add('Driving status unconfirmed.')
  return { paths, method, notice: [...issues].join(' '), limited }
}
