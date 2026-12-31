import type { TrackerRow } from './projectTracker'
import type { TrackerLink } from './trackerLogic'

export type TraceEdge = {
  /** Predecessor and successor in the original P6 relationship. */
  from: string
  to: string
  /** Outward BFS level of the relationship, independent of its strength. */
  depth: number
  link: TrackerLink
  /** Outward orientation from the focus. For predecessors this reverses from/to. */
  near: string
  far: string
  strength: 'Driving' | 'Potential' | 'Other'
}
export type TraceSide = {
  edges: TraceEdge[]
  cycles: boolean
  /** The preferred incoming edge to each reachable endpoint except the focus. */
  routes: Map<string,TraceEdge>
}

type Strength = TraceEdge['strength']
const rank: Record<Strength,number> = { Driving: 0, Potential: 1, Other: 2 }
const allowed = (link: TrackerLink, tier: Strength) =>
  tier === 'Other' || link.status === 'Driving' || (tier === 'Potential' && link.status === 'Potential')
const codeOrder = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })

function walk(rows: Map<string,TrackerRow>, root: string, direction: 'preds'|'succs'): TraceSide {
  const edges: TraceEdge[] = []
  const adjacency = new Map<string,TraceEdge[]>()
  const routes = new Map<string,TraceEdge>()
  const degree = new Map<string,number>([[root,0]])
  const distance = new Map<string,number>([[root,0]])
  const code = (id:string) => rows.get(id)?.code || rows.get(id)?.t?.task_code || id
  const order = (a:TraceEdge,b:TraceEdge) =>
    codeOrder.compare(code(a.far),code(b.far)) || codeOrder.compare(code(a.near),code(b.near)) ||
    a.far.localeCompare(b.far) || a.near.localeCompare(b.near) ||
    a.link.type.localeCompare(b.link.type) || a.link.lag - b.link.lag

  // Expand each reachable task once. Keep *all* its relationships even when
  // another path already reached an endpoint or the endpoint is unresolved.
  const queue = [root]
  for (let i=0; i<queue.length; i++) {
    const near = queue[i], depth = distance.get(near)! + 1
    const out: TraceEdge[] = []
    for (const link of rows.get(near)?.[direction] || []) {
      const far = link.id
      const [from,to] = direction==='preds' ? [far,near] : [near,far]
      const edge: TraceEdge = {from,to,depth,link,near,far,strength:'Other'}
      out.push(edge)
      edges.push(edge)
      degree.set(far,(degree.get(far)||0)+1)
    }
    adjacency.set(near,out.sort(order))
    for (const edge of out) {
      if (!distance.has(edge.far)) {
        distance.set(edge.far,depth)
        queue.push(edge.far)
        routes.set(edge.far,edge)
      }
    }
  }

  // A diamond and two parallel relationships are valid. Kahn's algorithm
  // detects only true directed cycles, even when the loop excludes the root.
  const ready = queue.filter(id=>degree.get(id)===0)
  for (let i=0; i<ready.length; i++) {
    for (const {far} of adjacency.get(ready[i])!) {
      const remaining = degree.get(far)! - 1
      degree.set(far,remaining)
      if (!remaining) ready.push(far)
    }
  }

  // Run each tier from the focus independently. A driving flag downstream
  // from a gap is insufficient evidence for a continuous driving chain.
  // The stronger tier replaces weaker shortcuts, with BFS breaking length ties.
  for (const tier of ['Potential','Driving'] as const) {
    const seen = new Set([root]), frontier = [root]
    for (let i=0; i<frontier.length; i++) {
      for (const edge of adjacency.get(frontier[i])!) {
        if (!allowed(edge.link,tier)) continue
        edge.strength=tier
        if (!seen.has(edge.far)) {
          seen.add(edge.far)
          frontier.push(edge.far)
          routes.set(edge.far,edge)
        }
      }
    }
  }
  edges.sort((a,b)=>a.depth-b.depth || rank[a.strength]-rank[b.strength] || order(a,b))
  return {edges,cycles:ready.length!==queue.length,routes}
}

export function traceNetwork(rows: Map<string,TrackerRow>,root:string): {pred:TraceSide;succ:TraceSide} {
  return {pred:walk(rows,root,'preds'),succ:walk(rows,root,'succs')}
}

/** Follow parent edges in outward order and include the requested relationship. */
export function traceRoute(side:TraceSide,edge:TraceEdge): TraceEdge[] {
  const reversed = [edge]
  const seen = new Set<string>()
  let node = edge.near
  let mixed = false
  while (!seen.has(node)) {
    seen.add(node)
    const parent = side.routes.get(node)
    if (!parent) break
    if (parent.strength !== edge.strength) mixed = true
    reversed.push(parent)
    node = parent.near
  }
  const chosen = reversed.reverse()
  if (!mixed || chosen.length <= edge.depth || side.routes.has(node)) return chosen

  // A stronger detour can be ideal for an intermediate node yet needlessly
  // lengthen a weaker final route. Recover the shortest prefix at the required
  // tier only in that case. No global cache, recursion or enumeration of paths.
  const adjacent = new Map<string,TraceEdge[]>()
  for (const e of side.edges) {
    if (!allowed(e.link,edge.strength)) continue
    const list = adjacent.get(e.near)
    if (list) list.push(e)
    else adjacent.set(e.near,[e])
  }
  const parents = new Map<string,TraceEdge>()
  const queue = [node]
  for (let i=0; i<queue.length; i++) {
    for (const next of adjacent.get(queue[i]) || []) {
      if (next.far===node || parents.has(next.far)) continue
      parents.set(next.far,next)
      if (next.far===edge.near) {
        const path = [edge]
        for (let p = next; p; p=parents.get(p.near)!) path.push(p)
        return path.reverse()
      }
      queue.push(next.far)
    }
  }
  return chosen
}
