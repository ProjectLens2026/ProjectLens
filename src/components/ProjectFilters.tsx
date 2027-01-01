'use client'

import {PROJECT_TABS} from '../lib/projectWorkspace'
import {printSelection} from '../lib/schedulePrint'
import Link from 'next/link'
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Bookmark,
  BookMarked,
  CalendarRange,
  CalendarDays,
  Download,
  FileText,
  Flag,
  GitBranch,
  ListOrdered,
  Network,
  Plus,
  Minus,
  RotateCcw,
  Route,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
  Info,
  ChevronDown,
} from 'lucide-react'
import type { DashboardSource } from './ProjectTracker'
import { filtersData } from '../lib/filtersData'
import {
  clamp,
  choice,
  dateField,
  defaults,
  evaluate,
  fields,
  makeRule,
  match,
  modes,
  numeric,
  ops,
  period,
  pretty,
  today,
  values,
  type Data,
  type Field,
  type Rule,
  type Settings,
  type Task,
} from '../lib/filtersModel'
import FiltersChart from './FiltersChart'
import './filters.css'
import './filtersChart.css'
import { ColumnPopup, ColumnsButton, PlanPanel, useColumnView, type Grid } from './FilterColumns'
import { groupedExport } from '../lib/filterSortGroup'
import { clearColumns, standard } from '../lib/filterColumns'
import { excelColumns, csvColumns } from '../lib/filterColumnExport'
import './filtersColumns.css'
import './filtersSortGroup.css'

const icons = [GitBranch, Route, Network, ListOrdered, CalendarRange, CalendarDays, SlidersHorizontal]
const direction = ['Backward', 'Forward', 'Both'] as const
const opts = (arr: string[]) =>
  arr.map((v) => (
    <option key={v} value={v}>
      {v}
    </option>
  ))
const fmt = (r: Task) => [r.code, r.name].filter(Boolean).join(' · ')
const memoKey = 'cpmreview:filters:v1:'
type Saved = {
  columns?: Pick<Grid, 'layout' | 'query' | 'refs' | 'range' | 'within' | 'order'>
  name: string
  settings: Settings
  code: string
  unique: boolean
  version: string
}
type Popup = 'choose' | 'save' | 'presets' | Task
function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="flx-modal"
      onCancel={close}
      aria-labelledby="flx-title"
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div>
        <header>
          <h2 id="flx-title">{title}</h2>
          <button aria-label="Close" onClick={close}>
            <X size={19} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
function Choose({ data, select, selected }: { data: Data; select: (id: string) => void; selected: string }) {
  const [q, set] = useState(''),
    [cap, limit] = useState(75),
    [type, kind] = useState('All')
  const list = useMemo(
    () =>
      data.rows
        .filter((t) => (type === 'All' || (type === 'Milestones') === t.milestone) && match(t, q))
        .sort((a, b) => Number(b.milestone) - Number(a.milestone) || a.name.localeCompare(b.name)),
    [data, type, q],
  )
  return (
    <>
      <div className="flx-search">
        <input
          className="flx-field"
          aria-label="Search for an activity or milestone"
          placeholder="Search by ID, name, group or WBS"
          autoFocus
          value={q}
          onChange={(e) => {
            set(e.target.value)
            limit(75)
          }}
        />
        <select className="flx-field" aria-label="Activity type" value={type} onChange={(e) => kind(e.target.value)}>
          {opts(['All', 'Milestones', 'Activities'])}
        </select>
      </div>
      <p>{list.length.toLocaleString()} matches</p>
      <div className="flx-options">
        {list.slice(0, cap).map((t) => (
          <button key={t.id} aria-pressed={selected === t.id} onClick={() => select(t.id)}>
            <b>{fmt(t)}</b>
            <small>{[t.group, t.wbs, pretty(t.finish || t.start, true)].filter(Boolean).join(' · ')}</small>
          </button>
        ))}
        {cap < list.length && <button onClick={() => limit((n) => n + 100)}>Show more</button>}
      </div>
    </>
  )
}
function Details({
  task,
  data,
  open,
  trace,
}: {
  task: Task
  data: Data
  open: (task: Task) => void
  trace: (d: Settings['dir']) => void
}) {
  const byId = new Map(data.rows.map((t) => [t.id, t]))
  return (
    <>
      <p>{[task.code, task.group, task.wbs].filter(Boolean).join(' · ')}</p>
      <div className="flx-meta">
        <span>
          Start<b>{pretty(task.start, true)}</b>
        </span>
        <span>
          Finish<b>{pretty(task.finish, true)}</b>
        </span>
        <span>
          Status<b>{task.status}</b>
        </span>
        <span>
          Total float<b>{task.tf == null ? 'Unknown' : task.tf + ' wd'}</b>
        </span>
      </div>
      {[true, false].map((back) => {
        const links = data.edges.filter((e) => (back ? e.to === task.id : e.from === task.id))
        const label = back ? 'Predecessors' : 'Successors'
        return (
          <section key={label}>
            <h3>
              {label} · {links.length}
            </h3>
            <div className="flx-options">
              {links.map((e, i) => {
                const n = byId.get(back ? e.from : e.to)
                return (
                  n && (
                    <button key={i} onClick={() => open(n)}>
                      <b>{fmt(n)}</b>
                      <small>
                        {[
                          e.type,
                          e.lag == null ? '' : 'Lag ' + e.lag + ' h',
                          e.driving == null ? 'Driving status unavailable' : e.driving ? 'Driving' : 'Non-driving',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    </button>
                  )
                )
              })}
            </div>
          </section>
        )
      })}
      <div className="flx-end">
        {direction.map((d) => (
          <button key={d} className={'flx-btn' + (d === 'Both' ? ' flx-pri' : '')} onClick={() => trace(d)}>
            {d}
          </button>
        ))}
      </div>
    </>
  )
}
function Custom({ s, set, data }: { s: Settings; set: (change: Partial<Settings>) => void; data: Data }) {
  const lists = useMemo(
    () => ({
      wbs: values(data.rows, 'wbs'),
      group: values(data.rows, 'group'),
      status: values(data.rows, 'status'),
      type: values(data.rows, 'type'),
      longest: values(data.rows, 'longest'),
    }),
    [data],
  )
  const update = (i: number, r: Rule) => set({ rules: s.rules.map((old, j) => (i === j ? r : old)) })
  return (
    <div className="flx-rules">
      <div className="flx-match">
        Match{' '}
        <div className="flx-seg">
          {(['All', 'Any'] as const).map((m) => (
            <button key={m} aria-pressed={s.join === m} onClick={() => set({ join: m })}>
              {m}
            </button>
          ))}
        </div>{' '}
        of the following conditions{' '}
        <button className="flx-link" onClick={() => set({ rules: [] })}>
          Clear conditions
        </button>
      </div>
      {s.rules.map((r, i) => {
        const key = r.key,
          kind = numeric(key) ? 'number' : dateField(key) ? 'date' : 'text'
        const value = (name: 'value' | 'end') => (
          <input
            className="flx-field"
            type={kind}
            step={kind === 'number' ? 'any' : undefined}
            aria-label={'Condition ' + (i + 1) + ' ' + name}
            placeholder="Enter a value"
            value={r[name]}
            onChange={(e) => update(i, { ...r, [name]: e.target.value })}
          />
        )
        return (
          <div className="flx-rule" key={i}>
            <b>{!i ? 'Where' : s.join === 'All' ? 'And' : 'Or'}</b>
            <select
              className="flx-field"
              aria-label={'Condition ' + (i + 1) + ' field'}
              value={key}
              onChange={(e) => update(i, makeRule(e.target.value as Field))}
            >
              {Object.entries(fields).map(([k, n]) => (
                <option key={k} value={k}>
                  {n}
                </option>
              ))}
            </select>
            <select
              className="flx-field"
              aria-label={'Condition ' + (i + 1) + ' operator'}
              value={r.op}
              onChange={(e) => update(i, { ...r, op: e.target.value, end: '' })}
            >
              {opts(ops(key))}
            </select>
            <div className="flx-values">
              {r.op !== 'Is blank' &&
                (choice(key) && r.op !== 'Contains' ? (
                  <select
                    aria-label={'Condition ' + (i + 1) + ' value'}
                    className="flx-field"
                    value={r.value}
                    onChange={(e) => update(i, { ...r, value: e.target.value })}
                  >
                    <option value="">Choose a value</option>
                    {opts(lists[key as keyof typeof lists])}
                  </select>
                ) : (
                  value('value')
                ))}
              {r.op === 'Between' && <>to {value('end')}</>}
            </div>
            <button
              title="Remove condition"
              aria-label={'Remove condition ' + (i + 1)}
              onClick={() => set({ rules: s.rules.filter((_, j) => i !== j) })}
            >
              <X size={17} />
            </button>
          </div>
        )
      })}
      <div className="flx-add">
        <button
          className="flx-link"
          onClick={() => set({ rules: [...s.rules, makeRule(s.rules.length ? 'code' : 'name')] })}
        >
          <Plus size={16} />
          Add condition
        </button>
        <span>Results update as you edit</span>
      </div>
    </div>
  )
}
function Threshold({ value, change }: { value: number; change: (v: number) => void }) {
  const [draft, edit] = useState(String(value))
  useEffect(() => {
    edit(String(value))
  }, [value])
  return (
    <input
      className="flx-field"
      type="number"
      step="any"
      value={draft}
      onChange={(e) => {
        edit(e.target.value)
        if (e.target.value && Number.isFinite(e.target.valueAsNumber)) change(e.target.valueAsNumber)
      }}
      onBlur={() => edit(String(value))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
    />
  )
}
function Bounded({ cap, change }: { cap: number; change: (v: number) => void }) {
  const [local, edit] = useState(String(cap))
  useEffect(() => {
    edit(String(cap))
  }, [cap])
  const update = (n: number) => {
    const v = clamp(Math.round(n), 1, 100)
    edit(String(v))
    change(v)
  }
  return (
    <div className="flx-counter">
      <button aria-label="Fewer paths" disabled={cap <= 1} onClick={() => update(cap - 1)}>
        <Minus size={15} />
      </button>
      <input
        min="1"
        max="100"
        type="number"
        aria-label="Maximum paths"
        value={local}
        onChange={(e) => {
          edit(e.target.value)
          if (e.target.value) change(clamp(Math.round(+e.target.value), 1, 100))
        }}
        onBlur={() => update(local ? +local : cap)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
      />
      <button aria-label="More paths" disabled={cap >= 100} onClick={() => update(cap + 1)}>
        <Plus size={15} />
      </button>
    </div>
  )
}
function validPref(v: Saved) {
  const f = v?.settings
  return (
    !!f &&
    typeof v.name === 'string' &&
    typeof f.query === 'string' &&
    Number.isInteger(f.mode) &&
    f.mode >= 0 &&
    f.mode <= 6 &&
    typeof f.scope === 'string' &&
    Array.isArray(f.rules) &&
    f.rules.every(
      (r) =>
        r &&
        Object.prototype.hasOwnProperty.call(fields, r.key) &&
        typeof r.value === 'string' &&
        typeof r.end === 'string' &&
        ops(r.key).includes(r.op),
    )
  )
}
function read(key: string): Saved[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) || '[]')
    return Array.isArray(v) ? v.filter(validPref) : []
  } catch {
    return []
  }
}
export default function ProjectFilters(p: DashboardSource) {
  // P6 task IDs are local to a version. Never reuse an open task after changing versions.
  return <FilterSession key={JSON.stringify([p.actor?.id, p.project.id, p.version.id])} {...p} />
}
// The installer limits this list to project pages found in the local application.
function ProjectReturnLinks() {
  const [search, setSearch] = useState<string | null>(null)
  useEffect(() => {
    // Avoid a second tab bar when the application's project shell already provides one.
    const read = () => {
      const shell = Array.from(document.querySelectorAll('a[href],button,[role="tab"]')).filter(
        (el) => !el.closest('.flx-app') && el.getClientRects().length > 0,
      )
      const hasTabs =
        shell.some((el) => el.textContent?.trim().toLowerCase() === 'project tracker') &&
        shell.some((el) => el.textContent?.trim().toLowerCase() === 'dashboard')
      setSearch(hasTabs ? null : window.location.search)
    }
    read()
    window.addEventListener('resize', read)
    window.addEventListener('popstate', read)
    return () => {
      window.removeEventListener('resize', read)
      window.removeEventListener('popstate', read)
    }
  }, [])
  if (search === null) return null
  return (
    <div className="fc-switch" role="navigation" aria-label="Project pages">
      {PROJECT_TABS.map(tab => tab.href === '/dashboard/filters'
        ? <span key={tab.href} aria-current="page">{tab.label}</span>
        : <Link key={tab.href} href={tab.href + search} prefetch={false}>{tab.label}</Link>)}
    </div>
  )
}
function FilterSession(p: DashboardSource) {
  const data = useMemo(() => filtersData(p), [p.tracker, p.analysis, p.project, p.version])
  const [s, update] = useState<Settings>(() => defaults(data)),
    [modal, setModal] = useState<Popup | null>(null)
  const [name, rename] = useState(''),
    [message, say] = useState(''),
    [list, setList] = useState<Saved[]>([])
  const storage = memoKey + JSON.stringify([p.actor?.id || '', p.project.id])
  const patch = (v: Partial<Settings>) => {
    say('')
    update((cur) => ({ ...cur, ...v }))
  }
  const close = () => setModal(null)
  const [localDate, setDate] = useState(today)
  useEffect(() => {
    const timer = setInterval(() => setDate(today()), 60000)
    return () => clearInterval(timer)
  }, [])
  const ready = useDeferredValue(s)
  const sourceResult = useMemo(() => evaluate(data, ready, localDate), [data, ready, localDate])
  const grid = useColumnView(p, data, sourceResult, s.table, localDate)
  const result = grid.result
  const [reportTable, setReportTable] = useState(true)
  useEffect(() => {
    setReportTable(true)
  }, [grid.layout.report])
  const tabular = grid.allProject && !grid.whole ? reportTable : s.table
  const groups = useMemo(() => values(data.rows, 'group'), [data]),
    branches = useMemo(() => values(data.rows, 'wbs'), [data])
  const finish = useMemo(() => period(data.rows).finish, [data])
  const focused = useMemo(() => data.rows.find((t) => t.id === s.target), [data, s.target])
  const mode = s.mode,
    project = s.scope === 'Entire project'
  const source = s.origin === 'Today' ? localDate : s.origin === 'Data date' ? data.dataDate : s.anchor
  function reset() {
    if (grid.order.finishDates?.length || grid.order.branch) {
      grid.arrange({ ...grid.order, finishDates: undefined, branch: undefined, whole: grid.allProject })
    }
    grid.setQuery(clearColumns())
    if (grid.planned) {
      grid.setRange(null)
      return
    }
    const d = defaults(data)
    patch({ ...d, mode, table: s.table, rules: mode === 6 ? [] : d.rules })
  }
  function selectMode(n: number) {
    if (grid.whole) grid.arrange({ ...grid.activeOrder, whole: false })
    if (grid.planned) grid.apply(standard(n === 6))
    if (grid.variance) grid.scope(true)
    const bothWindows = (mode === 4 || mode === 5) && (n === 4 || n === 5)
    patch({
      mode: n,
      query: '',
      table: n === 6,
      group: bothWindows ? s.group : '',
      wbs: bothWindows ? s.wbs : '',
      scope: n <= 3 ? s.scope : 'Entire project',
      dir: n <= 3 ? s.dir : 'Backward',
    })
  }
  function save(next: Saved[]) {
    if (!p.actor?.id) {
      say('Sign in to save personal filters.')
      return false
    }
    try {
      localStorage.setItem(storage, JSON.stringify(next))
      setList(next)
      say('Saved filters updated in this browser.')
      return true
    } catch {
      say('This browser could not save the filter.')
      return false
    }
  }
  function keep() {
    if (!name.trim()) return
    const prior = read(storage)
    const code = focused?.code || ''
    const pref = {
      name: name.trim(),
      version: p.version.id,
      settings: s,
      columns: {
        layout: grid.layout,
        order: grid.order,
        query: grid.query,
        refs: grid.refs,
        range: grid.range,
        within: grid.within,
      },
      code,
      unique: !!code && data.rows.filter((t) => t.code === code).length === 1,
    }
    if (save([pref, ...prior.filter((v) => v.name !== pref.name)])) close()
  }
  function load(v: Saved) {
    const cur = { ...defaults(data), ...v.settings }
    const problems = []
    if (cur.origin === 'Data date' && !data.dataDate) {
      cur.origin = 'Custom date'
      cur.anchor = ''
      problems.push('Choose a window start.')
    }
    if (cur.scope === 'Activity or milestone') {
      const matches = v.unique ? data.rows.filter((t) => t.code === v.code) : []
      if (v.version !== p.version.id) cur.target = matches.length === 1 ? matches[0].id : ''
      if (!data.rows.some((t) => t.id === cur.target && t.code === v.code)) {
        cur.target = ''
        problems.push('Select a target because the ID is missing or ambiguous.')
      }
    }
    if ((cur.group && !groups.includes(cur.group)) || (cur.wbs && !branches.includes(cur.wbs)))
      problems.push('A saved WBS or group is missing from this schedule. Review the filter.')
    grid.restore(v.columns)
    patch(cur)
    say(problems.join(' '))
    close()
  }
  function printRows() {
    say('')
    const cols = grid.cols.filter(c => c.key !== 'name' && c.key !== 'code')
    const path: string[] = []
    const rows = result.groups.flatMap(g => {
      const depth = 'depth' in g && typeof g.depth === 'number' ? g.depth : 0
      path.length = depth
      path.push([g.label, g.name].filter(Boolean).join(' · '))
      const band = path.filter(Boolean).join(' / ')
      return g.rows.map((r,i) => {
        const cells = grid.cells.get(r.id)
        return {
          id: r.code, item: r.name,
          band: i ? '' : band,
          span: tabular ? undefined : r,
          values: cols.map(c => {
            const v = cells?.[c.key]
            return typeof v === 'number' && c.kind === 'percent' ? v + '%' : v
          })
        }
      })
    })
    printSelection({
      title: result.title,
      project: data.projectTitle, version: data.versionLabel || p.version.fileName, dataDate: data.dataDate,
      activityCount: result.count, notice: result.notice,
      meta: [!grid.allProject && (mode === 4 || mode === 5 || s.scope !== 'Entire project' && mode < 4) ? modes[mode] : '',
        grid.planned ? [grid.range.ref, pretty(grid.range.from,true), pretty(grid.range.to,true)].join(' · ') : '', result.desc],
      columns: cols.map(c => c.label), rows
    },say)
  }
  function download(format: 'csv' | 'xlsx') {
    try {
      const { columns, rows } = groupedExport(result, grid.cells, grid.cols, grid.activeOrder)
      const excel = format === 'xlsx'
      const blob = excel
        ? new Blob([excelColumns(columns, rows, grid.pinned).buffer as ArrayBuffer], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          })
        : new Blob([csvColumns(columns, rows)], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download =
        [
          data.projectTitle,
          data.versionLabel,
          grid.planned
            ? 'Planned-vs-Achieved-' + grid.range.ref + '-' + grid.range.from + '-' + grid.range.to
            : grid.variance
              ? 'Variance'
              : grid.whole
                ? 'All-activities'
                : modes[mode],
        ]
          .filter(Boolean)
          .join('-')
          .replace(/[^a-z0-9_-]+/gi, '_')
          .slice(0, 160) +
        '.' +
        format
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1500)
    } catch (e) {
      say(e instanceof Error ? e.message : 'Could not export these columns.')
    }
  }
  const search = (
    <label>
      {mode === 0 ? 'Activity search' : 'Find in paths'}
      <span className="flx-inline">
        <Search size={16} />
        <input
          type="search"
          value={s.query}
          onChange={(e) => patch({ query: e.target.value })}
          placeholder="Activity name or ID"
        />
      </span>
    </label>
  )
  const grp = groups.length > 0 && (
    <label>
      Group / phase
      <select className="flx-field" value={s.group} onChange={(e) => patch({ group: e.target.value })}>
        <option value="">All groups</option>
        {opts(s.group && !groups.includes(s.group) ? [s.group, ...groups] : groups)}
      </select>
    </label>
  )
  const wbs = (
    <label>
      WBS
      <select className="flx-field" value={s.wbs} onChange={(e) => patch({ wbs: e.target.value })}>
        <option value="">All WBS</option>
        {opts(s.wbs && !branches.includes(s.wbs) ? [s.wbs, ...branches] : branches)}
      </select>
    </label>
  )
  return (
    <div className="flx-app" data-navigation-controls>
      <ProjectReturnLinks />
      <div className="flx-title">
        <h1>Filters</h1>
        <span title={p.version.fileName}>
          <FileText size={16} />
          <b>{[data.projectTitle, data.versionLabel].filter(Boolean).join(' · ')}</b>{' '}
          <span>
            Data date {pretty(data.dataDate, true)} · {data.rows.length.toLocaleString()} activities
          </span>
        </span>
        <div className="flx-buttons">
          <ColumnsButton grid={grid} />
          <button
            className="flx-btn"
            onClick={() => {
              setList(read(storage))
              setModal('presets')
            }}
          >
            <BookMarked size={16} />
            Saved filters
          </button>
          <button
            className="flx-btn"
            onClick={() => {
              rename('')
              setList(read(storage))
              setModal('save')
            }}
          >
            <Bookmark size={16} />
            Save filter
          </button>
          <button type="button" className="flx-btn" disabled={!result.count || ready !== s} onClick={printRows}
            title="Print every filtered row, including collapsed groups">Print / PDF</button>
          <button className="flx-btn" disabled={!result.count || ready !== s} onClick={() => download('csv')}>
            Export CSV
          </button>
          <button className="flx-btn flx-pri" disabled={!result.count || ready !== s} onClick={() => download('xlsx')}>
            <Download size={16} />
            Export Excel
          </button>
        </div>
      </div>
      <section className="flx-card">
        <nav aria-label="Filter views">
          {modes.map((m, i) => {
            const Icon = icons[i]
            return (
              <button key={m} aria-pressed={!grid.allProject && i === mode} onClick={() => selectMode(i)}>
                <Icon size={17} />
                {m}
              </button>
            )
          })}
        </nav>
        {grid.planned ? (
          <PlanPanel grid={grid} />
        ) : grid.whole ? (
          <div className="fc-report-head fc-varhead">
            <span>Entire project selected. Column, finish date and WBS filters still apply.</span>
            <button className="flx-link" onClick={() => grid.arrange({ ...grid.activeOrder, whole: false })}>
              Back to current filter
            </button>
          </div>
        ) : grid.allProject ? (
          <div className="fc-report-head fc-varhead">
            <span>Select a filter above to narrow the variance report.</span>
            <button className="flx-link" onClick={() => grid.apply(standard())}>
              Back to filters
            </button>
          </div>
        ) : mode === 6 ? (
          <Custom s={s} set={patch} data={data} />
        ) : mode === 4 || mode === 5 ? (
          <div className="flx-fields flx-look">
            <label>
              Start from
              <select
                className="flx-field"
                value={s.origin}
                onChange={(e) => patch({ origin: e.target.value, anchor: source })}
              >
                {data.dataDate && <option>Data date</option>}
                <option>Today</option>
                <option>Custom date</option>
              </select>
            </label>
            <label>
              Window start
              <input
                type="date"
                className="flx-field"
                min="1900-01-01"
                max="2199-12-31"
                value={source}
                onChange={(e) => patch({ origin: 'Custom date', anchor: e.target.value })}
              />
            </label>
            <label>
              Include
              <select
                className="flx-field"
                value={s.windowMode}
                onChange={(e) => patch({ windowMode: e.target.value })}
              >
                {opts(['Active in window', 'Starts in window', 'Finishes in window'])}
              </select>
            </label>
            {grp}
            {wbs}
            <label className="flx-check">
              <input type="checkbox" checked={s.critical} onChange={(e) => patch({ critical: e.target.checked })} />
              Zero or negative float only
            </label>
          </div>
        ) : (
          <div className="flx-fields">
            <label>
              Scope
              <select
                className="flx-field"
                value={s.scope}
                onChange={(e) => {
                  const scope = e.target.value as Settings['scope']
                  patch({ scope, query: '', dir: 'Backward' })
                  if (scope !== 'Entire project' && !focused) setModal('choose')
                }}
              >
                {opts(['Entire project', 'Activity or milestone'])}
              </select>
            </label>
            {project ? (
              mode === 0 ? (
                <>
                  {grp}
                  {wbs}
                  <label>
                    Total float threshold (wd)
                    <Threshold value={s.threshold} change={(threshold) => patch({ threshold })} />
                  </label>
                  {search}
                </>
              ) : (
                <>
                  <div className="flx-grow">{search}</div>
                  <div className="flx-finish">
                    Last scheduled date{' '}
                    <strong>
                      <Flag size={15} />
                      {pretty(finish, true)}
                    </strong>
                  </div>
                </>
              )
            ) : (
              <>
                <div className="flx-grow">
                  <label>
                    Activity or milestone
                    <button className="flx-picker" onClick={() => setModal('choose')}>
                      <Search size={16} />
                      <span>{focused ? fmt(focused) : 'Choose activity'}</span>
                      <ChevronDown size={15} />
                    </button>
                  </label>
                </div>
                <div className="flx-direction">
                  Trace direction
                  <div className="flx-seg">
                    {direction.map((d) => (
                      <button key={d} aria-pressed={s.dir === d} onClick={() => patch({ dir: d })}>
                        {d}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
            {mode === 2 || mode === 3 ? (
              <div className="flx-caps">
                Paths (1–100)
                <Bounded cap={s.cap} change={(cap) => patch({ cap })} />
              </div>
            ) : !(mode === 0 && project) ? (
              <div className="flx-mode">
                Mode{' '}
                <span>
                  <b>{project ? 'Full network' : 'Single path'}</b>
                </span>
              </div>
            ) : null}
            <button className="flx-btn" onClick={reset}>
              <RotateCcw size={15} />
              Reset filters
            </button>
          </div>
        )}
      </section>
      {message && (
        <p className="flx-alert" role="status">
          {message}
        </p>
      )}
      {data.warnings.length > 0 && (
        <details className="flx-data">
          <summary>Check schedule data ({data.warnings.length})</summary>
          {data.warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </details>
      )}
      <ColumnPopup grid={grid} />
      <FiltersChart
        grid={grid}
        result={result}
        edges={data.edges}
        both={!project && s.dir === 'Both'}
        target={project ? '' : s.target}
        table={tabular}
        setView={(table) => (grid.allProject && !grid.whole ? setReportTable(table) : patch({ table }))}
        detail={(item) => {
          if (item.status === 'Reference only')
            say('This activity exists only in the reference. There is no current network to trace.')
          else setModal(item)
        }}
        reset={reset}
      />
      <p className="flx-info">
        <Info size={14} />
        Read-only schedule · Float in working days · Filter dates use calendar days. Recorded relationships alone do not
        confirm a driving path.
      </p>
      {modal && (
        <Modal
          title={
            modal === 'choose'
              ? 'Choose an activity or milestone'
              : modal === 'save'
                ? 'Save filter'
                : modal === 'presets'
                  ? 'Saved filters'
                  : modal.name
          }
          close={close}
        >
          {modal === 'choose' ? (
            <Choose
              data={data}
              selected={s.target}
              select={(target) => {
                patch({ target })
                close()
              }}
            />
          ) : modal === 'presets' ? (
            <>
              <p>Personal filters for this project in this browser.</p>
              {!list.length && <p>Use Save filter to keep the current view.</p>}
              <div className="flx-options">
                {list.map((v, i) => (
                  <div key={i}>
                    <button onClick={() => load(v)}>
                      <b>{v.name}</b>
                      <small>
                        {v.columns?.layout?.report === 'planned'
                          ? 'Planned vs. Achieved'
                          : v.columns?.layout?.report === 'variance'
                            ? 'Variance'
                            : modes[v.settings.mode]}{' '}
                        ·{' '}
                        {v.columns?.layout?.report === 'planned' || v.columns?.order?.whole
                          ? 'Entire project'
                          : v.settings.scope}
                      </small>
                    </button>
                    <button
                      title="Remove saved filter"
                      aria-label={'Remove ' + v.name}
                      onClick={() => {
                        if (window.confirm('Remove this saved filter?')) save(list.filter((_, j) => i !== j))
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </div>
            </>
          ) : modal === 'save' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                keep()
              }}
            >
              <p>Keep these criteria for this project in this browser.</p>
              <input
                className="flx-field"
                aria-label="Filter name"
                placeholder="Filter name"
                maxLength={120}
                value={name}
                autoFocus
                onChange={(e) => rename(e.target.value)}
              />
              {message && <p>{message}</p>}
              <div className="flx-end">
                <button className="flx-btn flx-pri" disabled={!name.trim()}>
                  {list.some((v) => v.name === name.trim()) ? 'Replace saved filter' : 'Save filter'}
                </button>
              </div>
            </form>
          ) : (
            <Details
              task={modal}
              data={data}
              open={setModal}
              trace={(dir) => {
                patch({ mode: 2, dir, scope: 'Activity or milestone', query: '', target: modal.id, table: false })
                close()
              }}
            />
          )}
        </Modal>
      )}
    </div>
  )
}
