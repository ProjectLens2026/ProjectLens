// Read-only schedule observations. Reachability never establishes a driving path.
import type { Advice } from './advisoryTypes'

type Row = { id: string; code: string; name: string; section: string; path: string[]; raw: any }
type Graph = Map<string, string[]>
const text = (v: unknown) => String(v ?? '').trim()
const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const complete = (a: Row) => a.raw.status_code === 'TK_Complete' || !!text(a.raw.act_end_date)
const summary = (a: Row) => /^(TT_LOE|TT_WBS|TT_WBSSUM)$/i.test(a.raw.task_type)
const link = (a: Row, label: string) => ({ code: a.code, name: a.name, label })
const identity = ({ id, code, name, section }: Row) => ({ id, code, name, section })
const xml = (data: any) => (data?.sourceFormat || data?.projectSettings?.source_format) === 'MS_PROJECT_XML'
const external = (r: any) => !!(r?.proj_id && r?.pred_proj_id && r.proj_id !== r.pred_proj_id)
function relations(data: any): any[] | undefined {
  const tables = data?.tablesPresent
  if (Array.isArray(tables) && tables.length && !tables.includes('TASKPRED')) return
  return data?.traceRelationships ?? data?.relationships
}

function index(data: any) {
  const tasks = new Map<string, Row>()
  const codes = new Map<string, Row | null>()
  for (const raw of Object.values<any>(data?.traceTasks ?? data?.tasks ?? {})) {
    const id = text(raw?.task_id)
    if (!id) continue
    const code = text(raw.task_code)
    const wbs = raw.wbs_path ?? data?.wbsNodes?.[raw.wbs_id]?.full_path ?? raw.wbs_name
    const path = (Array.isArray(wbs) ? wbs : [wbs]).map(text).filter(Boolean)
    const a = { id, code: code || id, name: text(raw.task_name) || 'Unnamed activity',
      section: path.join(' / ') || 'Unassigned', path, raw }
    tasks.set(id, a)
    if (code) codes.set(code.toUpperCase(), codes.has(code.toUpperCase()) ? null : a)
  }
  return { tasks, codes }
}

function edge(map: Graph, a: string, b: string) {
  const list = map.get(a)
  if (list) list.push(b)
  else map.set(a, [b])
}

// Meet in the middle, favoring the smaller frontier. Never recommend a tie on
// an incomplete search, including a possible reverse path that would form a cycle.
function tracer(forward: Graph, reverse: Graph) {
  let budget = 350000
  return (from: string, to: string): boolean | undefined => {
    if (from === to) return true
    if (!forward.has(from) || !reverse.has(to)) return false
    const seen = [new Set([from]), new Set([to])]
    const fronts = [[from], [to]]
    const maps = [forward, reverse]
    let limit = 6000
    while (fronts[0].length && fronts[1].length) {
      const dir = fronts[0].length <= fronts[1].length ? 0 : 1
      const next: string[] = []
      for (const id of fronts[dir]) {
        for (const other of maps[dir].get(id) || []) {
          if (--limit < 0 || --budget < 0) return undefined
          if (seen[1 - dir].has(other)) return true
          if (!seen[dir].has(other)) {
            seen[dir].add(other)
            next.push(other)
          }
        }
      }
      fronts[dir] = next
    }
    return false
  }
}

// Source wall-clock values, independent of the browser's local time zone.
// Elapsed hours only screen non-zero lags. They cannot model working calendars.
function stamp(value: unknown) {
  const m = text(value).match(/^(\d{4}-\d\d-\d\d)(?:[ T](\d\d):(\d\d)(?::(\d\d))?(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)?$/)
  if (!m) return
  const at = Date.parse(m[1] + 'T' + (m[2] || '00') + ':' + (m[3] || '00') + ':' + (m[4] || '00') + 'Z')
  if (!Number.isFinite(at) || new Date(at).toISOString().slice(0, 10) !== m[1]) return
  return { at, day: m[1], clock: !!m[2], label: m[1] + (m[2] ? ' at ' + m[2] + 'h' + m[3] : '') }
}

function progress(a: Row, b: Row, rel: any): Advice | undefined {
  const type = text(rel.pred_type).replace(/^PR_/, '')
  if (!/^[SF]{2}$/.test(type)) return
  const lag = Number(rel.lag_hr_cnt || 0)
  if (!Number.isFinite(lag) || !text(rel.lag_hr_cnt)) return
  const start = type[0] === 'S'
  const beforeRaw = start ? a.raw.act_start_date : a.raw.act_end_date
  const after = stamp(type[1] === 'S' ? b.raw.act_start_date : b.raw.act_end_date)
  if (!after) return
  const before = stamp(beforeRaw)
  if (before) {
    if (after.at >= before.at + lag * 3600000) return
    if (after.day === before.day && (!before.clock || !after.clock)) return
  } else if (text(beforeRaw) || lag < 0 || complete(a) || (start && a.raw.status_code === 'TK_Active')) return
  const event = start ? 'start' : 'finish'
  const lagText = lag ? ' with ' + lag + ' h lag' : ' with no lag'
  const observed = before ? 'has an actual ' + event + ' of ' + before.label : 'has no recorded actual ' + event
  return {
    ...identity(b), key: 'progress-' + JSON.stringify([a.id, b.id, type, lag]), group: 'progress',
    title: lag ? 'Check progress against the relationship lag' : before ? 'Out-of-sequence progress' : 'Progress recorded before a prerequisite was confirmed',
    evidence: b.code + (type[1] === 'S' ? ' started ' : ' finished ') + after.label + '. ' + a.code + ' ' + observed + '. The link is ' + type + lagText + '.',
    why: 'The remaining work may follow a different sequence from the one used to forecast dates.',
    suggestion: (lag ? 'Check the lag calendar and working hours first. ' : '') +
      'Verify both records with the field team. Preserve accurate actuals and document any agreed change to the remaining logic.',
    basis: lag ? 'Elapsed-hour comparison only. Working calendars may change the result.' : 'Submitted relationship and actual dates',
    links: [link(a, type + ' predecessor')],
  }
}

// A role describes a scheduled readiness event. None of these patterns specifies
// how to operate equipment. A project can use entirely different abbreviations.
type Role = 'mv' | 'transformer' | 'usb' | 'mechanical' | 'it' | 'msdb' | 'pdc' | 'mcop' | 'load' | 'opening' | 'window'
const upstream: Partial<Record<Role, Role>> = {
  transformer: 'mv', usb: 'transformer', mechanical: 'usb', it: 'usb',
  msdb: 'mechanical', pdc: 'it', mcop: 'pdc', load: 'msdb', window: 'opening',
}
function role(name: string): Role | undefined {
  const n = norm(name)
  if (/\b(procurement|purchase|fabricat\w*|deliver\w*|design|submittal|drawing\w*|rfi|mockup|demoli\w*|remov\w*|permit|schedule review)\b/.test(n)) return
  if (/\b(rough openings?|window openings?|openings? for windows?)\b/.test(n) && /\b(fram(?:e|ing|ed)|construct|form|release\w*|ready|complet\w*|prepare|prepared)\b/.test(n)) return 'opening'
  if (/\bwindows?\b/.test(n) && /\b(install\w*|set|setting|fit|fitting)\b/.test(n) && !/\b(software|maintenance|seals?|flashing|sill|shades?|blinds?|film|trim|replacement|replace)\b/.test(n)) return 'window'
  if (!/\b(energiz\w*|energis\w*|power available|power ready|power on|ready for power)\b/.test(n) || /\b(de energ\w*|plan|procedure|training|study|checklist|meeting|temporary|approval)\b/.test(n)) return
  const roles: Role[] = []
  if (/\b(mv switchgear|mv lineup|medium voltage switchgear|mv [ab]|mv[ab])\b/.test(n) && !/\b\d+\s*mva\b/.test(n)) roles.push('mv')
  if (/\b(transformers?|xfmr)\b/.test(n)) roles.push('transformer')
  if (/\b(usb|unit substation)\b/.test(n)) roles.push('usb')
  if (/\b(mechanical|mech) (lineup|line up)\b/.test(n)) roles.push('mechanical')
  if (/\bit (lineup|line up)\b/.test(n)) roles.push('it')
  if (/\bmsdb\b/.test(n)) roles.push('msdb')
  if (/\b(pdc|power distribution cent(?:er|re))\b/.test(n)) roles.push('pdc')
  if (/\bmcop\b/.test(n)) roles.push('mcop')
  if (/\bmechanical (downstream )?(equipment|loads?)\b/.test(n)) roles.push('load')
  return roles.length === 1 ? roles[0] : undefined
}

// Require matching explicit areas or a common, specific leaf WBS. Never treat
// the entire project, electrical division or a common two-level prefix as an area.
function scope(a: Row) {
  const tags = new Set<string>()
  const full = norm([...a.path, a.name].join(' '))
  const token = /\b(building|bldg|level|floor|phase|area|zone|tower|room|hall|train|wing|block|elevation|suite|bay|line|feed|feeder|loop) (\d+[a-z]?|[a-z]\d*|north|south|east|west)\b/g
  let m
  while ((m = token.exec(full))) tags.add(m[1] + ' ' + m[2])
  const loc = Array.from(tags).sort().join(' / ')
  if (loc) return loc
  const leaf = a.path[a.path.length - 1] || ''
  if (a.path.length >= 3 && /\d/.test(leaf) && !/^(\d+|electrical|mechanical|construction|activities)$/i.test(leaf))
    return a.path.map(norm).join(' / ')
  return ''
}

export function sequenceAdvice(current: any, previous?: any): Advice[] {
  const rels = relations(current)
  if (!Array.isArray(rels)) return []
  const { tasks, codes } = index(current)
  const result: Advice[] = []
  const seen = new Set<string>()
  function add(item: Advice | undefined) {
    if (!item || seen.has(item.key)) return
    result.push(item)
    seen.add(item.key)
  }
  const pred: Graph = new Map(), succ: Graph = new Map()
  const incomingLinks = new Set<string>(), outgoingLinks = new Set<string>()
  let partial = xml(current)
  for (const rel of rels) {
    const p = text(rel?.pred_task_id), s = text(rel?.task_id)
    if (!p || !s || p === s) { partial = true; continue }
    incomingLinks.add(s)
    outgoingLinks.add(p)
    const a = tasks.get(p), b = tasks.get(s)
    if (!a || !b || external(rel)) { partial = true; continue }
    edge(pred, s, p)
    edge(succ, p, s)
    if (!summary(a) && !summary(b)) add(progress(a, b, rel))
  }
  const reaches = tracer(succ, pred)
  const oldPred: Graph = new Map(), oldSucc: Graph = new Map()
  const oldRels = relations(previous)
  if (Array.isArray(oldRels) && xml(current) === xml(previous)) {
    const old = index(previous)
    const match = (id: string) => {
      const a = old.tasks.get(id)
      if (!a || (!xml(current) && old.codes.get(a.code.toUpperCase()) !== a)) return
      const b = xml(current) ? tasks.get(id) : codes.get(a.code.toUpperCase())
      if (!b || summary(b) || a.name.toLowerCase() !== b.name.toLowerCase()) return
      return b
    }
    for (const rel of oldRels) {
      if (external(rel)) continue
      const a = match(text(rel?.pred_task_id)), b = match(text(rel?.task_id))
      if (!a || !b || a.id === b.id) continue
      edge(oldPred, b.id, a.id)
      edge(oldSucc, a.id, b.id)
    }
  }
  const roles = new Map<string, Role>()
  const areas = new Map<string, Row[]>()
  for (const a of Array.from(tasks.values())) {
    if (summary(a)) continue
    const r = role(a.name)
    if (!r) continue
    const area = scope(a)
    if (!area) continue
    roles.set(a.id, r)
    const key = r + '|' + area
    const matches = areas.get(key) || []
    matches.push(a)
    areas.set(key, matches)
  }

  for (const a of Array.from(tasks.values())) {
    if (complete(a) || summary(a)) continue
    const milestone = /Mile/i.test(a.raw.task_type)
    const name = norm(a.name)
    const start = milestone && /^(?:project start|start project|notice to proceed|ntp|notice to proceed ntp)$/.test(name)
    const finish = milestone && /^(?:project finish|finish project|end project|project end|project complete|project completion|final completion|contract completion)$/.test(name)
    for (const incoming of [true, false]) {
      if (incoming ? start || incomingLinks.has(a.id) : finish || outgoingLinks.has(a.id)) continue
      const direction = incoming ? 'predecessor' : 'successor'
      const priorIds = (incoming ? oldPred : oldSucc).get(a.id) || []
      const matches: Row[] = []
      let reverse = false
      for (const id of Array.from(new Set(priorIds))) {
        const b = tasks.get(id)!
        const back = incoming ? reaches(a.id, id) : reaches(id, a.id)
        if (back) reverse = true
        if (back === false) matches.push(b)
        if (matches.length >= 3) break
      }
      const names = matches.map(b => b.code).join(', ')
      add({
        ...identity(a), key: 'logic-' + direction + '-' + a.id, group: 'logic',
        title: 'Missing ' + direction,
        evidence: a.code + ' has no ' + direction + ' in this submission.' +
          (names ? ' The comparison schedule linked ' + names + ' as ' + (matches.length > 1 ? direction + 's' : 'a ' + direction) + '.' : '') +
          (reverse ? ' A previous link now runs in the opposite direction.' : ''),
        why: incoming ? 'The schedule may allow this work to start before the team is ready.' : 'A delay to this activity may have no effect on the work that depends on it.',
        suggestion: names ? 'Confirm whether ' + names + ' still ' + (matches.length === 1 ? 'applies' : 'apply') + '. Review the relationship type and lag with the scheduler before restoring any link.'
          : reverse ? 'Check the reversed path with the scheduler. Restoring the prior link would create a loop.'
          : 'Confirm ' + (incoming ? 'what must happen before this activity can start' : 'which activity depends on this work') + '. Ask the scheduler to show the link or document an approved endpoint.',
        basis: names || reverse
          ? 'Comparison by ' + (xml(current) ? 'task UID' : 'unique activity code') + ' and name. Check external ties before changing logic.'
          : 'Current submission only. Check for external links outside this file.',
        links: matches.map(b => link(b, 'Prior ' + direction)),
      })
    }

    const r = roles.get(a.id)
    const need = r && upstream[r]
    if (!need) continue
    const area = scope(a)
    const options = areas.get(need + '|' + area) || []
    if (!options.length || options.length > 12) continue
    const upstreamOrUnknown = options.some(b => reaches(b.id, a.id) !== false)
    if (upstreamOrUnknown) continue
    const tiedBack = options.map(b => reaches(a.id, b.id))
    if (tiedBack.some(v => v === undefined)) continue
    const ambiguous = options.length > 1
    const reversed = !ambiguous && tiedBack[0]
    const b = options[0]
    const opening = r === 'window'
    const reference = opening ? 'approved façade details and installation plan' : 'approved electrical one-line and commissioning plan'
    add({
      ...identity(a), key: 'sequence-' + a.id, group: 'sequence',
      title: ambiguous ? 'Confirm the applicable prerequisite' : opening ? 'Check window opening readiness' : 'Check the electrical handoff',
      evidence: ambiguous ? 'There are ' + options.length + ' possible activities in ' + area + '. None has an upstream path to ' + a.code + '.'
        : b.code + ' ' + b.name + (reversed ? ' is downstream of ' : ' has no direct or indirect path to ') + a.code + ' in ' + area + '.',
      why: opening ? 'The date may assume the opening is ready even if its release slips.' : 'The forecast may omit a dependency between two parts of the electrical system.',
      suggestion: (ambiguous ? 'Identify which activity, if any, applies' : 'Confirm whether ' + b.code + ' is a prerequisite for ' + a.code) + ' using the ' + reference + '. ' +
        (reversed ? 'Review the reversed path before changing any logic.' : 'If confirmed, ask the scheduler to show the handoff. Otherwise document the actual sequence.'),
      basis: 'Activity names and shared location only. ' + (partial
        ? 'The imported network may omit external links. Confirm the complete path.'
        : 'Confirm the scope with the project team.'),
      links: options.slice(0, 3).map(b => link(b, ambiguous ? 'Possible match' : reversed ? 'Downstream activity' : 'Possible prerequisite')),
    })
  }
  return result
}
