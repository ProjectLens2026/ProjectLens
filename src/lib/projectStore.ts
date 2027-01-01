// Project storage layer — IndexedDB-backed.
// (header comment unchanged — see prior version for details)

import type { EvmData } from './evm'
import { analysisDataDate, versionDataDate } from './sourceScheduleDate'
import {
  type ScheduleType,
  type DateSnapshot,
  formatNtpForLabel,
  generateVersionLabel,
  getNextSequenceNumber,
  buildDateSnapshot,
  autoGenerateProjectId,
  findDataDateDuplicates,
} from './versionLabeler'

// v15 — Supabase data layer. Reads on hydrate, writes on createProject /
// addVersionToProject. IndexedDB stays as a local mirror for offline use
// and as a safety net if Supabase is unreachable.
import {
  loadProjectsFromSupabase,
  loadVersionAnalysisFromSupabase,
  insertProjectToSupabase,
  addVersionToSupabase,
  updateProjectContractDatesInSupabase,
  updateProjectControlBasisInSupabase,
  saveTrackerFieldsInSupabase,
  updateProjectEvmInSupabase,
  updateProjectStatusInSupabase,
  deleteProjectFromSupabase,
  deleteVersionFromSupabase,
  softDeleteVersionInSupabase,
  restoreVersionInSupabase,
  renameProjectInSupabase,
  moveVersionInSupabase,
  saveLifecycleChange,
} from './supabase/db'
import { createClient } from './supabase/client'

// =============================================================================
// Project status — 5-state model.
// Active (default), Completed, On Hold, Archived, Deleted.
//
// • Active/Completed/On Hold/Archived are user-pickable from the ⋮ menu.
// • "Deleted" is set automatically when the user clicks Delete (soft delete).
//   Restore brings it back to Active. Permanent removal happens from the
//   Deleted Items page via permanentlyDeleteProject().
// =============================================================================

export type ProjectStatus = 'Active' | 'Completed' | 'On Hold' | 'Archived' | 'Deleted'

// =============================================================================
// Contract dates — manual PM entries (added 2026-05-21).
//
// LAYER 1 (project-level, ContractDates):
//   Sticky across versions. PM enters NTP + Original Contract Completion on
//   first upload. On subsequent uploads, these pre-fill from the project
//   but remain editable.
//
// LAYER 2 (version-level, VersionDates):
//   Per-version values. Time Extension defaults to 0, editable each upload.
//   Revised Contract Completion auto-calculates as
//       (Original Contract Completion + Time Extension days)
//   but PM can override to a specific date.
//   manualDataDate is optional — if blank, the XER's data date is used.
//
// Where they flow to:
//   - Executive Dashboard reads these first, falls back to XER analyzer
//     fields when missing (handles legacy projects with no manual dates).
//   - Durations on the dashboard use these as the source of truth.
// =============================================================================
export interface ContractMilestone {
  id: string
  name: string
  acronym?: string                    // Displayed as Full Milestone Name (ACRONYM)
  aliases?: string[]                  // Alternate XER names accepted for this project only
  mappedActivityCode?: string         // User-confirmed Activity ID; exact match, no name fallback
  requiredWeekday?: string            // 0=Sunday ... 6=Saturday; blank means unrestricted
  date: string                         // ISO date (YYYY-MM-DD)
  type?:
    | 'INTERIM_CONTRACT'
    | 'PHASE_TURNOVER'
    | 'BENEFICIAL_OCCUPANCY'
    | 'COMMISSIONING_IST'
    | 'UTILITY_POWER'
    | 'OWNER_FURNISHED'
    | 'OTHER'
  phaseOrArea?: string
  sourceReference?: string
  isApprovalGate?: boolean
  currentDate?: string                  // Authorized date after approved modifications
  predecessorMilestoneId?: string       // Optional customer-defined sequence rule
  minimumSeparationDays?: number        // Target must follow predecessor by at least this many days
  separationDayBasis?: 'CALENDAR_DAYS' | 'WORKING_DAYS'
}

export interface ContractDates {
  ntp?: string                          // ISO date (YYYY-MM-DD)
  originalContractCompletion?: string   // ISO date (YYYY-MM-DD)
  administrativeTermDate?: string       // P6/administrative term; never used to calculate contractual delay
  // NEW (Day 5, v2) — manual Substantial Completion date.
  // Displayed on the dashboard alongside the XER-detected Substantial
  // Completion milestone, so PMs can compare what the contract says
  // (manual) vs what the schedule shows (auto-detected from milestone
  // name keywords like SUBSTANTIAL / BENEFICIAL OCCUPANCY).
  // Sticky at the project level — pre-fills on subsequent version uploads.
  substantialCompletion?: string        // ISO date (YYYY-MM-DD)
  // Contractually required interim milestones or phased completion dates.
  // Stored with the project basis so later schedule reviews can compare the
  // submitted XER against the dates the contract actually requires.
  contractMilestones?: ContractMilestone[]
  approvedTimeExtensionDays?: number    // Net approved days affecting Final Completion
  currentSubstantialCompletion?: string // Authorized current date after approved modifications
  currentFinalCompletion?: string       // Authorized current date after approved modifications
}

export interface VersionDates {
  timeExtensionDays: number             // default 0
  revisedContractCompletion?: string    // ISO date — calc'd or manually overridden
  manualDataDate?: string               // optional, XER data date used if blank
}

export type ScheduleRequirementsProfile =
  | 'NOT_SET'
  | 'UFGS_01_32_01_00_10'
  | 'OWNER_DATA_CENTER' // Legacy stored value; UI normalizes this to CUSTOM.
  | 'CUSTOM'

export interface ScheduleRequirementsBasis {
  profile: ScheduleRequirementsProfile
  specificationSection?: string
  specificationEdition?: string
  deliveryMethod?: 'NOT_SET' | 'DESIGN_BID_BUILD' | 'DESIGN_BUILD' | 'CM_AT_RISK' | 'OTHER'
  schedulingSoftware?: 'NOT_SET' | 'PRIMAVERA_P6' | 'MICROSOFT_PROJECT' | 'EITHER' | 'OTHER'
  updateFrequency?: 'NOT_SET' | 'MONTHLY' | 'BIWEEKLY' | 'WEEKLY' | 'CUSTOM'
  preliminaryScheduleRequired: boolean
  initialScheduleRequired: boolean
  periodicUpdatesRequired: boolean
  recoveryScheduleRequired: boolean
  timeImpactAnalysisRequired: boolean
  costLoadedRequired: boolean
  resourceLoadedRequired: boolean
  sdefRequired: boolean
  narrativeRequired: boolean
  maxActivityDurationDays?: number
  longLeadThresholdDays?: number
  reviewApprovalDuration?: number
  reviewApprovalDurationBasis?: 'NOT_SET' | 'CALENDAR_DAYS' | 'WORKING_DAYS'
  saturdayWorkPolicy?: 'NOT_SET' | 'PROHIBITED' | 'ALLOWED'
  weatherCalendarPolicy?: 'NOT_SET' | 'REQUIRED' | 'NOT_REQUIRED'
  procurementCalendarBasis?: 'NOT_SET' | 'SEVEN_DAY' | 'PROJECT_SPECIFIC'
  notes?: string
}

export interface P6SettingsBasis {
  profile: 'NOT_SET' | 'UFGS_2026' | 'OWNER_DATA_CENTER_013200' | 'PROJECT_SPECIFIC' // Legacy owner value is normalized on load.
  activityCodesProjectLevel: boolean
  calendarsProjectLevel: boolean
  durationType: 'NOT_SET' | 'FIXED_DURATION_AND_UNITS' | 'FIXED_DURATION_AND_UNITS_TIME' | 'PROJECT_SPECIFIC'
  percentCompleteType: 'NOT_SET' | 'PHYSICAL' | 'PROJECT_SPECIFIC'
  hoursPerDay?: number
  hoursPerWeek?: number
  hoursPerMonth?: number
  hoursPerYear?: number
  criticalActivities: 'NOT_SET' | 'LONGEST_PATH' | 'TOTAL_FLOAT' | 'PROJECT_SPECIFIC'
  progressedActivities: 'NOT_SET' | 'RETAINED_LOGIC' | 'PROGRESS_OVERRIDE' | 'ACTUAL_DATES' | 'PROJECT_SPECIFIC'
  negativeLagsAllowed: boolean
  startToFinishAllowed: boolean
  finishToStartLagsAllowed?: boolean
  maxPositiveLagDays?: number
  hardConstraintsAllowed?: boolean
  nonContractConstraintsAllowed?: boolean
  constraintExceptionReference?: string // Governing reference for permitted non-contract constraints
  externalRelationshipsAllowed?: boolean
  expectedFinishDatesRequired?: boolean
  floatBasedOnProjectFinish?: boolean
  maxActivityIdLength?: number
  verbNounActivityNames: boolean
  commonCalendarEndTime: boolean
  notes?: string
}

export interface ProjectPhaseBasis {
  id: string
  name: string
  sequence: number
  description?: string
  turnoverMilestoneId?: string
}

export interface TimeModificationBasis {
  id: string
  referenceNumber: string
  title: string
  type: 'CONTRACT_MODIFICATION' | 'CHANGE_ORDER' | 'TIME_IMPACT_ANALYSIS' | 'ADMINISTRATIVE' | 'OTHER'
  status: 'PENDING' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN'
  target: 'SUBSTANTIAL_COMPLETION' | 'FINAL_COMPLETION' | 'BOTH' | 'INTERIM_MILESTONE'
  milestoneId?: string
  submittedDate?: string
  approvalDate?: string
  requestedDays?: number
  approvedDays?: number
  approvedRevisedDate?: string
  sourceReference?: string
  notes?: string
}

export interface ProjectSourceDocument {
  id: string
  title: string
  category:
    | 'EXECUTED_CONTRACT'
    | 'SCHEDULE_SPECIFICATION'
    | 'NOTICE_TO_PROCEED'
    | 'CONTRACT_MODIFICATION'
    | 'CHANGE_ORDER'
    | 'APPROVAL_LETTER'
    | 'OWNER_REQUIREMENT'
    | 'BASIS_OF_DESIGN'
    | 'COMMISSIONING_PLAN'
    | 'UTILITY_AGREEMENT'
    | 'OTHER'
  authority: 'CONTRACTUAL' | 'GOVERNING_REQUIREMENT' | 'SUPPORTING_REFERENCE' | 'INFORMATIONAL'
  status: 'CURRENT' | 'SUPERSEDED' | 'DRAFT' | 'ARCHIVED'
  referenceNumber?: string
  revision?: string
  issueDate?: string
  effectiveDate?: string
  appliesTo: Array<'CONTRACT_DATES' | 'MILESTONES_PHASES' | 'SCHEDULE_REQUIREMENTS' | 'P6_SETTINGS' | 'TIME_MODIFICATIONS'>
  fileName?: string
  storagePath?: string
  mimeType?: string
  fileSize?: number
  externalUrl?: string
  notes?: string
  uploadedAt?: string
}

// Shared by this project only. Note keys are version UUID, then activity code.
export type MilestoneVarianceSettings = {
  columns?: string[]
  // Exact activity selections override type-based columns within this project.
  eventKeys?: string[]
  groups?: Record<string, { phase: string; type: string }>
  notes?: Record<string, Record<string, string>>
}
export type MilestoneVarianceEdits = { milestoneVariance: MilestoneVarianceSettings }

export interface ProjectControlBasis {
  meetingBriefs?: import('./meetingBook').BriefBook
  milestoneVariance?: MilestoneVarianceSettings
  // Project Tracker annotations are independent of contract phases and raw XER values.
  trackerPlan?: import('./trackerPhase').PhasePlan
  trackerCategories?: Record<string, string>
  trackerHeadings?: string[]
  trackerActions?: Record<string, import('./projectTracker').TrackerAction>
  projectProfile?: { address?: string; stage?: string }
  facilityType?: 'DATA_CENTER' | 'HIGH_RISE' | 'BUILDING' | 'INFRASTRUCTURE' | 'OTHER'
  contractor?: string
  governingStandard?: string
  scheduleProjectIds?: string[]          // Authorized P6/MSP identifiers and accepted aliases
  phasingStrategy?: 'NOT_SET' | 'SINGLE_PHASE' | 'MULTI_PHASE'
  projectPhases?: ProjectPhaseBasis[]
  milestonesConfigured?: boolean
  timeModifications?: TimeModificationBasis[]
  timeModificationsConfigured?: boolean
  sourceDocuments?: ProjectSourceDocument[]
  sourceDocumentsConfigured?: boolean
  scheduleRequirements?: ScheduleRequirementsBasis
  p6Settings?: P6SettingsBasis
  updatedAt?: string
}

export interface ScheduleVersion {
  archivedAt?: string
  id: string
  uploadedAt: string
  dataDate?: string
  fileName: string
  analysis: any
  aiNarrative?: string
  approvalResult?: any   // cached Approval Readiness result (persists across navigation)
  context?: any
  versionLabel?: string
  rawXER?: string
  analysisPath?: string
  analysisState?: 'summary' | 'loading' | 'loaded' | 'error' | 'unavailable'
  analysisError?: string
  versionDates?: VersionDates           // NEW — per-version manual entries

  // TIA lineage — a fragnet must identify the exact un-impacted version from
  // which it was copied. Stored with the version so the pair cannot silently
  // drift when newer project updates are uploaded later.
  parentVersionId?: string

  // NEW (Day 6, v14) — structured version labeling.
  // scheduleType drives label format: BL-NTP-NN for baseline/rebaseline,
  // CU-NTP-NN for updates. sequenceNumber is the NN (0 for first baseline,
  // 01..99 for everything else). versionLabel above is now auto-generated
  // from {projectId, ntp, scheduleType, sequenceNumber} — never user-edited.
  scheduleType?: ScheduleType
  sequenceNumber?: number

  // NEW (Day 6, v14) — date snapshot at upload time.
  // Frozen copy of NTP / contract end / revised end / data date taken when
  // this version was saved. Sidebar reads from snapshot when version is
  // active, so clicking an older version shows the project state from back
  // then (not whatever contractDates says today).
  snapshot?: DateSnapshot

  // NEW (Day 10) — soft delete. When a version is "deleted" by a PM via the
  // sidebar, deletedAt is set instead of removing the row. The sidebar
  // filters out versions with deletedAt set. The Deleted Items page shows
  // them in a "Versions" tab with Restore + Permanently Delete actions.
  // Owner/Admin can permanently remove (deletes the row); PMs cannot.
  deletedAt?: string  // ISO timestamp when soft-deleted; undefined = not deleted
}

export interface Project {
  id: string
  projectId?: string
  name: string
  owner?: string
  contractValue?: string
  phase?: string
  createdAt: string
  updatedAt: string
  status?: ProjectStatus
  deletedAt?: string  // ISO timestamp when soft-deleted. Cleared on restore.
  versions: ScheduleVersion[]
  rfis: any[]
  changeOrders: any[]
  contractDates?: ContractDates         // Manual contract dates (NTP, Original Comp, Substantial)
  controlBasis?: ProjectControlBasis    // Project-level contractual schedule requirements and settings
  // EVM data — Day 5, v10. Project-level (sticky across versions). PM enters
  // total budget once; monthly grid auto-spreads using chosen distribution.
  // Per-month earned and actual dollars are PM-entered as work progresses.
  // See src/lib/evm.ts for the EvmData type definition.
  evm?: EvmData
}

// Re-export EvmData so it appears in projectStore's API surface alongside
// the other project-level types.
export type { EvmData, EvmMonth, DistributionMode } from './evm'

// Re-export version labeling types so consumers don't have to import from
// two modules. ScheduleType is the dropdown enum, DateSnapshot the per-version
// frozen dates.
export type { ScheduleType, DateSnapshot } from './versionLabeler'

export interface SaveResult {
  ok: boolean
  error?: string
}

const LEGACY_PROJECTS_KEY = 'pl_projects'
const ACTIVE_PROJECT_KEY = 'pl_active_project_id'
const ACTIVE_VERSION_KEY = 'pl_active_version_id'
// Day 12 — track which Supabase user the IndexedDB cache belongs to.
// On hydrate, if the current user_id differs from this stored value, we wipe
// the local cache before loading. Stops Account A's projects from leaking
// into Account B's view when both sign in on the same browser.
const LAST_USER_ID_KEY = 'pl_last_user_id'

const DB_NAME = 'nobelpm'
const DB_VERSION = 1
const PROJECTS_STORE = 'projects'

let _projects: Project[] = []
let _hydrated = false
let _hydrationPromise: Promise<void> | null = null
let _dbPromise: Promise<IDBDatabase> | null = null
const _analysisLoads = new Map<string, Promise<ScheduleVersion | null>>()
const MAX_DETAILED_ANALYSES = 2
const _detailedAnalysisOrder: string[] = []

type Listener = () => void
const _listeners: Set<Listener> = new Set()

// =============================================================================
// Helpers for contract date math — exported so the upload form and dashboard
// can both use the SAME calculation. Stops "off by one" disagreements.
// =============================================================================

/**
 * Add N calendar days to an ISO date string ("YYYY-MM-DD"). Returns ISO date.
 * Returns undefined for invalid inputs. Uses UTC math so DST does not skew.
 */
export function addCalendarDays(isoDate: string | undefined, days: number): string | undefined {
  if (!isoDate) return undefined
  const d = new Date(isoDate)
  if (isNaN(d.getTime())) return undefined
  const utc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
  const result = new Date(utc + (days || 0) * 24 * 60 * 60 * 1000)
  const yyyy = result.getUTCFullYear()
  const mm = String(result.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(result.getUTCDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

/**
 * Compute revised contract completion = original + time extension.
 * Returns undefined if original date is missing.
 */
export function computeRevisedCompletion(
  originalContractCompletion: string | undefined,
  timeExtensionDays: number
): string | undefined {
  return addCalendarDays(originalContractCompletion, timeExtensionDays || 0)
}

function openDB(): Promise<IDBDatabase> {
  if (_dbPromise) return _dbPromise
  _dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB not available in this browser'))
      return
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'))
    req.onsuccess = () => resolve(req.result)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
        db.createObjectStore(PROJECTS_STORE, { keyPath: 'id' })
      }
    }
  })
  return _dbPromise
}

async function idbGetAllProjects(): Promise<Project[]> {
  const db = await openDB()
  return new Promise<Project[]>((resolve, reject) => {
    const tx = db.transaction(PROJECTS_STORE, 'readonly')
    const store = tx.objectStore(PROJECTS_STORE)
    const req = store.getAll()
    req.onsuccess = () => resolve((req.result as Project[]) || [])
    req.onerror = () => reject(req.error || new Error('idbGetAll failed'))
  })
}

function summarizeAnalysisForCache(analysis: any): any {
  if (!analysis) return null
  return {
    totalActivities: analysis.totalActivities ?? 0,
    complete: analysis.complete ?? 0,
    inProgress: analysis.inProgress ?? 0,
    notStarted: analysis.notStarted ?? 0,
    healthScore: analysis.healthScore ?? 0,
    condition: analysis.condition,
    delayDays: analysis.delayDays ?? 0,
    negativeFloat: analysis.negativeFloat ?? 0,
    outOfSequenceCount: Array.isArray(analysis.outOfSequence)
      ? analysis.outOfSequence.length
      : analysis.outOfSequenceCount ?? 0,
    longLeadTotal: analysis.longLeadTotal ?? (Array.isArray(analysis.longLeadItems) ? analysis.longLeadItems.length : 0),
    longLeadAtRisk: analysis.longLeadAtRisk ?? 0,
    contractEnd: analysis.contractEnd,
    projectedEnd: analysis.projectedEnd,
    dataDate: analysisDataDate(analysis),
    sourceDataDate: analysis.traceTasks || analysis.projectSettings || analysis.sourceDataDate !== undefined ? analysisDataDate(analysis) : undefined,
    sourceFormat: analysis.sourceFormat,
    sourceLabel: analysis.sourceLabel,
    fileType: analysis.fileType,
  }
}

function touchDetailedAnalysis(versionId: string): void {
  const existingIndex = _detailedAnalysisOrder.indexOf(versionId)
  if (existingIndex !== -1) _detailedAnalysisOrder.splice(existingIndex, 1)
  _detailedAnalysisOrder.push(versionId)
}

/**
 * Keep detailed schedule evidence bounded in memory. The selected version and
 * one comparison version are enough for normal review/navigation. Older
 * versions retain their scalar summary and can be reloaded from Storage.
 *
 * A newly uploaded version without an analysisPath is never evicted because
 * Storage persistence may still be in flight; discarding that object would
 * make it impossible to reload during the same session.
 */
function compactDetailedAnalysisCache(retainIds: string[] = []): void {
  const retained = new Set(retainIds.filter(Boolean))
  for (let index = _detailedAnalysisOrder.length - 1; index >= 0 && retained.size < MAX_DETAILED_ANALYSES; index -= 1) {
    retained.add(_detailedAnalysisOrder[index])
  }

  let changed = false
  _projects = _projects.map(project => {
    let projectChanged = false
    const versions = project.versions.map(version => {
      if (version.analysisState !== 'loaded' || retained.has(version.id) || !version.analysisPath) return version
      projectChanged = true
      changed = true
      return {
        ...version,
        analysis: summarizeAnalysisForCache(version.analysis),
        analysisState: 'summary' as const,
        analysisError: undefined,
      }
    })
    return projectChanged ? { ...project, versions } : project
  })

  if (changed) {
    const loadedIds = new Set(
      _projects.flatMap(project => project.versions.filter(version => version.analysisState === 'loaded').map(version => version.id))
    )
    for (let index = _detailedAnalysisOrder.length - 1; index >= 0; index -= 1) {
      if (!loadedIds.has(_detailedAnalysisOrder[index])) _detailedAnalysisOrder.splice(index, 1)
    }
  }
}

function withoutHeavySchedulePayloads(project: Project): Project {
  return {
    ...project,
    versions: project.versions.map(version => ({
      ...version,
      rawXER: undefined,
      analysis: summarizeAnalysisForCache(version.analysis),
      analysisState: version.analysisPath ? 'summary' : 'unavailable',
    })),
  }
}

async function idbPutProject(project: Project): Promise<void> {
  const db = await openDB()
  // Raw XER/XML text belongs in Supabase Storage, not in the browser's
  // project cache. A large schedule can be tens of megabytes; retaining it
  // inside every IndexedDB project record duplicates the source file and
  // makes hydration progressively slower as versions accumulate.
  const cacheProject = withoutHeavySchedulePayloads(project)
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PROJECTS_STORE, 'readwrite')
    const store = tx.objectStore(PROJECTS_STORE)
    const req = store.put(cacheProject)
    req.onsuccess = () => resolve()
    req.onerror = () => reject(req.error || new Error('idbPut failed'))
  })
}

function releaseRawScheduleSource(projectId: string, versionId: string, analysisPath?: string): void {
  const projectIndex = _projects.findIndex(project => project.id === projectId)
  if (projectIndex === -1) return
  const project = _projects[projectIndex]
  const versionIndex = project.versions.findIndex(version => version.id === versionId)
  if (versionIndex === -1) return
  const currentVersion = project.versions[versionIndex]
  if (!currentVersion.rawXER && (!analysisPath || currentVersion.analysisPath === analysisPath)) return

  const versions = [...project.versions]
  versions[versionIndex] = {
    ...currentVersion,
    rawXER: undefined,
    analysisPath: analysisPath || currentVersion.analysisPath,
  }
  const updated = { ...project, versions }
  _projects = [
    ..._projects.slice(0, projectIndex),
    updated,
    ..._projects.slice(projectIndex + 1),
  ]
  // This is storage housekeeping only; no visible project state changed, so
  // avoid forcing every subscribed page to render again.
  idbPutProject(updated).catch(err => {
    console.error('[ControlLens] releaseRawScheduleSource: IndexedDB cleanup failed:', err)
  })
}

async function idbDeleteProject(id: string): Promise<void> {
  const db = await openDB()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PROJECTS_STORE, 'readwrite')
    const store = tx.objectStore(PROJECTS_STORE)
    const req = store.delete(id)
    req.onsuccess = () => resolve()
    req.onerror = () => reject(req.error || new Error('idbDelete failed'))
  })
}

// Day 12 — wipe the entire IndexedDB project cache. Called from hydrate()
// when the current Supabase user differs from the user the cache was last
// populated for. Without this, Account A's projects leak into Account B's
// view if both sign in on the same browser.
async function idbClearAllProjects(): Promise<void> {
  const db = await openDB()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PROJECTS_STORE, 'readwrite')
    const store = tx.objectStore(PROJECTS_STORE)
    const req = store.clear()
    req.onsuccess = () => resolve()
    req.onerror = () => reject(req.error || new Error('idbClear failed'))
  })
}

// Day 12 — fetch the current Supabase user's id. Returns null if not signed
// in or if the auth call fails (treat as "no user" so hydration is safe).
async function getCurrentSupabaseUserId(): Promise<string | null> {
  try {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    return user?.id ?? null
  } catch (err) {
    console.warn('[ControlLens] getCurrentSupabaseUserId failed:', err)
    return null
  }
}

// =============================================================================
// v14 migration — back-fill structured version labels on existing projects.
//
// Mutates `projects` in place. Returns a Set of project IDs that were
// modified (so hydrate() can persist only those, not all).
//
// Rules applied:
//   - Project missing projectId → auto-generate from name (DCDGS-001 style)
//   - For each project, walk versions in CHRONOLOGICAL order (oldest first):
//       • First version → scheduleType = 'baseline', sequenceNumber = 0
//       • Subsequent versions → scheduleType = 'update', sequence 1..N
//   - Each version gets a fresh versionLabel built from {projectId, ntp,
//     scheduleType, sequenceNumber}
//   - Each version gets a snapshot built from project.contractDates +
//     version.dataDate at migration time (best-effort frozen state)
//
// Idempotent — versions/projects that already have all the new fields are
// left alone.
// =============================================================================
function migrateProjectsToV14(projects: Project[]): { changedIds: Set<string> } {
  const changed = new Set<string>()
  const existingIds = projects.map(p => p.projectId).filter(Boolean) as string[]

  for (const project of projects) {
    let touched = false

    // Step 1: ensure projectId
    if (!project.projectId) {
      const auto = autoGenerateProjectId(project.name || 'PROJECT', existingIds)
      project.projectId = auto
      existingIds.push(auto)
      touched = true
    }

    // Step 2: ensure each version has scheduleType, sequenceNumber, label, snapshot.
    // Walk versions chronologically — first becomes baseline-00, rest become updates.
    if (project.versions && project.versions.length > 0) {
      const sorted = [...project.versions].sort((a, b) =>
        new Date(getVersionEffectiveDate(a)).getTime() -
        new Date(getVersionEffectiveDate(b)).getTime()
      )
      let updateCounter = 0
      let baselineAssigned = false
      for (const v of sorted) {
        let vTouched = false

        if (!v.scheduleType) {
          if (!baselineAssigned) {
            v.scheduleType = 'baseline'
            v.sequenceNumber = 0
            baselineAssigned = true
          } else {
            updateCounter += 1
            v.scheduleType = 'update'
            v.sequenceNumber = updateCounter
          }
          vTouched = true
        } else if (typeof v.sequenceNumber !== 'number') {
          // scheduleType set but no sequence — recompute based on type
          if (v.scheduleType === 'baseline') {
            v.sequenceNumber = 0
          } else {
            updateCounter += 1
            v.sequenceNumber = updateCounter
          }
          vTouched = true
        } else if (v.scheduleType === 'update') {
          // Keep track for label sync below
          if (v.sequenceNumber > updateCounter) updateCounter = v.sequenceNumber
        }

        // Build / sync the versionLabel from current fields
        const ntp = project.contractDates?.ntp
        if (project.projectId && v.scheduleType && typeof v.sequenceNumber === 'number') {
          const desiredLabel = generateVersionLabel({
            projectId: project.projectId,
            ntp: ntp || '',
            type: v.scheduleType,
            sequenceNumber: v.sequenceNumber,
          })
          if (v.versionLabel !== desiredLabel) {
            v.versionLabel = desiredLabel
            vTouched = true
          }
        }

        // Build snapshot if missing — uses current project.contractDates as
        // best-effort historical state (we don't have time-travel data for
        // pre-v14 versions, so this is the cleanest fallback).
        if (!v.snapshot) {
          v.snapshot = buildDateSnapshot(project.contractDates, v.dataDate)
          vTouched = true
        }

        if (vTouched) touched = true
      }
    }

    if (touched) changed.add(project.id)
  }

  return { changedIds: changed }
}

// =============================================================================
// Public helpers — used by Sidebar and Upload form for the v14 features.
// =============================================================================

// Returns the IDs of all versions in this project that share a data date
// with at least one other version — used by Sidebar to render the 🔁 flag.
export function findDuplicateVersionIds(project: Project | null | undefined): Set<string> {
  if (!project || !project.versions) return new Set()
  return findDataDateDuplicates(
    project.versions.map(v => ({
      id: v.id,
      scheduleType: v.scheduleType,
      sequenceNumber: v.sequenceNumber,
      dataDate: v.dataDate,
    }))
  )
}

// Returns the snapshot-style dates for a version. If the version has its
// own snapshot (post-v14), returns that. Otherwise builds one on the fly
// from project + version data — keeps Sidebar code clean.
export function getVersionSnapshot(
  project: Project,
  version: ScheduleVersion
): DateSnapshot {
  if (version.snapshot) return version.snapshot
  return buildDateSnapshot(project.contractDates, version.dataDate)
}

// =============================================================================
// Upload-page helpers — preview the next version label and assign labels at
// save time. Wrappers around versionLabeler functions that take the full
// Project type (versionLabeler stays generic so it's testable in isolation).
// =============================================================================

// Returns the label that WOULD be assigned if a new version of the given
// schedule type were uploaded right now. Used by the upload form to render
// the gray preview text under the dropdown. Returns null if the type can't
// be uploaded right now (sequence full, or wrong state).
export function previewNextVersionLabel(
  project: Project | null | undefined,
  type: ScheduleType,
): string | null {
  if (!project || !project.projectId) return null
  const ntp = project.contractDates?.ntp
  if (!ntp) return null

  const next = getNextSequenceNumber(
    project.versions.map(v => ({
      id: v.id,
      scheduleType: v.scheduleType,
      sequenceNumber: v.sequenceNumber,
      dataDate: v.dataDate,
    })),
    type
  )
  if (next === null) return null

  return generateVersionLabel({
    projectId: project.projectId,
    ntp,
    type,
    sequenceNumber: next,
  })
}

// Builds a ScheduleVersion with all v14 labeling fields filled in. Used by
// the upload page to wrap a freshly-parsed XER analysis into a save-ready
// version object. Caller still needs to call addVersionToProject() or
// createProject() to actually persist.
export function buildLabeledVersion(opts: {
  project: Project
  scheduleType: ScheduleType
  fileName: string
  analysis: any
  rawXER?: string
  aiNarrative?: string
}): ScheduleVersion | null {
  const { project, scheduleType, fileName, analysis, rawXER, aiNarrative } = opts

  if (!project.projectId) return null
  const ntp = project.contractDates?.ntp
  if (!ntp) return null

  const next = getNextSequenceNumber(
    project.versions.map(v => ({
      id: v.id,
      scheduleType: v.scheduleType,
      sequenceNumber: v.sequenceNumber,
      dataDate: v.dataDate,
    })),
    scheduleType
  )
  if (next === null) return null

  const versionLabel = generateVersionLabel({
    projectId: project.projectId,
    ntp,
    type: scheduleType,
    sequenceNumber: next,
  })

  const dataDate = analysis?.dataDate
  const snapshot = buildDateSnapshot(project.contractDates, dataDate)

  return {
    id: 'ver_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    uploadedAt: new Date().toISOString(),
    dataDate,
    fileName,
    analysis,
    rawXER,
    aiNarrative,
    scheduleType,
    sequenceNumber: next,
    versionLabel,
    snapshot,
  }
}


async function hydrate(): Promise<void> {
  if (_hydrated) return
  try {
    // Day 12 — User-change detection. IndexedDB is per-BROWSER, not per-user.
    // If Account A signed in earlier on this browser, their projects are still
    // in the local cache. When Account B signs in, we must wipe before hydration
    // or B will see A's projects in the sidebar.
    //
    // Logic:
    //   - Read currentUserId from Supabase auth
    //   - Read lastUserId from localStorage
    //   - If different (and we actually have a currentUserId), wipe local cache
    //   - Save currentUserId at end of hydration
    //
    // No-user case (currentUserId === null): the auth check in the layout
    // will redirect to /login before this matters, so we just proceed.
    let currentUserId: string | null = null
    try {
      currentUserId = await getCurrentSupabaseUserId()
      const lastUserId = (typeof localStorage !== 'undefined')
        ? localStorage.getItem(LAST_USER_ID_KEY)
        : null
      if (currentUserId && lastUserId && currentUserId !== lastUserId) {
        console.log('[ControlLens] User changed (' + lastUserId.slice(0, 8) + ' → ' + currentUserId.slice(0, 8) + ') — wiping local cache')
        try {
          await idbClearAllProjects()
        } catch (e) {
          console.error('[ControlLens] idbClearAllProjects failed (non-fatal):', e)
        }
        // Also clear the active-project pointers so we don't try to focus
        // a project that no longer exists in this user's view.
        try {
          localStorage.removeItem(ACTIVE_PROJECT_KEY)
          localStorage.removeItem(ACTIVE_VERSION_KEY)
        } catch {}
      }
    } catch (err) {
      console.warn('[ControlLens] User-change check failed (non-fatal):', err)
    }

    // v15 — Load from BOTH sources and merge. This ensures:
    //   - Cross-device users see their cloud data
    //   - Local-only users (cloud writes failing) still see their work
    //   - Nothing ever gets lost on refresh
    // The merge prefers cloud data when a project exists in both (matched
    // by local id). Local-only projects are kept too — these will get
    // pushed to cloud on the next createProject() call.
    let cloudProjects: Project[] = []
    let localProjects: Project[] = []

    try {
      const fromCloud = await loadProjectsFromSupabase()
      if (fromCloud) cloudProjects = fromCloud
      console.log('[ControlLens] Cloud:', cloudProjects.length, 'project(s)')
    } catch (err) {
      console.warn('[ControlLens] Supabase read failed:', err)
    }

    try {
      localProjects = await idbGetAllProjects()
      console.log('[ControlLens] Local:', localProjects.length, 'project(s)')
      const legacyHeavyPayloadCount = localProjects.reduce(
        (count, project) => count + project.versions.filter(version =>
          Boolean(version.rawXER)
          || Boolean(version.analysis?.traceTasks)
          || Boolean(version.analysis?.allTasksForPaths)
          || Array.isArray(version.analysis?.outOfSequence)
        ).length,
        0,
      )
      if (legacyHeavyPayloadCount > 0) {
        console.log('[ControlLens] Compacting', legacyHeavyPayloadCount, 'legacy detailed schedule payload(s) in IndexedDB')
        localProjects = localProjects.map(withoutHeavySchedulePayloads)
        await Promise.all(localProjects.map(project => idbPutProject(project)))
      }
    } catch (err) {
      console.error('[ControlLens] IndexedDB read failed during hydration:', err)
    }

    // Legacy localStorage migration (only if both other sources are empty)
    if (cloudProjects.length === 0 && localProjects.length === 0 && typeof localStorage !== 'undefined') {
      try {
        const legacy = localStorage.getItem(LEGACY_PROJECTS_KEY)
        if (legacy) {
          const parsed = JSON.parse(legacy)
          if (Array.isArray(parsed) && parsed.length > 0) {
            console.log('[ControlLens] Migrating', parsed.length, 'project(s) from localStorage to IndexedDB')
            for (const p of parsed) {
              try { await idbPutProject(p) } catch (e) {
                console.error('[ControlLens] Migration: failed to write project', p?.id, e)
              }
            }
            localProjects = await idbGetAllProjects()
            try { localStorage.removeItem(LEGACY_PROJECTS_KEY) } catch {}
          }
        }
      } catch (err) {
        console.error('[ControlLens] Migration check failed (non-fatal):', err)
      }
    }

    // Merge: cloud wins on conflicts (matched by id). Local-only projects
    // get carried forward; they'll sync to cloud on the next write.
    const cloudIds = new Set(cloudProjects.map(p => p.id))
    const localOnly = localProjects.filter(p => !cloudIds.has(p.id))
    if (localOnly.length > 0) {
      console.log('[ControlLens]', localOnly.length, 'local-only project(s) (not yet synced to cloud)')
    }
    let projects = [...cloudProjects, ...localOnly]
    projects.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))

    // v14 migration — back-fill projectId, version labels, scheduleType,
    // sequenceNumber, and snapshot for projects/versions that pre-date the
    // structured labeling system. Idempotent.
    try {
      const migrated = migrateProjectsToV14(projects)
      if (migrated.changedIds.size > 0) {
        console.log('[ControlLens] v14 migration: updated', migrated.changedIds.size, 'project(s)')
        for (const id of Array.from(migrated.changedIds)) {
          const p = projects.find(pp => pp.id === id)
          if (p) {
            try { await idbPutProject(p) } catch (e) {
              console.error('[ControlLens] v14 migration write failed for', id, e)
            }
          }
        }
      }
    } catch (e) {
      console.error('[ControlLens] v14 migration error (non-fatal):', e)
    }

    _projects = projects

    // Load exactly one detailed analysis: the selected version, or the latest
    // version of the selected/first project. All other versions remain small
    // summaries until the user selects them.
    const selectedProjectId = getActiveProjectId()
    const selectedProject = projects.find(project => project.id === selectedProjectId) || projects[0]
    if (selectedProject) {
      const selectedVersionId = getActiveVersionId()
      const selectedVersion = selectedProject.versions.find(version => version.id === selectedVersionId)
        || getLatestVersion(selectedProject)
      if (selectedVersion) await loadVersionAnalysis(selectedVersion.id)
    }
    _hydrated = true

    // Day 12 — Record which user this cache belongs to. Next hydration will
    // compare to this value and wipe if a different user signs in.
    if (currentUserId && typeof localStorage !== 'undefined') {
      try { localStorage.setItem(LAST_USER_ID_KEY, currentUserId) } catch {}
    }

    notifyListeners()
  } catch (err) {
    console.error('[ControlLens] Hydration failed:', err)
    _hydrated = true
    notifyListeners()
  }
}

if (typeof window !== 'undefined') {
  _hydrationPromise = hydrate()
}

function notifyListeners() {
  _listeners.forEach(fn => { try { fn() } catch (err) { console.error(err) } })
}

export function subscribeToProjects(listener: Listener): () => void {
  _listeners.add(listener)
  return () => { _listeners.delete(listener) }
}

export function whenHydrated(): Promise<void> {
  return _hydrationPromise || Promise.resolve()
}

export function isHydrated(): boolean {
  return _hydrated
}

export function loadProjects(): Project[] {
  return _projects
}

export async function manageProjectItem(projectId: string, action: 'delete' | 'restore' | 'archive' | 'unarchive' | 'move' | 'rename', versionId?: string, targetId?: string): Promise<void> {
  const source = _projects.find(p => p.id === projectId)
  if (!source) throw new Error('Project no longer exists. Reload the list.')
  if (action === 'rename' && (versionId || !targetId?.trim())) throw new Error('Enter a project name.')
  const version = versionId ? source.versions.find(v => v.id === versionId) : undefined
  if (versionId && !version) throw new Error('Version no longer exists. Reload the list.')
  if (action === 'move') {
    const target = _projects.find(p => p.id === targetId)
    if (!version || !target || target.id === projectId || ['Deleted', 'Archived'].includes(getProjectStatus(target))) throw new Error('Select a different active destination project.')
    if (version.parentVersionId || source.versions.some(v => v.parentVersionId === versionId)) throw new Error('This version belongs to a TIA parent/fragnet pair. Move is blocked to preserve its lineage.')
  }
  // Commit remotely first. A denied/failed write leaves the visible state intact.
  await saveLifecycleChange(projectId, versionId, action, targetId)
  const stamp = new Date().toISOString()
  _projects = _projects.map(p => {
    if (action === 'move' && p.id === targetId) return { ...p, versions: [...p.versions, version!], updatedAt: stamp }
    if (p.id !== projectId) return p
    if (action === 'rename') return { ...p, name: targetId!.trim(), updatedAt: stamp }
    if (!versionId) return { ...p, status: (action === 'delete' ? 'Deleted' : action === 'archive' ? 'Archived' : 'Active') as ProjectStatus, deletedAt: action === 'delete' ? stamp : undefined, updatedAt: stamp }
    return { ...p, updatedAt: stamp, versions: action === 'move' ? p.versions.filter(v => v.id !== versionId) : p.versions.map(v => v.id !== versionId ? v : { ...v, ...(action === 'delete' || action === 'restore' ? { deletedAt: action === 'delete' ? stamp : undefined } : { archivedAt: action === 'archive' ? stamp : undefined }) }) }
  })
  if (versionId && getActiveVersionId() === versionId) {
    if (action === 'move') setActiveProjectId(targetId!)
    else if (action === 'delete' || action === 'archive') setActiveVersionId(null)
  }
  if (!versionId && getActiveProjectId() === projectId && (action === 'delete' || action === 'archive')) { setActiveVersionId(null); setActiveProjectId(null) }
  notifyListeners()
  await Promise.all(_projects.filter(p => p.id === projectId || p.id === targetId).map(p => idbPutProject(p).catch(err => console.warn('Cloud saved; local cache refresh failed', err))))
}


export function loadVersionAnalysis(
  versionId: string,
  options: { retainWith?: string[] } = {},
): Promise<ScheduleVersion | null> {
  const existingLoad = _analysisLoads.get(versionId)
  if (existingLoad) return existingLoad

  const projectIndex = _projects.findIndex(project => project.versions.some(version => version.id === versionId))
  if (projectIndex === -1) return Promise.resolve(null)
  const versionIndex = _projects[projectIndex].versions.findIndex(version => version.id === versionId)
  const currentVersion = _projects[projectIndex].versions[versionIndex]
  if (currentVersion.analysisState === 'loaded') {
    touchDetailedAnalysis(versionId)
    compactDetailedAnalysisCache([versionId, ...(options.retainWith || [])])
    return Promise.resolve(currentVersion)
  }

  const versions = [..._projects[projectIndex].versions]
  versions[versionIndex] = { ...currentVersion, analysisState: 'loading', analysisError: undefined }
  _projects = [
    ..._projects.slice(0, projectIndex),
    { ..._projects[projectIndex], versions },
    ..._projects.slice(projectIndex + 1),
  ]
  notifyListeners()

  const promise = (async (): Promise<ScheduleVersion | null> => {
    const result = await loadVersionAnalysisFromSupabase(
      versionId,
      currentVersion.analysisPath,
      {
        projectId: _projects[projectIndex].id,
        fileName: currentVersion.fileName,
        dataDate: currentVersion.dataDate,
      },
    )
    const latestProjectIndex = _projects.findIndex(project => project.versions.some(version => version.id === versionId))
    if (latestProjectIndex === -1) return null
    const latestVersionIndex = _projects[latestProjectIndex].versions.findIndex(version => version.id === versionId)
    const latestVersions = [..._projects[latestProjectIndex].versions]
    const latestVersion = latestVersions[latestVersionIndex]
    latestVersions[latestVersionIndex] = result.ok && result.analysis
      ? {
          ...latestVersion,
          analysis: { ...result.analysis, dataDate: analysisDataDate(result.analysis), sourceDataDate: analysisDataDate(result.analysis) },
          dataDate: analysisDataDate(result.analysis) || undefined,
          analysisPath: result.path || latestVersion.analysisPath,
          analysisState: 'loaded',
          analysisError: undefined,
        }
      : {
          ...latestVersion,
          analysisState: 'error',
          analysisError: result.error || 'The detailed analysis could not be loaded.',
        }
    const updatedProject = { ..._projects[latestProjectIndex], versions: latestVersions }
    _projects = [
      ..._projects.slice(0, latestProjectIndex),
      updatedProject,
      ..._projects.slice(latestProjectIndex + 1),
    ]
    if (result.ok && result.analysis) {
      touchDetailedAnalysis(versionId)
      compactDetailedAnalysisCache([versionId, ...(options.retainWith || [])])
    }
    // idbPutProject intentionally retains only the summary; detailed analysis
    // remains an on-demand in-memory object backed by Supabase Storage.
    idbPutProject(updatedProject).catch(err => {
      console.error('[ControlLens] loadVersionAnalysis: summary cache update failed:', err)
    })
    notifyListeners()
    return latestVersions[latestVersionIndex]
  })().finally(() => {
    _analysisLoads.delete(versionId)
  })
  _analysisLoads.set(versionId, promise)
  return promise
}

export function getVersionEffectiveDate(v: ScheduleVersion): string {
  return versionDataDate(v)
}

export function getProjectStatus(project: Project): ProjectStatus {
  return project.status || 'Active'
}

export function getActiveProjectId(): string | null {
  if (typeof window === 'undefined') return null
  try { return localStorage.getItem(ACTIVE_PROJECT_KEY) } catch { return null }
}

export function setActiveProjectId(id: string | null) {
  if (typeof window === 'undefined') return
  try {
    if (id) localStorage.setItem(ACTIVE_PROJECT_KEY, id)
    else localStorage.removeItem(ACTIVE_PROJECT_KEY)
    localStorage.removeItem(ACTIVE_VERSION_KEY)
    // Selection changes are application state too. Notify mounted dashboard
    // pages so they immediately rebind to the newly selected project/version.
    notifyListeners()
  } catch (err) {
    console.error('[ControlLens] setActiveProjectId failed:', err)
  }
}

export function getActiveVersionId(): string | null {
  if (typeof window === 'undefined') return null
  try { return localStorage.getItem(ACTIVE_VERSION_KEY) } catch { return null }
}

export function setActiveVersionId(id: string | null) {
  if (typeof window === 'undefined') return
  try {
    const previousId = getActiveVersionId()
    if (id) localStorage.setItem(ACTIVE_VERSION_KEY, id)
    else localStorage.removeItem(ACTIVE_VERSION_KEY)
    // Let mounted pages refresh immediately when a different schedule version
    // is selected from the sidebar.
    notifyListeners()
    if (id) void loadVersionAnalysis(id, { retainWith: previousId && previousId !== id ? [previousId] : [] })
  } catch (err) {
    console.error('[ControlLens] setActiveVersionId failed:', err)
  }
}

export function getActiveProject(): Project | null {
  const id = getActiveProjectId()
  if (!id) return null
  return _projects.find(p => p.id === id) || null
}

// Versions visible to normal project/trend/dashboard views. Soft-deleted
// schedule versions remain stored for restore, but must not participate in
// project selection, trend analysis, or latest-version resolution.
export function getVisibleVersions(project: Project | null): ScheduleVersion[] {
  if (!project || !project.versions) return []
  return project.versions.filter(v => !v.deletedAt && !v.archivedAt)
}

export function getLatestVersion(project: Project | null): ScheduleVersion | null {
  const versions = getVisibleVersions(project)
  if (versions.length === 0) return null
  return [...versions].sort((a, b) =>
    getVersionEffectiveDate(b).localeCompare(getVersionEffectiveDate(a))
  )[0]
}

export function getActiveVersion(project?: Project | null): ScheduleVersion | null {
  const p = project || getActiveProject()
  if (!p) return null
  const versions = getVisibleVersions(p)
  const versionId = getActiveVersionId()
  if (versionId) {
    const found = versions.find(v => v.id === versionId)
    if (found) return found
  }
  return getLatestVersion(p)
}

export function getActiveAnalysis(): any {
  const v = getActiveVersion()
  return v?.analysis || null
}

export function getActiveProjectRFIs(): any[] {
  const p = getActiveProject()
  return p?.rfis || []
}

export function saveProjects(projects: Project[]): SaveResult {
  if (typeof window === 'undefined') return { ok: false, error: 'No window' }
  _projects = [...projects]
  notifyListeners()
  const writePromise = (async () => {
    let oldIds: Set<string> = new Set<string>()
    try {
      const stored = await idbGetAllProjects()
      oldIds = new Set(stored.map(p => p.id))
    } catch (err) {}
    const newIds = new Set(projects.map(p => p.id))
    for (const p of projects) {
      try { await idbPutProject(p) } catch (err) {
        console.error('[ControlLens] IndexedDB write failed for project', p.id, err)
        throw err
      }
    }
    const oldIdArray = Array.from(oldIds)
    for (const oldId of oldIdArray) {
      if (!newIds.has(oldId)) {
        try { await idbDeleteProject(oldId) } catch (err) {
          console.error('[ControlLens] IndexedDB delete failed for project', oldId, err)
        }
      }
    }
  })()
  writePromise.catch(err => {
    console.error('[ControlLens] saveProjects: IndexedDB persist failed:', err)
  })
  return { ok: true }
}

export function createProject(opts: {
  name: string
  projectId?: string
  owner?: string
  controlBasis?: ProjectControlBasis
  contractDates?: ContractDates    // NEW — manual NTP + Original Completion
  version: ScheduleVersion
  onCloudSave?: (save: Promise<boolean>) => void
}): Project {
  const project: Project = {
    id: 'proj_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    projectId: opts.projectId,
    name: opts.name,
    owner: opts.owner,
    controlBasis: opts.controlBasis,
    contractDates: opts.contractDates,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    status: 'Active',
    versions: [{ ...opts.version, analysisState: 'loaded' }],
    rfis: [],
    changeOrders: [],
  }
  _projects = [project, ..._projects]
  notifyListeners()
  idbPutProject(project).catch(err => {
    console.error('[ControlLens] createProject: IndexedDB persist failed:', err)
  })
  // v15 — also push to Supabase in background. Fire-and-forget; if cloud
  // write fails we still have the local copy. User can retry via next push.
  const cloudSave = insertProjectToSupabase(project).then(ok => {
    if (!ok) { console.warn('[ControlLens] createProject: Supabase persist failed'); return false }
    releaseRawScheduleSource(project.id, opts.version.id)
    return true
  }).catch(err => { console.error('[ControlLens] createProject: Supabase persist error:', err); return false })
  opts.onCloudSave?.(cloudSave)
  setActiveProjectId(project.id)
  setActiveVersionId(opts.version.id)
  return project
}

// =============================================================================
// createEmptyProject — Day 9 / Phase 3B.
//
// Used by the "Create Project" modal in the sidebar (Owner/Admin only). Creates
// an empty project shell with no schedule versions yet. The PM then opens the
// shell from their sidebar and uploads the baseline — matching the DGS
// contracting-officer workflow where the project record exists before any
// schedule does.
//
// The project appears in sidebars with an "Awaiting baseline" pill until the
// first version is uploaded.
//
// Returns a Promise<{ project, cloudOk, error? }> so the caller (modal) can
// SHOW the user an error if the cloud sync failed. No more silent failures.
// =============================================================================
export async function createEmptyProject(opts: {
  name: string
  projectId: string
  owner?: string
  contractDates?: ContractDates
}): Promise<{ project: Project; cloudOk: boolean; error?: string }> {
  const project: Project = {
    id: 'proj_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    projectId: opts.projectId,
    name: opts.name,
    owner: opts.owner,
    contractDates: opts.contractDates,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    status: 'Active',
    versions: [],  // empty shell — PM will add the baseline
    rfis: [],
    changeOrders: [],
  }
  console.log('[ControlLens] createEmptyProject: creating', project.id, project.projectId, project.name)
  _projects = [project, ..._projects]
  notifyListeners()
  // Persist to IndexedDB synchronously (fire+forget — local always works)
  idbPutProject(project).catch(err => {
    console.error('[ControlLens] createEmptyProject: IndexedDB persist failed:', err)
  })
  // Await Supabase write so we know if it failed.
  let cloudOk = false
  let errorMsg: string | undefined
  try {
    cloudOk = await insertProjectToSupabase(project)
    if (!cloudOk) {
      errorMsg = 'Supabase insert returned false. Check the browser console for the underlying [db.insertProject] error.'
      console.error('[ControlLens] createEmptyProject: Supabase write returned false for', project.id)
    } else {
      console.log('[ControlLens] createEmptyProject: Supabase write succeeded for', project.id)
    }
  } catch (e: any) {
    errorMsg = e?.message || String(e)
    console.error('[ControlLens] createEmptyProject: Supabase write threw:', e)
  }
  setActiveProjectId(project.id)
  setActiveVersionId(null)
  return { project, cloudOk, error: errorMsg }
}

export function addVersionToProject(projectId: string, version: ScheduleVersion, options?: { onCloudSave?: (save: Promise<boolean>) => void }): Project | null {
  const idx = _projects.findIndex(p => p.id === projectId)
  if (idx === -1) return null
  const loadedVersion: ScheduleVersion = { ...version, analysisState: 'loaded' }
  const updated: Project = {
    ..._projects[idx],
    versions: [loadedVersion, ..._projects[idx].versions],
    updatedAt: new Date().toISOString(),
  }
  _projects = [..._projects.slice(0, idx), updated, ..._projects.slice(idx + 1)]
  notifyListeners()
  idbPutProject(updated).catch(err => {
    console.error('[ControlLens] addVersionToProject: IndexedDB persist failed:', err)
  })
  // v15 — push the new version (with raw XER upload) to Supabase. Background.
  const cloudSave = addVersionToSupabase(projectId, version).then(ok => {
    if (!ok) { console.warn('[ControlLens] addVersion: Supabase persist failed'); return false }
    releaseRawScheduleSource(projectId, version.id, version.analysisPath)
    return true
  }).catch(err => { console.error('[ControlLens] addVersion: Supabase persist error:', err); return false })
  options?.onCloudSave?.(cloudSave)
  setActiveProjectId(projectId)
  setActiveVersionId(version.id)
  return updated
}

// =============================================================================
// updateProjectContractDates — merge the project's manual contract dates.
// Called from the upload flow when the PM edits the core dates on an existing
// project. Merging preserves project-basis fields (such as interim contract
// milestones) that are not shown in the upload form.
// =============================================================================
export function updateProjectContractDates(
  projectId: string,
  dates: ContractDates
): Project | null {
  const idx = _projects.findIndex(p => p.id === projectId)
  if (idx === -1) return null
  const mergedDates: ContractDates = {
    ..._projects[idx].contractDates,
    ...dates,
  }
  const updated: Project = {
    ..._projects[idx],
    contractDates: mergedDates,
    updatedAt: new Date().toISOString(),
  }
  _projects = [..._projects.slice(0, idx), updated, ..._projects.slice(idx + 1)]
  notifyListeners()
  idbPutProject(updated).catch(err => {
    console.error('[ControlLens] updateProjectContractDates: IndexedDB persist failed:', err)
  })
  // v15 — sync to Supabase
  updateProjectContractDatesInSupabase(projectId, mergedDates).catch(err => {
    console.error('[ControlLens] updateProjectContractDates: Supabase failed:', err)
  })
  return updated
}

// =============================================================================
// Interactive edits commit before changing the UI. An out-of-date basis must
// be reloaded rather than overwriting another manager's changes.
export async function saveTrackerEdits(projectId: string,
  edits: Pick<ProjectControlBasis, 'trackerPlan'|'trackerCategories'|'trackerActions'|'trackerHeadings'|'milestoneVariance'|'meetingBriefs'>,
  expected: ProjectControlBasis | undefined): Promise<boolean> {
  const project = _projects.find(p => p.id === projectId)
  if (!project || project.controlBasis?.updatedAt !== expected?.updatedAt) return false
  const basis = await saveTrackerFieldsInSupabase(projectId, edits, expected)
  const idx = _projects.findIndex(p => p.id === projectId)
  if (!basis?.updatedAt || idx < 0 || _projects[idx].controlBasis?.updatedAt !== expected?.updatedAt) return false
  const updated = { ..._projects[idx], controlBasis: basis, updatedAt: basis.updatedAt }
  _projects = [..._projects.slice(0, idx), updated, ..._projects.slice(idx + 1)]
  notifyListeners()
  idbPutProject(updated).catch(err => console.error('Tracker cache update failed', err))
  return true
}

// Share the tracker's guarded write, but expose only this feature's settings.
export async function saveMilestoneVariance(
  projectId: string,
  edits: MilestoneVarianceEdits,
  expected: Pick<Project, 'controlBasis'>,
): Promise<boolean> {
  const project = _projects.find(p => p.id === projectId)
  if (!project || project.deletedAt || project.status === 'Archived' || project.status === 'Deleted') return false
  if (!edits.milestoneVariance || ('id' in expected && expected.id !== projectId)) return false
  try {
    return await saveTrackerEdits(projectId, {milestoneVariance: edits.milestoneVariance}, expected.controlBasis)
  } catch {
    return false
  }
}

// updateProjectControlBasis — merge project-level schedule requirements and
// required P6 settings. This basis belongs to the project, never to a single
// schedule version. Uploaded schedules are evaluated against it.
// =============================================================================
export function updateProjectControlBasis(
  projectId: string,
  basis: ProjectControlBasis,
): Project | null {
  const idx = _projects.findIndex(p => p.id === projectId)
  if (idx === -1) return null

  const previousBasis = _projects[idx].controlBasis
  const mergedBasis: ProjectControlBasis = {
    ..._projects[idx].controlBasis,
    ...basis,
    scheduleRequirements: basis.scheduleRequirements
      ? { ..._projects[idx].controlBasis?.scheduleRequirements, ...basis.scheduleRequirements }
      : _projects[idx].controlBasis?.scheduleRequirements,
    p6Settings: basis.p6Settings
      ? { ..._projects[idx].controlBasis?.p6Settings, ...basis.p6Settings }
      : _projects[idx].controlBasis?.p6Settings,
    updatedAt: new Date().toISOString(),
  }
  const updated: Project = {
    ..._projects[idx],
    controlBasis: mergedBasis,
    updatedAt: new Date().toISOString(),
  }
  _projects = [..._projects.slice(0, idx), updated, ..._projects.slice(idx + 1)]
  notifyListeners()
  idbPutProject(updated).catch(err => {
    console.error('[ControlLens] updateProjectControlBasis: IndexedDB persist failed:', err)
  })
  updateProjectControlBasisInSupabase(projectId, mergedBasis, previousBasis?.updatedAt).then(async ok => {
    if (ok || _projects.find(p => p.id === projectId)?.controlBasis !== mergedBasis) return
    // Only reconcile this settings write, never replace an activity or version
    // opened while the request was in flight.
    const {readProjectBasis} = await import('./supabase/db')
    const fresh = await readProjectBasis(projectId)
    const current = _projects.find(p => p.id === projectId)
    if (!current || current.controlBasis !== mergedBasis) return
    const restored = {...current, controlBasis: fresh}
    _projects = _projects.map(p => p.id === projectId ? restored : p)
    notifyListeners()
    await idbPutProject(restored)
    console.warn('[ControlLens] Project settings changed elsewhere. Reloaded saved settings.')
  }).catch(err => {
    console.error('[ControlLens] updateProjectControlBasis: Supabase failed:', err)
  })
  return updated
}

// =============================================================================
// updateProjectEvm — Day 5, v10.
// Replace the project's EVM data (total budget, distribution, monthly grid).
// Called from the Project Production tab on every edit. Bumps updatedAt
// and persists to IndexedDB.
//
// Pass `undefined` to clear the EVM block entirely (e.g. PM wants to start
// over from scratch).
// =============================================================================
export function updateProjectEvm(
  projectId: string,
  evm: EvmData | undefined
): Project | null {
  const idx = _projects.findIndex(p => p.id === projectId)
  if (idx === -1) return null
  const updated: Project = {
    ..._projects[idx],
    evm,
    updatedAt: new Date().toISOString(),
  }
  _projects = [..._projects.slice(0, idx), updated, ..._projects.slice(idx + 1)]
  notifyListeners()
  idbPutProject(updated).catch(err => {
    console.error('[ControlLens] updateProjectEvm: IndexedDB persist failed:', err)
  })
  // v15 — sync EVM data to Supabase (skip when clearing)
  if (evm) {
    updateProjectEvmInSupabase(projectId, evm).catch(err => {
      console.error('[ControlLens] updateProjectEvm: Supabase failed:', err)
    })
  }
  return updated
}

export function addRFIToActiveProject(rfi: any): Project | null {
  const id = getActiveProjectId()
  if (!id) return null
  const idx = _projects.findIndex(p => p.id === id)
  if (idx === -1) return null
  const newRfi = {
    id: 'rfi_' + Date.now().toString(36),
    ...rfi,
    addedAt: new Date().toISOString(),
  }
  const updated: Project = {
    ..._projects[idx],
    rfis: [newRfi, ..._projects[idx].rfis],
    updatedAt: new Date().toISOString(),
  }
  _projects = [..._projects.slice(0, idx), updated, ..._projects.slice(idx + 1)]
  notifyListeners()
  idbPutProject(updated).catch(err => {
    console.error('[ControlLens] addRFIToActiveProject: IndexedDB persist failed:', err)
  })
  return updated
}

export function deleteRFIFromActiveProject(rfiId: string) {
  const id = getActiveProjectId()
  if (!id) return
  const idx = _projects.findIndex(p => p.id === id)
  if (idx === -1) return
  const updated: Project = {
    ..._projects[idx],
    rfis: _projects[idx].rfis.filter((r: any) => r.id !== rfiId),
  }
  _projects = [..._projects.slice(0, idx), updated, ..._projects.slice(idx + 1)]
  notifyListeners()
  idbPutProject(updated).catch(err => {
    console.error('[ControlLens] deleteRFIFromActiveProject: IndexedDB persist failed:', err)
  })
}

export function deleteProject(id: string) {
  const idx = _projects.findIndex(p => p.id === id)
  if (idx === -1) return
  const updated: Project = {
    ..._projects[idx],
    status: 'Deleted',
    deletedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
  _projects = [..._projects.slice(0, idx), updated, ..._projects.slice(idx + 1)]
  notifyListeners()
  idbPutProject(updated).catch(err => {
    console.error('[ControlLens] deleteProject: IndexedDB persist failed:', err)
  })
  if (getActiveProjectId() === id) {
    const fallback = _projects.find(p => p.id !== id && getProjectStatus(p) !== 'Deleted' && getProjectStatus(p) !== 'Archived')
    setActiveProjectId(fallback?.id || null)
  }
}

export function restoreProject(id: string) {
  const idx = _projects.findIndex(p => p.id === id)
  if (idx === -1) return
  const updated: Project = {
    ..._projects[idx],
    status: 'Active',
    deletedAt: undefined,
    updatedAt: new Date().toISOString(),
  }
  _projects = [..._projects.slice(0, idx), updated, ..._projects.slice(idx + 1)]
  notifyListeners()
  idbPutProject(updated).catch(err => {
    console.error('[ControlLens] restoreProject: IndexedDB persist failed:', err)
  })
}

export function permanentlyDeleteProject(id: string) {
  _projects = _projects.filter(p => p.id !== id)
  notifyListeners()
  idbDeleteProject(id).catch(err => {
    console.error('[ControlLens] permanentlyDeleteProject: IndexedDB delete failed:', err)
  })
  // v15 — also remove from Supabase (project row + cascade versions/rfis/co +
  // best-effort storage cleanup). If this fails, the project will reappear
  // on next hydrate from cloud — so it's important.
  deleteProjectFromSupabase(id).then(ok => {
    if (!ok) console.warn('[ControlLens] permanentlyDeleteProject: Supabase delete failed for', id)
  }).catch(err => {
    console.error('[ControlLens] permanentlyDeleteProject: Supabase error:', err)
  })
  if (getActiveProjectId() === id) {
    const fallback = _projects.find(p => getProjectStatus(p) !== 'Deleted' && getProjectStatus(p) !== 'Archived')
    setActiveProjectId(fallback?.id || null)
  }
}

/**
 * deleteVersion — SOFT delete (Day 10). Marks the version with deletedAt so
 * it disappears from the sidebar but stays in the project for restore.
 * Cloud sync mirrors the deletedAt field; the Supabase row is NOT deleted.
 *
 * Owner/Admin can permanently remove via permanentlyDeleteVersion() below.
 * PMs can soft-delete + restore but cannot permanently delete.
 *
 * Refuses if this is the only non-deleted version on the project — UI also
 * blocks this but we enforce here too (defense in depth).
 */
export function deleteVersion(projectId: string, versionId: string): { ok: boolean; error?: string } {
  const idx = _projects.findIndex(p => p.id === projectId)
  if (idx === -1) return { ok: false, error: 'Project not found' }

  const project = _projects[idx]
  const activeVersions = project.versions.filter(v => !v.deletedAt)
  if (activeVersions.length <= 1 && activeVersions.some(v => v.id === versionId)) {
    return { ok: false, error: 'Cannot delete the only version on this project. Upload a new version first.' }
  }

  const updated: Project = {
    ...project,
    versions: project.versions.map(v =>
      v.id === versionId ? { ...v, deletedAt: new Date().toISOString() } : v
    ),
    updatedAt: new Date().toISOString(),
  }
  _projects = [..._projects.slice(0, idx), updated, ..._projects.slice(idx + 1)]
  notifyListeners()
  idbPutProject(updated).catch(err => {
    console.error('[ControlLens] deleteVersion: IndexedDB persist failed:', err)
  })
  // v15 / Day 10 — mark as soft-deleted in Supabase (deletedAt field).
  // We do NOT delete the row; Owner/Admin can permanently delete later.
  softDeleteVersionInSupabase(projectId, versionId).catch(err => {
    console.error('[ControlLens] deleteVersion: Supabase soft-delete failed:', err)
  })
  if (getActiveVersionId() === versionId) {
    setActiveVersionId(null)
  }
  return { ok: true }
}

/**
 * restoreVersion — Day 10. Clears deletedAt on a version, making it visible
 * again in the sidebar. Anyone with deleteVersion permission can restore.
 */
export function restoreVersion(projectId: string, versionId: string): { ok: boolean; error?: string } {
  const idx = _projects.findIndex(p => p.id === projectId)
  if (idx === -1) return { ok: false, error: 'Project not found' }

  const project = _projects[idx]
  const updated: Project = {
    ...project,
    versions: project.versions.map(v =>
      v.id === versionId ? { ...v, deletedAt: undefined } : v
    ),
    updatedAt: new Date().toISOString(),
  }
  _projects = [..._projects.slice(0, idx), updated, ..._projects.slice(idx + 1)]
  notifyListeners()
  idbPutProject(updated).catch(err => {
    console.error('[ControlLens] restoreVersion: IndexedDB persist failed:', err)
  })
  restoreVersionInSupabase(projectId, versionId).catch(err => {
    console.error('[ControlLens] restoreVersion: Supabase failed:', err)
  })
  return { ok: true }
}

/**
 * permanentlyDeleteVersion — Day 10. Owner/Admin only. Removes the version
 * row entirely from local + Supabase. No recovery.
 */
export function permanentlyDeleteVersion(projectId: string, versionId: string): { ok: boolean; error?: string } {
  const idx = _projects.findIndex(p => p.id === projectId)
  if (idx === -1) return { ok: false, error: 'Project not found' }

  const updated: Project = {
    ..._projects[idx],
    versions: _projects[idx].versions.filter(v => v.id !== versionId),
    updatedAt: new Date().toISOString(),
  }
  _projects = [..._projects.slice(0, idx), updated, ..._projects.slice(idx + 1)]
  notifyListeners()
  idbPutProject(updated).catch(err => {
    console.error('[ControlLens] permanentlyDeleteVersion: IndexedDB persist failed:', err)
  })
  deleteVersionFromSupabase(projectId, versionId).catch(err => {
    console.error('[ControlLens] permanentlyDeleteVersion: Supabase failed:', err)
  })
  if (getActiveVersionId() === versionId) {
    setActiveVersionId(null)
  }
  return { ok: true }
}

export function moveVersionToProject(sourceProjectId: string, versionId: string, targetProjectId: string): boolean {
  const sourceIdx = _projects.findIndex(p => p.id === sourceProjectId)
  const targetIdx = _projects.findIndex(p => p.id === targetProjectId)
  if (sourceIdx === -1 || targetIdx === -1) return false
  if (sourceProjectId === targetProjectId) return false
  const sourceVersions = _projects[sourceIdx].versions
  const versionIdx = sourceVersions.findIndex(v => v.id === versionId)
  if (versionIdx === -1) return false
  const movedVersion = sourceVersions[versionIdx]
  const newSource: Project = {
    ..._projects[sourceIdx],
    versions: sourceVersions.filter((_, i) => i !== versionIdx),
    updatedAt: new Date().toISOString(),
  }
  const newTarget: Project = {
    ..._projects[targetIdx],
    versions: [movedVersion, ..._projects[targetIdx].versions],
    updatedAt: new Date().toISOString(),
  }
  _projects = _projects.map((p, i) => {
    if (i === sourceIdx) return newSource
    if (i === targetIdx) return newTarget
    return p
  })
  notifyListeners()
  Promise.all([idbPutProject(newSource), idbPutProject(newTarget)]).catch(err => {
    console.error('[ControlLens] moveVersionToProject: IndexedDB persist failed:', err)
  })
  // v15 — sync version's new parent to Supabase
  moveVersionInSupabase(versionId, targetProjectId).catch(err => {
    console.error('[ControlLens] moveVersionToProject: Supabase failed:', err)
  })
  if (getActiveVersionId() === versionId) {
    setActiveVersionId(null)
  }
  return true
}

export function renameProject(id: string, newName: string, projectId?: string) {
  const idx = _projects.findIndex(p => p.id === id)
  if (idx === -1) return
  const updated: Project = {
    ..._projects[idx],
    name: newName,
    updatedAt: new Date().toISOString(),
  }
  if (projectId !== undefined) updated.projectId = projectId
  _projects = [..._projects.slice(0, idx), updated, ..._projects.slice(idx + 1)]
  notifyListeners()
  idbPutProject(updated).catch(err => {
    console.error('[ControlLens] renameProject: IndexedDB persist failed:', err)
  })
  // v15 — sync rename to Supabase
  renameProjectInSupabase(id, newName, projectId).catch(err => {
    console.error('[ControlLens] renameProject: Supabase failed:', err)
  })
}

export function setProjectStatus(id: string, status: ProjectStatus) {
  const idx = _projects.findIndex(p => p.id === id)
  if (idx === -1) return

  // Day 10 — Completed auto-archives. Construction PMs think of "completed"
  // as "off my plate, file it away". The Archived status moves it out of the
  // active sidebar to the Archive page. Owner/Admin can un-archive later.
  const effectiveStatus: ProjectStatus = status === 'Completed' ? 'Archived' : status

  const updated: Project = {
    ..._projects[idx],
    status: effectiveStatus,
    updatedAt: new Date().toISOString(),
  }
  if (effectiveStatus !== 'Deleted') {
    updated.deletedAt = undefined
  }
  _projects = [..._projects.slice(0, idx), updated, ..._projects.slice(idx + 1)]
  notifyListeners()
  idbPutProject(updated).catch(err => {
    console.error('[ControlLens] setProjectStatus: IndexedDB persist failed:', err)
  })
  updateProjectStatusInSupabase(id, effectiveStatus).catch(err => {
    console.error('[ControlLens] setProjectStatus: Supabase failed:', err)
  })
  if ((effectiveStatus === 'Archived' || effectiveStatus === 'Deleted') && getActiveProjectId() === id) {
    const firstAvailable = _projects.find(p =>
      p.id !== id &&
      getProjectStatus(p) !== 'Archived' &&
      getProjectStatus(p) !== 'Deleted'
    )
    setActiveProjectId(firstAvailable?.id || null)
  }
}

export function updateVersionNarrative(
  projectId: string,
  versionId: string,
  narrative: string
): boolean {
  const idx = _projects.findIndex(p => p.id === projectId)
  if (idx === -1) return false
  const project = _projects[idx]
  const verIdx = project.versions.findIndex(v => v.id === versionId)
  if (verIdx === -1) return false
  const updatedVersions = [...project.versions]
  updatedVersions[verIdx] = {
    ...updatedVersions[verIdx],
    aiNarrative: narrative,
  }
  const updated: Project = {
    ...project,
    versions: updatedVersions,
  }
  _projects = [..._projects.slice(0, idx), updated, ..._projects.slice(idx + 1)]
  notifyListeners()
  idbPutProject(updated).catch(err => {
    console.error('[ControlLens] updateVersionNarrative: IndexedDB persist failed:', err)
  })
  return true
}

export function migrateLegacyData() {
  // No longer needed — hydrate() handles migration.
}

// Persist the Approval Readiness result on a version so it survives leaving
// and returning to the Approval Readiness page (mirrors updateVersionNarrative).
// Pass null to clear.
export function updateVersionApprovalResult(
  projectId: string,
  versionId: string,
  result: any | null
): boolean {
  const idx = _projects.findIndex(p => p.id === projectId)
  if (idx === -1) return false
  const project = _projects[idx]
  const verIdx = project.versions.findIndex(v => v.id === versionId)
  if (verIdx === -1) return false
  const updatedVersions = [...project.versions]
  updatedVersions[verIdx] = {
    ...updatedVersions[verIdx],
    approvalResult: result || undefined,
  }
  const updated: Project = {
    ...project,
    versions: updatedVersions,
  }
  _projects = [..._projects.slice(0, idx), updated, ..._projects.slice(idx + 1)]
  notifyListeners()
  idbPutProject(updated).catch(err => {
    console.error('[ControlLens] updateVersionApprovalResult: IndexedDB persist failed:', err)
  })
  return true
}

// CPMR_ENSURE_WORKSPACE_PROJECT: read-through cache; never writes a directory result back to the server.
export async function ensureWorkspaceProject(cloudId:string):Promise<Project>{
 const {loadWorkspaceProjectFromSupabase}=await import('./supabase/db')
 const incoming=await loadWorkspaceProjectFromSupabase(cloudId),old=_projects.find(p=>p.id===incoming.id)
 const merged:Project={...incoming,versions:incoming.versions.map(v=>{
  const prior=old?.versions.find(x=>x.id===v.id)
  return prior?.analysisState==='loaded'?{...prior,...v,analysis:prior.analysis,analysisState:'loaded' as const}:v
 })}
 _projects=old?_projects.map(p=>p.id===merged.id?merged:p):[..._projects,merged]
 notifyListeners();await idbPutProject(merged).catch(()=>{});return merged
}
