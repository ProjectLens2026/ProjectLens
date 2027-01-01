// =============================================================================
// ControlLens — Supabase data layer (v15, Session A)
//
// All cloud reads/writes for projects + schedule_versions. Keeps
// projectStore.ts free of Supabase SDK calls so the rest of the app can
// continue using its synchronous API.
//
// Data model mapping (Supabase schema ←→ ControlLens types):
//   projects.project_code         ←→ Project.projectId
//   projects.owner_party          ←→ Project.owner
//   projects.contractor           ←→ Project.gc
//   projects.contract_dates jsonb ←→ Project.contractDates
//   projects.control_basis jsonb  ←→ Project.controlBasis
//   projects.evm jsonb            ←→ Project.evm
//
//   schedule_versions.schedule_type  ←→ ScheduleVersion.scheduleType
//   schedule_versions.sequence_number ←→ ScheduleVersion.sequenceNumber
//   schedule_versions.snapshot jsonb ←→ ScheduleVersion.snapshot
//   schedule_versions.context jsonb  ←→ wraps {fullAnalysis, versionDates, projectContext}
//   schedule_versions.raw_xer_path   ←→ path to file in schedule-artifacts bucket
//   Flat columns (total_activities, complete, condition, ...) ←→ derived
//     from ScheduleVersion.analysis for fast listing without full payload
//
// File storage:
//   Raw XER text →  schedule-artifacts/{orgId}/{projectId}/{versionId}.xer
//   Analysis JSON  → schedule-artifacts/{orgId}/{projectId}/{versionId}.analysis.json.gz
//                    New files are gzip-compressed; legacy plain JSON remains readable.
// =============================================================================

import { createClient } from './client'
import type { Project, ScheduleVersion, ContractDates, ProjectControlBasis, ProjectStatus } from '../projectStore'
import type { EvmData } from '../evm'
import type { ScheduleType } from '../versionLabeler'

const BUCKET = 'schedule-artifacts'

async function gzipText(text: string): Promise<Blob | null> {
  if (typeof CompressionStream === 'undefined') return null
  const stream = new Blob([text], { type: 'application/json' })
    .stream()
    .pipeThrough(new CompressionStream('gzip'))
  return new Blob([await new Response(stream).arrayBuffer()], { type: 'application/gzip' })
}

async function readStoredAnalysis(blob: Blob, path: string): Promise<any> {
  if (!path.endsWith('.gz')) return JSON.parse(await blob.text())
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot decompress the stored schedule analysis. Update the browser and try again.')
  }
  const stream = blob.stream().pipeThrough(new DecompressionStream('gzip'))
  return JSON.parse(await new Response(stream).text())
}

// Translate ControlLens status values ('Active', 'On Hold', etc.) to the
// lowercase/snake_case format the Supabase CHECK constraint accepts.
function toDbStatus(s?: ProjectStatus): string {
  switch (s) {
    case 'Active': return 'active'
    case 'On Hold': return 'on_hold'
    case 'Completed': return 'completed'
    case 'Archived': return 'archived'
    case 'Deleted': return 'deleted'
    default: return 'active'
  }
}

// Reverse — translate DB status back to ControlLens format on load
function fromDbStatus(s?: string): ProjectStatus {
  switch (s) {
    case 'active': return 'Active'
    case 'on_hold': return 'On Hold'
    case 'completed': return 'Completed'
    case 'archived': return 'Archived'
    case 'deleted': return 'Deleted'
    default: return 'Active'
  }
}

// =============================================================================
// ID translation — local store uses 'proj_xxx' / 'ver_xxx' strings, Supabase
// uses UUIDs. Maintain a translation map in localStorage so the same local
// project always maps to the same cloud UUID across reloads.
// =============================================================================

function getLocalIdMap(): Record<string, string> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = localStorage.getItem('pl_id_map')
    return raw ? JSON.parse(raw) : {}
  } catch { return {} }
}

function setLocalIdMap(map: Record<string, string>) {
  if (typeof window === 'undefined') return
  try { localStorage.setItem('pl_id_map', JSON.stringify(map)) } catch {}
}

// Return a stable UUID for the given local id. Creates one the first time
// it's seen and persists the mapping. If the input already looks like a
// UUID, returns it unchanged.
function toUuid(localId: string): string {
  // UUID regex (any version, dashed form)
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(localId)) {
    return localId
  }
  const map = getLocalIdMap()
  if (map[localId]) return map[localId]
  // crypto.randomUUID is available in all modern browsers
  const newUuid: string = typeof crypto !== 'undefined' && (crypto as any).randomUUID
    ? (crypto as any).randomUUID()
    : `${Math.random().toString(16).slice(2, 10)}-${Math.random().toString(16).slice(2, 6)}-4${Math.random().toString(16).slice(2, 5)}-${(8 + Math.floor(Math.random() * 4)).toString(16)}${Math.random().toString(16).slice(2, 5)}-${Math.random().toString(16).slice(2, 14)}`
  map[localId] = newUuid
  setLocalIdMap(map)
  return newUuid
}



// Returns the current user's primary organization ID, creating one if they
// don't have one yet. Called once on app load (via projectStore.hydrate).
//
// The existing schema has a multi-tenant org model — every project belongs
// to an org, and users are members of one or more orgs. For now ControlLens
// just creates a single personal workspace per new user, but the data model
// supports multi-org teams whenever you're ready.
export async function ensureUserHasOrg(): Promise<string | null> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  // Existing membership?
  const { data: members, error: memberErr } = await supabase
    .from('organization_members')
    .select('org_id')
    .eq('user_id', user.id)
    .limit(1)

  if (memberErr) {
    console.error('[db.ensureUserHasOrg] read failed:', memberErr.message)
    return null
  }
  if (members && members.length > 0) {
    return members[0].org_id
  }

  // Create personal workspace
  const displayName = (user.user_metadata as any)?.name
    || user.email?.split('@')[0]
    || 'user'
  const { data: org, error: orgErr } = await supabase
    .from('organizations')
    .insert({
      name: `${displayName}'s workspace`,
      account_type: 'personal',
      created_by: user.id,
      status: 'active',
    })
    .select('id')
    .single()
  if (orgErr || !org) {
    console.error('[db.ensureUserHasOrg] org insert failed:', orgErr?.message)
    return null
  }
  const { error: insertErr } = await supabase
    .from('organization_members')
    .insert({
      org_id: org.id,
      user_id: user.id,
      role: 'admin',
      invited_by: user.id,
    })
  if (insertErr) {
    console.error('[db.ensureUserHasOrg] member insert failed:', insertErr.message)
  }
  console.log('[db] created personal workspace', org.id, 'for', user.email)

  // Day 13 — Fire-and-forget owner notification. We don't await this and we
  // never let a failure here propagate. The endpoint has its own auth check
  // and 5-minute age guard to prevent abuse.
  try {
    fetch('/api/notify-signup', { method: 'POST' }).catch(() => {})
  } catch {}

  return org.id
}

// =============================================================================
// READ — fetch all projects + versions for current user
// =============================================================================

export async function loadProjectsFromSupabase(): Promise<Project[] | null> {
  const supabase = createClient()
  const orgId = await ensureUserHasOrg()
  if (!orgId) return null  // Not signed in or org bootstrap failed

  // Load only the compact review summary with the project list. The complete
  // findings/snapshot remain in schedule_review_results and are fetched only
  // when Review Schedule or a report is opened.
  let { data: rows, error } = await supabase
    .from('projects')
    .select('*, schedule_versions(*, schedule_review_results(version_id, mode, readiness_status, readiness_label, total_score, grade, critical_gates_passed, counts, generated_at))')
    .eq('org_id', orgId)
    .order('updated_at', { ascending: false }).limit(100)

  // Safe deployment order: if application code reaches production before the
  // migration is applied, project loading still works. Reviews remain local
  // until the schedule_review_results migration is installed.
  if (error) {
    console.warn('[db.loadProjects] review summary join unavailable; falling back:', error.message)
    const fallback = await supabase
      .from('projects')
      .select('*, schedule_versions(*)')
      .eq('org_id', orgId)
      .order('updated_at', { ascending: false }).limit(100)
    rows = fallback.data
    error = fallback.error
  }

  if (error) {
    console.error('[db.loadProjects] failed:', error.message)
    return null
  }
  if (!rows) return []

  // Return lightweight projects/version summaries only. Detailed CPM
  // analyses are multi-megabyte Storage objects and are loaded separately for
  // the selected version. This keeps portfolio/sidebar hydration bounded as
  // the organization accumulates projects and monthly updates.
  const selected=typeof localStorage!=='undefined'?localStorage.getItem('pl_active_project_id'):null
  const selectedUuid=selected&&(/^[0-9a-f-]{36}$/i.test(selected)?selected:getLocalIdMap()[selected])
  if(selectedUuid&&!rows.some((r:any)=>r.id===selectedUuid)){
    const {data:extra}=await supabase.from('projects').select('*, schedule_versions(*)').eq('id',selectedUuid).eq('org_id',orgId).maybeSingle()
    if(extra)rows.push(extra)
  }
  return rows.map(rowToProject)
}

export async function loadVersionAnalysisFromSupabase(
  versionIdLocal: string,
  knownPath?: string,
  identity?: { projectId?: string; fileName?: string; dataDate?: string },
): Promise<{ ok: boolean; analysis?: any; path?: string; error?: string }> {
  const supabase = createClient()
  let path = knownPath
  let inlineAnalysis: any = null

  if (!path) {
    const { data, error } = await supabase
      .from('schedule_versions')
      .select('analysis_path, context')
      .eq('id', toUuid(versionIdLocal))
      .maybeSingle()
    if (error) console.warn('[db.loadVersionAnalysis] direct version lookup failed:', error.message)
    path = data?.analysis_path || undefined
    inlineAnalysis = data?.context?.fullAnalysis || null
  }

  // Older browser caches can retain a local version ID after the local→cloud
  // UUID map has been cleared or replaced. Recover deterministically from the
  // version identity instead of exposing PostgREST's "cannot coerce" error.
  if (!path && !inlineAnalysis && identity?.projectId && identity.fileName) {
    const orgId = await ensureUserHasOrg()
    if (orgId) {
      let query = supabase
        .from('schedule_versions')
        .select('id, analysis_path, context, data_date, uploaded_at')
        .eq('org_id', orgId)
        .eq('project_id', toUuid(identity.projectId))
        .eq('file_name', identity.fileName)
      if (identity.dataDate) query = query.eq('data_date', identity.dataDate)
      const { data: projectMatches, error } = await query
        .order('uploaded_at', { ascending: false })
        .limit(2)
      let matches = projectMatches?.filter(row => row.analysis_path || row.context?.fullAnalysis) || []
      if (error) {
        console.warn('[db.loadVersionAnalysis] identity recovery failed:', error.message)
      }
      // If the project UUID mapping was also stale, make one organization-
      // scoped recovery attempt. Only accept an unambiguous match so a common
      // filename can never attach another project's analysis.
      if (!matches?.length) {
        let orgQuery = supabase
          .from('schedule_versions')
          .select('id, analysis_path, context, data_date, uploaded_at')
          .eq('org_id', orgId)
          .eq('file_name', identity.fileName)
        if (identity.dataDate) orgQuery = orgQuery.eq('data_date', identity.dataDate)
        const { data: orgMatches, error: orgError } = await orgQuery
          .order('uploaded_at', { ascending: false })
          .limit(2)
        if (orgError) console.warn('[db.loadVersionAnalysis] organization recovery failed:', orgError.message)
        const usableOrgMatches = orgMatches?.filter(row => row.analysis_path || row.context?.fullAnalysis) || []
        matches = usableOrgMatches.length === 1 ? usableOrgMatches : []
        if (usableOrgMatches.length > 1) {
          console.warn('[db.loadVersionAnalysis] organization recovery was ambiguous; no mapping was changed')
        }
      }
      if (matches?.length) {
        const recovered = matches[0]
        path = recovered.analysis_path || undefined
        inlineAnalysis = recovered.context?.fullAnalysis || null
        const map = getLocalIdMap()
        map[versionIdLocal] = recovered.id
        setLocalIdMap(map)
        console.log('[db.loadVersionAnalysis] repaired local version mapping', versionIdLocal, '→', recovered.id)
      }
    }
  }

  if (inlineAnalysis) {
    console.log('[db.loadVersionAnalysis] loaded legacy inline analysis for', versionIdLocal)
    return { ok: true, analysis: inlineAnalysis }
  }
  if (!path) return { ok: false, error: 'The stored analysis could not be matched to this schedule version. Re-upload this version if the problem continues.' }
  try {
    const { data: blob, error } = await supabase.storage.from(BUCKET).download(path)
    if (error || !blob) return { ok: false, error: error?.message || 'The analysis file could not be downloaded.' }
    const analysis = await readStoredAnalysis(blob, path)
    return { ok: true, analysis, path }
  } catch (error: any) {
    return { ok: false, error: error?.message || 'The analysis file could not be read.' }
  }
}

function getLocalIdForUuid(cloudUuid: string, prefix: 'proj' | 'ver'): string {
  // Reverse lookup in the id map. If we have a local→cloud entry whose
  // value matches this UUID, return the local key. Otherwise create a
  // fresh local id and store the mapping (so subsequent loads are stable).
  const map = getLocalIdMap()
  for (const [localId, mappedUuid] of Object.entries(map)) {
    if (mappedUuid === cloudUuid) return localId
  }
  // First time seeing this cloud row — mint a local id and persist mapping
  const localId = `${prefix}_${cloudUuid.replace(/-/g, '').slice(0, 12)}`
  map[localId] = cloudUuid
  setLocalIdMap(map)
  return localId
}

function rowToProject(row: any): Project {
  const versions: ScheduleVersion[] = (row.schedule_versions || []).map(rowToVersion)
  versions.sort((a, b) =>
    new Date(b.dataDate || b.uploadedAt).getTime() -
    new Date(a.dataDate || a.uploadedAt).getTime()
  )
  return {
    id: getLocalIdForUuid(row.id, 'proj'),
    name: row.name,
    projectId: row.project_code || undefined,
    owner: row.owner_party || undefined,
    contractValue: row.contract_value || undefined,
    phase: row.phase || undefined,
    status: fromDbStatus(row.status),
    deletedAt: row.status === 'deleted' ? row.updated_at : undefined,
    contractDates: row.contract_dates || undefined,
    controlBasis: row.control_basis || undefined,
    evm: row.evm || undefined,
    versions,
    rfis: [],  // Session B will fetch from rfis table
    changeOrders: [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function rowToVersion(row: any): ScheduleVersion {
  const context = row.context || {}
  const embeddedReview = Array.isArray(row.schedule_review_results)
    ? row.schedule_review_results[0]
    : row.schedule_review_results
  const approvalSummary = embeddedReview ? {
    mode: embeddedReview.mode,
    readinessStatus: embeddedReview.readiness_status,
    readinessLabel: embeddedReview.readiness_label,
    recommendation: embeddedReview.readiness_label,
    totalScore: Number(embeddedReview.total_score || 0),
    grade: embeddedReview.grade || '—',
    counts: embeddedReview.counts || {},
    criticalGates: {
      passed: embeddedReview.critical_gates_passed !== false,
      failed: [],
    },
    generatedAt: embeddedReview.generated_at,
    summaryOnly: true,
  } : undefined
  const isMicrosoftProjectXml = String(row.file_name || '').toLowerCase().endsWith('.xml')
  // v15 — full analysis lives in Storage (loaded async by loadProjectsFromSupabase).
  // For the initial row mapping, build a stub from the flat columns so the
  // listing renders immediately, then the storage load swaps in the full data.
  const analysis = {
    totalActivities: row.total_activities ?? 0,
    complete: row.complete ?? 0,
    inProgress: row.in_progress ?? 0,
    notStarted: row.not_started ?? 0,
    healthScore: row.health_score ?? 0,
    condition: row.condition || undefined,
    delayDays: row.delay_days ?? 0,
    negativeFloat: row.negative_float ?? 0,
    contractEnd: row.contract_end || undefined,
    projectedEnd: row.projected_end || undefined,
    dataDate: row.data_date || undefined,
    sourceFormat: isMicrosoftProjectXml ? 'MS_PROJECT_XML' : 'PRIMAVERA_XER',
    sourceLabel: isMicrosoftProjectXml ? 'Microsoft Project XML' : 'Primavera P6 XER',
    fileType: isMicrosoftProjectXml ? 'Microsoft Project XML' : 'Primavera P6 XER',
  }
  return {
    id: getLocalIdForUuid(row.id, 'ver'),
    uploadedAt: row.uploaded_at,
    deletedAt: row.deleted_at || undefined,
    archivedAt: row.archived_at || undefined,
    dataDate: row.data_date || undefined,
    fileName: row.file_name || '',
    versionLabel: row.version_label || undefined,
    scheduleType: (row.schedule_type as ScheduleType) || undefined,
    sequenceNumber: row.sequence_number ?? undefined,
    snapshot: row.snapshot || undefined,
    aiNarrative: row.ai_narrative || undefined,
    approvalResult: approvalSummary,
    context: context.projectContext || {},
    versionDates: context.versionDates || undefined,
    parentVersionId: context.parentVersionId || undefined,
    analysis,
    analysisPath: row.analysis_path || undefined,
    analysisState: row.analysis_path ? 'summary' : 'unavailable',
    // rawXER lives in storage now; we don't pull it eagerly.
    // analysis_path and raw_xer_path retained as references.
    rawXER: undefined,
  }
}

// =============================================================================
// WRITE — insert project (with first version) on createProject()
// =============================================================================

// Phase A.1 + A.2 + B.1 — Project limit + trial + Stripe billing
// Returns the org's plan info: project_limit, project count, trial state, billing state.
export type SubscriptionStatus =
  | 'trial'
  | 'active'
  | 'past_due'
  | 'canceled'
  | 'lifetime'

export interface OrgPlanInfo {
  orgId: string
  // Project limit (Phase A.1)
  projectLimit: number
  currentCount: number
  atLimit: boolean
  remaining: number
  // Trial / subscription (Phase A.2)
  subscriptionStatus: SubscriptionStatus
  trialEndsAt: Date | null
  // Whole days remaining in the trial. Null if not on trial (lifetime/active/etc).
  // Negative if trial has expired.
  daysLeftInTrial: number | null
  // True only if subscriptionStatus === 'trial' AND trial_ends_at < now()
  trialExpired: boolean
  // Convenience flag: can the user create a new project right now?
  // False if at project limit OR trial expired OR canceled.
  canCreateProject: boolean
  // Convenience flag: can the user use Pro features (TIA, Trend, EVM)?
  // False if trial expired OR canceled. True for trial-active, active, past_due, lifetime.
  canUseProFeatures: boolean
  // Phase B.1 — Stripe billing
  stripeCustomerId: string | null
  stripeSubscriptionId: string | null
  // HARD-BLOCK flag — true if the user needs to pay before they can use ANY
  // part of the dashboard. Used by the layout's paywall gate.
  //   trial && trialExpired  → true
  //   canceled               → true
  //   past_due               → false (give Stripe's 1-2 day retry window)
  //   active / lifetime      → false
  requiresPayment: boolean
}

export async function getOrgPlanInfo(): Promise<OrgPlanInfo | null> {
  const supabase = createClient()
  const orgId = await ensureUserHasOrg()
  if (!orgId) return null

  // Read project_limit + trial + Stripe fields from the org
  const { data: orgRow, error: orgErr } = await supabase
    .from('organizations')
    .select('project_limit, subscription_status, trial_ends_at, stripe_customer_id, stripe_subscription_id')
    .eq('id', orgId)
    .single()
  if (orgErr || !orgRow) {
    console.error('[db.getOrgPlanInfo] failed to read org:', orgErr)
    return null
  }
  const projectLimit = orgRow.project_limit ?? 5
  const subscriptionStatus = (orgRow.subscription_status ?? 'trial') as SubscriptionStatus
  const trialEndsAt = orgRow.trial_ends_at ? new Date(orgRow.trial_ends_at) : null
  const stripeCustomerId = orgRow.stripe_customer_id ?? null
  const stripeSubscriptionId = orgRow.stripe_subscription_id ?? null

  // Count active (non-deleted) projects in this org
  const { count, error: countErr } = await supabase
    .from('projects')
    .select('id', { count: 'exact', head: true })
    .eq('org_id', orgId)
  if (countErr) {
    console.error('[db.getOrgPlanInfo] failed to count projects:', countErr)
    return null
  }
  const currentCount = count ?? 0
  const atLimit = currentCount >= projectLimit

  // Trial math. Days are calendar days, rounded UP (so "1 day left" until
  // it really hits zero). Only meaningful when subscriptionStatus === 'trial'.
  let daysLeftInTrial: number | null = null
  let trialExpired = false
  if (subscriptionStatus === 'trial' && trialEndsAt) {
    const msLeft = trialEndsAt.getTime() - Date.now()
    daysLeftInTrial = Math.ceil(msLeft / 86400000)
    trialExpired = msLeft <= 0
  }

  // Phase B.1 — hard-block flag. True when user needs to pay before they
  // can use the dashboard at all. past_due is NOT hard-blocked (Stripe
  // retries for 1-2 days first). Lifetime and active are never blocked.
  const requiresPayment =
    (subscriptionStatus === 'trial' && trialExpired) ||
    subscriptionStatus === 'canceled'

  // Convenience flags used by UI + server-side guards
  const canUseProFeatures = !requiresPayment
  const canCreateProject = !atLimit && !requiresPayment

  return {
    orgId,
    projectLimit,
    currentCount,
    atLimit,
    remaining: Math.max(0, projectLimit - currentCount),
    subscriptionStatus,
    trialEndsAt,
    daysLeftInTrial,
    trialExpired,
    canCreateProject,
    canUseProFeatures,
    stripeCustomerId,
    stripeSubscriptionId,
    requiresPayment,
  }
}

export async function insertProjectToSupabase(project: Project & {portfolioGroupId?: string}): Promise<boolean> {
  const supabase = createClient()
  const orgId = await ensureUserHasOrg()
  if (!orgId) return false
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false

  // Phase A.1 + A.2 + B.1 — plan limit + trial + Stripe guard (defense in depth)
  const plan = await getOrgPlanInfo()
  if (plan && plan.requiresPayment) {
    console.error('[db.insertProject] BLOCKED — payment required:', {
      orgId,
      subscriptionStatus: plan.subscriptionStatus,
      trialEndsAt: plan.trialEndsAt,
    })
    return false
  }
  if (plan && plan.atLimit) {
    console.error('[db.insertProject] BLOCKED — org at project limit:', {
      orgId,
      projectLimit: plan.projectLimit,
      currentCount: plan.currentCount,
    })
    return false
  }

  // Pull GC name from the project's first version context (PM enters it in
  // the upload form; lives at the version level, not project level).
  const gcFromContext = project.versions?.[0]?.context?.gc || null

  // Convert local 'proj_xxx' id to a stable UUID for Postgres
  const cloudProjectId = toUuid(project.id)

  // Insert the project row
  const { error: projErr } = await supabase
    .from('projects')
    .insert({
      id: cloudProjectId,
      ...(project.portfolioGroupId ? {portfolio_group_id: project.portfolioGroupId} : {}),
      org_id: orgId,
      project_code: project.projectId || null,
      name: project.name,
      created_by: user.id,
      owner_party: project.owner || null,
      contractor: gcFromContext,
      contract_value: project.contractValue || null,
      phase: project.phase || null,
      status: toDbStatus(project.status),
      contract_dates: project.contractDates || null,
      control_basis: project.controlBasis || {},
      evm: project.evm || null,
    })

  if (projErr) {
    console.error('[db.insertProject] project row failed:', {
      message: projErr.message,
      code: (projErr as any).code,
      details: (projErr as any).details,
      hint: (projErr as any).hint,
      full: projErr,
      attempted: {
        id: cloudProjectId,
        org_id: orgId,
        project_code: project.projectId,
        name: project.name,
        status: toDbStatus(project.status),
        contract_dates: project.contractDates,
      },
    })
    return false
  }
  console.log('[db] inserted project', cloudProjectId, project.projectId)

  // Insert each version (uses the cloud UUID for project_id linkage)
  for (const v of project.versions) {
    const ok = await insertVersionToSupabase(cloudProjectId, v, orgId, user.id)
    if (!ok) return false
  }
  return true
}

// =============================================================================
// WRITE — add a single version to an existing project
// =============================================================================

export async function addVersionToSupabase(
  projectId: string,
  version: ScheduleVersion,
): Promise<boolean> {
  const supabase = createClient()
  const orgId = await ensureUserHasOrg()
  if (!orgId) return false
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false
  // Translate the local project id to its cloud UUID
  const cloudProjectId = toUuid(projectId)
  return insertVersionToSupabase(cloudProjectId, version, orgId, user.id)
}

// Internal — handles the actual version insert + raw XER upload + analysis upload
async function insertVersionToSupabase(
  projectId: string,
  version: ScheduleVersion,
  orgId: string,
  userId: string,
): Promise<boolean> {
  const supabase = createClient()
  const cloudVersionId = toUuid(version.id)

  // 1. Upload the raw schedule source to storage if present. The database
  // column keeps its legacy raw_xer_path name, but may point to XER or XML.
  let rawXerPath: string | null = null
  if (version.rawXER && version.rawXER.length > 0) {
    const sourceExtension = String(version.fileName || '').toLowerCase().endsWith('.xml') ? 'xml' : 'xer'
    const sourceContentType = sourceExtension === 'xml' ? 'application/xml' : 'text/plain'
    rawXerPath = `${orgId}/${projectId}/${cloudVersionId}.${sourceExtension}`
    const blob = new Blob([version.rawXER], { type: sourceContentType })
    const { error: upErr } = await supabase.storage
      .from(BUCKET)
      .upload(rawXerPath, blob, { upsert: true, contentType: sourceContentType })
    if (upErr) {
      console.error('[db.addVersion] raw XER upload failed:', upErr.message)
      rawXerPath = null
    } else {
      console.log('[db] uploaded raw XER to storage', rawXerPath, `(${(version.rawXER.length / 1024).toFixed(0)} KB)`)
    }
  }

  // 2. Upload the FULL analysis JSON to storage. New analyses are compressed
  //    in the browser before upload, substantially reducing Storage and
  //    network transfer for large schedules. The reader remains compatible
  //    with every legacy uncompressed .analysis.json object.
  let analysisPath: string | null = null
  if (version.analysis) {
    try {
      const json = JSON.stringify(version.analysis)
      const compressed = await gzipText(json)
      analysisPath = compressed
        ? `${orgId}/${projectId}/${cloudVersionId}.analysis.json.gz`
        : `${orgId}/${projectId}/${cloudVersionId}.analysis.json`
      const blob = compressed || new Blob([json], { type: 'application/json' })
      const { error: upErr } = await supabase.storage
        .from(BUCKET)
        .upload(analysisPath, blob, {
          upsert: true,
          contentType: compressed ? 'application/gzip' : 'application/json',
        })
      if (upErr) {
        console.error('[db.addVersion] analysis upload failed:', upErr.message)
        analysisPath = null
      } else {
        const originalKb = json.length / 1024
        const storedKb = blob.size / 1024
        console.log(
          '[db] uploaded analysis to storage',
          analysisPath,
          `(${storedKb.toFixed(0)} KB stored; ${originalKb.toFixed(0)} KB original)`,
        )
      }
    } catch (e) {
      console.error('[db.addVersion] analysis stringify/upload failed:', e)
    }
  }

  // 3. Build a SMALL context bundle (no full analysis) — PM context + per-version dates only
  const contextBundle = {
    projectContext: version.context || null,
    versionDates: version.versionDates || null,
    parentVersionId: version.parentVersionId || null,
  }
  const a = version.analysis || {}

  // 4. Insert the schedule_versions row (slim — heavy analysis is in storage now)
  const { error: rowErr } = await supabase
    .from('schedule_versions')
    .insert({
      id: cloudVersionId,
      project_id: projectId,
      org_id: orgId,
      uploaded_by: userId,
      file_name: version.fileName,
      version_label: version.versionLabel || null,
      data_date: version.dataDate || null,
      contract_end: a.contractEnd || null,
      projected_end: a.projectedEnd || null,
      uploaded_at: version.uploadedAt,
      total_activities: a.totalActivities ?? 0,
      complete: a.complete ?? 0,
      in_progress: a.inProgress ?? 0,
      not_started: a.notStarted ?? 0,
      health_score: a.healthScore ?? 0,
      condition: a.condition || null,
      delay_days: a.delayDays ?? 0,
      negative_float: a.negativeFloat ?? 0,
      out_of_sequence: Array.isArray(a.outOfSequence) ? a.outOfSequence.length : 0,
      ai_narrative: version.aiNarrative || null,
      raw_xer_path: rawXerPath,
      analysis_path: analysisPath,
      context: contextBundle,
      schedule_type: version.scheduleType || null,
      sequence_number: typeof version.sequenceNumber === 'number' ? version.sequenceNumber : null,
      snapshot: version.snapshot || null,
      is_baseline: version.scheduleType === 'baseline' || version.scheduleType === 'rebaseline',
    })

  if (rowErr) {
    console.error('[db.addVersion] row insert failed:', rowErr.message)
    return false
  }
  // Return the durable Storage reference through the version object supplied
  // by projectStore. This lets the current session evict and later reload a
  // newly uploaded analysis without requiring a browser refresh first.
  version.analysisPath = analysisPath || undefined
  console.log('[db] inserted version', version.versionLabel || cloudVersionId)
  return true
}

// =============================================================================
// WRITE — update project-level fields (contract dates, EVM, etc.)
// =============================================================================

export async function updateProjectContractDatesInSupabase(
  projectId: string,
  dates: ContractDates,
): Promise<boolean> {
  const supabase = createClient()
  const { error } = await supabase
    .from('projects')
    .update({ contract_dates: dates, updated_at: new Date().toISOString() })
    .eq('id', toUuid(projectId))
  if (error) {
    console.error('[db.updateContractDates] failed:', error.message)
    return false
  }
  return true
}

export async function readProjectBasis(projectId:string):Promise<ProjectControlBasis|undefined>{
  const {data,error}=await createClient().from('projects').select('control_basis').eq('id',toUuid(projectId)).single()
  if(error||!data)throw new Error('Could not refresh project settings.')
  return data.control_basis??undefined
}

export async function updateProjectControlBasisInSupabase(
  projectId: string,
  basis: ProjectControlBasis,
  expectedUpdatedAt?: string,
): Promise<boolean> {
  // A stale settings tab must not replace actions saved by another reviewer.
  // Check the basis timestamp atomically, independent of changes to other columns.
  const update = createClient().from('projects')
    .update({ control_basis: basis, updated_at: new Date().toISOString() })
    .eq('id', toUuid(projectId))
  const guarded = expectedUpdatedAt === undefined
    ? update.is('control_basis->>updatedAt', null)
    : update.eq('control_basis->>updatedAt', expectedUpdatedAt)
  const {data,error} = await guarded.select('id').maybeSingle()
  if (error) console.error('[db.updateProjectControlBasis] failed:', error.message)
  return !!data && !error
}

export async function updateProjectEvmInSupabase(
  projectId: string,
  evm: EvmData,
): Promise<boolean> {
  const supabase = createClient()
  const { error } = await supabase
    .from('projects')
    .update({ evm, updated_at: new Date().toISOString() })
    .eq('id', toUuid(projectId))
  if (error) {
    console.error('[db.updateEvm] failed:', error.message)
    return false
  }
  return true
}

// =============================================================================
// WRITE — soft delete (status changes)
// =============================================================================

export async function updateProjectStatusInSupabase(
  projectId: string,
  status: ProjectStatus,
): Promise<boolean> {
  const supabase = createClient()
  const { error } = await supabase
    .from('projects')
    .update({ status: toDbStatus(status), updated_at: new Date().toISOString() })
    .eq('id', toUuid(projectId))
  if (error) {
    console.error('[db.updateStatus] failed:', error.message)
    return false
  }
  console.log('[db] updated status', projectId, '→', toDbStatus(status))
  return true
}

// =============================================================================
// WRITE — hard delete project (with cascade + storage cleanup)
// =============================================================================

export async function deleteProjectFromSupabase(projectId: string): Promise<boolean> {
  const supabase = createClient()
  const orgId = await ensureUserHasOrg()
  if (!orgId) return false
  const cloudId = toUuid(projectId)

  // Best-effort: remove all storage files under this project's folder so
  // we don't orphan raw XER + analysis JSON blobs in the bucket.
  try {
    const folder = `${orgId}/${cloudId}/`
    const { data: files } = await supabase.storage.from(BUCKET).list(folder, { limit: 1000 })
    if (files && files.length > 0) {
      const paths = files.map(f => folder + f.name)
      await supabase.storage.from(BUCKET).remove(paths)
      console.log('[db] removed', paths.length, 'storage file(s) for project', cloudId)
    }
  } catch (e) {
    console.warn('[db.deleteProject] storage cleanup skipped:', e)
  }

  // Delete the project row. Foreign key cascade on schedule_versions / rfis
  // /change_orders should drop those automatically.
  const { error } = await supabase.from('projects').delete().eq('id', cloudId)
  if (error) {
    console.error('[db.deleteProject] failed:', error.message)
    return false
  }
  console.log('[db] permanently deleted project', cloudId)
  return true
}

// =============================================================================
// WRITE — delete a single version (with its storage files)
// =============================================================================

export async function deleteVersionFromSupabase(
  projectIdLocal: string,
  versionIdLocal: string,
): Promise<boolean> {
  const supabase = createClient()
  const orgId = await ensureUserHasOrg()
  if (!orgId) return false
  const cloudProjectId = toUuid(projectIdLocal)
  const cloudVersionId = toUuid(versionIdLocal)

  // Best-effort cleanup of storage files for this version
  try {
    const paths = [
      `${orgId}/${cloudProjectId}/${cloudVersionId}.xer`,
      `${orgId}/${cloudProjectId}/${cloudVersionId}.xml`,
      `${orgId}/${cloudProjectId}/${cloudVersionId}.analysis.json`,
      `${orgId}/${cloudProjectId}/${cloudVersionId}.analysis.json.gz`,
    ]
    await supabase.storage.from(BUCKET).remove(paths)
  } catch (e) {
    console.warn('[db.deleteVersion] storage cleanup skipped:', e)
  }

  const { error } = await supabase.from('schedule_versions').delete().eq('id', cloudVersionId)
  if (error) {
    console.error('[db.deleteVersion] failed:', error.message)
    return false
  }
  console.log('[db] deleted version', cloudVersionId)
  return true
}

// =============================================================================
// WRITE — rename project + update project_code
// =============================================================================

export async function renameProjectInSupabase(
  projectId: string,
  newName: string,
  newProjectCode?: string,
): Promise<boolean> {
  const supabase = createClient()
  const update: any = { name: newName, updated_at: new Date().toISOString() }
  if (newProjectCode !== undefined) update.project_code = newProjectCode
  const { error } = await supabase.from('projects').update(update).eq('id', toUuid(projectId))
  if (error) {
    console.error('[db.rename] failed:', error.message)
    return false
  }
  console.log('[db] renamed project', projectId, '→', newName)
  return true
}

// =============================================================================
// WRITE — move version to a different project
// =============================================================================

export async function moveVersionInSupabase(
  versionIdLocal: string,
  newProjectIdLocal: string,
): Promise<boolean> {
  const supabase = createClient()
  const { error } = await supabase
    .from('schedule_versions')
    .update({ project_id: toUuid(newProjectIdLocal) })
    .eq('id', toUuid(versionIdLocal))
  if (error) {
    console.error('[db.moveVersion] failed:', error.message)
    return false
  }
  console.log('[db] moved version', versionIdLocal, '→ project', newProjectIdLocal)
  return true
}

// =============================================================================
// Phase 3C — Members + Invitations helpers
// =============================================================================

export interface OrgMember {
  user_id: string
  email: string
  name: string
  role: string
  joined_at: string
  is_self: boolean
}

export interface Invitation {
  id: string
  email: string
  role: string
  token: string
  expires_at: string
  created_at: string
  invited_by_email: string
}

/**
 * loadOrgMembers — list everyone in the user's primary org. Used by the
 * Settings → Members tab.
 */
export async function loadOrgMembers(): Promise<OrgMember[]> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const orgId = await ensureUserHasOrg()
  if (!orgId) return []

  const { data: members, error } = await supabase
    .from('organization_members')
    .select('user_id, role, joined_at')
    .eq('org_id', orgId)
    .order('joined_at', { ascending: true })

  if (error || !members) {
    console.error('[db.loadOrgMembers] failed:', error?.message)
    return []
  }

  // Fetch profile data for each member
  const ids = members.map(m => m.user_id)
  const { data: profiles } = await supabase
    .from('profiles')
    .select('id, email, name')
    .in('id', ids)

  const profileMap = new Map<string, { email: string; name: string }>()
  for (const p of (profiles || [])) {
    profileMap.set(p.id, { email: p.email || '', name: p.name || '' })
  }

  return members.map(m => {
    const profile = profileMap.get(m.user_id) || { email: '', name: '' }
    return {
      user_id: m.user_id,
      email: profile.email,
      name: profile.name || profile.email.split('@')[0] || 'Unknown',
      role: m.role,
      joined_at: m.joined_at,
      is_self: m.user_id === user.id,
    }
  })
}

/**
 * loadPendingInvitations — invitations that haven't been accepted or revoked,
 * and haven't expired yet. Shown in Settings → Invitations.
 */
export async function loadPendingInvitations(): Promise<Invitation[]> {
  const supabase = createClient()
  const orgId = await ensureUserHasOrg()
  if (!orgId) return []

  const { data: invitations, error } = await supabase
    .from('invitations')
    .select('id, email, role, token, expires_at, created_at, invited_by')
    .eq('org_id', orgId)
    .is('accepted_at', null)
    .is('revoked_at', null)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })

  if (error || !invitations) {
    console.error('[db.loadPendingInvitations] failed:', error?.message)
    return []
  }

  // Map inviter user_id → email
  const inviterIds = Array.from(new Set(invitations.map(i => i.invited_by).filter(Boolean)))
  const { data: inviters } = inviterIds.length > 0
    ? await supabase.from('profiles').select('id, email').in('id', inviterIds)
    : { data: [] }
  const inviterMap = new Map<string, string>()
  for (const i of (inviters || [])) inviterMap.set(i.id, i.email || '')

  return invitations.map(i => ({
    id: i.id,
    email: i.email,
    role: i.role,
    token: i.token,
    expires_at: i.expires_at,
    created_at: i.created_at,
    invited_by_email: inviterMap.get(i.invited_by) || '',
  }))
}

/**
 * createInvitation — admin generates a fresh invitation. Returns the
 * acceptance URL (https://app.control-lens.com/auth/accept-invite?token=...)
 * which the admin pastes into an email/Slack/WhatsApp to the recipient.
 *
 * Default expiry: 7 days.
 */
export async function createInvitation(opts: {
  email: string
  role: string
}): Promise<{ ok: boolean; token?: string; acceptUrl?: string; error?: string }> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: 'Not signed in' }

  const orgId = await ensureUserHasOrg()
  if (!orgId) return { ok: false, error: 'No active org' }

  const normalizedEmail = opts.email.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    return { ok: false, error: 'Invalid email address' }
  }

  // Generate a 36-char UUID token
  const token = typeof crypto !== 'undefined' && (crypto as any).randomUUID
    ? (crypto as any).randomUUID()
    : Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)

  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()

  const { error } = await supabase
    .from('invitations')
    .insert({
      org_id: orgId,
      email: normalizedEmail,
      role: opts.role,
      token,
      invited_by: user.id,
      expires_at: expiresAt,
    })

  if (error) {
    console.error('[db.createInvitation] failed:', error)
    return { ok: false, error: error.message }
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://app.control-lens.com'
  return {
    ok: true,
    token,
    acceptUrl: `${origin}/auth/accept-invite?token=${encodeURIComponent(token)}`,
  }
}

/**
 * revokeInvitation — admin cancels a pending invitation by marking it revoked.
 */
export async function revokeInvitation(invitationId: string): Promise<boolean> {
  const supabase = createClient()
  const { error } = await supabase
    .from('invitations')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', invitationId)
  if (error) {
    console.error('[db.revokeInvitation] failed:', error.message)
    return false
  }
  return true
}

/**
 * lookupInvitationByToken — used by /auth/accept-invite to validate a token
 * BEFORE the user signs up. This must work without authentication, so the
 * RLS policy on invitations must allow anonymous SELECT (filtered by token
 * means it's a no-op lookup if the token is invalid).
 */
export interface InvitationLookup {
  id: string
  email: string
  role: string
  org_id: string
  org_name: string
}

export async function lookupInvitationByToken(token: string): Promise<InvitationLookup | null> {
  const supabase = createClient()

  const { data: inv, error } = await supabase
    .from('invitations')
    .select('id, email, role, org_id')
    .eq('token', token)
    .is('accepted_at', null)
    .is('revoked_at', null)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle()

  if (error || !inv) {
    if (error) console.error('[db.lookupInvitation] failed:', error.message)
    return null
  }

  // Get org name
  const { data: org } = await supabase
    .from('organizations')
    .select('name')
    .eq('id', inv.org_id)
    .maybeSingle()

  return {
    id: inv.id,
    email: inv.email,
    role: inv.role,
    org_id: inv.org_id,
    org_name: org?.name || 'Unknown Organization',
  }
}

/**
 * acceptInvitation — called from the accept-invite page after the user has
 * been signed up. Creates the profile row + organization_members row, then
 * marks the invitation accepted.
 */
export async function acceptInvitation(opts: {
  invitationId: string
  orgId: string
  role: string
  userId: string
  email: string
  fullName: string
}): Promise<{ ok: boolean; error?: string }> {
  const supabase = createClient()

  // 1. Create profile (upsert in case it already exists from auto-trigger)
  const { error: profileErr } = await supabase
    .from('profiles')
    .upsert({
      id: opts.userId,
      email: opts.email,
      name: opts.fullName,
    }, { onConflict: 'id' })

  if (profileErr) {
    console.error('[db.acceptInvitation] profile insert failed:', profileErr)
    return { ok: false, error: `Profile failed: ${profileErr.message}` }
  }

  // 2. Join the org
  const { error: memberErr } = await supabase
    .from('organization_members')
    .insert({
      org_id: opts.orgId,
      user_id: opts.userId,
      role: opts.role,
      invited_by: null,
    })

  if (memberErr) {
    // If they're already a member, that's fine
    if (memberErr.code !== '23505') { // 23505 = unique constraint violation
      console.error('[db.acceptInvitation] org_member insert failed:', memberErr)
      return { ok: false, error: `Org join failed: ${memberErr.message}` }
    }
  }

  // 3. Mark invitation as accepted
  const { error: updateErr } = await supabase
    .from('invitations')
    .update({
      accepted_at: new Date().toISOString(),
      accepted_by: opts.userId,
    })
    .eq('id', opts.invitationId)

  if (updateErr) {
    console.error('[db.acceptInvitation] mark accepted failed:', updateErr)
    // Don't fail — the join succeeded, this is just metadata
  }

  return { ok: true }
}

// =============================================================================
// Phase 3D — Role management + Project sharing
// =============================================================================

/**
 * updateOrgMemberRole — Owner/Admin can change member roles, but with rank
 * rules to prevent Admins from touching Owners:
 *
 *   Caller = Owner: can change anyone's role (except can't demote last Owner)
 *   Caller = Admin: can change ONLY PMs and Viewers (cannot touch Owners or
 *                   other Admins). Cannot promote anyone to Owner.
 *   Caller = PM/Viewer: cannot change anyone's role
 *
 * Refuses to demote the last Owner.
 */
export async function updateOrgMemberRole(opts: {
  userId: string
  newRole: 'owner' | 'admin' | 'pm' | 'viewer'
}): Promise<{ ok: boolean; error?: string }> {
  const supabase = createClient()
  const orgId = await ensureUserHasOrg()
  if (!orgId) return { ok: false, error: 'No active org' }

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: 'Not signed in' }

  // Caller's role in this org
  const { data: callerMembership } = await supabase
    .from('organization_members')
    .select('role')
    .eq('org_id', orgId)
    .eq('user_id', user.id)
    .maybeSingle()
  const callerRole = callerMembership?.role as 'owner' | 'admin' | 'pm' | 'viewer' | undefined
  if (!callerRole || (callerRole !== 'owner' && callerRole !== 'admin')) {
    return { ok: false, error: 'Only Owners and Admins can change member roles.' }
  }

  // Target's current role
  const { data: targetMember } = await supabase
    .from('organization_members')
    .select('role')
    .eq('org_id', orgId)
    .eq('user_id', opts.userId)
    .maybeSingle()
  if (!targetMember) return { ok: false, error: 'Member not found in this org.' }

  // Rank check: Admin cannot touch Owners or other Admins
  if (callerRole === 'admin') {
    if (targetMember.role === 'owner' || targetMember.role === 'admin') {
      return { ok: false, error: 'Admins cannot change the role of Owners or other Admins. Ask an Owner to make this change.' }
    }
    if (opts.newRole === 'owner') {
      return { ok: false, error: 'Only Owners can promote someone to Owner.' }
    }
  }

  // Safety: if demoting an Owner, ensure another Owner exists
  if (targetMember.role === 'owner' && opts.newRole !== 'owner') {
    const { count: ownerCount } = await supabase
      .from('organization_members')
      .select('user_id', { count: 'exact', head: true })
      .eq('org_id', orgId)
      .eq('role', 'owner')
    if (!ownerCount || ownerCount <= 1) {
      return { ok: false, error: 'Cannot demote the only Owner. Promote another member to Owner first.' }
    }
  }

  const { error } = await supabase
    .from('organization_members')
    .update({ role: opts.newRole })
    .eq('org_id', orgId)
    .eq('user_id', opts.userId)

  if (error) {
    console.error('[db.updateOrgMemberRole] failed:', error)
    return { ok: false, error: error.message }
  }
  return { ok: true }
}

/**
 * removeOrgMember — Owner/Admin removes a user from the org entirely.
 * Rank rules (matching updateOrgMemberRole):
 *
 *   Caller = Owner: can remove anyone (except can't remove last Owner)
 *   Caller = Admin: can remove ONLY PMs and Viewers (cannot remove Owners
 *                   or other Admins)
 *
 * The user keeps their auth account but loses access to all org projects.
 */
export async function removeOrgMember(userId: string): Promise<{ ok: boolean; error?: string }> {
  const supabase = createClient()
  const orgId = await ensureUserHasOrg()
  if (!orgId) return { ok: false, error: 'No active org' }

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: 'Not signed in' }

  // Caller's role
  const { data: callerMembership } = await supabase
    .from('organization_members')
    .select('role')
    .eq('org_id', orgId)
    .eq('user_id', user.id)
    .maybeSingle()
  const callerRole = callerMembership?.role as 'owner' | 'admin' | 'pm' | 'viewer' | undefined
  if (!callerRole || (callerRole !== 'owner' && callerRole !== 'admin')) {
    return { ok: false, error: 'Only Owners and Admins can remove members.' }
  }

  // Target's role
  const { data: targetMember } = await supabase
    .from('organization_members')
    .select('role')
    .eq('org_id', orgId)
    .eq('user_id', userId)
    .maybeSingle()
  if (!targetMember) return { ok: false, error: 'Member not found in this org.' }

  // Rank check: Admin cannot remove Owners or other Admins
  if (callerRole === 'admin' && (targetMember.role === 'owner' || targetMember.role === 'admin')) {
    return { ok: false, error: 'Admins cannot remove Owners or other Admins. Ask an Owner to make this change.' }
  }

  // Can't remove the last Owner
  if (targetMember.role === 'owner') {
    const { count } = await supabase
      .from('organization_members')
      .select('user_id', { count: 'exact', head: true })
      .eq('org_id', orgId)
      .eq('role', 'owner')
    if (!count || count <= 1) {
      return { ok: false, error: 'Cannot remove the only Owner. Promote another member first.' }
    }
  }

  // Remove from project_access first (cascade-style)
  await supabase
    .from('project_access')
    .delete()
    .eq('user_id', userId)

  const { error } = await supabase
    .from('organization_members')
    .delete()
    .eq('org_id', orgId)
    .eq('user_id', userId)

  if (error) {
    console.error('[db.removeOrgMember] failed:', error)
    return { ok: false, error: error.message }
  }
  return { ok: true }
}

// =============================================================================
// Project Team management — project_access table
// =============================================================================

export interface ProjectTeamMember {
  user_id: string
  email: string
  name: string
  // 'org_owner' / 'org_admin' = implicit access via role
  // 'pm' / 'viewer' = explicit project_access row
  source: 'org_owner' | 'org_admin' | 'creator' | 'project_pm' | 'project_viewer'
  access_level: 'edit' | 'view'
  is_self: boolean
  is_removable: boolean  // can be removed from THIS project?
  granted_by: string | null
}

/**
 * loadProjectTeam — list everyone who can see/edit a given project.
 *
 * Combines:
 *   - All Owners + Admins of the org (implicit access)
 *   - Project creator (implicit access)
 *   - Anyone with an explicit project_access row
 *
 * `is_removable` is computed based on the caller's permissions:
 *   - Owners/Admins of org: can remove any explicit project_access member
 *   - PMs: can remove project_access members they granted (granted_by = self)
 */
export async function loadProjectTeam(opts: {
  projectId: string  // local proj_xxx id
}): Promise<ProjectTeamMember[]> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const orgId = await ensureUserHasOrg()
  if (!orgId) return []

  // Convert local id to cloud UUID
  const cloudProjectId = toUuid(opts.projectId)

  // Caller's role in this org (to compute is_removable)
  const { data: callerMembership } = await supabase
    .from('organization_members')
    .select('role')
    .eq('org_id', orgId)
    .eq('user_id', user.id)
    .maybeSingle()
  const callerRole = (callerMembership?.role || 'viewer') as 'owner' | 'admin' | 'pm' | 'viewer'
  const callerIsAdminOrOwner = callerRole === 'owner' || callerRole === 'admin'

  // 1. Get all owner/admin members of the org (implicit project access)
  const { data: orgMembers } = await supabase
    .from('organization_members')
    .select('user_id, role')
    .eq('org_id', orgId)
    .in('role', ['owner', 'admin'])

  // 2. Get project creator
  const { data: project } = await supabase
    .from('projects')
    .select('created_by')
    .eq('id', cloudProjectId)
    .maybeSingle()

  // 3. Get explicit project_access rows
  const { data: accessRows } = await supabase
    .from('project_access')
    .select('user_id, access_level, granted_by')
    .eq('project_id', cloudProjectId)

  // Collect all unique user IDs
  const userIds = new Set<string>()
  for (const m of (orgMembers || [])) userIds.add(m.user_id)
  if (project?.created_by) userIds.add(project.created_by)
  for (const a of (accessRows || [])) userIds.add(a.user_id)

  if (userIds.size === 0) return []

  // 4. Fetch profile data for all
  const { data: profiles } = await supabase
    .from('profiles')
    .select('id, email, name')
    .in('id', Array.from(userIds))

  const profileMap = new Map<string, { email: string; name: string }>()
  for (const p of (profiles || [])) {
    profileMap.set(p.id, { email: p.email || '', name: p.name || '' })
  }

  // 5. Build the team list — owners/admins first, then creator, then explicit
  const members: ProjectTeamMember[] = []
  const seenUserIds = new Set<string>()

  // Org owners + admins
  for (const m of (orgMembers || [])) {
    if (seenUserIds.has(m.user_id)) continue
    seenUserIds.add(m.user_id)
    const profile = profileMap.get(m.user_id) || { email: '', name: '' }
    members.push({
      user_id: m.user_id,
      email: profile.email,
      name: profile.name || profile.email.split('@')[0] || 'Unknown',
      source: m.role === 'owner' ? 'org_owner' : 'org_admin',
      access_level: 'edit',
      is_self: m.user_id === user.id,
      is_removable: false,  // org-level access can't be removed per-project
      granted_by: null,
    })
  }

  // Project creator (if not already shown)
  if (project?.created_by && !seenUserIds.has(project.created_by)) {
    seenUserIds.add(project.created_by)
    const profile = profileMap.get(project.created_by) || { email: '', name: '' }
    members.push({
      user_id: project.created_by,
      email: profile.email,
      name: profile.name || profile.email.split('@')[0] || 'Unknown',
      source: 'creator',
      access_level: 'edit',
      is_self: project.created_by === user.id,
      is_removable: false,
      granted_by: null,
    })
  }

  // Explicit access rows
  for (const a of (accessRows || [])) {
    if (seenUserIds.has(a.user_id)) continue
    seenUserIds.add(a.user_id)
    const profile = profileMap.get(a.user_id) || { email: '', name: '' }
    const isPMAccess = a.access_level === 'edit'
    members.push({
      user_id: a.user_id,
      email: profile.email,
      name: profile.name || profile.email.split('@')[0] || 'Unknown',
      source: isPMAccess ? 'project_pm' : 'project_viewer',
      access_level: a.access_level as 'edit' | 'view',
      is_self: a.user_id === user.id,
      // Removable if: caller is Admin/Owner, OR caller granted this access
      is_removable: callerIsAdminOrOwner || (a.granted_by === user.id),
      granted_by: a.granted_by,
    })
  }

  return members
}

/**
 * loadOrgMembersNotOnProject — for the "+ Add Member" dropdown.
 * Returns org members who can be added to a specific project, filtered by
 * what the caller is allowed to add (PMs can only add Viewers, etc).
 */
export interface AssignableMember {
  user_id: string
  email: string
  name: string
  org_role: string
}

export async function loadOrgMembersNotOnProject(projectId: string): Promise<AssignableMember[]> {
  const supabase = createClient()
  const orgId = await ensureUserHasOrg()
  if (!orgId) return []

  const cloudProjectId = toUuid(projectId)

  // Get current project members (skip these)
  const { data: existing } = await supabase
    .from('project_access')
    .select('user_id')
    .eq('project_id', cloudProjectId)
  const existingIds = new Set((existing || []).map(e => e.user_id))

  // Get project creator and org owners/admins (they have implicit access)
  const { data: project } = await supabase
    .from('projects')
    .select('created_by')
    .eq('id', cloudProjectId)
    .maybeSingle()
  if (project?.created_by) existingIds.add(project.created_by)

  const { data: orgMembers } = await supabase
    .from('organization_members')
    .select('user_id, role')
    .eq('org_id', orgId)

  // Owners/admins already have access, skip them
  const result: AssignableMember[] = []
  for (const m of (orgMembers || [])) {
    if (m.role === 'owner' || m.role === 'admin') continue
    if (existingIds.has(m.user_id)) continue
    // PMs and Viewers in org can be added
    const { data: profile } = await supabase
      .from('profiles')
      .select('id, email, name')
      .eq('id', m.user_id)
      .maybeSingle()
    if (!profile) continue
    result.push({
      user_id: profile.id,
      email: profile.email || '',
      name: profile.name || profile.email?.split('@')[0] || 'Unknown',
      org_role: m.role,
    })
  }
  return result.sort((a, b) => a.email.localeCompare(b.email))
}

/**
 * addProjectMember — grant a user access to a project.
 *   access_level = 'edit' (PM)  or  'view' (Viewer)
 *
 * Server-side RLS enforces who can call this:
 *   - Owners/Admins: any access_level
 *   - PMs: only 'view' access_level (Viewers), only on projects they have edit access to
 */
export async function addProjectMember(opts: {
  projectId: string
  userId: string
  accessLevel: 'edit' | 'view'
}): Promise<{ ok: boolean; error?: string }> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: 'Not signed in' }

  const cloudProjectId = toUuid(opts.projectId)

  const { error } = await supabase
    .from('project_access')
    .insert({
      project_id: cloudProjectId,
      user_id: opts.userId,
      access_level: opts.accessLevel,
      granted_by: user.id,
    })

  if (error) {
    console.error('[db.addProjectMember] failed:', error)
    return { ok: false, error: error.message }
  }
  return { ok: true }
}

/**
 * removeProjectMember — revoke a user's access to a project.
 * RLS enforces who can remove whom.
 */
export async function removeProjectMember(opts: {
  projectId: string
  userId: string
}): Promise<{ ok: boolean; error?: string }> {
  const supabase = createClient()
  const cloudProjectId = toUuid(opts.projectId)

  const { error } = await supabase
    .from('project_access')
    .delete()
    .eq('project_id', cloudProjectId)
    .eq('user_id', opts.userId)

  if (error) {
    console.error('[db.removeProjectMember] failed:', error)
    return { ok: false, error: error.message }
  }
  return { ok: true }
}

// =============================================================================
// Phase 3D+ — Email-invite from Team modal (PMs invite Viewers by email)
// =============================================================================

/**
 * createProjectInvitation — invite someone by email AND auto-grant them
 * access to a specific project on acceptance.
 *
 * Used from Project Team modal (PMs + Admins + Owners).
 * The trigger handles auto-granting project access when the invite is accepted.
 */
export async function createProjectInvitation(opts: {
  email: string
  role: 'viewer' | 'pm'
  projectId: string  // local proj_xxx id
}): Promise<{ ok: boolean; token?: string; acceptUrl?: string; error?: string }> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: 'Not signed in' }

  const orgId = await ensureUserHasOrg()
  if (!orgId) return { ok: false, error: 'No active org' }

  const normalizedEmail = opts.email.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    return { ok: false, error: 'Invalid email address' }
  }

  // Check: is this email already in the org?
  const { data: existingUser } = await supabase
    .from('profiles')
    .select('id')
    .eq('email', normalizedEmail)
    .maybeSingle()

  if (existingUser) {
    const { data: existingMember } = await supabase
      .from('organization_members')
      .select('user_id')
      .eq('org_id', orgId)
      .eq('user_id', existingUser.id)
      .maybeSingle()
    if (existingMember) {
      return { ok: false, error: 'This email is already a member of your workspace. Use "+ Add Existing Member" instead.' }
    }
  }

  const token = typeof crypto !== 'undefined' && (crypto as any).randomUUID
    ? (crypto as any).randomUUID()
    : Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)

  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
  const cloudProjectId = toUuid(opts.projectId)

  const { error } = await supabase
    .from('invitations')
    .insert({
      org_id: orgId,
      email: normalizedEmail,
      role: opts.role,
      token,
      invited_by: user.id,
      expires_at: expiresAt,
      project_id: cloudProjectId,
    })

  if (error) {
    console.error('[db.createProjectInvitation] failed:', error)
    return { ok: false, error: error.message }
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://app.control-lens.com'
  return {
    ok: true,
    token,
    acceptUrl: `${origin}/auth/accept-invite?token=${token}`,
  }
}

// =============================================================================
// Day 10 — Soft delete + restore for schedule versions
// =============================================================================

/**
 * softDeleteVersionInSupabase — Day 10. Marks the version's deleted_at
 * column instead of removing the row. PMs can soft-delete and restore;
 * only Owner/Admin can permanently delete (uses deleteVersionFromSupabase).
 */
export async function softDeleteVersionInSupabase(
  projectIdLocal: string,
  versionIdLocal: string,
): Promise<boolean> {
  const supabase = createClient()
  const cloudVersionId = toUuid(versionIdLocal)
  const { error } = await supabase
    .from('schedule_versions')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', cloudVersionId)
  if (error) {
    console.error('[db.softDeleteVersion] failed:', error.message)
    return false
  }
  return true
}

/**
 * restoreVersionInSupabase — Day 10. Clears the deleted_at column.
 */
export async function restoreVersionInSupabase(
  projectIdLocal: string,
  versionIdLocal: string,
): Promise<boolean> {
  const supabase = createClient()
  const cloudVersionId = toUuid(versionIdLocal)
  const { error } = await supabase
    .from('schedule_versions')
    .update({ deleted_at: null })
    .eq('id', cloudVersionId)
  if (error) {
    console.error('[db.restoreVersion] failed:', error.message)
    return false
  }
  return true
}

// =============================================================================
// Day 10 — Platform Portfolio (Platform Owner only — Jawid + backup)
// =============================================================================

export interface PortfolioOrg {
  org_id: string
  org_name: string
  account_type: string
  created_at: string
  // Member counts
  owner_count: number
  admin_count: number
  pm_count: number
  viewer_count: number
  total_members: number
  // Project + version totals
  project_count: number
  active_project_count: number
  version_count: number
  // First Admin (for "who's in charge here?" at a glance)
  primary_admin_email: string | null
  primary_admin_name: string | null
}

/**
 * loadPortfolio — Platform-owner only function. Returns one row per
 * organization with member counts, project counts, and primary admin info.
 *
 * Server-side check: the SQL function uses SECURITY DEFINER and rejects
 * non-whitelisted emails. Client-side check is here for UX (no point
 * making the API call if perms.isPlatformOwner is false).
 */
export async function loadPortfolio(): Promise<PortfolioOrg[]> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user?.email) return []

  // Client-side whitelist guard. The DB function double-checks via SECURITY DEFINER.
  const PLATFORM_OWNER_EMAILS = ['support@nobelpm.org', 'support@control-lens.com']
  if (!PLATFORM_OWNER_EMAILS.includes(user.email.toLowerCase())) {
    console.warn('[db.loadPortfolio] caller is not a platform owner')
    return []
  }

  const { data, error } = await supabase.rpc('platform_portfolio')
  if (error) {
    console.error('[db.loadPortfolio] failed:', error)
    return []
  }
  return (data || []) as PortfolioOrg[]
}

/**
 * loadOrgMembersForPlatformOwner — drill-down: list of members for one org.
 * Platform-owner only.
 */
export interface PortfolioMember {
  user_id: string
  email: string
  name: string
  role: string
  joined_at: string
}

export async function loadOrgMembersForPlatformOwner(orgId: string): Promise<PortfolioMember[]> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user?.email) return []
  const PLATFORM_OWNER_EMAILS = ['support@nobelpm.org', 'support@control-lens.com']
  if (!PLATFORM_OWNER_EMAILS.includes(user.email.toLowerCase())) return []

  const { data, error } = await supabase.rpc('platform_org_members', { p_org_id: orgId })
  if (error) {
    console.error('[db.loadOrgMembersForPlatformOwner] failed:', error)
    return []
  }
  return (data || []) as PortfolioMember[]
}

/**
 * loadOrgProjectsForPlatformOwner — drill-down: list of projects for one org.
 * Platform-owner only.
 */
export interface PortfolioProject {
  project_id: string
  project_code: string
  name: string
  status: string
  created_by_email: string
  version_count: number
  created_at: string
}

export async function loadOrgProjectsForPlatformOwner(orgId: string): Promise<PortfolioProject[]> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user?.email) return []
  const PLATFORM_OWNER_EMAILS = ['support@nobelpm.org', 'support@control-lens.com']
  if (!PLATFORM_OWNER_EMAILS.includes(user.email.toLowerCase())) return []

  const { data, error } = await supabase.rpc('platform_org_projects', { p_org_id: orgId })
  if (error) {
    console.error('[db.loadOrgProjectsForPlatformOwner] failed:', error)
    return []
  }
  return (data || []) as PortfolioProject[]
}

// =============================================================================
// Day 10 — Platform Owner: Create new customer company
// =============================================================================

/**
 * createCompanyAsPlatformOwner — Platform-owner only function. Creates a new
 * customer organization + an invitation for the owner-to-be in one shot.
 *
 * Server-side check via SECURITY DEFINER SQL function. Client guard here for
 * UX (no point calling if not platform owner).
 *
 * Returns: { ok, orgId, acceptUrl, error }
 */
export async function createCompanyAsPlatformOwner(opts: {
  companyName: string
  ownerEmail: string
  ownerName?: string
  accountType?: 'team' | 'enterprise'
}): Promise<{ ok: boolean; orgId?: string; acceptUrl?: string; error?: string }> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user?.email) return { ok: false, error: 'Not signed in' }

  const PLATFORM_OWNER_EMAILS = ['support@nobelpm.org', 'support@control-lens.com']
  if (!PLATFORM_OWNER_EMAILS.includes(user.email.toLowerCase())) {
    return { ok: false, error: 'Platform owners only' }
  }

  const companyName = opts.companyName.trim()
  const ownerEmail = opts.ownerEmail.trim().toLowerCase()
  const ownerName = (opts.ownerName || '').trim()
  const accountType = opts.accountType || 'team'

  if (!companyName) return { ok: false, error: 'Company name required' }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) {
    return { ok: false, error: 'Invalid owner email' }
  }

  const { data, error } = await supabase.rpc('platform_create_company', {
    p_company_name: companyName,
    p_owner_email: ownerEmail,
    p_owner_name: ownerName || null,
    p_account_type: accountType,
  })
  if (error) {
    console.error('[db.createCompanyAsPlatformOwner] failed:', error)
    return { ok: false, error: error.message }
  }

  // RPC returns { org_id, token, expires_at }
  const result = Array.isArray(data) ? data[0] : data
  if (!result?.org_id || !result?.token) {
    return { ok: false, error: 'Unexpected response from server' }
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://app.control-lens.com'
  return {
    ok: true,
    orgId: result.org_id,
    acceptUrl: `${origin}/auth/accept-invite?token=${result.token}`,
  }
}

// =============================================================================
// Day 11 — Platform Owner: Delete Customer Company
//
// Cascades through projects, schedule_versions, project_access, invitations,
// and organization_members before deleting the organization. Storage files
// (.xer uploads) become orphaned — non-critical, can be cleaned separately.
//
// Safety: SQL function enforces platform-owner-only check server-side.
// =============================================================================
export interface DeleteCompanySummary {
  org_name: string
  org_id: string
  member_count: number
  invitation_count: number
  project_count: number
  version_count: number
}

export async function deleteCompanyAsPlatformOwner(orgId: string): Promise<{
  ok: boolean
  summary?: DeleteCompanySummary
  error?: string
}> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user?.email) return { ok: false, error: 'Not signed in' }

  const PLATFORM_OWNER_EMAILS = ['support@nobelpm.org', 'support@control-lens.com']
  if (!PLATFORM_OWNER_EMAILS.includes(user.email.toLowerCase())) {
    return { ok: false, error: 'Platform owners only' }
  }

  if (!orgId) return { ok: false, error: 'Missing org id' }

  const { data, error } = await supabase.rpc('platform_delete_company', { p_org_id: orgId })
  if (error) {
    console.error('[db.deleteCompanyAsPlatformOwner] failed:', error)
    return { ok: false, error: error.message }
  }
  return { ok: true, summary: data as DeleteCompanySummary }
}

// =============================================================================
// Day 10 — TIA Compare via Supabase Storage
//
// PROBLEM: Vercel API routes have a ~4.5MB body size limit. Large XER files
// (50-100 MB each, 120 MB combined) get a 413 Payload Too Large error before
// the route even runs. ALSO saved versions don't have raw XER in local
// IndexedDB — the actual file lives in Supabase Storage.
//
// FIX: Upload both files to Storage, generate signed URLs (30-min TTL),
// send only URLs to the API. API downloads from Storage server-side and
// processes. Works for files of any size.
// =============================================================================

const SIGNED_URL_TTL_SECONDS = 30 * 60  // 30 minutes — plenty for compare + report

export async function uploadProjectSourceDocument(
  projectIdLocal: string,
  documentId: string,
  file: File,
): Promise<{ ok: boolean; path?: string; error?: string }> {
  if (file.size > 25 * 1024 * 1024) {
    return { ok: false, error: 'Source documents are limited to 25 MB per file.' }
  }
  const supabase = createClient()
  const orgId = await ensureUserHasOrg()
  if (!orgId) return { ok: false, error: 'No active organization.' }
  const projectUuid = toUuid(projectIdLocal)
  const safeName = file.name
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(-140) || 'source-document'
  const path = `${orgId}/${projectUuid}/source-documents/${documentId}/${safeName}`
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, file, {
      upsert: true,
      contentType: file.type || 'application/octet-stream',
    })
  if (error) {
    console.error('[db.uploadProjectSourceDocument] upload failed:', error.message)
    return { ok: false, error: error.message }
  }
  return { ok: true, path }
}

export async function getProjectSourceDocumentSignedUrl(
  path: string,
): Promise<{ ok: boolean; signedUrl?: string; error?: string }> {
  if (!path) return { ok: false, error: 'No stored file path.' }
  const supabase = createClient()
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(path, SIGNED_URL_TTL_SECONDS)
  if (error || !data?.signedUrl) {
    return { ok: false, error: error?.message || 'Unable to open this document.' }
  }
  return { ok: true, signedUrl: data.signedUrl }
}

export async function deleteProjectSourceDocumentFile(path: string): Promise<boolean> {
  if (!path) return true
  const supabase = createClient()
  const { error } = await supabase.storage.from(BUCKET).remove([path])
  if (error) {
    console.error('[db.deleteProjectSourceDocumentFile] delete failed:', error.message)
    return false
  }
  return true
}

/**
 * uploadTiaCompareFile — uploads a fresh XER file to Storage under the
 * actual project folder so the bucket's RLS policy (which checks the second
 * path segment matches a project the user has access to) is satisfied.
 *
 * Storage path: {orgId}/{projectUuid}/_tia_{uuid}.xer
 *
 * @param file - the File object from the upload input
 * @param projectIdLocal - local 'proj_xxx' id (translated to UUID internally)
 * @param label - 'baseline' or 'fragnet' (used in the filename for clarity)
 * @returns { signedUrl, path } - signedUrl is what /api/compare fetches;
 *          path is retained so we can clean up afterwards.
 */
export async function uploadTiaCompareFile(
  file: File,
  projectIdLocal: string,
  label: 'baseline' | 'fragnet',
): Promise<{ ok: boolean; signedUrl?: string; path?: string; error?: string }> {
  const supabase = createClient()
  const orgId = await ensureUserHasOrg()
  if (!orgId) return { ok: false, error: 'No active org' }

  const projectUuid = toUuid(projectIdLocal)

  // Unique filename per upload — prefix with _tia_ to differentiate from
  // saved versions (which use {uuid}.xer). Avoids collisions between
  // multiple TIA runs.
  const uniqueId = typeof crypto !== 'undefined' && (crypto as any).randomUUID
    ? (crypto as any).randomUUID()
    : Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)
  const path = `${orgId}/${projectUuid}/_tia_${label}_${uniqueId}.xer`

  const { error: upErr } = await supabase.storage
    .from(BUCKET)
    .upload(path, file, { upsert: true, contentType: 'text/plain' })
  if (upErr) {
    console.error('[db.uploadTiaCompareFile] upload failed:', upErr.message)
    return { ok: false, error: upErr.message }
  }

  const { data: signed, error: signErr } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(path, SIGNED_URL_TTL_SECONDS)
  if (signErr || !signed?.signedUrl) {
    console.error('[db.uploadTiaCompareFile] sign URL failed:', signErr?.message)
    return { ok: false, error: signErr?.message || 'Failed to sign URL' }
  }

  console.log('[db] uploaded TIA file to', path, `(${(file.size / 1024 / 1024).toFixed(1)} MB)`)
  return { ok: true, signedUrl: signed.signedUrl, path }
}

/**
 * getSavedVersionXerSignedUrl — for Project TIA mode, fetches a signed URL
 * for a previously saved version's raw XER from Storage. Lets old saved
 * versions be reused for TIA without re-uploading.
 *
 * Returns null if the version has no raw XER on file (very old version
 * uploaded before storage was wired up). UI should show "Re-upload" message.
 */
export async function getSavedVersionXerSignedUrl(
  versionIdLocal: string,
): Promise<{ ok: boolean; signedUrl?: string; error?: string }> {
  const supabase = createClient()
  const cloudVersionId = toUuid(versionIdLocal)

  // Look up the version row to find raw_xer_path
  const { data: versionRow, error: rowErr } = await supabase
    .from('schedule_versions')
    .select('raw_xer_path')
    .eq('id', cloudVersionId)
    .maybeSingle()
  if (rowErr) {
    console.error('[db.getSavedVersionXerSignedUrl] lookup failed:', rowErr.message)
    return { ok: false, error: rowErr.message }
  }
  if (!versionRow?.raw_xer_path) {
    return { ok: false, error: 'This saved version has no raw XER on file. It was uploaded before storage was enabled. Please re-upload the version to use it for TIA.' }
  }

  const { data: signed, error: signErr } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(versionRow.raw_xer_path, SIGNED_URL_TTL_SECONDS)
  if (signErr || !signed?.signedUrl) {
    console.error('[db.getSavedVersionXerSignedUrl] sign URL failed:', signErr?.message)
    return { ok: false, error: signErr?.message || 'Failed to sign URL' }
  }
  return { ok: true, signedUrl: signed.signedUrl }
}

/**
 * cleanupTiaTempFile — best-effort delete of a temp file after compare runs.
 * Called from the TIA page after the API call returns. Not critical if it
 * fails (the next session's housekeeping will catch it).
 */
export async function cleanupTiaTempFile(path: string): Promise<void> {
  if (!path) return
  const supabase = createClient()
  await supabase.storage.from(BUCKET).remove([path]).catch(() => {})
}

/** Small, verified lifecycle write: no full analysis is read or rewritten. */
export async function saveLifecycleChange(projectId: string, versionId: string | undefined, action: string, targetId?: string): Promise<void> {
  const db = createClient()
  const signal = AbortSignal.timeout(15000)
  if (action === 'move') {
    const { data: destinations, error: lookupError } = await db.from('projects').select('id, org_id, status').in('id', [toUuid(projectId), toUuid(targetId!)]).abortSignal(signal)
    const source = destinations?.find(p => p.id === toUuid(projectId))
    const target = destinations?.find(p => p.id === toUuid(targetId!))
    if (lookupError || !source || !target || source.org_id !== target.org_id || ['deleted','archived'].includes(target.status)) throw new Error('Destination must be an accessible active project in the same workspace.')
  }
  const stamp = new Date().toISOString()
  const patch: any = versionId
    ? action === 'move' ? { project_id: toUuid(targetId!) }
      : action === 'delete' ? { deleted_at: stamp }
      : action === 'restore' ? { deleted_at: null }
      : { archived_at: action === 'archive' ? stamp : null }
    : action === 'rename' ? { name: targetId!.trim(), updated_at: stamp } : { status: action === 'delete' ? 'deleted' : action === 'archive' ? 'archived' : 'active', updated_at: stamp }
  let query = db.from(versionId ? 'schedule_versions' : 'projects').update(patch).eq('id', toUuid(versionId || projectId))
  if (versionId) query = query.eq('project_id', toUuid(projectId))
  const { data, error } = await query.select('id').abortSignal(signal)
  if (error) throw new Error(error.message)
  if (!data || data.length !== 1) throw new Error('No row was updated. Check access permissions or reload the project list.')
}

// CPMR_ON_DEMAND_PROJECT: directory selection fetches only one project and its version summaries.
export async function loadWorkspaceProjectFromSupabase(cloudId:string):Promise<Project>{
 if(!/^[0-9a-f-]{36}$/i.test(cloudId))throw new Error('Invalid project identity')
 const {data,error}=await createClient().from('projects').select('*, schedule_versions(*)').eq('id',cloudId).maybeSingle()
 if(error||!data)throw new Error(error?.message||'Project unavailable or access denied')
 return rowToProject(data)
}

// Project Tracker only. Merge into a fresh copy of the project JSON so a
// profile edit made from Portfolio is preserved, even if the basis timestamp
// did not change. A concurrent project write invalidates the guarded update.
export async function saveTrackerFieldsInSupabase(
  projectId: string,
  edits: Pick<ProjectControlBasis, 'trackerPlan'|'trackerCategories'|'trackerActions'|'trackerHeadings'|'milestoneVariance'|'meetingBriefs'>,
  expected?: ProjectControlBasis,
): Promise<ProjectControlBasis | null> {
  const db = createClient(), id = toUuid(projectId)
  const { data, error } = await db.from('projects')
    .select('control_basis,updated_at').eq('id', id).single()
  if (error || !data || !data.updated_at) return null
  const current: ProjectControlBasis = data.control_basis ?? {}
  if (current.updatedAt !== expected?.updatedAt) return null
  const basis = { ...current }
  const fields = ['trackerPlan','trackerCategories','trackerActions','trackerHeadings','milestoneVariance','meetingBriefs'] as const
  let changed = false
  for (const key of fields) {
    if (!Object.prototype.hasOwnProperty.call(edits, key) || edits[key] === undefined) continue
    Object.assign(basis, { [key]: edits[key] })
    changed = true
  }
  if (!changed) return null
  const previous=Date.parse(current.updatedAt||'')
  basis.updatedAt = new Date(Math.max(Date.now(),Number.isFinite(previous)?previous+1:0)).toISOString()
  const result = await db.from('projects')
    .update({control_basis: basis, updated_at: basis.updatedAt})
    .eq('id', id).eq('updated_at', data.updated_at)
    .select('control_basis').single()
  return result.error ? null : result.data?.control_basis ?? null
}
