import type { ExcelCell, ExcelSheet } from './overviewXlsx'
import {
  activityStatus, candidate, days, finishDay, groupRows, metrics, startDay,
  type Tracker, type TrackerRow,
} from './projectTracker'
import { sourceDay } from './sourceScheduleDate'
import type { TrackerLink } from './trackerLogic'
import type { PhasePlan } from './trackerPhase'
import type { WbsBranch, WbsTree } from './trackerWbs'

export type TrackerExportContext = {
  tree: WbsTree
  reference: 'bl' | 'ls'
  scope?: string
  extraSheets?: ExcelSheet[]
}

type Column<T> = [string, number, (row: T) => ExcelCell]
function sheet<T>(name: string, items: T[], columns: Column<T>[], notes: string[]): ExcelSheet {
  return {
    name, notes,
    headers: columns.map(c => c[0]),
    widths: columns.map(c => c[1]),
    rows: items.map(row => columns.map(c => c[2](row))),
  }
}

// Excel limits tab names to 31 UTF-16 units and compares them case-insensitively.
// Keep full project names in cells, including those shortened for a tab.
function tabAllocator(reserved: string[] = []) {
  const used = new Set(['overview', 'tracker', 'links', 'absent', 'history'])
  for (const name of reserved) used.add(name.toLowerCase())
  return (name: string) => {
    const base = name.normalize('NFKC').replace(/[\\/?*\[\]:\u0000-\u001f\u007f\ufffe\uffff]/g, ' ')
      .replace(/\s+/g, ' ').replace(/^[ ']+|[ ']+$/g, '') || 'Group'
    for (let i = 1; ; i++) {
      const suffix = i === 1 ? '' : ' (' + i + ')'
      const tab = base.slice(0, 31 - suffix.length).replace(/[\ud800-\udbff]$/, '').replace(/[ ']+$/, '') + suffix
      if (!used.has(tab.toLowerCase())) {
        used.add(tab.toLowerCase())
        return tab
      }
    }
  }
}

function date(value?: string): ExcelCell {
  const day = sourceDay(value)
  if (!day) return null
  if (day < '1900-03-01') return day
  return { value: Date.parse(day + 'T00:00:00Z') / 86400000 + 25569, format: 'date' }
}
const yes = (v: boolean) => v ? 'Yes' : 'No'
const finite = (n?: string) => n?.trim() && Number.isFinite(Number(n)) ? Number(n) : null
const code = (link: TrackerLink) => link.task?.task_code || 'Task #' + link.id
function linkSummary(links: TrackerLink[]) {
  // Never let a high-degree activity exceed Excel's text limit. The Links tab
  // carries every direct relationship, even to activities outside the filter.
  const shown = links.slice(0, 10).map(l => code(l) + (l.status === 'Potential' ? '*' : l.status === 'Driving' ? ' (driving)' : ''))
  if (links.length > shown.length) shown.push('+' + (links.length - shown.length) + ' more in Links')
  return shown.join(', ')
}

const explanation = [
  'Event dates use the start for start milestones and the finish for other work. CD means calendar days. WD means working days.',
  'Variances equal the reference date minus the current event date. A negative number means the current date is later.',
  '* marks a potential driving link. Confirm it in P6. The Links sheet lists every direct predecessor and successor.',
]
const followUp: Column<TrackerRow>[] = [
  ['Action status', 15, r => r.action?.state || null],
  ['Owner', 22, r => r.action?.owner || null],
  ['Due', 15, r => date(r.action?.due)],
  ['Action note', 44, r => r.action?.note || null],
]
const common: Column<TrackerRow>[] = [
  ['Activity ID', 21, r => r.t.task_code],
  ['Scope', 21, r => r.area],
  ['Activity name', 48, r => r.t.task_name],
  ['Status', 16, r => r.status],
  ['Baseline event', 16, r => date(r.base)],
  ['Previous event', 16, r => date(r.prior)],
  ['Current event', 16, r => date(r.event)],
  ['Baseline Δ (CD)', 16, r => r.deltaBL],
  ['Previous Δ (CD)', 16, r => r.deltaLS],
  ['Float (WD)', 13, r => r.tf],
  ['Predecessors', 33, r => linkSummary(r.preds)],
  ['Successors', 33, r => linkSummary(r.succs)],
  ['Contract date', 16, r => date(r.target)],
  ['Contract Δ (CD)', 16, r => r.deltaTarget],
  ['Review flags', 37, r => r.flags.join(' · ')],
  ...followUp,
]
const details: Column<TrackerRow>[] = [
  ['Milestone', 14, r => yes(r.milestone)],
  ['Delivery', 13, r => yes(r.delivery)],
  ['Start', 15, r => date(r.start)],
  ['Finish', 15, r => date(r.finish)],
  ['Baseline start', 16, r => date(r.baseStart)],
  ['Previous start', 16, r => date(r.priorStart)],
  ['Late start', 15, r => date(r.t.late_start_date)],
  ['Late finish', 15, r => date(r.t.late_end_date)],
  ['Original (WD)', 15, r => r.duration],
  ['Remaining (WD)', 16, r => r.remaining],
  ['Hours per day', 15, r => r.dayHours],
  ['Assumed hours', 15, r => yes(r.assumedHours)],
  ['Driving or potential predecessors', 32, r => linkSummary(r.preds.filter(candidate))],
  ['Driving or potential successors', 32, r => linkSummary(r.succs.filter(candidate))],
  ['New since reference', 18, r => r.added ? 'Yes' : null],
  ['Due in 14 days', 16, r => yes(r.upcoming)],
  ['WBS', 52, r => r.wbs],
  ['Group source', 17, r => r.groupOverride ? 'Manual' : 'Automatic'],
  ['Scope source', 21, r => r.categoryOverride ? 'Manual' : r.auto.basis],
  ['Source task ID', 18, r => r.t.task_id],
]

type Relation = { origin: TrackerRow; direction: 'Predecessor' | 'Successor'; link: TrackerLink }
function allLinks(rows: TrackerRow[], notes: string[]) {
  const records: Relation[] = []
  for (const origin of rows) {
    for (const link of origin.preds) records.push({ origin, direction: 'Predecessor', link })
    for (const link of origin.succs) records.push({ origin, direction: 'Successor', link })
  }
  const inView = new Map(rows.map(r => [r.t.task_id, r]))
  return sheet('Links', records, [
    ['Group', 19, x => x.origin.phase],
    ['Activity ID', 21, x => x.origin.t.task_code],
    ['Activity name', 40, x => x.origin.t.task_name],
    ['Direction', 17, x => x.direction],
    ['Linked ID', 21, x => code(x.link)],
    ['Linked activity', 45, x => x.link.task?.task_name || null],
    ['Linked status', 16, x => x.link.task ? activityStatus(x.link.task) : 'Unresolved'],
    ['Type', 9, x => x.link.type],
    ['Lag (h)', 11, x => Number.isFinite(x.link.lag) ? x.link.lag : null],
    ['Linked start', 15, x => date(x.link.task && startDay(x.link.task))],
    ['Linked finish', 15, x => date(x.link.task && finishDay(x.link.task))],
    ['Linked float (h)', 16, x => finite(x.link.task?.total_float_hr_cnt)],
    ['Link status', 17, x => x.link.status],
    ['Gap (h)', 11, x => x.link.gap],
    ['Scope', 22, x => x.origin.area],
    ['Linked group in view', 21, x => inView.get(x.link.id)?.phase || null],
    ['Source task ID', 18, x => x.origin.t.task_id],
    ['Linked task ID', 18, x => x.link.id],
  ], [...notes,
    'Each selected activity lists both directions, including links to work outside the filter. Linked dates and float refer to the adjacent activity.',
    'Driving and non-driving labels come from the source. Potential means a calculated zero working gap. Confirm in P6. Missing values remain blank.',
  ])
}

const earlier = (a: string, b: string) => !a || (b && b < a) ? b : a
const later = (a: string, b: string) => a > b ? a : b

function levelColumns<T>(depth: number, path: (item: T) => string[]): Column<T>[] {
  return Array.from({length: depth}, (_, i) => [
    'Level ' + (i + 1), 28, (row: T) => path(row)[i] || null,
  ] as Column<T>)
}

// Reporting uses the selected version's WBS. An activity with a revised WBS
// remains with its current branch when comparing its own dates.
function hierarchySheets(rows: TrackerRow[], {tree, reference, scope}: TrackerExportContext, notes: string[]): ExcelSheet[] {
  const label = reference === 'bl' ? 'Baseline' : 'Previous'
  const selected = scope ? tree.nodes.get(scope) : null
  if (scope && !selected) throw Error('Choose a WBS node from the selected schedule.')
  const branch = (r: TrackerRow) => tree.nodes.get(tree.byTask.get(r.t.task_id) || '')
  const pathFor = (r: TrackerRow) => branch(r)?.path || r.t.wbs_path || []
  const codePath = (node: WbsBranch | undefined) => {
    if (!node) return null
    const codes = node.trail.map(id => tree.nodes.get(id)?.code || '')
    return codes.some(Boolean) ? codes.map(c => c || '—').join(' / ') : null
  }
  const selection = selected ? selected.path.join(' / ') : 'All WBS branches'
  const hierarchyNotes = [
    ...notes, 'Selected WBS · ' + selection,
    'The current schedule defines the WBS. Group and work category assignments do not change it.',
    'Date variances are reference minus current in calendar days (CD). Negative means later. Missing comparisons stay blank.',
  ]
  const buckets = tree.order.map(id => ({
    node: tree.nodes.get(id)!,
    direct: 0, total: 0, complete: 0, matched: 0, changed: 0,
    start: '', finish: '', startCount: 0, finishCount: 0,
    oldStart: '', newStart: '', oldFinish: '', newFinish: '',
  })).filter(x => !scope || x.node.trail.includes(scope))
  const byNode = new Map(buckets.map(x => [x.node.id, x]))
  for (const r of rows) {
    const node = branch(r)
    if (!node || !byNode.has(node.id)) throw Error('An activity is outside the selected WBS. Refresh the current selection and retry.')
    const ref = r[reference]
    for (const id of node.trail) {
      const x = byNode.get(id)
      if (!x) continue
      x.total++
      if (r.complete) x.complete++
      if (node.id === id) x.direct++
      x.start = earlier(x.start, r.start)
      x.finish = later(x.finish, r.finish)
      if (ref.match !== 'Matched') continue
      x.matched++
      if (ref.wbsChange === 'Changed') x.changed++
      // A start-only or finish-only milestone can contribute to only one pair.
      if (ref.start && r.start && ref.deltaStart !== null) {
        x.startCount++
        x.oldStart = earlier(x.oldStart, ref.start)
        x.newStart = earlier(x.newStart, r.start)
      }
      if (ref.finish && r.finish && ref.deltaFinish !== null) {
        x.finishCount++
        x.oldFinish = later(x.oldFinish, ref.finish)
        x.newFinish = later(x.newFinish, r.finish)
      }
    }
  }
  type Bucket = typeof buckets[number]
  const wbs = sheet<Bucket>('WBS', buckets, [
    ['Level', 10, x => x.node.depth],
    ['WBS code', 20, x => x.node.code || null],
    ['WBS name', 36, x => x.node.name],
    ['Direct activities', 14, x => x.direct],
    ['Total activities', 14, x => x.total],
    ['Completed', 14, x => x.complete],
    ['Earliest start', 16, x => date(x.start)],
    ['Latest finish', 16, x => date(x.finish)],
    ['Matched IDs', 14, x => x.matched],
    ['Changed WBS paths', 16, x => x.changed],
    ['Start pairs', 14, x => x.startCount],
    [label + ' paired start', 18, x => date(x.oldStart)],
    ['Current paired start', 18, x => date(x.newStart)],
    ['Start Δ (CD)', 14, x => days(x.oldStart, x.newStart)],
    ['Finish pairs', 14, x => x.finishCount],
    [label + ' paired finish', 18, x => date(x.oldFinish)],
    ['Current paired finish', 18, x => date(x.newFinish)],
    ['Finish Δ (CD)', 14, x => days(x.oldFinish, x.newFinish)],
    ['WBS path', 60, x => x.node.path.join(' / ')],
    ['WBS code path', 38, x => codePath(x.node)],
    ['WBS ID', 18, x => x.node.id],
    ['Parent WBS ID', 18, x => x.node.parent || null],
    ...levelColumns<Bucket>(tree.depth, x => x.node.path),
  ], [
    ...hierarchyNotes,
    'Direct counts cover only activities assigned to the node. Total counts include all selected descendants. Do not add parent and child totals.',
    'Counts and dates use the active filters. Zero means the branch has no matching work in this view. Earliest start and latest finish include new activities.',
    'Paired starts and finishes use only unique matching activity IDs with the relevant date in both versions. Each comparison uses the same IDs on both sides.',
    'The left and right boundaries can be set by different activities. Drill down in Changes for each activity and its original WBS.',
    ...tree.warnings,
  ])
  const compareColumns = (key: 'bl' | 'ls', title: string): Column<TrackerRow>[] => [
    [title + ' match', 17, r => r[key].match],
    [title + ' start', 16, r => date(r[key].start)],
    [title + ' start Δ (CD)', 17, r => r[key].deltaStart],
    [title + ' finish', 16, r => date(r[key].finish)],
    [title + ' finish Δ (CD)', 17, r => r[key].deltaFinish],
    [title + ' status', 17, r => r[key].status || null],
    [title + ' duration (WD)', 17, r => r[key].duration],
    [title + ' duration change (WD)', 19, r => r[key].durationChange],
    [title + ' WBS change', 17, r => r[key].wbsChange],
    [title + ' WBS', 58, r => r[key].wbs || null],
    [title + ' activity name', 44, r => r[key].task?.task_name || null],
    [title + ' name changed', 18, r => r[key].match === 'Matched' ? yes(r[key].renamed) : null],
    [title + ' type changed', 18, r => r[key].match === 'Matched' ? yes(r[key].typeChanged) : null],
  ]
  const changes = sheet<TrackerRow>('Changes', rows, [
    ['Activity ID', 20, r => r.t.task_code],
    ['Activity name', 46, r => r.t.task_name],
    ['Current WBS', 55, r => pathFor(r).join(' / ') || r.wbs || null],
    ['Current status', 16, r => r.status],
    ['Current start', 16, r => date(r.start)],
    ['Current finish', 16, r => date(r.finish)],
    ['Current duration (WD)', 17, r => r.duration],
    ...compareColumns(reference, label),
    ...compareColumns(reference === 'bl' ? 'ls' : 'bl', reference === 'bl' ? 'Previous' : 'Baseline'),
    ['Group', 21, r => r.phase],
    ['Work category', 21, r => r.area],
    ['Float (WD)', 13, r => r.tf],
    ['Review flags', 36, r => r.flags.join(' · ')],
    ...followUp,
    ['Current WBS ID', 19, r => branch(r)?.id || null],
    ['Current WBS code path', 42, r => codePath(branch(r))],
    ...levelColumns<TrackerRow>(tree.depth, pathFor),
  ], [
    ...hierarchyNotes,
    'Includes every selected activity, including unchanged work and new IDs. The Absent tab lists missing IDs across the full reference schedules.',
    'Duration change is current duration minus reference duration in working days (WD). Positive means longer.',
    'A WBS path change can indicate a rename or a reassignment. Verify it in the source before attributing a delay.',
  ])
  if (Math.max(wbs.headers.length, changes.headers.length) > 16384) throw Error('The WBS exceeds the Excel column limit.')
  return [wbs, changes]
}

export function trackerSheets(rows: TrackerRow[], plan: PhasePlan, absent: Tracker['absent'], notes: string[], headings: string[]=[], context?: TrackerExportContext): ExcelSheet[] {
  const extra = context ? [...hierarchySheets(rows, context, notes), ...(context.extraSheets || [])] : []
  const allocate = tabAllocator(extra.map(s => s.name))
  const groups = groupRows(rows, plan).map(group => ({ ...group, tab: allocate(group.name) }))
  const overview = sheet('Overview', groups.map(({ name, items, tab }) => {
    const next = items.filter(r => r.milestone && !r.complete && r.event).sort((a,b) => a.event.localeCompare(b.event))[0]
    return { name, tab, next, items, ...metrics(items),
      atRisk: items.filter(r => r.delivery && !r.complete && (r.tf ?? 0) < 0).length,
      blocked: items.filter(r => r.action?.state === 'Blocked').length,
    }
  }), [
    ['Group', 23, g => g.name],
    ['Activities', 13, g => g.total],
    ['Completed', 13, g => g.complete],
    ['Completion', 14, g => g.total ? { value: g.complete / g.total, format: 'percent' } : null],
    ...(rows.some(r=>r.area==='OFCI') ? [['OFCI', 11, g => g.ofci] as Column<{ofci:number}>] : []),
    ...(rows.some(r=>r.area==='CFCI') ? [['CFCI', 11, g => g.cfci] as Column<{cfci:number}>] : []),
    ['Deliveries', 14, g => g.delivered + g.outstanding],
    ['Delivered', 13, g => g.delivered],
    ['Open deliveries', 16, g => g.outstanding],
    ['Open deliveries with negative float', 21, g => g.atRisk],
    ['Milestones', 14, g => g.milestones],
    ['Next open milestone', 36, g => g.next?.t.task_name || null],
    ['Next date', 15, g => date(g.next?.event)],
    ['Negative float', 15, g => g.negative],
    ['Later than baseline', 18, g => g.later],
    ['All predecessors complete, unstarted', 23, g => g.waiting],
    ['Blocked actions', 17, g => g.blocked],
    ...headings.map((phrase): Column<{items:TrackerRow[]}> => ['Date · '+phrase, 21, g => {
      const found = g.items.filter(r=>r.t.task_name.toLowerCase().includes(phrase.toLowerCase()))
      return found.length>1 ? found.length+' matches' : date(found[0]?.event)
    }]),
    ['Worksheet', 25, g => g.tab],
  ], [...notes,
    'Grouping by ' + plan.label + '. Counts reflect the current selection. An empty group may have work outside this selection.',
    'Completion is the share of selected activities marked complete. Delivery counts include procurement activities with delivery or shipment wording.',
  ])
  const tabs = groups.map(g => sheet(g.tab, g.items, common, ['Group • ' + g.name, ...notes, ...explanation]))
  const tracker = sheet('Tracker', rows, [
    ['Group', 21, r => r.phase], ...common, ...details,
  ], [...notes, ...explanation, 'New work is compared with the previous schedule when present, otherwise the baseline.'])
  const comparison = sheet('Absent', absent, [
    ['Reference', 16, x => x.from],
    ['Group', 22, x => x.phase],
    ['Activity ID', 21, x => x.task.task_code],
    ['Activity name', 48, x => x.task.task_name],
    ['Reference status', 18, x => activityStatus(x.task)],
    ['Reference start', 17, x => date(startDay(x.task))],
    ['Reference finish', 17, x => date(finishDay(x.task))],
    ['WBS in reference', 52, x => x.task.wbs_path?.join(' / ') || x.task.wbs_name || null],
  ], [
    'Comparison scope covers all reference activities with a unique ID missing from the current schedule, regardless of the current activity filters.',
    'The same activity can appear once per reference. A changed activity ID may also explain an absence.',
    ...notes,
  ])
  return [overview, ...extra, ...tabs, tracker, allLinks(rows, notes), comparison]
}
