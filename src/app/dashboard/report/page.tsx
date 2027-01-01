'use client'
import { versionDataDate } from '@/lib/sourceScheduleDate'

// =============================================================================
// src/app/dashboard/report/page.tsx — Complete Project Report (v2 polish)
// =============================================================================
// EstimateLens-style restyle of the existing Complete Project Report.
// All sections preserved (Executive, Critical Path, Longest Path, Multi-Float,
// OOS, Long Lead, Submittals, Milestones, Lookahead, No-Ties, EVM, Appendices).
// Visual language now matches EstimateLens for cross-product consistency.
//
// Same URL (/dashboard/report) — customers' bookmarks still work.
// =============================================================================

import { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  getActiveProject, getActiveVersion, subscribeToProjects,
  Project, ScheduleVersion,
} from '@/lib/projectStore'
import { evmCumulative, fmtDollars, fmtRatio as fmtEvmRatio } from '@/lib/evm'
import { createClient } from '@/lib/supabase/client'
import { reportNumber, fmtShortDate } from '@/lib/reports'
import ReportHeader from '@/components/ReportHeader'
import PrintButton from '@/components/PrintButton'
import WordButton from '@/components/WordButton'
import { analysisWithProjectBasis } from '@/lib/projectReviewBasis'
import { formatCalendarDate } from '@/lib/calendarDate'

const COLORS = {
  ink: '#13202e',
  blue: '#2563eb',
  red: '#dc2626',
  amber: '#f59e0b',
  green: '#16a34a',
  slate: '#1f2937',
}

export default function ReportPage() {
  const [project, setProject] = useState<Project | null>(null)
  const [version, setVersion] = useState<ScheduleVersion | null>(null)
  const [orgName, setOrgName] = useState<string>('—')

  useEffect(() => {
    refresh()
    const unsub = subscribeToProjects(refresh)
    return unsub
  }, [])

  function refresh() {
    const p = getActiveProject()
    setProject(p)
    setVersion(p ? getActiveVersion(p) : null)
  }

  // Load org name from Supabase (shown in "Prepared by")
  useEffect(() => {
    let cancelled = false
    async function loadOrg() {
      try {
        const supabase = createClient()
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) return
        const { data: members } = await supabase
          .from('organization_members')
          .select('org_id')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(1)
        if (!members || members.length === 0) return
        const { data: org } = await supabase
          .from('organizations')
          .select('name')
          .eq('id', members[0].org_id)
          .single()
        if (!cancelled && org?.name) setOrgName(org.name)
      } catch {}
    }
    loadOrg()
    return () => { cancelled = true }
  }, [])

  if (!project || !version) {
    return (
      <div className="p-6 max-w-[760px] mx-auto">
        <Link href="/dashboard/reports" className="text-[12px] text-slate-500 hover:text-slate-800 print:hidden">
          ‹ Reports
        </Link>
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center mt-4">
          <div className="text-3xl mb-3">📄</div>
          <div className="text-lg font-bold text-slate-700 mb-2">No active project</div>
          <div className="text-sm text-slate-500 mb-4">
            Pick a project from the sidebar, then return here to generate the Complete Report.
          </div>
          <Link href="/dashboard" className="inline-block bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-5 py-2 rounded-lg">
            Back to Dashboard
          </Link>
        </div>
      </div>
    )
  }

  return <ReportContent project={project} version={version} orgName={orgName} />
}

function ReportContent({ project, version, orgName }: { project: Project; version: ScheduleVersion; orgName: string }) {
  const a: any = analysisWithProjectBasis(version.analysis || {}, project)

  const basis = a.reviewBasis?.contractDates
  const revisedComp = a.contractEnd
  const dataDate = versionDataDate(version)
  const projectedEnd = a.finalCompletionDate || a.finalCompletionForecast
  const daysBehind: number | null = a.contractDelayAvailable === true && Number.isFinite(a.delayDays) ? a.delayDays : null

  // ── KPIs ────────────────────────────────────────────────────────────────
  const totalActivities = num(a.totalActivities, 0)
  const complete = num(a.complete, 0)
  const inProgress = num(a.inProgress, 0)
  const notStarted = num(a.notStarted, 0)
  const healthScore = num(a.healthScore, 0)
  const condition = a.condition || deriveCondition(healthScore)
  const negativeFloat = num(a.negativeFloat, 0)

  const workComplete = num(a.workCompletePct, 0)
  const constructionCount = num(a.constructionActivityCount, 0)

  // ── Section data ────────────────────────────────────────────────────────
  const criticalDrivers = arr(a.criticalDrivers)
  const outOfSequence = arr(a.outOfSequence)
  const longLeadItems = arr(a.longLeadItems)
  const submittals = arr(a.submittals)
  // The dashboard's milestones array is a ten-row preview. Use the full task evidence here.
  const sourceTasks = Object.values<any>(a.traceTasks || {})
  const milestones = sourceTasks.length ? sourceTasks
    .filter(t => (t.task_type === 'TT_Mile' || t.task_type === 'TT_FinMile') && t.status_code !== 'TK_Complete')
    .sort((x, y) => milestoneDate(x).localeCompare(milestoneDate(y))) : arr(a.milestones)
  const twoWeek = arr(a.twoWeekLookahead)
  const notStartedList = arr(a.notStartedActivities)
  const finishedList = arr(a.finishedActivities)
  const inProgressList = arr(a.inProgressActivities)
  const longestPath = (Array.isArray(a.longestPathActivities) ? a.longestPathActivities : Object.values(a.traceTasks || {}))
    .filter((t: any) => t?.driving_path_flag === 'Y')
  const noTies = arr(a.noTies)

  // Group by recorded float only. Equal float does not imply a path.
  const groups = new Map<number, any[]>()
  for (const task of arr(a.allTasksForPaths)) {
    const raw = String(task.total_float_hr_cnt ?? '').trim()
    const hours = Number(raw)
    if (!raw || !Number.isFinite(hours) || hours > 40 || task.status_code === 'TK_Complete') continue
    if (!groups.has(hours)) groups.set(hours, [])
    groups.get(hours)!.push(task)
  }
  const floatGroups = Array.from(groups).sort(([left], [right]) => left - right)

  const risksCritical = num(a.risksCritical, 0)
  const risksHigh = num(a.risksHigh, 0)
  const risksMedium = num(a.risksMedium, 0)

  const longLeadAtRisk = num(a.longLeadAtRisk, 0)
  const longLeadTotal = num(a.longLeadTotal, longLeadItems.length)

  const evm = project.evm

  // Report metadata
  const projectCode = project.projectId || project.name
  const reportNo = reportNumber(projectCode, 'BOOK')
  const versionLabel = version.versionLabel || version.fileName || 'v1 · working draft'

  return (
    <div className="p-6 max-w-[920px] mx-auto h-full overflow-y-auto print:h-auto print:overflow-visible">
      <Link href="/dashboard/reports" className="text-[12px] text-slate-500 hover:text-slate-800 print:hidden">
        ‹ Reports
      </Link>

      {/* ── Action bar ──────────────────────────────────────────────────── */}
      <div className="print:hidden flex items-center justify-between gap-3 flex-wrap rounded-2xl border border-slate-200 bg-white p-3 mt-3 mb-4">
        <span className="text-[12px] text-slate-500">
          Print the selected schedule, activity details and available diagnostics in one document.
        </span>
        <span className="flex items-center gap-2">
          <WordButton enabled={false} />
          <PrintButton />
        </span>
      </div>

      {/* ── The printable card ──────────────────────────────────────────── */}
      <div data-cpm-report-body className="rounded-2xl border border-slate-200 bg-white p-6">
        <ReportHeader
          title="Complete Project Report"
          reportNo={reportNo}
          versionLabel={versionLabel}
          orgName={orgName}
          project={{
            name: project.name,
            projectId: project.projectId,
            project_code: (project as any).project_code,
            owner: (project as any).owner,
            location: (project as any).location,
          }}
        />

        {/* ─────── 1. EXECUTIVE SUMMARY ──────────────────────────────── */}
        <SectionBar tag="EXEC" title="Executive Summary" />

        {/* Health banner */}
        <HealthBanner score={healthScore} label={condition} />

        {/* Key Dates */}
        <SubLabel>Key dates</SubLabel>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-4 print:break-inside-avoid">
          <DateBox label="Schedule start" value={fmtShortDate(a.projectStartDate)} />
          <DateBox label="Original completion" value={fmtShortDate(basis?.originalContractCompletion)} />
          <DateBox label="Authorized completion" value={fmtShortDate(revisedComp)} />
          <DateBox label="Data date" value={fmtShortDate(dataDate)} />
          <DateBox label="NTP" value={fmtShortDate(basis?.ntp)} />
          <DateBox label="Scheduled substantial completion" value={fmtShortDate(a.substantialCompletionDate)} />
          <DateBox label="Scheduled end" value={fmtShortDate(a.projectScheduledEnd)} />
          <DateBox label="Forecast completion" value={fmtShortDate(projectedEnd)} tone={daysBehind !== null && daysBehind > 0 ? 'red' : undefined} />
        </div>

        {/* KPI tiles */}
        <SubLabel>Key metrics</SubLabel>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-4 print:break-inside-avoid">
          <KPI label="Days Behind" value={daysBehind === null ? '—' : daysBehind > 0 ? `+${daysBehind}` : `${daysBehind}`} tone={daysBehind === null ? 'slate' : daysBehind > 0 ? 'red' : 'green'} caption={daysBehind === null ? 'Comparison unavailable' : daysBehind > 0 ? 'past authorized end' : 'on or ahead of plan'} />
          <KPI label="Work Complete" value={`${Math.round(workComplete)}%`} tone="blue" caption={constructionCount ? `${constructionCount} construction acts` : 'effective % across activities'} />
          <KPI label="Total Activities" value={String(totalActivities)} tone="slate" caption={`${complete} done · ${inProgress} active · ${notStarted} not started`} />
          <KPI label="Negative Float" value={String(negativeFloat)} tone={negativeFloat > 0 ? 'red' : 'green'} caption="activities" />
        </div>

        {/* Risk summary */}
        <SubLabel>Risks detected · {risksCritical + risksHigh + risksMedium} {risksCritical + risksHigh + risksMedium === 1 ? 'category' : 'categories'}</SubLabel>
        <div className="grid grid-cols-3 gap-2 mb-4 print:break-inside-avoid">
          <RiskBar label="Critical" count={risksCritical} color={COLORS.red} total={risksCritical + risksHigh + risksMedium} />
          <RiskBar label="High" count={risksHigh} color={COLORS.amber} total={risksCritical + risksHigh + risksMedium} />
          <RiskBar label="Medium" count={risksMedium} color={COLORS.blue} total={risksCritical + risksHigh + risksMedium} />
        </div>

        {/* ─────── 2. CRITICAL PATH DRIVERS ──────────────────────────── */}
        {criticalDrivers.length > 0 && (
          <Section>
            <SectionBar tag="CRIT" title="Critical Activities" rightMeta={`${criticalDrivers.length} activities`} />
            <Note>Incomplete activities with zero or negative total float. Confirm driving relationships in the schedule logic.</Note>
            <ActivityTable rows={criticalDrivers} columns={['code', 'name', 'float', 'earlyStart', 'earlyEnd']} />
          </Section>
        )}

        {/* ─────── 3. LONGEST PATH ───────────────────────────────────── */}
        <Section>
          <SectionBar tag="LP" title="Longest Path Flags" rightMeta={`${longestPath.length} flagged activities`} />
          {longestPath.length ? (
            <ActivityTable rows={longestPath} columns={['code', 'name', 'float', 'earlyStart', 'earlyEnd']} />
          ) : <Note>Longest path unavailable. No P6 longest path flags were found in this version.</Note>}
        </Section>

        {floatGroups.length > 0 && (
          <Section>
            <SectionBar tag="MFP" title="Low-Float Groups" rightMeta={`${floatGroups.length} groups`} />
            <Note>Incomplete activities with up to 40 hours of total float. Equal float alone cannot establish a driving path.</Note>
            {floatGroups.map(([hours, activities]) => (
              <div key={hours} className="mb-4">
                <SubLabel>{hours} hours of float · {activities.length} activities</SubLabel>
                <ActivityTable rows={activities} columns={['code', 'name', 'float', 'earlyStart', 'earlyEnd']} />
              </div>
            ))}
          </Section>
        )}

        {/* ─────── 5. OUT-OF-SEQUENCE ────────────────────────────────── */}
        {outOfSequence.length > 0 && (
          <Section>
            <SectionBar tag="OOS" title="Construction Sequence Problems" rightMeta={`${outOfSequence.length}`} />
            <Note>Recorded progress conflicts with predecessor logic. Check actual dates and relationship types.</Note>
            <table className="w-full text-[10.5px] mb-3">
              <THead cols={['Activity', 'Name', 'Category', 'Violations', 'Predecessor']} widths={['14%', undefined, '14%', '10%', '14%']} />
              <tbody>
                {outOfSequence.map((o: any, i: number) => (
                  <tr key={i} className="border-b border-slate-100 print:break-inside-avoid">
                    <td className="py-1.5 px-2 font-mono font-bold" style={{ color: COLORS.ink }}>{o.task?.task_code || '—'}</td>
                    <td className="py-1.5 px-2 text-slate-700">{o.task?.task_name || '—'}</td>
                    <td className="py-1.5 px-2 text-slate-600">{o.category || '—'}</td>
                    <td className="py-1.5 px-2 font-mono text-center">{Array.isArray(o.violations) ? o.violations.length : 1}</td>
                    <td className="py-1.5 px-2 font-mono text-slate-600">{o.pred?.task_code || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        )}

        {/* ─────── 6. LONG LEAD ──────────────────────────────────────── */}
        {longLeadItems.length > 0 && (
          <Section>
            <SectionBar tag="LL" title="Long Lead Items" rightMeta={`${longLeadAtRisk} at risk · ${longLeadTotal} total`} />
            <Note>Procurement activities lasting at least 35 working days, sorted by total float.</Note>
            <table className="w-full text-[10.5px] mb-3">
              <THead cols={['Activity', 'Name', 'Duration', 'Remaining', 'Float', 'Status']} widths={['14%', undefined, '10%', '10%', '10%', '10%']} />
              <tbody>
                {longLeadItems.map((it: any, i: number) => (
                  <tr key={i} className="border-b border-slate-100 print:break-inside-avoid">
                    <td className="py-1.5 px-2 font-mono font-bold" style={{ color: COLORS.ink }}>{it.task_code || '—'}</td>
                    <td className="py-1.5 px-2 text-slate-700">{it.task_name || '—'}</td>
                    <td className="py-1.5 px-2 font-mono text-slate-600">{it.durationDays}d</td>
                    <td className="py-1.5 px-2 font-mono text-slate-600">{it.remainingDays}d</td>
                    <td className="py-1.5 px-2 font-mono font-bold" style={{ color: it.floatDays <= 14 ? COLORS.red : COLORS.ink }}>{it.floatDays}d</td>
                    <td className="py-1.5 px-2 text-slate-600">{statusLabel(it.status_code)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        )}

        {/* ─────── 7. SUBMITTALS ─────────────────────────────────────── */}
        {submittals.length > 0 && (
          <Section>
            <SectionBar tag="SUB" title="Submittals" rightMeta={`${submittals.length} activities`} />
            <Note>Open submittals and their review activities identified by name and schedule links.</Note>
            <ActivityTable rows={submittals} columns={['code', 'name', 'float', 'earlyStart', 'earlyEnd', 'status']} />
          </Section>
        )}

        {/* ─────── 8. MILESTONES ─────────────────────────────────────── */}
        {milestones.length > 0 && (
          <Section>
            <SectionBar tag="MS" title={sourceTasks.length ? 'Open Milestones' : 'Saved milestone summary'} rightMeta={`${milestones.length}`} />
            <ActivityTable rows={milestones} columns={['code', 'name', 'earlyStart', 'earlyEnd', 'status']} />
          </Section>
        )}

        {/* ─────── 9. LOOKAHEAD ──────────────────────────────────────── */}
        {twoWeek.length > 0 && (
          <Section>
            <SectionBar tag="14D" title="Two-Week Lookahead" rightMeta={`${twoWeek.length} activities · from ${fmtShortDate(dataDate)}`} />
            <Note>Activities scheduled to start or finish within 14 days of the data date.</Note>
            <ActivityTable rows={twoWeek} columns={['code', 'name', 'earlyStart', 'earlyEnd', 'float', 'status']} />
          </Section>
        )}

        {/* ─────── 10. NO TIES ──────────────────────────────────────── */}
        {noTies.length > 0 && (
          <Section>
            <SectionBar tag="NT" title="Activities with Missing Logic Ties" rightMeta={`${noTies.length}`} />
            <Note>Activities missing either a predecessor or successor — schedule quality issues.</Note>
            <ActivityTable rows={noTies} columns={['code', 'name', 'earlyStart', 'earlyEnd', 'status']} />
          </Section>
        )}

        {/* ─────── 11. EVM ──────────────────────────────────────────── */}
        {evm && evm.totalBudget > 0 && Array.isArray(evm.months) && evm.months.length > 0 && (() => {
          const cum = evmCumulative(evm.totalBudget, evm.months, undefined)
          const currency = evm.currency || 'USD'
          return (
            <Section>
              <SectionBar tag="EVM" title="Earned Value Management" rightMeta={`${evm.months.length} mo · ${fmtDollars(evm.totalBudget, currency)} BAC`} />
              <Note>Cumulative values across {evm.months.length} project month{evm.months.length === 1 ? '' : 's'}.</Note>
              <div className="grid grid-cols-4 gap-2 mb-3">
                <KPI label="BAC" value={fmtDollars(evm.totalBudget, currency)} tone="slate" caption="total budget" />
                <KPI label="Planned Value" value={fmtDollars(cum.pv, currency)} tone="blue" caption="cumulative PV" />
                <KPI label="Earned Value" value={fmtDollars(cum.ev, currency)} tone="green" caption="cumulative EV" />
                <KPI label="Actual Cost" value={cum.hasAnyActualCost ? fmtDollars(cum.ac, currency) : '—'} tone="slate" caption={cum.hasAnyActualCost ? 'cumulative AC' : 'not tracked'} />
              </div>
              <div className="grid grid-cols-4 gap-2 mb-3">
                <KPI label="SPI" value={fmtEvmRatio(cum.spi)} tone={cum.spi !== null && cum.spi < 1 ? 'red' : 'green'} caption="schedule index" />
                <KPI label="CPI" value={cum.hasAnyActualCost ? fmtEvmRatio(cum.cpi) : '—'} tone={cum.cpi !== null && cum.cpi < 1 ? 'red' : 'green'} caption="cost index" />
                <KPI label="SV" value={fmtDollars(cum.sv, currency)} tone={cum.sv < 0 ? 'red' : 'green'} caption="schedule variance" />
                <KPI label="CV" value={cum.hasAnyActualCost && cum.cv !== null ? fmtDollars(cum.cv, currency) : '—'} tone={cum.cv !== null && cum.cv < 0 ? 'red' : 'green'} caption="cost variance" />
              </div>
            </Section>
          )
        })()}

        {/* ─────── APPENDICES ───────────────────────────────────────── */}
        {inProgressList.length > 0 && (
          <Section>
            <SectionBar tag="A1" title="Appendix · Activities In Progress" rightMeta={`${inProgressList.length}`} />
            <ActivityTable rows={inProgressList} columns={['code', 'name', 'pct', 'float', 'earlyStart', 'earlyEnd']} />
          </Section>
        )}

        {notStartedList.length > 0 && (
          <Section>
            <SectionBar tag="A2" title="Appendix · Activities Not Started" rightMeta={`${notStartedList.length}`} />
            <ActivityTable rows={notStartedList} columns={['code', 'name', 'float', 'earlyStart', 'earlyEnd']} />
          </Section>
        )}

        {finishedList.length > 0 && (
          <Section>
            <SectionBar tag="A3" title="Appendix · Finished Activities" rightMeta={`${finishedList.length}`} />
            <ActivityTable rows={finishedList} columns={['code', 'name', 'actStart', 'actEnd']} />
          </Section>
        )}

        {/* ── Footer ────────────────────────────────────────────────── */}
        <div className="flex items-center justify-between pt-3 mt-6 border-t-2 text-[10px] text-slate-400" style={{ borderColor: COLORS.ink }}>
          <span>
            Prepared from the selected P6 schedule — analysis is advisory;
            the schedule of record governs.
          </span>
          <span className="font-mono">{reportNo}</span>
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────────────────────

function Section({ children }: { children: React.ReactNode }) {
  return <div className="mt-6">{children}</div>
}

function SectionBar({ tag, title, rightMeta }: { tag: string; title: string; rightMeta?: string }) {
  return (
    <div className="flex items-center gap-3 px-3 py-2 mb-3 rounded text-white" style={{ background: COLORS.ink }}>
      <span className="font-mono text-[10px] font-bold tracking-wider px-1.5 py-0.5 rounded" style={{ background: 'rgba(255,255,255,0.15)' }}>
        {tag}
      </span>
      <span className="text-[13px] font-extrabold uppercase tracking-wide flex-1">{title}</span>
      {rightMeta && <span className="font-mono text-[10px] opacity-70">{rightMeta}</span>}
    </div>
  )
}

function SubLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-[10px] font-extrabold uppercase tracking-wide text-slate-700 mb-2 mt-2">
      {children}
    </div>
  )
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[11px] text-slate-500 italic leading-relaxed mb-3 max-w-[90%]">
      {children}
    </p>
  )
}

function HealthBanner({ score, label }: { score: number; label: string }) {
  const color = score >= 80 ? COLORS.green : score >= 60 ? COLORS.amber : COLORS.red
  const bg = score >= 80 ? '#e6f5ee' : score >= 60 ? '#fef3c7' : '#fee2e2'
  return (
    <div className="rounded-xl px-4 py-3 mb-4 flex items-center gap-3 print:break-inside-avoid" style={{ background: bg, border: `1px solid ${color}33` }}>
      <div className="rounded-full w-10 h-10 flex items-center justify-center flex-shrink-0" style={{ background: color, color: '#fff' }}>
        <span className="font-extrabold text-[13px]">{score}</span>
      </div>
      <div className="flex-1">
        <div className="text-[13px] font-extrabold" style={{ color: COLORS.ink }}>{label} · Health {score}/100</div>
      </div>
    </div>
  )
}

function KPI({ label, value, caption, tone }: {
  label: string; value: string; caption: string;
  tone: 'blue' | 'red' | 'amber' | 'green' | 'slate'
}) {
  const accent = tone === 'red' ? COLORS.red : tone === 'amber' ? COLORS.amber : tone === 'green' ? COLORS.green : tone === 'slate' ? COLORS.slate : COLORS.blue
  return (
    <div className="rounded-lg border border-slate-200 px-3 py-2 relative overflow-hidden">
      <div className="absolute top-0 left-0 right-0 h-[2px]" style={{ background: accent }} />
      <div className="text-[9px] font-bold uppercase tracking-wide text-slate-500 mb-1">{label}</div>
      <div className="font-mono text-[17px] font-extrabold leading-none" style={{ color: accent }}>{value}</div>
      <div className="text-[9.5px] text-slate-500 mt-1 leading-snug">{caption}</div>
    </div>
  )
}

function DateBox({ label, value, tone }: { label: string; value: string; tone?: 'amber' | 'red' }) {
  const color = tone === 'red' ? COLORS.red : tone === 'amber' ? COLORS.amber : COLORS.ink
  return (
    <div className="rounded-lg border border-slate-200 px-3 py-1.5">
      <div className="text-[9px] font-bold uppercase tracking-wide text-slate-500">{label}</div>
      <div className="font-mono text-[11.5px] font-bold mt-0.5" style={{ color }}>{value}</div>
    </div>
  )
}

function RiskBar({ label, count, color, total }: { label: string; count: number; color: string; total: number }) {
  const pct = total > 0 ? Math.max(count > 0 ? 4 : 0, (count / total) * 100) : 0
  return (
    <div className="rounded-lg border border-slate-200 px-3 py-2">
      <div className="flex items-baseline justify-between mb-1">
        <div className="text-[10px] font-bold uppercase tracking-wide" style={{ color }}>{label}</div>
        <div className="font-mono text-[16px] font-extrabold" style={{ color }}>{count}</div>
      </div>
      <svg width="100%" height="5" className="block">
        <rect x="0" y="0" width="100%" height="5" rx="2" fill="#eef2f7" />
        <rect x="0" y="0" width={`${pct}%`} height="5" rx="2" fill={color} />
      </svg>
    </div>
  )
}

function THead({ cols, widths }: { cols: string[]; widths?: (string | undefined)[] }) {
  return (
    <thead>
      <tr className="text-left text-[8.5px] uppercase tracking-wider text-slate-500 border-b-2 border-slate-200">
        {cols.map((c, i) => (
          <th key={c} className="py-1.5 px-2 font-extrabold" style={widths?.[i] ? { width: widths[i] } : undefined}>{c}</th>
        ))}
      </tr>
    </thead>
  )
}

function ActivityTable({ rows, columns }: { rows: any[]; columns: string[] }) {
  const colDef: Record<string, { label: string; width?: string; render: (r: any) => string; mono?: boolean; bold?: boolean; align?: 'left' | 'right' }> = {
    code: { label: 'Activity ID', width: '14%', render: r => r.task_code || r.code || '—', mono: true, bold: true },
    name: { label: 'Activity Name', render: r => r.task_name || r.name || '—' },
    float: { label: 'Float (hr)', width: '10%', render: r => String(r.total_float_hr_cnt ?? '').trim() || '—', mono: true, align: 'right' },
    pct: { label: '% Complete', width: '10%', render: r => `${Math.round(parseFloat(r.phys_complete_pct || '0'))}%`, mono: true, align: 'right' },
    earlyStart: { label: 'Early Start', width: '13%', render: r => shortDate(r.early_start_date || r.target_start_date), mono: true },
    earlyEnd: { label: 'Early Finish', width: '13%', render: r => shortDate(r.early_end_date || r.target_end_date), mono: true },
    actStart: { label: 'Actual Start', width: '13%', render: r => shortDate(r.act_start_date), mono: true },
    actEnd: { label: 'Actual Finish', width: '13%', render: r => shortDate(r.act_end_date), mono: true },
    status: { label: 'Status', width: '10%', render: r => statusLabel(r.status_code) },
  }
  return (
    <table className="w-full text-[10.5px] mb-3">
      <THead cols={columns.map(c => colDef[c]?.label || c)} widths={columns.map(c => colDef[c]?.width)} />
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="border-b border-slate-100 print:break-inside-avoid">
            {columns.map(c => {
              const def = colDef[c]
              const align = def?.align === 'right' ? 'text-right' : 'text-left'
              const fontWeight = def?.bold ? 'font-bold' : ''
              const fontFamily = def?.mono ? 'font-mono' : ''
              const colColor = def?.bold ? { color: COLORS.ink } : undefined
              return (
                <td key={c} className={`py-1.5 px-2 ${align} ${fontWeight} ${fontFamily} text-slate-700`} style={colColor}>
                  {def?.render(r) || '—'}
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────
function milestoneDate(t: any): string {
  return String(t.early_end_date || t.early_start_date || t.target_end_date || t.target_start_date || '9999')
}
function num(v: any, fallback: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN
  return isFinite(n) ? n : fallback
}
function arr<T = any>(v: any): T[] {
  return Array.isArray(v) ? v : []
}
function shortDate(d?: string): string {
  return formatCalendarDate(d, 'numeric-2')
}
function statusLabel(code?: string): string {
  switch (code) {
    case 'TK_NotStart': return 'Not Started'
    case 'TK_Active': return 'In Progress'
    case 'TK_Complete': return 'Complete'
    default: return code || '—'
  }
}
function deriveCondition(score: number): string {
  if (score >= 80) return 'Stable'
  if (score >= 60) return 'Monitor Closely'
  if (score >= 40) return 'Attention Needed'
  return 'Recovery Required'
}
