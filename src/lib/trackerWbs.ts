import type { TraceTask, WbsNode, XERAnalysis } from './xerParser'

/** Internal IDs belong to one export. Never join two schedule versions by these IDs. */
export type WbsBranch = {
  id: string
  name: string
  code: string
  parent: string | null
  children: string[]
  depth: number
  path: string[]
  trail: string[]
  direct: string[]
  total: number
}
export type WbsTree = {
  nodes: Map<string, WbsBranch>
  roots: string[]
  byTask: Map<string, string>
  order: string[]
  depth: number
  warnings: string[]
}

function sequence(node: WbsNode) {
  const raw = String(node.seq_num ?? '').trim()
  return raw && Number.isFinite(Number(raw)) ? Number(raw) : Infinity
}
function tracePath(t: TraceTask): string[] {
  return t.wbs_path?.length ? t.wbs_path : t.wbs_name ? [t.wbs_name] : []
}

/**
 * PROJWBS is authoritative, including rows with no attached activities.
 * Earlier saved analyses may have only the names and IDs on activity records.
 * Recover only the ancestry present on those records. Activity wording and
 * editable scope assignments do not participate in the WBS.
 */
export function wbsTree(analysis: XERAnalysis, tasks: TraceTask[]): WbsTree {
  const nodes = new Map<string, WbsBranch>()
  const byTask = new Map<string, string>()
  const roots: string[] = [], order: string[] = [], warnings: string[] = []
  const raw = Object.values(analysis.wbsNodes || {})
  const records = new Map<string, WbsNode>()
  const insert = (id: string, name: string, parent: string | null, code = '') => {
    if (!nodes.has(id)) nodes.set(id, {
      id, name, code, parent, children: [], trail: [], path: [], direct: [], depth: 0, total: 0,
    })
  }
  let missing = 0, loops = 0
  for (const n of raw) {
    if (!n.wbs_id) continue
    if (n.has_duplicate_id) warnings.push('Repeated WBS ID ' + n.wbs_id + '. The last source record is shown. Check the export.')
    records.set(n.wbs_id,n)
    insert(n.wbs_id, n.wbs_name, n.proj_node_flag === 'Y' ? null : n.parent_wbs_id || null, n.wbs_short_name)
  }
  for (const branch of Array.from(nodes.values())) {
    if (branch.parent && !nodes.has(branch.parent)) {
      // A project node's EPS anchor may belong to a different export.
      const n = records.get(branch.id)!
      if (n.proj_node_flag !== undefined || n.full_path?.length !== 1) missing++
      branch.parent = null
    }
  }

  // Fallback keys include the parent ID and the exact (case-sensitive) name.
  // Reserve all source IDs first, so even unusual IDs cannot alias a synthetic key.
  const reserved = new Set(nodes.keys())
  const pending: TraceTask[] = []
  for (const task of tasks) {
    if (task.wbs_id && nodes.has(task.wbs_id)) byTask.set(task.task_id, task.wbs_id)
    else {
      pending.push(task)
      if (task.wbs_id) reserved.add(task.wbs_id)
      if (task.parent_wbs_id) reserved.add(task.parent_wbs_id)
    }
  }
  let next = 0
  function synthetic() {
    let id: string
    do { id = 'wbs:local:' + (++next) } while (reserved.has(id))
    return id
  }

  if (pending.length) {
    const known = new Map<string, string | null>()
    const remember = (path: string[], id: string) => {
      const key = JSON.stringify(path)
      known.set(key, known.has(key) && known.get(key) !== id ? null : id)
    }
    for (const n of raw) if (n.full_path?.length) remember(n.full_path,n.wbs_id)
    for (const task of pending) {
      const path = tracePath(task)
      if (path.length && task.wbs_id) remember(path,task.wbs_id)
      if (path.length > 1 && task.parent_wbs_id) remember(path.slice(0,-1),task.parent_wbs_id)
    }
    const generated = new Map<string,string>()
    let noPath = 0, ambiguous = 0, unassigned = ''
    for (const task of pending) {
      const path = tracePath(task)
      let parent: string | null = null
      for (let i=0; i<path.length; i++) {
        const explicit = i === path.length-1 ? task.wbs_id : i === path.length-2 ? task.parent_wbs_id : undefined
        const key = JSON.stringify([parent,path[i]])
        const found = known.get(JSON.stringify(path.slice(0,i+1)))
        if (!explicit && found === null) ambiguous++
        const id: string = explicit || found || generated.get(key) || synthetic()
        if (!explicit && !found) generated.set(key,id)
        insert(id,path[i],parent)
        parent = id
      }
      if (!parent) {
        noPath++
        if (task.wbs_id) {
          parent = task.wbs_id
          insert(parent,'Unresolved WBS ' + parent,null)
        } else {
          if (!unassigned) unassigned = synthetic()
          parent = unassigned
          insert(parent,'No WBS assignment',null)
        }
      }
      byTask.set(task.task_id,parent)
    }
    if (noPath) warnings.push(noPath + ' activities lack a resolvable WBS path. They remain visible for review.')
    if (ambiguous) warnings.push('Some stored WBS paths have repeated names without unique IDs. Check the original XER.')
    if (pending.length > noPath) warnings.push('Some branches were reconstructed from saved activity paths. Only a complete WBS table preserves empty branches and original ordering.')
  }
  if (raw.length && analysis.sourceFormat !== 'MS_PROJECT_XML' && raw.every(n=>n.seq_num===undefined)) {
    warnings.push('WBS sequence numbers are unavailable. The saved branch order is used.')
  }

  // Build a forest before walking it. A broken parent link or cycle must
  // never hide work or cause a recursive traversal to overflow.
  const checked = new Set<string>()
  for (const node of Array.from(nodes.values())) {
    if (checked.has(node.id)) continue
    let cursor: WbsBranch | undefined = node
    const seen = new Set<string>()
    while (cursor && !checked.has(cursor.id)) {
      seen.add(cursor.id)
      if (cursor.parent && seen.has(cursor.parent)) {
        cursor.parent = null
        loops++
      }
      cursor = cursor.parent ? nodes.get(cursor.parent) : undefined
    }
    for (const id of Array.from(seen)) checked.add(id)
  }
  if (missing) warnings.push(missing + ' WBS branches have a missing parent and are shown at the top level.')
  if (loops) warnings.push('Circular WBS parent links were found. Check the source hierarchy.')
  for (const [task,id] of Array.from(byTask)) nodes.get(id)!.direct.push(task)
  for (const node of Array.from(nodes.values())) {
    if (node.parent) nodes.get(node.parent)!.children.push(node.id)
    else roots.push(node.id)
  }
  // JS sort is stable. Use the original PROJWBS row order for equal sequences,
  // since Object.values sorts numeric IDs irrespective of source order.
  const compare = (a:string,b:string) => {
    const x=records.get(a), y=records.get(b)
    if (!x || !y) return Number(!!y)-Number(!!x)
    return sequence(x)-sequence(y) || (x.source_order??0)-(y.source_order??0)
  }
  roots.sort(compare)
  let depth = 0
  const stack = roots.slice().reverse()
  while (stack.length) {
    const id = stack.pop()!, node = nodes.get(id)!
    const parent = node.parent ? nodes.get(node.parent) : undefined
    node.trail = [...(parent?.trail || []), id]
    node.path = [...(parent?.path || []), node.name]
    node.depth = node.trail.length
    depth = Math.max(depth,node.depth)
    node.total = node.direct.length
    order.push(id)
    node.children.sort(compare)
    for (let i=node.children.length-1;i>=0;i--) stack.push(node.children[i])
  }
  for (let i=order.length-1;i>=0;i--) {
    const node = nodes.get(order[i])!
    if (node.parent) nodes.get(node.parent)!.total += node.total
  }
  return {nodes,roots,byTask,order,depth,warnings}
}
