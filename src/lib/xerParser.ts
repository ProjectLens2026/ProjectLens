import { discoverUSProject, type USProjectDiscoveryResult } from './construction/projectDiscovery'
import { detectFinalCompletionTarget } from './completionBoundary'
import { sourceDay } from './sourceScheduleDate'

export interface Task {
  task_id: string
  task_code: string
  task_name: string
  status_code: string
  task_type: string
  phys_complete_pct: string
  total_float_hr_cnt: string
  free_float_hr_cnt?: string
  remain_drtn_hr_cnt: string
  target_drtn_hr_cnt: string
  act_drtn_hr_cnt?: string
  driving_path_flag: string
  early_start_date: string
  early_end_date: string
  late_start_date?: string
  late_end_date?: string
  rem_late_start_date?: string
  rem_late_end_date?: string
  restart_date?: string
  reend_date?: string
  expect_end_date?: string
  act_start_date: string
  act_end_date: string
  target_start_date: string
  target_end_date: string
  clndr_id: string
  wbs_id?: string
  cstr_type?: string
  cstr_date?: string
  cstr_type2?: string
  cstr_date2?: string
  duration_type?: string
  complete_pct_type?: string
  suspend_date?: string
  resume_date?: string
  float_path?: string
  float_path_order?: string
  priority_type?: string
  create_date?: string
  update_date?: string
}
export interface Calendar {
  clndr_id: string
  clndr_name: string
  clndr_type: string
  day_hr_cnt: string
  week_hr_cnt: string
  month_hr_cnt?: string
  year_hr_cnt?: string
  proj_id?: string
  base_clndr_id?: string
  default_flag?: string
  clndr_data?: string
}
export interface Relationship {
  proj_id?: string
  pred_proj_id?: string
  task_id: string
  pred_task_id: string
  pred_type: string
  lag_hr_cnt: string
  comments?: string
  float_path?: string
  aref?: string
  arls?: string
}
export interface ActivityCodeType {
  actv_code_type_id: string
  actv_code_type: string
  proj_id: string
  actv_code_type_scope: string
}
export interface TaskActivityCode {
  task_id: string
  actv_code_type_id: string
  actv_code_id: string
  proj_id: string
}
export interface ActivityCodeValue {
  actv_code_id: string
  parent_actv_code_id?: string
  actv_code_type_id: string
  actv_code_name: string
  short_name: string
  seq_num?: string
  total_assignments?: string
}
export interface UserDefinedFieldType {
  udf_type_id: string
  table_name: string
  udf_type_name: string
  udf_type_label: string
  logical_data_type: string
}
export interface UserDefinedFieldValue {
  udf_type_id: string
  fk_id: string
  proj_id?: string
  udf_date?: string
  udf_number?: string
  udf_text?: string
  udf_code_id?: string
}
export interface ProjectCategoryType {
  proj_catg_type_id: string
  proj_catg_type: string
  [key: string]: string
}
export interface ProjectCategoryValue {
  proj_catg_id: string
  proj_catg_type_id: string
  proj_catg_name: string
  [key: string]: string
}
export interface ProjectCategoryAssignment {
  proj_id: string
  proj_catg_type_id: string
  proj_catg_id: string
}
// Day 15 — Trace Logic: lightweight task shape stored for every activity so
// the Trace Logic view can walk predecessor/successor chains without needing
// the full Task record or a re-parse of the XER.
//
// Brick 1 (construction logic) — RAW WBS fields added. These are the schedule's
// own work-breakdown truth, untouched. Building/level/area/system SCOPE is NOT
// derived here — the Step 2 engine infers scope live from wbsPath + activity
// text + codes, so scope inference can improve without a re-upload.
export interface TraceTask {
  task_id: string
  task_code: string
  task_name: string
  status_code: string
  task_type: string
  total_float_hr_cnt: string
  remain_drtn_hr_cnt?: string
  target_drtn_hr_cnt?: string
  driving_path_flag?: string
  early_start_date: string
  early_end_date: string
  act_start_date: string
  act_end_date: string
  target_start_date: string
  target_end_date: string
  clndr_id?: string
  cstr_type?: string
  cstr_date?: string
  cstr_type2?: string
  cstr_date2?: string
  duration_type?: string
  complete_pct_type?: string
  free_float_hr_cnt?: string
  late_start_date?: string
  late_end_date?: string
  rem_late_start_date?: string
  rem_late_end_date?: string
  restart_date?: string
  reend_date?: string
  expect_end_date?: string
  suspend_date?: string
  resume_date?: string
  float_path?: string
  float_path_order?: string
  // raw WBS — source truth, no inference
  wbs_id?: string
  wbs_name?: string
  parent_wbs_id?: string
  wbs_path?: string[]   // full ancestry, project root → leaf
}

// Brick 1 — raw WBS hierarchy node, preserved exactly as the XER has it.
export interface WbsNode {
  wbs_id: string
  wbs_name: string
  parent_wbs_id?: string
  wbs_short_name?: string
  seq_num?: string
  proj_node_flag?: string
  has_duplicate_id?: boolean
  source_order?: number  // stable ordering for tied sequence numbers
  full_path: string[]   // names, project root → this node
}
export interface ParsedXER {
  sourceFormat?: 'PRIMAVERA_XER' | 'MS_PROJECT_XML'
  sourceLabel?: string
  projectName: string
  dataDate: string
  contractEnd: string
  administrativeTermDate?: string
  projectScheduledEnd?: string
  projectedEnd: string
  tasks: Record<string, Task>
  relationships: Relationship[]
  predMap: Record<string, string[]>
  succMap: Record<string, string[]>
  calendars: Record<string, Calendar>
  wbsNodes: Record<string, WbsNode>   // Brick 1 — raw WBS hierarchy
  projectSettings: Record<string, string>   // Raw PROJECT row used for auditable P6 defaults
  scheduleOptions: Record<string, string>   // Raw SCHEDOPTIONS row used for calculation-integrity review
  activityCodeTypes: Record<string, ActivityCodeType>
  activityCodeValues: Record<string, ActivityCodeValue>
  taskActivityCodes: TaskActivityCode[]
  userDefinedFieldTypes: Record<string, UserDefinedFieldType>
  userDefinedFieldValues: UserDefinedFieldValue[]
  projectCategoryTypes: Record<string, ProjectCategoryType>
  projectCategoryValues: Record<string, ProjectCategoryValue>
  projectCategoryAssignments: ProjectCategoryAssignment[]
  nonWorkPeriods: Record<string, string>[]
  tablesPresent: string[]
}
export interface XERAnalysis {
  sourceFormat?: 'PRIMAVERA_XER' | 'MS_PROJECT_XML'
  sourceLabel?: string
  projectName?: string
  totalActivities: number
  complete: number
  inProgress: number
  notStarted: number
  negativeFloat: number
  outOfSequence: OutOfSequence[]
  noTies: Task[]
  longLeadItems: LongLeadItem[]
  shortLeadItems: LongLeadItem[]
  criticalDrivers: Task[]
  ganttActivities: Task[]
  inProgressActivities: Task[]
  milestones: Task[]
  twoWeekLookahead?: Task[]
  notStartedActivities?: Task[]
  finishedActivities?: Task[]
  longestPathActivities?: Task[]
  submittals?: Task[]
  allTasksForPaths?: Task[]  // Day 10 — Multiple Float Paths source data
  traceRelationships?: Relationship[]      // Day 15 — Trace Logic edge list
  traceTasks?: Record<string, TraceTask>   // Day 15 — Trace Logic node dict
  wbsNodes?: Record<string, WbsNode>       // Brick 1 — raw WBS hierarchy
  calendars?: Record<string, Calendar>     // P6 setting / calendar-scope review
  projectSettings?: Record<string, string> // Raw PROJECT defaults from the submitted XER
  scheduleOptions?: Record<string, string> // Raw P6 scheduling options from the submitted XER
  activityCodeTypes?: Record<string, ActivityCodeType> // P6 code dictionaries and scope
  taskActivityCodes?: TaskActivityCode[]              // Activity-code assignments
  activityCodeValues?: Record<string, ActivityCodeValue> // Code names and hierarchy
  userDefinedFieldTypes?: Record<string, UserDefinedFieldType>
  userDefinedFieldValues?: UserDefinedFieldValue[]
  projectCategoryTypes?: Record<string, ProjectCategoryType>
  projectCategoryValues?: Record<string, ProjectCategoryValue>
  projectCategoryAssignments?: ProjectCategoryAssignment[]
  nonWorkPeriods?: Record<string, string>[]
  tablesPresent?: string[]
  healthScore: number
  condition: string
  delayDays: number
  administrativeTermDate?: string
  projectScheduledEnd?: string
  projectedEnd?: string
  dataDate?: string
  projectStartDate?: string
  projectStartSource?: string
  substantialCompletionDate?: string
  substantialCompletionMilestone?: string
  finalCompletionDate?: string
  finalCompletionMilestone?: string
  originalDurationDays?: number
  remainingDurationDays?: number
  actualDurationDays?: number
  durationAtCompletion?: number
  workCompletePct?: number
  completedAtThreshold?: number
  workInProgressCount?: number
  workInProgressAvgPct?: number
  workNotStartedCount?: number
  constructionActivityCount?: number
  excludedFromWorkPctCount?: number
  excludedMilestoneCount?: number
  excludedSubmittalCount?: number
  excludedProcurementCount?: number
  excludedDesignCount?: number
  excludedCloseoutCount?: number
  longLeadTotal?: number
  longLeadAtRisk?: number
  risksDetected?: number
  criticalRisks?: number
  risksCritical?: number
  risksHigh?: number
  risksMedium?: number
  // Phase 4A - deterministic, non-scoring U.S. project discovery result.
  projectDiscovery?: USProjectDiscoveryResult
}
export interface SequenceViolation {
  pred: Task
  relType: string
  relTypeLabel: string
  predDate: string
  succDate: string
  requiredDate: string
  lagHours: number
  varianceDays: number
  description: string
}
export interface OutOfSequence {
  task: Task
  pred: Task
  predecessors: Task[]
  category: string
  violations: SequenceViolation[]
  relType?: string
}
export interface LongLeadItem extends Task {
  durationDays: number
  remainingDays: number
  floatDays: number
  calendarName: string
}
function isProcurementLifecycleActivity(task: Pick<Task, 'task_name' | 'task_code'>): boolean {
  const name = String(task.task_name || '').toUpperCase()
  const code = String(task.task_code || '').toUpperCase()
  const lifecycleLanguage = /\b(PROCUREMENT|PROCURE|PURCHASE|BUYOUT|SUBMITTAL|SHOP DRAWING|RELEASE|DELIVERY|DELIVER|LONG[ -]LEAD|LEAD TIME)\b|FABRICAT|MANUFACTUR/.test(name)
  // Accept PROC only as a separated activity-code token. The former substring
  // match incorrectly classified words and codes that merely contained “PROC”.
  const procurementCode = /(^|[^A-Z0-9])PROC([^A-Z0-9]|$)/.test(code)
  return lifecycleLanguage || procurementCode
}

function isRecognizedStartEndpoint(task: Task): boolean {
  const text = `${task.task_code || ''} ${task.task_name || ''} ${task.task_type || ''}`.toUpperCase()
  return /\b(NTP|NOTICE TO PROCEED|PROJECT START|START PROJECT|START MILESTONE)\b/.test(text)
}

function isRecognizedFinishEndpoint(task: Task): boolean {
  const text = `${task.task_code || ''} ${task.task_name || ''} ${task.task_type || ''}`.toUpperCase()
  return /\b(END PROJECT|PROJECT COMPLETE|FINAL COMPLETION|CONTRACT COMPLETION|FINISH MILESTONE)\b/.test(text)
}
export function hoursToDays(hours: string | number, calendar?: Calendar): number {
  const h = typeof hours === 'string' ? parseFloat(hours || '0') : hours
  if (isNaN(h) || h === 0) return 0
  if (!calendar) return Math.round(h / 8)
  const dayHr = parseFloat(calendar.day_hr_cnt || '8')
  const weekHr = parseFloat(calendar.week_hr_cnt || '40')
  if (weekHr >= 56) return Math.round(h / (weekHr / 7))
  if (weekHr >= 44) return Math.round(h / (weekHr / 6))
  return Math.round(h / dayHr)
}
export function parseXER(content: string): ParsedXER {
  const lines = content.split(/\r?\n/)
  const tablesPresent = new Set<string>()
  let currentTable: string | null = null
  let currentFields: string[] = []
  const tasks: Record<string, Task> = {}
  const relationships: Relationship[] = []
  const calendars: Record<string, Calendar> = {}
  const wbsNodes: Record<string, WbsNode> = Object.create(null)
  let wbsOrder = 0
  let projectSettings: Record<string, string> = {}
  let scheduleOptions: Record<string, string> = {}
  const activityCodeTypes: Record<string, ActivityCodeType> = {}
  const activityCodeValues: Record<string, ActivityCodeValue> = {}
  const taskActivityCodes: TaskActivityCode[] = []
  const userDefinedFieldTypes: Record<string, UserDefinedFieldType> = {}
  const userDefinedFieldValues: UserDefinedFieldValue[] = []
  const projectCategoryTypes: Record<string, ProjectCategoryType> = {}
  const projectCategoryValues: Record<string, ProjectCategoryValue> = {}
  const projectCategoryAssignments: ProjectCategoryAssignment[] = []
  const nonWorkPeriods: Record<string, string>[] = []
  let projectName = ''
  let dataDate = ''
  let projectRows = 0
  let contractEnd = ''
  let administrativeTermDate = ''
  let projectedEnd = ''
  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (line.startsWith('%T')) {
      currentTable = line.split('\t')[1] || ''
      if (currentTable) tablesPresent.add(currentTable)
      currentFields = []
    } else if (line.startsWith('%F')) {
      currentFields = line.split('\t').slice(1)
    } else if (line.startsWith('%R')) {
      const values = line.split('\t').slice(1)
      if (currentTable === 'PROJECT') {
        projectRows++
        if(projectRows>1)throw new Error('This XER contains multiple projects. Export one project at a time from P6 so activities and data dates cannot be mixed.')
        const row: Record<string, string> = {}
        currentFields.forEach((f, i) => row[f] = values[i] || '')
        projectSettings = row
        projectName = row.proj_short_name || ''
        dataDate = sourceDay(row.last_recalc_date)
        // PROJECT.plan_end_date is a P6 administrative/planned project term.
        // It is not evidence of the governing contractual completion date.
        administrativeTermDate = row.plan_end_date || ''
        contractEnd = administrativeTermDate // legacy field retained for stored-analysis compatibility
        projectedEnd = row.scd_end_date || ''
      } else if (currentTable === 'SCHEDOPTIONS') {
        const row: Record<string, string> = {}
        currentFields.forEach((f, i) => row[f] = values[i] || '')
        scheduleOptions = row
      } else if (currentTable === 'ACTVTYPE') {
        const row: Record<string, string> = {}
        currentFields.forEach((f, i) => row[f] = values[i] || '')
        if (row.actv_code_type_id) activityCodeTypes[row.actv_code_type_id] = row as unknown as ActivityCodeType
      } else if (currentTable === 'ACTVCODE') {
        const row: Record<string, string> = {}
        currentFields.forEach((f, i) => row[f] = values[i] || '')
        if (row.actv_code_id) activityCodeValues[row.actv_code_id] = row as unknown as ActivityCodeValue
      } else if (currentTable === 'TASKACTV') {
        const row: Record<string, string> = {}
        currentFields.forEach((f, i) => row[f] = values[i] || '')
        if (row.task_id && row.actv_code_type_id) taskActivityCodes.push(row as unknown as TaskActivityCode)
      } else if (currentTable === 'UDFTYPE') {
        const row: Record<string, string> = {}
        currentFields.forEach((f, i) => row[f] = values[i] || '')
        if (row.udf_type_id) userDefinedFieldTypes[row.udf_type_id] = row as unknown as UserDefinedFieldType
      } else if (currentTable === 'UDFVALUE') {
        const row: Record<string, string> = {}
        currentFields.forEach((f, i) => row[f] = values[i] || '')
        if (row.udf_type_id && row.fk_id && [row.udf_date, row.udf_number, row.udf_text, row.udf_code_id].some(Boolean)) {
          userDefinedFieldValues.push(row as unknown as UserDefinedFieldValue)
        }
      } else if (currentTable === 'PCATTYPE') {
        const row: Record<string, string> = {}
        currentFields.forEach((f, i) => row[f] = values[i] || '')
        const id = row.proj_catg_type_id || row.pcat_type_id
        if (id) projectCategoryTypes[id] = row as unknown as ProjectCategoryType
      } else if (currentTable === 'PCATVAL') {
        const row: Record<string, string> = {}
        currentFields.forEach((f, i) => row[f] = values[i] || '')
        const id = row.proj_catg_id || row.pcat_val_id
        if (id) projectCategoryValues[id] = row as unknown as ProjectCategoryValue
      } else if (currentTable === 'PROJPCAT') {
        const row: Record<string, string> = {}
        currentFields.forEach((f, i) => row[f] = values[i] || '')
        if (row.proj_id) projectCategoryAssignments.push(row as unknown as ProjectCategoryAssignment)
      } else if (currentTable === 'NONWORK') {
        const row: Record<string, string> = {}
        currentFields.forEach((f, i) => row[f] = values[i] || '')
        nonWorkPeriods.push(row)
      } else if (currentTable === 'CALENDAR') {
        const cal: any = {}
        currentFields.forEach((f, i) => cal[f] = values[i] || '')
        calendars[cal.clndr_id] = cal as Calendar
      } else if (currentTable === 'TASK') {
        const task: any = {}
        currentFields.forEach((f, i) => task[f] = values[i] || '')
        tasks[task.task_id] = task as Task
      } else if (currentTable === 'TASKPRED') {
        const rel: any = {}
        currentFields.forEach((f, i) => rel[f] = values[i] || '')
        relationships.push(rel as Relationship)
      } else if (currentTable === 'PROJWBS') {
        // Brick 1 — raw WBS hierarchy, preserved exactly as the XER has it.
        const row: any = {}
        currentFields.forEach((f, i) => row[f] = values[i] || '')
        if (row.wbs_id) {
          // Keep the existing last-record behavior on malformed exports.
          wbsNodes[row.wbs_id] = {
            has_duplicate_id: wbsNodes[row.wbs_id] ? true : undefined,
            wbs_short_name: row.wbs_short_name,
            seq_num: row.seq_num,
            proj_node_flag: row.proj_node_flag,
            source_order: wbsOrder++,
            full_path: [],
            wbs_id: row.wbs_id,
            wbs_name: row.wbs_name || '',
            parent_wbs_id: row.parent_wbs_id || undefined,
          }
        }
      }
    }
  }
  // Walk each ancestry chain once. The project node can point to an EPS
  // parent outside the file. Keep the raw parent for audit and cut only the
  // display path at the project boundary, missing ancestors or a cycle.
  for (const node of Object.values(wbsNodes)) {
    if (node.full_path.length) continue
    const chain: WbsNode[] = []
    const seen = new Set<string>()
    let next: WbsNode | undefined = node
    while (next && !next.full_path.length && !seen.has(next.wbs_id)) {
      chain.push(next)
      seen.add(next.wbs_id)
      next = next.parent_wbs_id && next.proj_node_flag !== 'Y' ? wbsNodes[next.parent_wbs_id] : undefined
    }
    let path = next?.full_path || []
    while (chain.length) {
      const child = chain.pop()!
      path = child.full_path = [...path, child.wbs_name]
    }
  }
  const predMap: Record<string, string[]> = {}
  const succMap: Record<string, string[]> = {}
  for (const r of relationships) {
    if (!predMap[r.task_id]) predMap[r.task_id] = []
    predMap[r.task_id].push(r.pred_task_id)
    if (!succMap[r.pred_task_id]) succMap[r.pred_task_id] = []
    succMap[r.pred_task_id].push(r.task_id)
  }
  const projectScheduledEnd = projectedEnd
  const finalCompletionTarget = detectFinalCompletionTarget(Object.values(tasks))
  projectedEnd = finalCompletionTarget?.date || ''
  return {
    sourceFormat: 'PRIMAVERA_XER', sourceLabel: 'Primavera P6 XER',
    projectName, dataDate, contractEnd, administrativeTermDate, projectScheduledEnd, projectedEnd,
    tasks, relationships, predMap, succMap, calendars, wbsNodes,
    projectSettings, scheduleOptions, activityCodeTypes, activityCodeValues, taskActivityCodes,
    userDefinedFieldTypes, userDefinedFieldValues,
    projectCategoryTypes, projectCategoryValues, projectCategoryAssignments, nonWorkPeriods,
    tablesPresent: Array.from(tablesPresent),
  }
}
export function analyzeXER(parsed: ParsedXER): XERAnalysis {
  const { tasks, relationships, predMap, succMap, calendars, wbsNodes } = parsed
  const taskArr = Object.values(tasks)
  const getCalendar = (t: Task) => calendars[t.clndr_id]
  // ==========================================================================
  // STATUS COUNTS — single source of truth for not-started/complete/in-progress.
  //
  // FIX (Day 7): align the COUNTS with the LISTS shown on the Schedule Filter
  // page. Previously the counts used status_code while the lists used
  // act_start_date / act_end_date / phys_complete_pct heuristics, so a PM
  // would see "100 not started" in a tile but the list would show 80 or 120.
  // Now both come from status_code, which is what P6 itself uses for its
  // "Not Started" and "Completed" activity filters. Result: ControlLens
  // matches P6's filter counts exactly.
  // ==========================================================================
  const complete = taskArr.filter(t => t.status_code === 'TK_Complete').length
  const inProgress = taskArr.filter(t => t.status_code === 'TK_Active').length
  const notStarted = taskArr.filter(t => t.status_code === 'TK_NotStart').length
  const negativeFloat = taskArr.filter(t => {
    const f = parseFloat(t.total_float_hr_cnt || '0')
    return !isNaN(f) && f < 0
  }).length

  // ============================================================================
  // CONSTRUCTION SEQUENCE PROBLEMS — unchanged from v13
  // ============================================================================
  const HOUR_MS = 60 * 60 * 1000
  const DAY_MS = 24 * HOUR_MS
  const dateMs = (s: string | undefined): number | null => {
    if (!s) return null
    const d = new Date(s.replace(' ', 'T'))
    const ms = d.getTime()
    return isNaN(ms) ? null : ms
  }
  const fmtDate = (ms: number): string => {
    const d = new Date(ms)
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
  }
  const relTypeLabel = (predType: string): string => {
    switch (predType) {
      case 'PR_FS': return 'FS'
      case 'PR_SS': return 'SS'
      case 'PR_FF': return 'FF'
      case 'PR_SF': return 'SF'
      default: return predType.replace(/^PR_/, '')
    }
  }
  const oosMap = new Map<string, OutOfSequence>()
  for (const r of relationships) {
    const t = tasks[r.task_id]
    const p = tasks[r.pred_task_id]
    if (!t || !p) continue
    const lagMs = parseFloat(r.lag_hr_cnt || '0') * HOUR_MS
    if (isNaN(lagMs)) continue
    let predAnchorMs: number | null = null
    let succActualMs: number | null = null
    let predAnchorDateStr = ''
    let succActualDateStr = ''
    let kindLabel = ''
    switch (r.pred_type) {
      case 'PR_FS':
        predAnchorMs = dateMs(p.act_end_date)
        succActualMs = dateMs(t.act_start_date)
        predAnchorDateStr = p.act_end_date
        succActualDateStr = t.act_start_date
        kindLabel = 'finished'
        break
      case 'PR_SS':
        predAnchorMs = dateMs(p.act_start_date)
        succActualMs = dateMs(t.act_start_date)
        predAnchorDateStr = p.act_start_date
        succActualDateStr = t.act_start_date
        kindLabel = 'started'
        break
      case 'PR_FF':
        predAnchorMs = dateMs(p.act_end_date)
        succActualMs = dateMs(t.act_end_date)
        predAnchorDateStr = p.act_end_date
        succActualDateStr = t.act_end_date
        kindLabel = 'finished'
        break
      case 'PR_SF':
        predAnchorMs = dateMs(p.act_start_date)
        succActualMs = dateMs(t.act_end_date)
        predAnchorDateStr = p.act_start_date
        succActualDateStr = t.act_end_date
        kindLabel = 'started'
        break
      default:
        continue
    }
    if (predAnchorMs === null || succActualMs === null) continue
    const requiredMs = predAnchorMs + lagMs
    const violated = succActualMs < requiredMs
    if (!violated) continue
    const varianceDays = Math.max(0, Math.round((requiredMs - succActualMs) / DAY_MS))
    const lagHours = lagMs / HOUR_MS
    const relLabel = relTypeLabel(r.pred_type)
    const succAction = (r.pred_type === 'PR_FS' || r.pred_type === 'PR_SS') ? 'started' : 'finished'
    let lagPhrase = ''
    if (lagHours > 0) {
      const lagDays = Math.round(lagHours / 24)
      lagPhrase = ` (${relLabel} + ${lagDays} day lag)`
    } else if (lagHours < 0) {
      const leadDays = Math.round(Math.abs(lagHours) / 24)
      lagPhrase = ` (${relLabel} − ${leadDays} day lead allowed)`
    } else {
      lagPhrase = ` (${relLabel}, no lag)`
    }
    const description =
      `Predecessor ${p.task_code} ${kindLabel} ${predAnchorDateStr?.slice(0, 16) || '—'}, ` +
      `but ${t.task_code} ${succAction} ${succActualDateStr?.slice(0, 16) || '—'} ` +
      `— ${varianceDays} day${varianceDays === 1 ? '' : 's'} too early${lagPhrase}.`
    const violation: SequenceViolation = {
      pred: p,
      relType: r.pred_type,
      relTypeLabel: relLabel,
      predDate: predAnchorDateStr,
      succDate: succActualDateStr,
      requiredDate: fmtDate(requiredMs),
      lagHours,
      varianceDays,
      description,
    }
    let category = 'Other'
    if (t.task_code?.includes('PRO-') || t.task_code?.includes('PROC')) category = 'Procurement'
    else if (t.task_code?.includes('PRE-CON')) category = 'Pre-Construction'
    const existing = oosMap.get(t.task_id)
    if (existing) {
      existing.predecessors.push(p)
      existing.violations.push(violation)
      if (existing.category === 'Other' && category !== 'Other') {
        existing.category = category
      }
    } else {
      oosMap.set(t.task_id, {
        task: t,
        pred: p,
        predecessors: [p],
        category,
        violations: [violation],
        relType: r.pred_type,
      })
    }
  }
  const outOfSequence: OutOfSequence[] = Array.from(oosMap.values())
    .sort((a, b) => (a.task.task_code || '').localeCompare(b.task.task_code || ''))

  // Open-ended logic. Recognized project-start and project-finish milestones
  // are legitimate endpoints and are not counted as missing logic.
  const noTies: Task[] = []
  for (const t of taskArr) {
    if (t.status_code === 'TK_Complete') continue
    const hasPred = predMap[t.task_id]?.length > 0
    const hasSucc = succMap[t.task_id]?.length > 0
    const unauthorizedMissingPred = !hasPred && !isRecognizedStartEndpoint(t)
    const unauthorizedMissingSucc = !hasSucc && !isRecognizedFinishEndpoint(t)
    if (unauthorizedMissingPred || unauthorizedMissingSucc) noTies.push(t)
  }

  // Long lead & short lead. Detection requires explicit procurement-lifecycle
  // language (or a separated PROC code token) plus calendar-aware duration.
  const longLeadItems: LongLeadItem[] = []
  const shortLeadItems: LongLeadItem[] = []
  for (const t of taskArr) {
    if (!isProcurementLifecycleActivity(t)) continue
    const cal = getCalendar(t)
    const durationDays = hoursToDays(t.target_drtn_hr_cnt || '0', cal)
    if (durationDays < 20) continue
    const remainingDays = hoursToDays(t.remain_drtn_hr_cnt || '0', cal)
    const floatDays = hoursToDays(t.total_float_hr_cnt || '0', cal)
    const calendarName = cal?.clndr_name || 'Standard'
    const item: LongLeadItem = { ...t, durationDays, remainingDays, floatDays, calendarName }
    if (durationDays >= 35) longLeadItems.push(item)
    else shortLeadItems.push(item)
  }
  longLeadItems.sort((a, b) => a.floatDays - b.floatDays)
  shortLeadItems.sort((a, b) => a.floatDays - b.floatDays)
  const longLeadTotal = longLeadItems.length
  const longLeadAtRisk = longLeadItems.filter(item => {
    if (item.status_code === 'TK_Complete') return false
    const pct = parseFloat(item.phys_complete_pct || '0')
    if (!isNaN(pct) && pct >= 100) return false
    return item.floatDays <= 14
  }).length

  // Milestones — for dashboard display
  const milestones = taskArr
    .filter(t => {
      const isMilestone = t.task_type === 'TT_FinMile' || t.task_type === 'TT_Mile'
      const upper = (t.task_name || '').toUpperCase()
      const looksMilestone = upper.includes('MILESTONE') || upper.includes('SUBSTANTIAL') ||
                              upper.includes('COMPLETION') || upper.includes('TURNOVER') ||
                              upper.includes('OCCUPANCY') || upper.includes('NTP') ||
                              upper.includes('FINAL') || upper.includes('BENEFICIAL')
      return (isMilestone || looksMilestone) && t.status_code !== 'TK_Complete'
    })
    .sort((a, b) => {
      const fa = a.early_end_date || a.target_end_date || ''
      const fb = b.early_end_date || b.target_end_date || ''
      return fa.localeCompare(fb)
    })
    .slice(0, 10)

  const criticalDrivers = taskArr
    .filter(t => {
      const f = parseFloat(t.total_float_hr_cnt || '999')
      return f <= 0 && t.status_code !== 'TK_Complete'
    })
    .sort((a, b) => {
      const fa = a.early_end_date || a.act_end_date || ''
      const fb = b.early_end_date || b.act_end_date || ''
      return fa.localeCompare(fb)
    })
  const ganttActivities = taskArr
    .filter(t => {
      const f = parseFloat(t.total_float_hr_cnt || '999')
      return f <= 0
    })
    .sort((a, b) => {
      const fa = a.early_end_date || a.act_end_date || a.target_end_date || ''
      const fb = b.early_end_date || b.act_end_date || b.target_end_date || ''
      return fa.localeCompare(fb)
    })
  const inProgressActivities = taskArr
    .filter(t => t.status_code === 'TK_Active')
    .sort((a, b) => parseFloat(a.total_float_hr_cnt || '0') - parseFloat(b.total_float_hr_cnt || '0'))

  // Two-week lookahead — unchanged
  let twoWeekLookahead: Task[] = []
  if (parsed.dataDate) {
    const dataDateObj = new Date(parsed.dataDate.replace(' ', 'T'))
    if (!isNaN(dataDateObj.getTime())) {
      const windowEndMs = dataDateObj.getTime() + 14 * 24 * 60 * 60 * 1000
      const inWindow = (dateStr: string | undefined): boolean => {
        if (!dateStr) return false
        const d = new Date(dateStr.replace(' ', 'T'))
        if (isNaN(d.getTime())) return false
        const ms = d.getTime()
        return ms >= dataDateObj.getTime() && ms <= windowEndMs
      }
      twoWeekLookahead = taskArr
        .filter(t => {
          if (t.status_code === 'TK_Complete') return false
          const startStr = t.early_start_date || t.target_start_date
          const endStr = t.early_end_date || t.target_end_date
          return inWindow(startStr) || inWindow(endStr)
        })
        .sort((a, b) => {
          const aStr = a.early_start_date || a.target_start_date || ''
          const bStr = b.early_start_date || b.target_start_date || ''
          return aStr.localeCompare(bStr)
        })
    }
  }

  // ==========================================================================
  // ACTIVITIES NOT STARTED — Day 7 fix
  //
  // PRIMARY rule: match P6 exactly using status_code === 'TK_NotStart'. P6's
  // "Not Started" filter is status-code-based; the count tile (notStarted)
  // above already uses this. The list now matches.
  //
  // Removed previous restrictions:
  //   - No longer filtering on empty act_start_date (status_code already does that)
  //   - No longer filtering on phys_complete_pct === 0 (same)
  //   - No longer excluding milestones — P6 includes them in the filter and
  //     PMs need to see "Not Started" milestones (NTP, key dates, etc.)
  //
  // Sort by planned start ascending — soonest-due-to-start at the top.
  // ==========================================================================
  const notStartedActivities = taskArr
    .filter(t => t.status_code === 'TK_NotStart')
    .sort((a, b) => {
      const aStr = a.early_start_date || a.target_start_date || ''
      const bStr = b.early_start_date || b.target_start_date || ''
      return aStr.localeCompare(bStr)
    })

  // ==========================================================================
  // ACTIVITIES FINISHED — Day 7 fix
  //
  // PRIMARY rule: match P6 exactly using status_code === 'TK_Complete'. The
  // count tile (complete) above already uses this; the list now matches.
  //
  // Removed previous restrictions:
  //   - No longer filtering on populated act_end_date (status_code is canonical)
  //   - No longer excluding milestones — P6 includes them; PMs need to see
  //     completed milestones (NTP achieved, key dates hit, etc.)
  //
  // Sort by actual finish DESCENDING — most recently completed at the top.
  // ==========================================================================
  const finishedActivities = taskArr
    .filter(t => t.status_code === 'TK_Complete')
    .sort((a, b) => {
      const aStr = a.act_end_date || ''
      const bStr = b.act_end_date || ''
      return bStr.localeCompare(aStr)
    })

  // ==========================================================================
  // LONGEST PATH — Day 7 review
  //
  // Primary rule unchanged: activities flagged by P6 via driving_path_flag='Y'.
  // P6 only populates this when Schedule > Options > "Calculate longest path"
  // is enabled. If the XER lacks any flagged activities, fall back to
  // criticalDrivers (float ≤ 0, not complete) — the closest analog that
  // works on every schedule. No completion filter on the primary list since
  // P6's longest path can include completed activities at the start.
  // ==========================================================================
  const flaggedLongest = taskArr.filter(t => t.driving_path_flag === 'Y')
  const longestPathActivities = (flaggedLongest.length > 0 ? flaggedLongest : criticalDrivers)
    .slice()
    .sort((a, b) => {
      const aStr = a.early_start_date || a.target_start_date || a.act_start_date || ''
      const bStr = b.early_start_date || b.target_start_date || b.act_start_date || ''
      return aStr.localeCompare(bStr)
    })

  // SUBMITTALS — unchanged
  const SUBMIT_RX = /SUBMIT(?:TAL)?/i
  const APPROVAL_RX = /REVIEW|APPROVE|APPROVAL/i
  const submittalsMap = new Map<string, Task>()
  for (const t of taskArr) {
    if (t.status_code === 'TK_Complete') continue
    const name = t.task_name || ''
    if (!SUBMIT_RX.test(name)) continue
    submittalsMap.set(t.task_id, t)
    const successorIds = succMap[t.task_id] || []
    for (const succId of successorIds) {
      const succ = tasks[succId]
      if (!succ) continue
      if (succ.status_code === 'TK_Complete') continue
      const succName = succ.task_name || ''
      if (APPROVAL_RX.test(succName)) {
        submittalsMap.set(succ.task_id, succ)
      }
    }
  }
  const submittals = Array.from(submittalsMap.values()).sort((a, b) => {
    return parseFloat(a.total_float_hr_cnt || '0') - parseFloat(b.total_float_hr_cnt || '0')
  })

  // ==========================================================================
  // Contract delay is calculated later from the project control basis and the
  // explicit Final Completion / End Project milestone. PROJECT plan/scd dates
  // are metadata and must never create a contractual delay signal.
  // ==========================================================================
  let delayDays = 0

  // Health score
  let healthScore = 100
  if (delayDays > 0) healthScore -= Math.min(50, delayDays / 3)
  healthScore -= Math.min(20, (negativeFloat / taskArr.length) * 30)
  healthScore -= Math.min(15, (outOfSequence.length / 10))
  healthScore -= Math.min(10, noTies.length * 2)
  healthScore = Math.max(0, Math.round(healthScore))
  let condition = 'Stable'
  if (healthScore < 40) condition = 'Recovery Required'
  else if (healthScore < 60) condition = 'Attention Needed'
  else if (healthScore < 80) condition = 'Monitor Closely'

  // Key dates — unchanged
  function findMilestoneByKeywords(keywords: string[]) {
    return taskArr.find(t => {
      const upper = (t.task_name || '').toUpperCase()
      const isMilestone = t.task_type === 'TT_FinMile' || t.task_type === 'TT_Mile' || t.task_type === 'TT_StartMile'
      return isMilestone && keywords.some(k => upper.includes(k))
    })
  }
  const ntpMilestone = findMilestoneByKeywords(['NTP', 'NOTICE TO PROCEED', 'PROJECT START', 'START DATE'])
  const projectStartDate = ntpMilestone?.early_start_date || ntpMilestone?.target_start_date ||
    ntpMilestone?.act_start_date ||
    taskArr.reduce((earliest, t) => {
      const start = t.early_start_date || t.target_start_date || t.act_start_date
      if (!start) return earliest
      if (!earliest) return start
      return start < earliest ? start : earliest
    }, '' as string)
  const projectStartSource = ntpMilestone ? `NTP Milestone (${ntpMilestone.task_code})` : 'Earliest Activity'
  const substMilestone = findMilestoneByKeywords(['SUBSTANTIAL', 'BENEFICIAL', 'BOD', 'BENEFICIAL OCCUPANCY'])
  const substantialDate = substMilestone?.early_end_date || substMilestone?.target_end_date
  const finalCompletionTarget = detectFinalCompletionTarget(taskArr)
  const finalMilestone = finalCompletionTarget?.task as Task | undefined
  const finalDate = finalCompletionTarget?.date
  const calcCalendarDays = (start: string | undefined, end: string | undefined): number => {
    if (!start || !end) return 0
    const s = new Date(start.replace(' ', 'T'))
    const e = new Date(end.replace(' ', 'T'))
    if (isNaN(s.getTime()) || isNaN(e.getTime())) return 0
    return Math.max(0, Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)))
  }
  const planStart = projectStartDate
  const planEnd = parsed.contractEnd
  const forecastEnd = finalDate || ''
  const dataDateStr = parsed.dataDate
  const originalDurationDays = calcCalendarDays(planStart, planEnd)
  const actualDurationDays = calcCalendarDays(planStart, dataDateStr)
  const remainingDurationDays = calcCalendarDays(dataDateStr, forecastEnd)
  const durationAtCompletion = calcCalendarDays(planStart, forecastEnd)

  // Work % Complete — unchanged
  const SUBMITTAL_KW = ['SUBMIT', 'SUBMITTAL', 'REVIEW', 'APPROVAL', 'APPROVE']
  const PROCUREMENT_KW = ['PROC', 'PRO-', 'FABRICAT', 'DELIVER', 'PROCURE', 'LONG LEAD', 'LEAD TIME']
  const DESIGN_KW = ['DESIGN', 'ENGINEERING', 'ENG-', 'DWG', 'DRAWING']
  const CLOSEOUT_KW = ['CLOSEOUT', 'CLOSE OUT', 'PUNCH LIST', 'TURNOVER', 'FINAL ACCEPTANCE', 'COMMISSION', 'COMMISSIONING', 'WARRANTY', 'PCD']
  const classifyForWorkPct = (t: Task): 'milestone' | 'submittal' | 'procurement' | 'design' | 'closeout' | null => {
    if (t.task_type === 'TT_Mile' || t.task_type === 'TT_FinMile' || t.task_type === 'TT_StartMile') {
      return 'milestone'
    }
    const upper = (t.task_name || '').toUpperCase() + ' ' + (t.task_code || '').toUpperCase()
    if (SUBMITTAL_KW.some(k => upper.includes(k))) return 'submittal'
    if (PROCUREMENT_KW.some(k => upper.includes(k))) return 'procurement'
    if (DESIGN_KW.some(k => upper.includes(k))) return 'design'
    if (CLOSEOUT_KW.some(k => upper.includes(k))) return 'closeout'
    return null
  }
  let sumEffective = 0
  let completedAtThreshold = 0
  let inProgressSum = 0
  let workInProgressCount = 0
  let workNotStartedCount = 0
  let constructionActivityCount = 0
  let excludedMilestoneCount = 0
  let excludedSubmittalCount = 0
  let excludedProcurementCount = 0
  let excludedDesignCount = 0
  let excludedCloseoutCount = 0
  for (const t of taskArr) {
    const exclusion = classifyForWorkPct(t)
    if (exclusion) {
      if (exclusion === 'milestone') excludedMilestoneCount += 1
      else if (exclusion === 'submittal') excludedSubmittalCount += 1
      else if (exclusion === 'procurement') excludedProcurementCount += 1
      else if (exclusion === 'design') excludedDesignCount += 1
      else if (exclusion === 'closeout') excludedCloseoutCount += 1
      continue
    }
    constructionActivityCount += 1
    const pctRaw = parseFloat(t.phys_complete_pct || '0')
    const pct = isNaN(pctRaw) ? 0 : pctRaw
    const isDone = t.status_code === 'TK_Complete' || pct >= 80
    if (isDone) {
      sumEffective += 100
      completedAtThreshold += 1
    } else if (pct > 0) {
      sumEffective += pct
      inProgressSum += pct
      workInProgressCount += 1
    } else {
      workNotStartedCount += 1
    }
  }
  const workCompletePct = constructionActivityCount > 0
    ? sumEffective / constructionActivityCount
    : 0
  const workInProgressAvgPct = workInProgressCount > 0 ? inProgressSum / workInProgressCount : 0
  const excludedFromWorkPctCount =
    excludedMilestoneCount + excludedSubmittalCount + excludedProcurementCount +
    excludedDesignCount + excludedCloseoutCount

  // Risks Detected — unchanged
  const floatDaysOf = (t: Task): number => {
    const cal = getCalendar(t)
    return hoursToDays(t.total_float_hr_cnt || '0', cal)
  }
  let risksCritical = 0
  let risksHigh = 0
  let risksMedium = 0
  for (const t of taskArr) {
    if (t.status_code === 'TK_Complete') continue
    const floatHr = parseFloat(t.total_float_hr_cnt || '999')
    if (isNaN(floatHr)) continue
    if (floatHr < 0) {
      risksCritical += 1
    } else if (floatHr === 0) {
      risksHigh += 1
    } else {
      const fDays = floatDaysOf(t)
      if (fDays >= 1 && fDays <= 7) {
        risksMedium += 1
      }
    }
  }
  const risksDetected = risksCritical + risksHigh + risksMedium
  const criticalRisks = risksCritical

  // Day 10 — Multiple Float Paths needs all activities with their float
  // values to compute multiple ranked paths client-side. Include all
  // non-complete activities with float ≤ 30 days (covers any threshold up
  // to 30). Lightweight subset of Task fields only.
  const allTasksForPaths: any[] = taskArr
    .filter(t => t.status_code !== 'TK_Complete')
    .filter(t => {
      const f = parseFloat(t.total_float_hr_cnt || '999')
      return f <= 30 * 8  // ≤ 30 days
    })
    .map(t => ({
      task_id: t.task_id,
      task_code: t.task_code,
      task_name: t.task_name,
      status_code: t.status_code,
      task_type: t.task_type,
      phys_complete_pct: t.phys_complete_pct,
      total_float_hr_cnt: t.total_float_hr_cnt,
      remain_drtn_hr_cnt: t.remain_drtn_hr_cnt,
      target_drtn_hr_cnt: t.target_drtn_hr_cnt,
      early_start_date: t.early_start_date,
      early_end_date: t.early_end_date,
      target_start_date: t.target_start_date,
      target_end_date: t.target_end_date,
      clndr_id: t.clndr_id,
      cstr_type: t.cstr_type,
      cstr_date: t.cstr_date,
      cstr_type2: t.cstr_type2,
      cstr_date2: t.cstr_date2,
      duration_type: t.duration_type,
      complete_pct_type: t.complete_pct_type,
      free_float_hr_cnt: t.free_float_hr_cnt,
      late_start_date: t.late_start_date,
      late_end_date: t.late_end_date,
      rem_late_start_date: t.rem_late_start_date,
      rem_late_end_date: t.rem_late_end_date,
      restart_date: t.restart_date,
      reend_date: t.reend_date,
      expect_end_date: t.expect_end_date,
      suspend_date: t.suspend_date,
      resume_date: t.resume_date,
      float_path: t.float_path,
      float_path_order: t.float_path_order,
      act_start_date: t.act_start_date,
      act_end_date: t.act_end_date,
    }))

  // Day 15 — Trace Logic: lightweight dict of ALL tasks (incl. complete),
  // keyed by task_id, so the Trace Logic view can walk pred/succ chains
  // without re-parsing the XER. The relationships array is passed through
  // as the edge list.
  const traceTasks: Record<string, TraceTask> = {}
  for (const t of taskArr) {
    const wnode = t.wbs_id ? wbsNodes[t.wbs_id] : undefined
    traceTasks[t.task_id] = {
      restart_date: t.restart_date,
      reend_date: t.reend_date,
      late_start_date: t.late_start_date,
      late_end_date: t.late_end_date,
      free_float_hr_cnt: t.free_float_hr_cnt,
      task_id: t.task_id,
      task_code: t.task_code,
      task_name: t.task_name,
      status_code: t.status_code,
      task_type: t.task_type,
      total_float_hr_cnt: t.total_float_hr_cnt,
      remain_drtn_hr_cnt: t.remain_drtn_hr_cnt,
      target_drtn_hr_cnt: t.target_drtn_hr_cnt,
      driving_path_flag: t.driving_path_flag,
      early_start_date: t.early_start_date,
      early_end_date: t.early_end_date,
      act_start_date: t.act_start_date,
      act_end_date: t.act_end_date,
      target_start_date: t.target_start_date,
      target_end_date: t.target_end_date,
      clndr_id: t.clndr_id,
      cstr_type: t.cstr_type,
      cstr_date: t.cstr_date,
      cstr_type2: t.cstr_type2,
      cstr_date2: t.cstr_date2,
      duration_type: t.duration_type,
      complete_pct_type: t.complete_pct_type,
      float_path: t.float_path,
      float_path_order: t.float_path_order,
      // Brick 1 — raw WBS truth (no inference)
      wbs_id: t.wbs_id,
      wbs_name: wnode?.wbs_name,
      parent_wbs_id: wnode?.parent_wbs_id,
      wbs_path: wnode?.full_path,
    }
  }

  // Phase 4A - discover project nature and select reference scaffolds before
  // later rules judge sequencing. This output is persisted with the analysis,
  // but it does not alter health/readiness scores or emit findings.
  const projectDiscovery = discoverUSProject({
    projectName: parsed.projectName,
    traceTasks,
    traceRelationships: relationships,
    wbsNodes,
  })

  return {
    sourceFormat: parsed.sourceFormat || 'PRIMAVERA_XER',
    sourceLabel: parsed.sourceLabel || 'Primavera P6 XER',
    projectName: parsed.projectName,
    totalActivities: taskArr.length,
    complete, inProgress, notStarted, negativeFloat,
    outOfSequence, noTies,
    longLeadItems, shortLeadItems,
    criticalDrivers, ganttActivities, inProgressActivities,
    milestones,
    twoWeekLookahead,
    notStartedActivities,
    finishedActivities,
    longestPathActivities,
    submittals,
    allTasksForPaths,  // Day 10
    traceRelationships: relationships,  // Day 15 — Trace Logic
    traceTasks,                          // Day 15 — Trace Logic
    wbsNodes,                            // Brick 1 — raw WBS hierarchy
    calendars,                           // P6 schedule-quality settings
    projectSettings: parsed.projectSettings,
    scheduleOptions: parsed.scheduleOptions,
    activityCodeTypes: parsed.activityCodeTypes,
    activityCodeValues: parsed.activityCodeValues,
    taskActivityCodes: parsed.taskActivityCodes,
    userDefinedFieldTypes: parsed.userDefinedFieldTypes,
    userDefinedFieldValues: parsed.userDefinedFieldValues,
    projectCategoryTypes: parsed.projectCategoryTypes,
    projectCategoryValues: parsed.projectCategoryValues,
    projectCategoryAssignments: parsed.projectCategoryAssignments,
    nonWorkPeriods: parsed.nonWorkPeriods,
    tablesPresent: parsed.tablesPresent,
    healthScore, condition, delayDays,
    administrativeTermDate: parsed.administrativeTermDate || parsed.contractEnd,
    projectScheduledEnd: parsed.projectScheduledEnd || parsed.projectedEnd,
    projectedEnd: finalDate,
    dataDate: parsed.dataDate,
    projectStartDate, projectStartSource,
    substantialCompletionDate: substantialDate,
    substantialCompletionMilestone: substMilestone?.task_code,
    finalCompletionDate: finalDate,
    finalCompletionMilestone: finalMilestone?.task_code,
    originalDurationDays, remainingDurationDays, actualDurationDays, durationAtCompletion,
    workCompletePct,
    completedAtThreshold,
    workInProgressCount,
    workInProgressAvgPct,
    workNotStartedCount,
    constructionActivityCount,
    excludedFromWorkPctCount,
    excludedMilestoneCount,
    excludedSubmittalCount,
    excludedProcurementCount,
    excludedDesignCount,
    excludedCloseoutCount,
    longLeadTotal,
    longLeadAtRisk,
    risksDetected,
    criticalRisks,
    risksCritical,
    risksHigh,
    risksMedium,
    projectDiscovery,
  }
}
