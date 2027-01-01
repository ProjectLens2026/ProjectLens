import { criticalRule, dayOffset } from './projectDashboard'
import { activityStatus, buildTracker, days, isMilestone, trackerTasks } from './projectTracker'
import { sourceDay } from './sourceScheduleDate'
import { compareScheduleVersions } from './versionBrowser'
import type { ScheduleVersion } from './projectStore'
import type { XERAnalysis } from './xerParser'

// Narrow schedule_versions projection. The legacy manual date is only a flag
// to avoid treating an override as the data date from the schedule file.
export interface PortfolioVersion {
  id: string
  project_id: string
  data_date: string | null
  schedule_type: string | null
  sequence_number: number | null
  projected_end: string | null
  uploaded_at: string | null
  version_label: string | null
  file_name: string | null
  analysis_path: string | null
  archived_at?: string | null
  deleted_at?: string | null
  manual_date?: string | null
}

export interface PortfolioSchedule {
  current: PortfolioVersion | null
  baseline: PortfolioVersion | null
  previous: PortfolioVersion | null
  baselineSource: 'assigned' | 'historical' | 'none' | 'unavailable' | 'current'
  vsBaseline: number | null
  vsPrevious: number | null
}

const isBase = (v: PortfolioVersion) => v.schedule_type === 'baseline' || v.schedule_type === 'rebaseline'

function orderKey(v: PortfolioVersion): ScheduleVersion {
  return {
    id: v.id,
    dataDate: v.data_date || undefined,
    sequenceNumber: v.sequence_number ?? undefined,
    uploadedAt: v.uploaded_at || '',
    fileName: v.file_name || '',
    analysis: null,
  }
}

// Use the same ordering as Versions & uploads. Compare recorded projected
// ends in calendar days, positive for later. Unknown finishes stay unknown.
export function portfolioSchedule(
  rows: readonly PortfolioVersion[],
  assignedId: string | null | undefined,
): PortfolioSchedule {
  const project = rows[0]?.project_id
  const seen = new Set<string>()
  const versions: PortfolioVersion[] = []
  for (const v of rows) {
    if (!project || v.project_id !== project) throw new Error('Expected versions from a single project.')
    if (!v.id || v.archived_at || v.deleted_at || v.schedule_type === 'fragnet' || seen.has(v.id)) continue
    seen.add(v.id)
    versions.push({
      ...v,
      data_date: v.manual_date ? null : sourceDay(v.data_date) || null,
      projected_end: sourceDay(v.projected_end) || null,
    })
  }
  versions.sort((a, b) => compareScheduleVersions(orderKey(a), orderKey(b)))
  const current = versions[0] || null
  const earlier = versions.slice(1)
  // Never silently substitute a different baseline if the control record
  // failed to load or points to a version the user cannot access.
  const baseline =
    assignedId === undefined
      ? null
      : (assignedId ? earlier.find((v) => v.id === assignedId) : earlier.find(isBase)) || null
  const baselineSource =
    assignedId === undefined
      ? 'unavailable'
      : assignedId && assignedId === current?.id
        ? 'current'
        : assignedId
          ? baseline
            ? 'assigned'
            : 'unavailable'
          : baseline
            ? 'historical'
            : current && isBase(current)
              ? 'current'
              : 'none'
  const previous = earlier.find((v) => !isBase(v) && v.id !== assignedId) || null
  const variance = (ref: PortfolioVersion | null) => days(current?.projected_end || '', ref?.projected_end || '')
  return {
    current,
    baseline,
    previous,
    baselineSource,
    vsBaseline: variance(baseline),
    vsPrevious: variance(previous),
  }
}

export interface PortfolioMilestone {
  id: string
  code: string
  name: string
  date: string
  critical: boolean | null
}

export interface PortfolioMilestones {
  next: PortfolioMilestone | null
  upcoming: PortfolioMilestone[]
  undated: number
}

// The abbreviated analysis.milestones list can omit open milestones. Read
// detailed tasks, and keep the dashboard's own calendar and critical rules.
export function portfolioMilestones(
  analysis: XERAnalysis | null | undefined,
  today: string,
): PortfolioMilestones | null {
  if (!analysis || !today || sourceDay(today) !== today) return null
  const tasks = trackerTasks(analysis)
  if (!tasks.length || tasks.length < analysis.totalActivities) return null
  const open = tasks.filter((t) => isMilestone(t) && activityStatus(t) !== 'Completed')
  const { rows } = buildTracker({
    analysis,
    tasks: open,
    plan: { label: 'Project', names: ['Whole project'] },
    network: new Map(),
  })
  const rule = criticalRule(analysis)
  const end = dayOffset(today, 20)
  const items: PortfolioMilestone[] = []
  let undated = 0
  for (const r of rows) {
    if (!r.event) {
      undated++
      continue
    }
    if (r.event < today) continue
    const t = r.t
    items.push({
      id: t.task_id,
      code: t.task_code || '',
      name: t.task_name || t.task_code || t.task_id,
      date: r.event,
      critical: rule.known(r) ? rule.check(r) : null,
    })
  }
  items.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      Number(b.critical) - Number(a.critical) ||
      a.code.localeCompare(b.code) ||
      a.id.localeCompare(b.id),
  )
  return { next: items[0] || null, upcoming: items.filter((m) => m.date <= end), undated }
}
