'use client'
import { useState, useEffect, useMemo, useRef } from 'react'
import Link from 'next/link'
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarClock,
  ChevronRight,
  ClipboardList,
  Flag,
  Folders,
  Users,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { loadVersionAnalysisFromSupabase } from '@/lib/supabase/db'
import { localDay, dayOffset } from '@/lib/projectDashboard'
import { portfolioRows, readMilestones, type PortfolioRow } from '@/lib/portfolioData'
import type { PortfolioVersion } from '@/lib/portfolioSchedule'
import { portfolioUrl } from './PortfolioNav'
import WorkspaceDialog from './WorkspaceDialog'

type Props = {
  org: string
  scope: string
  userId: string
  manage: boolean
  busy: boolean
  onOpen: (row: { id: string }) => void
  onAccess?: (row: PortfolioRow) => void
  onRetry: () => void
}
const names = ['Active projects', 'Behind baseline', 'Upcoming milestones', 'Overdue actions', 'Stale schedules']
const icons = [Folders, Flag, CalendarClock, ClipboardList, AlertTriangle]
const statusText = { active: 'Active', on_hold: 'On hold', completed: 'Completed' }
const fmt = (n: number) => n.toLocaleString('en-US')
const label = (r: PortfolioRow) => r.project_code || r.name
const later = (v: number | null | undefined) => v != null && v > 0
const stale = (r: PortfolioRow) => r.age !== null && r.age > 30
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: '2-digit',
  timeZone: 'UTC',
})
function date(d?: string | null) {
  return d ? dateFormat.format(new Date(d + 'T00:00:00Z')) : '—'
}
function movement(n: number | null | undefined, missing = '—') {
  return n == null ? (
    <span className="pv-muted">{missing}</span>
  ) : (
    <span className={n > 0 ? 'pv-red' : n < 0 ? 'pv-green' : ''}>
      {n === 0 ? 'No change' : fmt(Math.abs(n)) + 'd ' + (n > 0 ? 'later' : 'earlier')}
    </span>
  )
}
function health(r: PortfolioRow) {
  if (r.status !== 'active') return statusText[r.status]
  if (!r.schedule) return 'Unavailable'
  if (!r.schedule.current) return 'No schedule'
  if (stale(r)) return 'Stale'
  if (r.age === null || r.age < 0) return 'Verify date'
  if (r.schedule.baselineSource === 'current') return 'Baseline'
  if (r.schedule.baselineSource === 'none') return 'No baseline'
  if (r.schedule.vsBaseline === null) return 'Unverified'
  return later(r.schedule.vsBaseline) ? 'Delayed' : 'On track'
}
function scheduleName(v?: PortfolioVersion | null) {
  return v?.version_label || v?.file_name || 'Schedule'
}
function baselineNote(r: PortfolioRow) {
  switch (r.schedule?.baselineSource) {
    case 'current':
      return 'Baseline only'
    case 'none':
      return 'No baseline'
    case 'unavailable':
      return 'Unavailable'
    default:
      return 'No finish'
  }
}

function Growth({ rows, today }: { rows: PortfolioRow[]; today: string }) {
  const [year, month] = today.split('-').map(Number)
  const dated = rows.filter((r) => r.created && r.created <= today)
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(Date.UTC(year, month - 6 + i, 1))
    const key = d.toISOString().slice(0, 7)
    const title = d.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short' })
    return { key, title, n: dated.filter((r) => r.created.slice(0, 7) <= key).length }
  })
  const top = Math.max(2, Math.ceil(dated.length / 2) * 2)
  const points = months.map((m, i) => ({ ...m, x: 42 + i * 91, y: 119 - (m.n / top) * 99 }))
  const path = points.map((p) => p.x + ',' + p.y).join(' ')
  return (
    <section className="pv-panel pv-growth">
      <h2>Portfolio growth</h2>
      <p className="pv-muted">Current projects by month added · cumulative</p>
      {!dated.length ? (
        <p className="pv-blank">No project creation dates available.</p>
      ) : (
        <svg viewBox="0 0 530 149" role="img" aria-label={points.map((m) => m.key + ' · ' + m.n).join(', ')}>
          <defs>
            <linearGradient id="pvArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2563eb" stopOpacity=".18" />
              <stop offset="100%" stopColor="#2563eb" stopOpacity=".018" />
            </linearGradient>
          </defs>
          {[0, 1, 2].map((i) => (
            <g key={i}>
              <line x1="32" x2="507" y1={119 - i * 49.5} y2={119 - i * 49.5} stroke="#dae4ee" strokeDasharray="3 4" />
              <text x="24" y={123 - i * 49.5} textAnchor="end" fill="#62758c" fontSize="11">
                {fmt((i * top) / 2)}
              </text>
            </g>
          ))}
          <polygon points={'42,119 ' + path + ' 497,119'} fill="url(#pvArea)" />
          <polyline points={path} fill="none" stroke="#2063d5" strokeWidth="2.4" strokeLinejoin="round" />
          {points.map((p) => (
            <g key={p.key}>
              <title>
                {p.key} · {fmt(p.n)} projects
              </title>
              <circle cx={p.x} cy={p.y} r="3.6" fill="white" stroke="#2063d5" strokeWidth="2.3" />
              <text x={p.x} y={p.y - 10} textAnchor="middle" fill="#122e50" fontWeight="700" fontSize="12">
                {fmt(p.n)}
              </text>
              <text x={p.x} y="141" textAnchor="middle" fill="#52687f" fontSize="11">
                {p.title}
              </text>
            </g>
          ))}
        </svg>
      )}
      {dated.length < rows.length && (
        <small>{fmt(rows.length - dated.length)} missing or future creation dates excluded</small>
      )}
    </section>
  )
}

function Comparison({
  r,
  busy,
  onOpen,
  onClose,
}: {
  r: PortfolioRow
  busy: boolean
  onOpen: Props['onOpen']
  onClose: () => void
}) {
  const s = r.schedule
  const references: [string, PortfolioVersion | null | undefined, string][] = [
    ['Latest schedule', s?.current, s ? 'No active schedule' : 'Unavailable'],
    [
      s?.baselineSource === 'historical'
        ? 'Earlier baseline'
        : s?.baselineSource === 'assigned'
          ? 'Assigned baseline'
          : 'Baseline',
      s?.baseline,
      baselineNote(r),
    ],
    ['Previous update', s?.previous, s ? 'No prior update' : 'Unavailable'],
  ]
  return (
    <WorkspaceDialog title={label(r)} busy={busy} onClose={onClose}>
      <div className="pv-detail">
        {r.name !== label(r) && <p>{r.name}</p>}
        {references.map(([title, v, missing]) => (
          <div key={title}>
            <b>{title}</b>
            {v ? (
              <>
                <p>{scheduleName(v)}</p>
                <small>
                  Data date {date(v.data_date)} · Forecast finish {date(v.projected_end)}
                </small>
              </>
            ) : (
              <p>{missing}</p>
            )}
          </div>
        ))}
        {s?.baselineSource === 'historical' && (
          <p>No baseline was assigned. The comparison uses the latest earlier baseline.</p>
        )}
        <p>Finish differences use the completion dates recorded in each schedule, in calendar days.</p>
        <button
          className="pv-main"
          type="button"
          disabled={busy}
          onClick={() => {
            onClose()
            onOpen(r)
          }}
        >
          Open project
        </button>
      </div>
    </WorkspaceDialog>
  )
}

function countText(n: number, complete: boolean, coverage: boolean) {
  return !coverage ? '—' : fmt(n) + (complete ? '' : '+')
}
function Overview({
  rows,
  today,
  loadMore,
  ...props
}: Props & { rows: PortfolioRow[]; today: string; loadMore?: () => void }) {
  const [metric, setMetric] = useState(-1),
    [search, setSearch] = useState(''),
    [detail, setDetail] = useState('')
  const [page, setPage] = useState(0)
  const [projectFilter, setProjectFilter] = useState('')
  const target = rows.find((r) => r.id === detail)
  const {
    active,
    behind,
    actions,
    old,
    dates,
    comparable,
    scheduled,
    known,
    unknown,
    pending,
    noActions,
    missingSchedules,
  } = useMemo(() => {
    const active = rows.filter((r) => r.status === 'active')
    const behind = active.filter((r) => later(r.schedule?.vsBaseline))
    const old = active.filter(stale)
    const actions = rows
      .flatMap((r) => (r.late || []).map((a) => ({ r, a })))
      .sort((a, b) => a.a.due.localeCompare(b.a.due))
    const scheduled = active.filter((r) => r.schedule?.current)
    const dates = scheduled
      .flatMap((r) => (r.milestones?.upcoming || []).map((m) => ({ r, m })))
      .sort((a, b) => a.m.date.localeCompare(b.m.date) || Number(b.m.critical) - Number(a.m.critical))
    const comparable = active.filter((r) => r.schedule?.vsBaseline != null).length
    const known = scheduled.filter((r) => r.milestones).length
    const unknown = scheduled.filter((r) => r.milestones === null).length
    const pending = scheduled.length - known - unknown
    const noActions = rows.filter((r) => r.late === null).length
    const missingSchedules = active.filter((r) => !r.schedule).length
    return {
      active,
      behind,
      actions,
      old,
      dates,
      comparable,
      scheduled,
      known,
      unknown,
      pending,
      noActions,
      missingSchedules,
    }
  }, [rows])
  const dated = active.filter((r) => r.age !== null).length
  const critical = dates.filter((x) => x.m.critical === true).length
  const undated = scheduled.reduce((s, r) => s + (r.milestones?.undated || 0), 0)
  const counts = [
    fmt(active.length),
    countText(behind.length, comparable === active.length, comparable > 0 || !active.length),
    countText(dates.length, known === scheduled.length && !missingSchedules && !undated, !!known || !active.length),
    countText(actions.length, !noActions, noActions !== rows.length || !rows.length),
    countText(old.length, dated === active.length, !!dated || !active.length),
  ]
  const notes = [
    'Of ' + fmt(rows.length) + ' in view',
    fmt(comparable) + ' of ' + fmt(active.length) + ' compared',
    'Next 21 days · ' + fmt(critical) + ' critical',
    fmt(rows.length - noActions) + ' of ' + fmt(rows.length) + ' projects checked',
    'Over 30 days · ' + fmt(dated) + ' dated',
  ]
  const needle = search.trim().toLowerCase()
  const matches = (r: PortfolioRow, ...values: string[]) =>
    (!projectFilter || r.id === projectFilter) &&
    (!needle || [label(r), r.name, r.stage, ...r.pms, ...values].join(' ').toLowerCase().includes(needle))
  const show = (v: number, projectId = '', code = '') => {
    setMetric(v)
    setSearch(code)
    setProjectFilter(projectId)
    setPage(0)
  }
  const list = (metric === 0 ? active : metric === 1 ? behind : metric === 4 ? old : rows).filter((r) => matches(r))
  const events = dates.filter(({ r, m }) => matches(r, m.code, m.name))
  const jobs = actions.filter(({ r, a }) => matches(r, a.note, a.owner, a.code))
  const total = metric === 2 ? events.length : metric === 3 ? jobs.length : list.length
  const slice = <T,>(v: T[]) => v.slice(page * 25, page * 25 + 25)
  const open = (r: PortfolioRow) => (
    <button type="button" disabled={props.busy} className="pv-link" onClick={() => props.onOpen(r)}>
      {label(r)}
    </button>
  )
  const missing = [
    pending ? fmt(pending) + ' schedules pending' : null,
    unknown ? fmt(unknown) + ' milestone lists unavailable' : null,
    missingSchedules ? fmt(missingSchedules) + ' schedule lists unavailable' : null,
    noActions ? fmt(noActions) + ' action lists unavailable' : null,
    undated ? fmt(undated) + ' milestones without dates' : null,
  ].filter(Boolean)
  return (
    <div className="pv">
      <div className="pv-metrics">
        {names.map((name, i) => {
          const Icon = icons[i]
          return (
            <button
              key={name}
              type="button"
              className="pv-panel"
              aria-pressed={i === metric}
              onClick={() => show(i === metric ? -1 : i)}
            >
              <span>
                <Icon size={17} aria-hidden />
                {name}
                <ArrowUpRight size={15} aria-hidden />
              </span>
              <strong data-neutral={counts[i] === '—' || counts[i] === '0+'} data-clear={i > 0 && counts[i] === '0'}>
                {counts[i]}
              </strong>
              <small>{notes[i]}</small>
            </button>
          )
        })}
      </div>
      {!!missing.length && (
        <div role="status" className="pv-notice">
          {missing.join(' · ')}
          {loadMore && (
            <button type="button" className="pv-link" onClick={loadMore}>
              Load next schedules
            </button>
          )}
        </div>
      )}
      {metric < 0 && rows.length > 0 && (
        <div className="pv-split">
          <Growth rows={rows} today={today} />
          <section className="pv-panel pv-follow">
            <div className="pv-head">
              <h2>Decisions and follow-ups</h2>
              <button type="button" className="pv-link" onClick={() => show(actions.length ? 3 : 2)}>
                {actions.length ? 'All overdue actions' : 'Upcoming milestones'} <ChevronRight size={14} />
              </button>
            </div>
            {actions.slice(0, 3).map(({ r, a }) => (
              <button
                key={r.id + ':' + a.code}
                type="button"
                disabled={props.busy}
                onClick={() => show(3, r.id, a.code)}
              >
                <ClipboardList size={18} className="pv-red" />
                <span>
                  <b>{a.note}</b>
                  <small>
                    {label(r)} · {a.code} · {a.owner || 'Unassigned'}
                  </small>
                </span>
                <span className="pv-red">
                  {date(a.due)}
                  <small>Overdue</small>
                </span>
              </button>
            ))}
            {dates.slice(0, Math.max(0, 3 - actions.length)).map(({ r, m }) => (
              <button
                key={r.id + ':' + m.id}
                type="button"
                disabled={props.busy}
                onClick={() => show(2, r.id, m.code)}
              >
                <Flag size={17} />
                <span>
                  <b>{m.name}</b>
                  <small>
                    {label(r)} · {m.code}
                  </small>
                </span>
                <span>
                  {date(m.date)}
                  <small>{m.critical ? 'Critical' : 'Upcoming'}</small>
                </span>
              </button>
            ))}
            {!actions.length && !dates.length && (
              <p className="pv-blank">
                {pending
                  ? 'Checking milestones…'
                  : noActions || unknown || missingSchedules
                    ? 'Follow-up data is incomplete.'
                    : 'No overdue actions or milestones due in this window.'}
              </p>
            )}
          </section>
        </div>
      )}
      <section className="pv-panel pv-register">
        <div className="pv-head">
          <h2>
            {metric < 0 ? 'Project status' : names[metric]} <span>{fmt(total)}</span>
          </h2>
          <div className="pv-tools">
            <input
              aria-label="Search portfolio results"
              type="search"
              placeholder={
                metric === 2
                  ? 'Find a milestone or project'
                  : metric === 3
                    ? 'Find an action, owner or project'
                    : 'Find a project or stage'
              }
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(0)
              }}
            />
            {metric >= 0 ? (
              <button type="button" className="pv-link" onClick={() => show(-1)}>
                Clear filter
              </button>
            ) : (
              <Link href={portfolioUrl(true, props.scope)} className="pv-link">
                View projects <ChevronRight size={14} />
              </Link>
            )}
          </div>
        </div>
        {projectFilter && (
          <p className="pv-note">
            <button type="button" className="pv-link" onClick={() => show(metric)}>
              {rows.find((r) => r.id === projectFilter)?.name} · Show all projects ×
            </button>
          </p>
        )}
        {metric === 2 && (
          <p className="pv-note">
            Open milestones from {date(today)} to {date(dayOffset(today, 20))} inclusive · active projects
          </p>
        )}
        {metric === 3 && (
          <p className="pv-note">Open or blocked actions due before {date(today)} · all projects in this group</p>
        )}
        {total === 0 ? (
          <p className="pv-blank">
            {!rows.length
              ? 'No accessible projects in this group.'
              : metric === 2 && pending
                ? 'Checking milestones…'
                : (metric === 2 && (unknown || missingSchedules)) || (metric === 3 && noActions)
                  ? 'No matches in the available data. Some projects could not be checked.'
                  : 'No matching results.'}
          </p>
        ) : (
          <div className="pv-scroll">
            {metric === 2 ? (
              <table>
                <thead>
                  <tr>
                    <th>Project</th>
                    <th>Activity ID</th>
                    <th>Milestone</th>
                    <th>Due date</th>
                    <th>Critical</th>
                    <th>Data date</th>
                  </tr>
                </thead>
                <tbody>
                  {slice(events).map(({ r, m }) => (
                    <tr key={r.id + ':' + m.id}>
                      <td>{open(r)}</td>
                      <td>{m.code || '—'}</td>
                      <td>{m.name}</td>
                      <td>{date(m.date)}</td>
                      <td className={m.critical ? 'pv-red' : ''}>
                        {m.critical === null ? 'Unknown' : m.critical ? 'Yes' : 'No'}
                      </td>
                      <td>
                        {date(r.schedule?.current?.data_date)}
                        {stale(r) && ' · Stale'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : metric === 3 ? (
              <table>
                <thead>
                  <tr>
                    <th>Project</th>
                    <th>Activity ID</th>
                    <th>Action</th>
                    <th>Owner</th>
                    <th>Due date</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {slice(jobs).map(({ r, a }) => (
                    <tr key={r.id + ':' + a.code}>
                      <td>{open(r)}</td>
                      <td>{a.code}</td>
                      <td className="pv-note-col">{a.note}</td>
                      <td>{a.owner || 'Unassigned'}</td>
                      <td className="pv-red">{date(a.due)}</td>
                      <td>{a.state}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Project{props.manage ? ' / PM' : ''}</th>
                    <th>Stage</th>
                    <th>Status</th>
                    <th>Data date</th>
                    <th>Next milestone</th>
                    <th>Forecast finish</th>
                    <th>vs. baseline</th>
                    <th>vs. previous</th>
                    <th>Overdue</th>
                    {props.onAccess && <th>Team</th>}
                  </tr>
                </thead>
                <tbody>
                  {slice(list).map((r) => {
                    const s = r.schedule,
                      m = r.milestones?.next
                    return (
                      <tr key={r.id}>
                        <td>
                          {open(r)}
                          <small>
                            {r.pms.length ? r.pms.join(', ') : r.project_code ? r.name : statusText[r.status]}
                          </small>
                        </td>
                        <td>{r.stage || '—'}</td>
                        <td>
                          <span className="pv-tag" data-health={health(r)}>
                            {health(r)}
                          </span>
                        </td>
                        <td className={stale(r) ? 'pv-amber' : ''}>{date(s?.current?.data_date)}</td>
                        <td>
                          {m ? (
                            <>
                              <b>{m.name}</b>
                              <small>
                                {date(m.date)}
                                {m.critical && <span className="pv-red"> · Critical</span>}
                              </small>
                            </>
                          ) : !s ? (
                            'Unavailable'
                          ) : !s.current || r.status !== 'active' ? (
                            '—'
                          ) : r.milestones === undefined ? (
                            'Pending'
                          ) : r.milestones === null ? (
                            'Unavailable'
                          ) : (
                            'None dated'
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="pv-link"
                            onClick={() => setDetail(r.id)}
                            title="View schedule sources"
                          >
                            {s?.current?.projected_end ? date(s.current.projected_end) : 'View dates'}
                          </button>
                        </td>
                        <td>
                          {movement(s?.vsBaseline, baselineNote(r))}
                          {s?.baseline && (
                            <small>
                              {s.baselineSource === 'assigned' ? 'Assigned' : 'Prior BL'} ·{' '}
                              {date(s.baseline.projected_end)}
                            </small>
                          )}
                        </td>
                        <td>
                          {movement(s?.vsPrevious, !s ? 'Unavailable' : s.previous ? 'No finish' : 'No prior')}
                          {s?.previous && <small>{date(s.previous.projected_end)}</small>}
                        </td>
                        <td className={r.late?.length ? 'pv-red' : ''}>{r.late ? fmt(r.late.length) : '—'}</td>
                        {props.onAccess && (
                          <td>
                            <button
                              type="button"
                              className="pv-link"
                              disabled={props.busy}
                              aria-label={'Access for ' + label(r)}
                              onClick={() => props.onAccess?.(r)}
                            >
                              <Users size={14} />
                              Access
                            </button>
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}
        {total > 25 && (
          <div className="pv-page">
            <button disabled={!page} onClick={() => setPage((v) => v - 1)}>
              Previous
            </button>
            {page + 1} / {Math.ceil(total / 25)}
            <button disabled={(page + 1) * 25 >= total} onClick={() => setPage((v) => v + 1)}>
              Next
            </button>
          </div>
        )}
      </section>
      <p className="pv-foot">
        As of {date(today)} · Schedule metrics cover active projects. A plus sign marks a partial count. Select a
        finish to compare schedule versions.
      </p>
      {target && <Comparison r={target} busy={props.busy} onOpen={props.onOpen} onClose={() => setDetail('')} />}
    </div>
  )
}

export default function PortfolioOverview(props: Props) {
  const [today, setToday] = useState(localDay)
  const [rows, setRows] = useState<PortfolioRow[] | null>(null)
  const [failure, setFailure] = useState(false)
  const [more, setMore] = useState(false)
  const nextBatch = useRef<null | (() => void)>(null)
  const { org, scope, userId, manage } = props
  useEffect(() => {
    const tick = () => setToday(localDay())
    const timer = setInterval(tick, 60000)
    window.addEventListener('focus', tick)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', tick)
    }
  }, [])
  useEffect(() => {
    const controller = new AbortController(),
      signal = controller.signal
    const client = createClient()
    setFailure(false)
    setRows(null)
    setMore(false)
    void (async () => {
      const { data, error } = await client.auth.getUser()
      if (error || data.user?.id !== userId) throw Error('Session changed')
      const dataRows = await portfolioRows(client, org, scope, today, manage, signal)
      if (signal.aborted) return
      setRows(dataRows)
      const selected = dataRows.filter((r) => r.schedule?.current && r.status === 'active')
      const publish: Parameters<typeof readMilestones>[5] = (id, result) =>
        setRows((prev) => prev?.map((r) => (r.id === id ? { ...r, milestones: result } : r)) || null)
      const batch = async () => {
        nextBatch.current = null
        setMore(false)
        await readMilestones(org, selected.splice(0, 12), today, loadVersionAnalysisFromSupabase, signal, publish)
        if (!signal.aborted && selected.length) {
          nextBatch.current = () => {
            void batch()
          }
          setMore(true)
        }
      }
      await batch()
    })().catch(() => {
      if (!signal.aborted) setFailure(true)
    })
    return () => {
      nextBatch.current = null
      controller.abort()
    }
  }, [org, scope, userId, today, manage])
  if (failure)
    return (
      <p role="alert" className="portfolio-error">
        Could not verify the project list. Check your connection or access.{' '}
        <button type="button" onClick={props.onRetry}>
          Retry
        </button>
      </p>
    )
  if (!rows)
    return (
      <p className="pv-blank" role="status">
        Loading authorized projects…
      </p>
    )
  return <Overview rows={rows} today={today} {...props} loadMore={more ? () => nextBatch.current?.() : undefined} />
}
