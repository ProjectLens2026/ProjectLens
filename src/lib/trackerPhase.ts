import type { TraceTask } from './xerParser'

export type PhasePlan = {
  label: string
  names: string[]
  // Keep source identifiers separate from editable display names.
  sourceNames?: string[]
  // Only present when abbreviations were observed alongside the full group.
  codePrefixes?: string[]
  overrides?: Record<string, string>
}

const aliases: Record<string, string[]> = {
  Phase: ['Phase', 'PH'], Building: ['Building', 'Bldg', 'Bld'],
  Floor: ['Floor', 'Flr', 'FL'], Level: ['Level', 'Lvl', 'L'],
  Area: ['Area'], Zone: ['Zone'], Pod: ['Pod'], Block: ['Block'],
  Tower: ['Tower'], Wing: ['Wing'], Section: ['Section'], Stage: ['Stage'],
}
const whole = (): PhasePlan => ({ label: 'Project', names: ['Whole project'] })
const fold = (s: string) => s.normalize('NFKC').trim().replace(/[–—−]/g, '-').replace(/\s+/g, ' ').toUpperCase()
const literal = (s: string) => s.replace(/[.*+?^\${}()|[\]\\]/g, '\\$&')
const key = (s: string) => fold(s).replace(/^0+(?=\d)/, '')
const canonical = (s: string) => Object.keys(aliases).find(k =>
  aliases[k].some(alias => fold(alias) === fold(s))) || s.trim()
const display = (label: string, id: string) => {
  const word = id.length > 2 && /^[A-Z]+$/.test(id) && !/^[IVX]+$/.test(id) ? id[0] + id.slice(1).toLowerCase() : id
  return label + ' ' + word
}
const shared = /\b(?:shared|common scope|project[- ]wide|site[- ]wide|all (?:phases|buildings|areas|floors|zones|levels))\b/i
const pathOf = (t: TraceTask) => Array.from(new Set([...(t.wbs_path || []), t.wbs_name || ''].filter(Boolean)))

// Activity IDs often end in a counter. Never expand PH01-1000 into a phase range.
// Only a label followed by a delimited identifier counts as a group reference.
function reader(label: string, explicit = false) {
  const variants = Object.prototype.hasOwnProperty.call(aliases, label) ? aliases[label] : [label]
  const token = '(?:[A-Z]?\\d{1,3}[A-Z]?|NORTH|SOUTH|EAST|WEST|CENTRAL|GROUND|BASEMENT|ROOF|MEZZANINE|[IVX]{2,5}|[A-Z])'
  const marker = variants.map(literal).join('|')
  const prefix = new RegExp('(?:^|[^A-Z0-9])(' + marker + ')(?:S\\b)?[ #_-]*(' + token + ')(?=$|[^A-Z0-9]|L\\d)', 'gi')
  const end = new RegExp('^\\s*(?:[-/&,+]|\\bTO\\b|\\bTHROUGH\\b|\\bAND\\b)\\s*(' + token + ')(?=$|[^A-Z0-9])', 'i')
  const cache = new Map<string, string[]>()
  return (raw: string, code = false): string[] => {
    if (!raw) return []
    const ck = (code ? 'C' : 'T') + raw
    const known = cache.get(ck)
    if (known) return known
    const text = fold(raw)
    const ids = new Set<string>()
    for (const match of Array.from(text.matchAll(prefix))) {
      const id = key(match[2])
      // L2/L3 testing is not evidence for choosing Level as the default hierarchy.
      if (match[1] === 'L' && (!/^\d/.test(id) || (!explicit && /\b(?:TEST|COMMISSION|ENERGIZ|START[- ]?UP)/.test(text)))) continue
      ids.add(id)
      let rest = text.slice((match.index || 0) + match[0].length)
      for (let m = end.exec(rest); m; m = end.exec(rest)) {
        if (code && m[0].trim().startsWith('-')) break
        const next = key(m[1])
        if (/^\d/.test(id) !== /^\d/.test(next)) break
        ids.add(next)
        rest = rest.slice(m[0].length)
      }
    }
    if (label === 'Floor') {
      for (const m of Array.from(text.matchAll(/\b(\d{1,3})(?:ST|ND|RD|TH)\s+FLOOR\b/g))) ids.add(key(m[1]))
      for (const m of Array.from(text.matchAll(/\b(GROUND|BASEMENT|MEZZANINE)\s+FLOOR\b/g))) ids.add(m[1])
    }
    const result = Array.from(ids)
    cache.set(ck, result)
    return result
  }
}

// Discover repeated project-specific labels from the schedule. Activity-code
// counters alone are too weak to establish a grouping. Preserve source spelling
// and zero padding for custom names. The full WBS remains independently visible.
function sourceLabels(tasks: TraceTask[]) {
  const labels = new Map<string, { label: string; names: Map<string, string>; uses: number }>()
  const paths = new Set<string>()
  for (const task of tasks) for (const item of pathOf(task)) paths.add(item)
  function inspect(value: string, isWbs: boolean) {
    const pattern = /(?:^|[^A-Za-z0-9])(([A-Za-z]{2,32})([ #_-]*)(\d{1,3}|[A-Z]))(?![A-Za-z0-9]|\.\d)/g
    for (const m of Array.from(value.matchAll(pattern))) {
      // A word's last letter is never a group token. In free prose require
      // compact tags rather than interpreting every numbered object as a phase.
      if ((!/^\d/.test(m[4]) && !m[3]) || (!isWbs && m[3])) continue
      if (Object.prototype.hasOwnProperty.call(aliases, canonical(m[2]))) continue
      const tag = fold(m[2])
      if (tag === 'PROJECT' || tag === 'CONSTRUCTOR' || tag === 'PROTOTYPE') continue
      const info = labels.get(tag) || { label: m[2], names: new Map<string, string>(), uses: 0 }
      const id = key(m[4])
      if (!info.names.has(id)) info.names.set(id, m[1])
      info.uses++
      labels.set(tag, info)
    }
  }
  paths.forEach(p => inspect(p, true))
  for (const task of tasks) inspect(task.task_name || '', false)
  return labels
}

const shortCode = /(?:^|[._-])([A-Z][A-Z0-9]*[._-][A-Z])(\d{2,3})(?=$|[._-])/
/** Suggest recurring hierarchies, in order of coverage. No label has a fixed priority. */
export function phaseChoices(tasks: TraceTask[], preferredLabel?: string): PhasePlan[] {
  const preferred = preferredLabel?.trim()
  if (preferred && fold(preferred) === 'PROJECT') return []
  const labels = sourceLabels(tasks)
  const extra = Array.from(labels.values()).filter(x => x.names.size > 1 && x.names.size <= 500)
    .sort((a,b) => b.uses - a.uses).slice(0, 24)
  const choices = preferred ? [canonical(preferred)] : [...Object.keys(aliases), ...extra.map(v => v.label)]
  const paths = tasks.map(pathOf)
  const ranked: Array<{ plan: PhasePlan; score: number }> = []
  for (const label of choices) {
    const read = reader(label, !!preferred)
    const found = new Set<string>()
    const source = labels.get(fold(label))
    const prefixes = new Map<string,boolean>()
    let count = 0, wbsHits = 0, nameHits = 0
    for (let i = 0; i < tasks.length; i++) {
      const task = tasks[i]
      const byName = read(task.task_name)
      const byPath = paths[i].flatMap(part => read(part))
      const ids = new Set([...read(task.task_code, true), ...byName, ...byPath])
      if (ids.size === 1) {
        count++
        if (byPath.length) wbsHits++
        if (byName.length) nameHits++
        if (source && (byName.length || byPath.length)) {
          const code = fold(task.task_code || '').match(shortCode)
          if (code && code[1].endsWith(fold(label)[0])) {
            prefixes.set(code[1], prefixes.get(code[1]) !== false && ids.has(key(code[2])))
          }
        }
      }
      ids.forEach(id => found.add(id))
    }
    if (!found.size || (!preferred && !count)) continue
    const names = Array.from(found).sort((a,b) => a.localeCompare(b, 'en', { numeric: true }))
      .map(id => source?.names.get(id) || display(label, id))
    const plan: PhasePlan = { label, names }
    const learned = Array.from(prefixes).filter(([,ok]) => ok).map(([name]) => name)
    if (learned.length) plan.codePrefixes = learned
    if (!preferred && validatePhases(plan)) continue
    const weight = found.size > 1 ? 1 : 0.05
    ranked.push({plan, score:(count + wbsHits + nameHits * 0.5) * weight})
  }
  return ranked.sort((a,b) => b.score - a.score).map(r => r.plan)
}

export function detectPhases(tasks: TraceTask[], preferredLabel?: string): PhasePlan {
  return phaseChoices(tasks,preferredLabel)[0] || whole()
}

function unsafe(s: unknown, max: number) {
  return typeof s !== 'string' || !s.trim() || s.trim() !== s || s.length > max ||
    /^[=+@-]|[\u0000-\u001f\u007f<>\\:*?[\]\/]|^(?:__proto__|constructor|prototype)$/i.test(s)
}

export function validatePhases(plan: PhasePlan): string {
  if (!plan || unsafe(plan.label, 40)) return 'Enter a valid group label up to 40 characters.'
  if (!Array.isArray(plan.names) || !plan.names.length || plan.names.length > 500) return 'Enter 1 to 500 groups.'
  if (fold(plan.label) === 'PROJECT' && plan.names.length !== 1) return 'An unphased project has one group.'
  const read = reader(canonical(plan.label), true)
  if (plan.sourceNames !== undefined && (!Array.isArray(plan.sourceNames) || plan.sourceNames.length !== plan.names.length))
    return 'Check the source group names.'
  if (plan.codePrefixes !== undefined && (!Array.isArray(plan.codePrefixes) ||
    plan.codePrefixes.some(s => typeof s !== 'string' || !/^[A-Z][A-Z0-9]*[._-][A-Z]$/.test(s))))
    return 'Check the activity code prefixes.'
  const seen = new Map<string, number>()
  for (const [i, name] of Array.from(plan.names.entries())) {
    for (const raw of Array.from(new Set([name, plan.sourceNames?.[i] ?? name]))) {
      if (unsafe(raw, 80)) return 'Enter a valid group name up to 80 characters.'
      if (/^(?:SHARED|UNASSIGNED)$/.test(fold(raw))) return 'Shared and Unassigned are reserved groups.'
      const ids = read(raw)
      if (ids.length > 1) return 'Each name must identify one group.'
      const id = ids[0] || key(raw)
      if (seen.has(id) && seen.get(id) !== i) return 'Group names must be unique, including aliases and leading zeros.'
      seen.set(id, i)
    }
  }
  if (plan.overrides !== undefined) {
    if (!plan.overrides || typeof plan.overrides !== 'object' || Array.isArray(plan.overrides)) return 'Check the activity assignments.'
    const valid = new Set([...plan.names, 'Shared', 'Unassigned'])
    const codes = new Set<string>()
    for (const [code, group] of Object.entries(plan.overrides)) {
      if (!code.trim() || /[\u0000-\u001f\u007f]|^(?:__proto__|constructor|prototype)$/i.test(code) || codes.has(fold(code))) return 'Each assignment needs a unique activity code.'
      if (!valid.has(group)) return 'An assignment references an unknown group.'
      codes.add(fold(code))
    }
  }
  return ''
}

export function makePhaseResolver(plan: PhasePlan): (t: TraceTask) => string {
  const error = validatePhases(plan)
  if (error) throw new Error(error)
  const label = canonical(plan.label)
  const read = reader(label, true)
  const allGroups = new RegExp('\\bALL\\s+' + literal(fold(label)) + 'S?\\b')
  const prefixes = new Set(plan.codePrefixes)
  const groups = new Map<string, string>()
  const custom: Array<[RegExp, string]> = []
  plan.names.forEach((name, i) => {
    for (const raw of Array.from(new Set([name, plan.sourceNames?.[i] ?? name]))) {
      const id = read(raw)[0] || key(raw)
      groups.set(id, name)
      if (!read(raw).length && !/^\d+$/.test(id)) {
        custom.push([new RegExp('(?:^|[^A-Z0-9])' + literal(fold(raw)) + '(?=$|[^A-Z0-9])'), id])
      }
    }
  })
  const overrides = new Map(Object.entries(plan.overrides || {}).map(([k,v]) => [fold(k), v]))
  function hits(text: string, code = false) {
    const ids = read(text, code)
    if (!custom.length) return ids
    const raw = fold(text || '')
    return Array.from(new Set([...ids, ...custom.filter(([re]) => re.test(raw)).map(([,id]) => id)]))
  }
  return (task: TraceTask) => {
    const override = overrides.get(fold(task.task_code || ''))
    if (override) return override
    if (fold(label) === 'PROJECT') return plan.names[0]
    const path = pathOf(task)
    if ([task.task_name || '', ...path].some(s => shared.test(s) || allGroups.test(fold(s)))) return 'Shared'
    const evidence = [hits(task.task_code, true), hits(task.task_name), ...path.map(s => hits(s))]
    if (prefixes.size && !evidence.some(ids => ids.length)) {
      const code = fold(task.task_code || '').match(shortCode)
      if (code && prefixes.has(code[1])) evidence.push([key(code[2])])
    }
    if (evidence.some(ids => ids.length > 1)) return 'Shared'
    const ids = Array.from(new Set(evidence.flat().map(id => groups.get(id))))
    if (ids.length !== 1) return 'Unassigned'
    return ids[0] || 'Unassigned'
  }
}
