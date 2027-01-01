'use client'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as PE } from 'react'
import {
  GanttChart,
  Table2,
  Maximize,
  Minimize,
  ChevronRight,
  ChevronDown,
  ChevronsUpDown,
  ChevronsDownUp,
  GripVertical,
  MoveHorizontal,
  Minus,
  Plus,
} from 'lucide-react'
import {
  clamp,
  day,
  iso,
  months,
  period,
  pretty,
  type Task,
  type Output,
  type Edge,
  type Group,
} from '../lib/filtersModel'

import {
  useColumnSize,
  ColumnHeader,
  ColumnRow,
  ColumnPan,
  ColumnsButton,
  ColumnInfo,
  type Grid,
} from './FilterColumns'
import { ArrangementInfo } from './FilterSortGroup'
import type { RowGroup } from '../lib/filterSortGroup'
type Props = {
  grid: Grid
  result: Output
  edges: Edge[]
  target: string
  both: boolean
  table: boolean
  setView: (on: boolean) => void
  detail: (r: Task) => void
  reset: () => void
}
type Span = { start: string; finish: string; tf?: number | null }
type Line = { task?: Task; group?: RowGroup; prev?: Task; rel?: Edge; index: number; summary?: Span }
type Tick = { x: number; w: number; label: string; major: string; weekend: boolean }
function axis(a: number, b: number, lo: number, hi: number, width: number) {
  const dx = width / (hi - lo)
  const ticks: Tick[] = []
  const push = (i: number, j: number, monthly: boolean, off = false) => {
    const x = Math.max(i, lo),
      end = Math.min(j, hi)
    if (x >= end) return
    const d = iso(i),
      m = months[+d.slice(5, 7) - 1]
    const month = m + ' ' + d.slice(0, 4)
    ticks.push({
      x: (x - lo) * dx,
      w: (end - x) * dx,
      label: monthly ? m : d.slice(8, 10),
      major: monthly ? d.slice(0, 4) : month,
      weekend: off,
    })
  }
  if (dx >= 1.8) {
    const step = dx > 24 ? 1 : dx > 9 ? 3 : dx > 4 ? 7 : 14
    for (let i = a + Math.floor((lo - a) / step) * step; i < hi && i < b; i += step)
      push(i, Math.min(b, i + step), false, step === 1 && [0, 6].includes(new Date(i * 86400000).getUTCDay()))
  } else {
    const d = new Date(Math.floor(lo) * 86400000)
    const inc = [1, 2, 3, 6, 12, 24, 60, 120, 240, 600, 1200].find((n) => n * 30 * dx > 32) || 2400
    for (let n = 0; n < 120; n += 1) {
      const i = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n * inc, 1) / 86400000
      const j = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + (n + 1) * inc, 1) / 86400000
      if (i >= hi) break
      push(Math.max(a, i), Math.min(b, j), true)
    }
  }
  const major: { x: number; w: number; label: string }[] = []
  for (const t of ticks) {
    const m = major[major.length - 1]
    if (m && m.label === t.major) m.w += t.w
    else major.push({ x: t.x, w: t.w, label: t.major })
  }
  return { ticks, major }
}
function weekRange(r: Output) {
  let a = day(r.start),
    b = day(r.finish) + 1
  if (!Number.isFinite(a) || !Number.isFinite(b) || a >= b) return null
  if (b - a > 100) {
    const dt = new Date((b - 1) * 86400000)
    a = day(r.start.slice(0, 8) + '01')
    b = Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 1) / 86400000
  }
  return { a, b }
}
const asFloat = (tf?: number | null) =>
  tf == null ? '—' : (tf > 0 ? '+' : '') + String(Math.round(tf * 100) / 100).replace('-', '−')
const color = (t: Task) =>
  t.status === 'Completed' ? '#1969df' : t.tf == null ? '#8697ab' : t.tf <= 0 ? '#d44654' : '#139269'
const edgeKey = (from: string, to: string) => JSON.stringify([from, to])

export default function FiltersChart({ grid, result, edges, target, both, table, setView, detail, reset }: Props) {
  const [full, expand] = useState(false),
    [split, resize] = useState(0.498),
    [rh, rowsize] = useState(46)
  const [zoom, setZoom] = useState({ factor: 1, pan: 0 })
  const [changes, setChanges] = useState<Record<string, boolean>>({})
  const [viewportWidth, setWidth] = useState(1170),
    [scroll, setScroll] = useState({ top: 0, height: 600 })
  const view = useRef<HTMLDivElement>(null),
    box = useRef<HTMLDivElement>(null),
    motion = useRef<null | {
      key: string
      x: number
      factor: number
      pan: number
      split: number
      moved: boolean
      pin: number
    }>(null)
  const range = useMemo(() => weekRange(result), [result])
  const shiftRef = useRef<ReturnType<typeof useColumnSize> | null>(null)
  useEffect(() => {
    const host = view.current
    if (!host) return
    const scrollColumns = (e: WheelEvent) => {
      const n = e.deltaX || (e.shiftKey ? e.deltaY : 0)
      const sizes = shiftRef.current
      if (!n || !sizes?.max || !(e.target instanceof Element) || !e.target.closest('.fc-cells')) return
      e.preventDefault()
      sizes.set(sizes.shift + n)
    }
    host.addEventListener('wheel', scrollColumns, { passive: false })
    return () => host.removeEventListener('wheel', scrollColumns)
  }, [])
  const isChart = !table && !!range
  const start = range?.a ?? 0,
    end = range?.b ?? 1,
    days = end - start
  const maxZoom = clamp(days * 2, 2, 512)
  const factor = clamp(zoom.factor, 1, maxZoom),
    pan = clamp(zoom.pan, 0, 1)
  const width = Math.max(isChart ? 850 : 950, viewportWidth)
  const left = isChart ? Math.round(clamp(width * split, 455, width - 260)) : width
  const size = useColumnSize(grid, left)
  shiftRef.current = size
  const right = Math.max(100, width - left),
    span = days / factor,
    lo = start + pan * (days - span),
    hi = lo + span
  const at = useCallback((n: number) => ((n - lo) * right) / span, [lo, right, span])
  const scale = useMemo(() => axis(start, end, lo, hi, right), [start, end, lo, hi, right])
  const fit = () => setZoom({ factor: 1, pan: 0 })
  const adjust = (ratio: number, fraction = 0.75, base = factor, oldPan = pan) => {
    const f = clamp(ratio, 1, maxZoom)
    const offset = oldPan * (1 - 1 / base) + fraction * (1 / base - 1 / f)
    setZoom({ factor: f, pan: f > 1 ? clamp(offset / (1 - 1 / f), 0, 1) : 0 })
  }
  useEffect(() => {
    const viewport = view.current
    if (!viewport) return
    const measure = () => {
      setWidth(viewport.clientWidth || 1170)
      setScroll({ top: viewport.scrollTop, height: viewport.clientHeight })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(viewport)
    measure()
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const el = view.current
    if (el) el.scrollTop = 0
    setChanges({})
    setScroll((v) => ({ ...v, top: 0 }))
  }, [result])
  useEffect(() => {
    fit()
  }, [result.start, result.finish])
  useEffect(() => {
    if (!full) return
    const close = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !document.querySelector('dialog[open]')) expand(false)
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [full])
  const graph = useMemo(() => {
    const map = new Map<string, Edge>()
    if (result.trace)
      for (const e of edges) {
        const key = edgeKey(e.from, e.to)
        if (!map.has(key) || e.driving) map.set(key, e)
      }
    return map
  }, [edges, result.trace])
  const canFold = result.groups.some((g) => !!g.label || (!result.trace && !!g.name))
  const opened = (g: Group, i: number) => changes[g.key] ?? (!result.trace || i === 0 || (both && i === 1) || !g.label)
  const more = result.groups.some((g, i) => !opened(g, i))
  const list = useMemo(() => {
    const lines: Line[] = []
    const visible = new Set<string>()
    result.groups.forEach((g: RowGroup, index) => {
      if (g.parentKey && !visible.has(g.parentKey)) return
      if (g.label || (!result.trace && g.name))
        lines.push({ group: g, summary: { ...(g.span ?? period(g.rows)), tf: g.tf }, index })
      if (!opened(g, index)) return
      visible.add(g.key)
      g.rows.forEach((t, i) => {
        const prev = g.linked ? g.rows[i - 1] : undefined
        lines.push({ task: t, index, prev, rel: prev ? graph.get(edgeKey(prev.id, t.id)) : undefined })
      })
    })
    return lines
  }, [changes, result, both, graph])
  const first = clamp(Math.floor(scroll.top / rh) - 5, 0, Math.max(list.length - 1, 0)),
    last = Math.min(list.length, first + Math.ceil(scroll.height / rh) + 12)
  const drag = (e: PE, key: string) => {
    if (e.button !== 0 || !isChart) return
    const host = view.current
    if (!host) return
    const pin = clamp((e.clientX - host.getBoundingClientRect().left + host.scrollLeft - left) / right, 0, 1)
    e.currentTarget.setPointerCapture(e.pointerId)
    motion.current = { key, x: e.clientX, split: left, factor, pan, moved: false, pin }
  }
  const move = (e: PE) => {
    const m = motion.current
    if (!m || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    const delta = e.clientX - m.x
    if (!m.moved && Math.abs(delta) < 2) return
    m.moved = true
    if (m.key === 'divider') resize(clamp((m.split + delta) / width, 455 / width, 1 - 260 / width))
    if (m.key === 'axis') adjust(m.factor * 2 ** (delta / 175), m.pin, m.factor, m.pan)
    if (m.key === 'pan' && m.factor > 1)
      setZoom({ factor: m.factor, pan: clamp(m.pan - delta / (right * (m.factor - 1)), 0, 1) })
  }
  const stop = (e: PE) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    motion.current = null
  }
  const vars = {
    '--flx-width': width + 'px',
    '--flx-left': left + 'px',
    '--flx-row': rh + 'px',
    '--flx-date': left < 540 ? '79px' : '94px',
  } as CSSProperties
  const active = (r: Task) =>
    result.trace &&
    (r.id === target ||
      (!target && grid.view.groups.length === 1 && r === grid.view.groups[0].rows[grid.view.groups[0].rows.length - 1]))
  const bar = (l: Line) => {
    if (!isChart) return null
    const r = l.task || l.summary!,
      t = l.task
    const aa = day(r.start || r.finish),
      bb = day(r.finish || r.start) + 1
    if (!Number.isFinite(aa + bb) || bb <= aa) return null
    const point = t?.milestone,
      mid = rh / 2,
      hh = clamp(Math.round(rh / 4), 8, 19)
    const x = at(point ? aa + 0.5 : aa),
      y = point ? x : Math.max(x + 3, at(bb))
    const c = t ? color(t) : '#546e8b'
    let connector = null
    if (l.rel && l.prev) {
      const type = String(l.rel.type).toUpperCase().replace(/^PR_/, '')
      if (['FS', 'FF', 'SS', 'SF'].includes(type)) {
        const p = l.prev
        const x1 = p.milestone
          ? at(day(p.finish || p.start) + 0.5)
          : type[0] === 'S'
            ? at(day(p.start))
            : at(day(p.finish) + 1)
        const x2 = type[1] === 'S' ? x : y,
          bump = type[0] === 'S' ? 6 : -6,
          pad = type[1] === 'S' ? -6 : 6
        if (Number.isFinite(x1 + x2))
          connector = (
            <path
              d={`M${x1} ${-mid} H${x1 - bump} V0 H${x2 + pad} V${mid} H${x2}`}
              fill="none"
              stroke="#87a0bd"
              strokeWidth={1.3}
            />
          )
      }
    }
    return (
      <svg className="flx-bars" width={right} height={rh} aria-hidden="true">
        {connector}
        {!t ? (
          <path d={`M${x} ${mid + 3}v-6H${y}v6`} stroke={c} strokeWidth={2.4} fill="none" />
        ) : point ? (
          <path d={`M${x} ${mid - 6}l6 6 -6 6 -6 -6z`} fill="#122e4b" />
        ) : (
          <>
            <rect x={x} y={mid - hh / 2} width={y - x} height={hh} rx={3} fill={c} />
            {x < 0 && y > 10 && <path d={`M8 ${mid - 3}l-4 3 4 3`} stroke="white" strokeWidth={1.5} fill="none" />}
            {y > right && x < right - 10 && (
              <path d={`M${right - 8} ${mid - 3}l4 3 -4 3`} stroke="white" strokeWidth={1.5} fill="none" />
            )}
          </>
        )}
      </svg>
    )
  }
  return (
    <section
      ref={box}
      className={'flx-chart flx-card' + (full ? ' flx-full' : '') + (isChart ? '' : ' flx-table')}
      style={vars}
    >
      <div className="flx-chartbar">
        <div className="flx-heading">
          <div>
            <h2 title={result.title}>{result.title}</h2>
            <b>
              {result.count.toLocaleString()} {result.count === 1 ? 'activity' : 'activities'}
            </b>
          </div>
          <p>{result.desc}</p>
        </div>
        <div className="flx-buttons">
          {full && <ColumnsButton grid={grid} />}
          {isChart && (
            <>
              <div className="flx-zoom">
                <MoveHorizontal size={16} />
                Time scale
                <button disabled={factor <= 1} onClick={() => adjust(factor / 1.55)} aria-label="Zoom out">
                  <Minus size={16} />
                </button>
                <input
                  type="range"
                  min="0"
                  max={Math.log2(maxZoom)}
                  step="0.01"
                  aria-label="Time scale"
                  value={Math.log2(factor)}
                  onChange={(e) => adjust(2 ** Number(e.target.value))}
                />
                <button disabled={factor >= maxZoom} onClick={() => adjust(factor * 1.55)} aria-label="Zoom in">
                  <Plus size={16} />
                </button>
                <button className="flx-fit" onClick={fit}>
                  Fit
                </button>
              </div>
            </>
          )}
          <label className="flx-rows">
            Rows
            <input
              aria-label="Row height"
              type="range"
              min="34"
              max="80"
              value={rh}
              onChange={(e) => rowsize(Number(e.target.value))}
            />
          </label>
          <div className="flx-seg">
            <button title="Gantt" aria-label="Gantt" aria-pressed={!table} onClick={() => setView(false)}>
              <GanttChart size={17} />
            </button>
            <button title="Table" aria-label="Table" aria-pressed={table} onClick={() => setView(true)}>
              <Table2 size={17} />
            </button>
          </div>
          <button
            className="flx-btn flx-max"
            aria-label={full ? 'Restore filters' : 'Expand view'}
            title={full ? 'Restore filters' : 'Expand view'}
            onClick={() => expand(!full)}
          >
            {full ? <Minimize size={16} /> : <Maximize size={16} />}
          </button>
        </div>
      </div>
      <ColumnInfo grid={grid} />
      <ArrangementInfo grid={grid} />
      {result.notice && <div className="flx-alert">{result.notice}</div>}
      <div
        className="flx-scroll"
        ref={view}
        onScroll={(e) => {
          const el = e.currentTarget
          setScroll({ top: el.scrollTop, height: el.clientHeight })
        }}
      >
        <div className="flx-gridhead">
          <ColumnHeader
            grid={grid}
            size={size}
            fold={
              canFold && (
                <button
                  onClick={() => setChanges(Object.fromEntries(result.groups.map((g) => [g.key, more])))}
                  aria-label={more ? 'Expand all groups' : 'Collapse all groups'}
                  title={more ? 'Expand all groups' : 'Collapse all groups'}
                >
                  {more ? <ChevronsUpDown size={16} /> : <ChevronsDownUp size={16} />}
                </button>
              )
            }
          />
          {isChart && (
            <div
              className="flx-axis"
              title="Drag right to stretch the timeline or left to compress it"
              onPointerDown={(e) => drag(e, 'axis')}
              onPointerMove={move}
              onPointerUp={stop}
              onPointerCancel={stop}
            >
              {[scale.major, scale.ticks].map((line, i) => (
                <div key={i}>
                  {line.map((t) => (
                    <span key={t.x} style={{ left: t.x, width: t.w }}>
                      {t.w > t.label.length * 6.4 ? t.label : ''}
                    </span>
                  ))}
                </div>
              ))}
            </div>
          )}
          {isChart && (
            <div
              className="flx-grab"
              aria-label="Activity and Gantt widths"
              title="Drag to resize the activity table and Gantt"
              role="separator"
              aria-orientation="vertical"
              aria-valuenow={Math.round((left * 100) / width)}
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                  e.preventDefault()
                  resize(clamp((left + (e.key === 'ArrowLeft' ? -30 : 30)) / width, 455 / width, 1 - 260 / width))
                }
              }}
              onDoubleClick={() => resize(0.498)}
              onPointerDown={(e) => drag(e, 'divider')}
              onPointerMove={move}
              onPointerUp={stop}
              onPointerCancel={stop}
              style={{ height: Math.min(scroll.height, 44 + rh * list.length) }}
            >
              <span>
                <GripVertical size={14} />
              </span>
              <i>
                <MoveHorizontal size={17} />
              </i>
            </div>
          )}
        </div>
        {list.length ? (
          <div className="flx-lines" style={{ height: list.length * rh }}>
            {isChart && (
              <div className="flx-grid">
                {scale.ticks.map((t) => (
                  <div key={t.x} className={t.weekend ? 'flx-weekend' : ''} style={{ left: t.x, width: t.w }} />
                ))}
              </div>
            )}
            {list.slice(first, last).map((l, i) => {
              const g = l.group,
                t = l.task,
                sp = l.summary,
                open = g && opened(g, l.index)
              const act = () => {
                if (t) detail(t)
                if (g) setChanges((old) => ({ ...old, [g.key]: !open }))
              }
              return (
                <div
                  key={first + i}
                  data-depth={g?.depth}
                  style={{ top: (first + i) * rh }}
                  className={'flx-line' + (g ? ' flx-parent' : t && active(t) ? ' flx-target' : '')}
                >
                  {t ? (
                    <ColumnRow grid={grid} size={size} task={t} act={act} />
                  ) : g && sp ? (
                    <button
                      className="fc-group flx-fold"
                      style={g.depth != null ? { paddingLeft: 12 + Math.min(8, g.depth) * 14 } : undefined}
                      onClick={act}
                      aria-expanded={open}
                    >
                      {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                      {g.label && <b>{g.label}</b>}
                      <strong title={g.name}>{g.name}</strong>
                      <small>{g.size ?? g.rows.length}</small>
                      <span>
                        {pretty(sp.start)} – {pretty(sp.finish)}
                      </span>
                      {sp.tf != null && <span title="Branch float in working days">{asFloat(sp.tf)} wd</span>}
                    </button>
                  ) : null}
                  {isChart && (
                    <div
                      title={
                        t
                          ? [t.name, pretty(t.start), pretty(t.finish), l.rel?.type].filter(Boolean).join(' · ')
                          : g?.name
                      }
                      className="flx-bar"
                      style={{
                        cursor: factor > 1 ? 'grab' : 'pointer',
                        touchAction: viewportWidth < width && factor === 1 ? 'auto' : 'pan-y',
                      }}
                      onPointerDown={(e) => drag(e, 'pan')}
                      onPointerMove={move}
                      onPointerUp={(e) => {
                        const click = motion.current && !motion.current.moved
                        stop(e)
                        if (click) act()
                      }}
                      onPointerCancel={stop}
                    >
                      {bar(l)}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        ) : (
          <div className="flx-empty">
            <strong>{result.count ? 'All groups closed' : 'No matching activities'}</strong>
            <button className="flx-btn" onClick={reset}>
              Reset filters
            </button>
          </div>
        )}
      </div>
      {(isChart || size.max > 0) && (
        <div className="flx-pan">
          {size.max > 0 ? (
            <ColumnPan size={size} />
          ) : (
            <span>
              Activity width <MoveHorizontal size={14} /> Drag divider <b>{Math.round(factor * 100)}%</b>
            </span>
          )}
          {isChart && (
            <input
              type="range"
              min="0"
              max="1000"
              aria-label="Pan timeline"
              disabled={factor <= 1}
              value={Math.round(1000 * pan)}
              onChange={(e) => setZoom({ factor, pan: Number(e.target.value) / 1000 })}
            />
          )}
        </div>
      )}
      <footer>
        {isChart ? (
          <>
            <div>
              <span>
                <i />
                Zero / negative float
              </span>
              <span>
                <i />
                Positive float
              </span>
              <span>
                <i />
                Completed
              </span>
              <span>
                <i />
                Unknown float
              </span>
              <span>
                <i />
                Milestone
              </span>
            </div>
            <strong>Drag the divider to resize the Gantt. Drag the time axis to stretch dates.</strong>
          </>
        ) : (
          'Select an activity for dates and connected activities.'
        )}
      </footer>
    </section>
  )
}
