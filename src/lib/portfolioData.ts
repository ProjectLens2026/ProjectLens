import type { SupabaseClient } from '@supabase/supabase-js'
import { groupDirectoryParams } from './portfolioGroups'
import {
  portfolioSchedule,
  portfolioMilestones,
  type PortfolioVersion,
  type PortfolioSchedule,
  type PortfolioMilestones,
} from './portfolioSchedule'
import { actionItems, type ActionRecord } from './teamActions'
import { sourceDay } from './sourceScheduleDate'
import { days } from './projectTracker'
import type { XERAnalysis } from './xerParser'

export type DirectoryProject = {
  id: string
  name: string
  project_code: string | null
  stage: string | null
  status: 'active' | 'on_hold' | 'completed'
  group_id: string | null
}
export type LateAction = { code: string; owner: string; note: string; due: string; state: string }
export type PortfolioRow = DirectoryProject & {
  schedule: PortfolioSchedule | null
  created: string
  age: number | null
  pms: string[]
  late: LateAction[] | null
  // undefined is still pending. null means the detail was not available.
  milestones?: PortfolioMilestones | null
}
type ProjectExtra = { id: string; org_id: string; created_at: string; actions: Record<string, ActionRecord> | null }
type Reference = { project_id: string; baseline_version_id: string | null }
type DirectoryRecord = DirectoryProject & { total_count: number | string }
type Version = PortfolioVersion & { org_id: string }
export type AnalysisReader = (version: string, path?: string) => Promise<{ ok: boolean; analysis?: XERAnalysis }>
const uuid = (v: string) => /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v)
const isoDay = (v: string) => sourceDay(v)
const check = (signal: AbortSignal) => {
  if (signal.aborted) throw new Error('Portfolio read cancelled')
}
function chunks<T>(rows: T[], limit = 35) {
  const sets: T[][] = []
  for (let i = 0; i < rows.length; i += limit) sets.push(rows.slice(i, i + limit))
  return sets
}

// Only the existing authenticated directory can supply the project set.
// Paging the directory is essential: dashboard counts must not stop at card 25.
export async function readDirectory(db: SupabaseClient, org: string, scope: string, signal: AbortSignal) {
  if (!uuid(org) || (scope !== 'all' && scope !== 'unassigned' && !uuid(scope)))
    throw Error('Invalid portfolio scope')
  const rows = new Map<string, DirectoryProject>()
  const size = 100
  let count: number | undefined
  for (let page = 0; ; page++) {
    check(signal)
    const { data, error } = await db
      .rpc('cpmr_group_project_directory', groupDirectoryParams(org, scope, '', '', '', 'name', page, size))
      .abortSignal(signal)
    check(signal)
    if (error || !Array.isArray(data)) throw Error('Project directory unavailable')
    const batch = data as DirectoryRecord[]
    const total = Number(batch[0]?.total_count ?? 0)
    if (!Number.isSafeInteger(total) || total < 0 || (count !== undefined && count !== total))
      throw Error('Portfolio changed')
    count = total
    for (const r of batch) {
      if (
        !uuid(r.id) ||
        rows.has(r.id) ||
        !['active', 'on_hold', 'completed'].includes(r.status) ||
        (scope === 'unassigned' ? !!r.group_id : scope !== 'all' && r.group_id !== scope)
      )
        throw Error('Directory changed')
      rows.set(r.id, {
        id: r.id,
        name: r.name,
        project_code: r.project_code,
        stage: r.stage,
        status: r.status,
        group_id: r.group_id,
      })
    }
    if (rows.size === count) return Array.from(rows.values())
    if (batch.length !== size || rows.size > count) throw Error('Incomplete portfolio')
  }
}

// Supabase may cap a response below the requested page size. Read to the
// reported count in a stable order or return unknown, never a truncated list.
type Page = { data: unknown[] | null; error: unknown; count: number | null }
async function paged<T>(request: (start: number) => PromiseLike<Page>, signal: AbortSignal): Promise<T[] | null> {
  const records: T[] = []
  let total: number | undefined
  try {
    for (;;) {
      check(signal)
      const { data, error, count } = await request(records.length)
      check(signal)
      if (
        error ||
        !Array.isArray(data) ||
        count === null ||
        !Number.isSafeInteger(count) ||
        count < 0 ||
        (total !== undefined && total !== count)
      )
        return null
      total = count
      records.push(...(data as T[]))
      if (records.length === count) return records
      if (!data.length || records.length > count) return null
    }
  } catch {
    check(signal)
    return null
  }
}

// Only name users who have both explicit project edit access and the PM role
// in this organization. A creator or the contract owner is not an assigned PM.
async function managers(db: SupabaseClient, org: string, ids: string[], signal: AbortSignal) {
  const result = new Map<string, string[]>()
  const links = await paged<{ project_id: string; user_id: string }>(
    (start) =>
      db
        .from('project_access')
        .select('project_id,user_id', { count: 'exact' })
        .in('project_id', ids)
        .eq('access_level', 'edit')
        .order('project_id')
        .order('user_id')
        .range(start, start + 249)
        .abortSignal(signal),
    signal,
  )
  if (!links?.length) return result
  const names = new Map<string, string>()
  for (const users of chunks(
    Array.from(new Set(links.filter((l) => ids.includes(l.project_id) && uuid(l.user_id)).map((l) => l.user_id))),
  )) {
    const members = await paged<{ user_id: string }>(
      (start) =>
        db
          .from('organization_members')
          .select('user_id', { count: 'exact' })
          .eq('org_id', org)
          .eq('role', 'pm')
          .in('user_id', users)
          .order('user_id')
          .range(start, start + 249)
          .abortSignal(signal),
      signal,
    )
    if (!members?.length) continue
    const pmIds = members.map((m) => m.user_id).filter((id) => users.includes(id))
    if (!pmIds.length) continue
    const profiles = await paged<{ id: string; name: string }>(
      (start) =>
        db
          .from('profiles')
          .select('id,name', { count: 'exact' })
          .in('id', pmIds)
          .order('id')
          .range(start, start + 249)
          .abortSignal(signal),
      signal,
    )
    for (const p of profiles || []) if (pmIds.includes(p.id) && p.name?.trim()) names.set(p.id, p.name.trim())
  }
  for (const l of links) {
    const name = names.get(l.user_id)
    if (name && ids.includes(l.project_id)) result.set(l.project_id, [...(result.get(l.project_id) || []), name])
  }
  return result
}
function overdue(row: ProjectExtra | undefined, today: string): LateAction[] | null {
  if (!row || row.actions === undefined) return null
  if (row.actions === null) return []
  if (typeof row.actions !== 'object' || Array.isArray(row.actions)) return null
  try {
    return actionItems(row.actions, [], today)
      .filter((a) => a.overdue && sourceDay(a.due) === a.due)
      .map(({ code, owner, note, due, state }) => ({ code, owner, note, due, state }))
      .sort((a, b) => a.due.localeCompare(b.due))
  } catch {
    return null
  }
}
const fields =
  'id,org_id,project_id,data_date,schedule_type,sequence_number,projected_end,uploaded_at,version_label,file_name,analysis_path,manual_date:context->versionDates->>manualDataDate'
export async function portfolioRows(
  db: SupabaseClient,
  org: string,
  scope: string,
  today: string,
  canSeePMs: boolean,
  signal: AbortSignal,
) {
  const projects = await readDirectory(db, org, scope, signal)
  const output: PortfolioRow[] = []
  for (const group of chunks(projects)) {
    check(signal)
    const ids = group.map((p) => p.id)
    const [extras, versions, controls, pms] = await Promise.all([
      paged<ProjectExtra>(
        (start) =>
          db
            .from('projects')
            .select('id,org_id,created_at,actions:control_basis->trackerActions', { count: 'exact' })
            .eq('org_id', org)
            .in('id', ids)
            .order('id')
            .range(start, start + 249)
            .abortSignal(signal),
        signal,
      ),
      paged<Version>(
        (start) =>
          db
            .from('schedule_versions')
            .select(fields, { count: 'exact' })
            .eq('org_id', org)
            .in('project_id', ids)
            .is('archived_at', null)
            .is('deleted_at', null)
            .order('id')
            .range(start, start + 249)
            .abortSignal(signal),
        signal,
      ),
      paged<Reference>(
        (start) =>
          db
            .from('cpmr_control_references')
            .select('project_id,baseline_version_id', { count: 'exact' })
            .in('project_id', ids)
            .order('project_id')
            .range(start, start + 249)
            .abortSignal(signal),
        signal,
      ),
      canSeePMs ? managers(db, org, ids, signal) : Promise.resolve(new Map<string, string[]>()),
    ])
    check(signal)
    const verifiedVersions =
      versions &&
      new Set(versions.map((v) => v.id)).size === versions.length &&
      versions.every((v) => uuid(v.id) && v.org_id === org && ids.includes(v.project_id))
        ? versions
        : null
    for (const p of group) {
      const extra = extras?.find((x) => x.id === p.id && x.org_id === org)
      if (extras && !extra) throw Error('Project no longer accessible')
      const baseline = controls ? controls.find((c) => c.project_id === p.id)?.baseline_version_id || null : undefined
      const schedule = verifiedVersions
        ? portfolioSchedule(
            verifiedVersions.filter((v) => v.project_id === p.id),
            baseline,
          )
        : null
      const stamp = schedule?.current?.data_date
      output.push({
        ...p,
        schedule,
        created: isoDay(extra?.created_at || ''),
        age: stamp ? days(today, stamp) : null,
        late: overdue(extra, today),
        pms: pms.get(p.id) || [],
        milestones: schedule?.current ? undefined : null,
      })
    }
  }
  return output
}

// No local project selections, storage writes, or file-name lookups. Each
// detail read targets only the authorized current version, with two in flight.
export async function readMilestones(
  org: string,
  rows: PortfolioRow[],
  today: string,
  read: AnalysisReader,
  signal: AbortSignal,
  publish: (id: string, value: PortfolioMilestones | null) => void,
) {
  let i = 0
  async function worker() {
    while (!signal.aborted && i < rows.length) {
      const row = rows[i++],
        version = row.schedule?.current
      if (!version || row.milestones !== undefined) continue
      const path = version.analysis_path
      const prefix = org + '/' + row.id + '/' + version.id + '.analysis.json'
      let result: PortfolioMilestones | null = null
      try {
        if (version.project_id === row.id && (!path || path === prefix || path === prefix + '.gz')) {
          const response = await read(version.id, path || undefined)
          if (response.ok && !signal.aborted) result = portfolioMilestones(response.analysis, today)
        }
      } catch {
        /* A failed file is unavailable, never a count of zero. */
      }
      if (!signal.aborted) publish(row.id, result)
    }
  }
  await Promise.all([worker(), worker()])
}
