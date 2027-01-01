'use client'
import { useEffect, useMemo, useRef, useState, type ReactNode, type PointerEvent as PE } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Columns,
  Filter,
  GripVertical,
  Lock,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import {
  byKey,
  catalog,
  cleanLayout,
  cleanQuery,
  clearColumns,
  colWidth,
  frozenCount,
  identity,
  layoutColumns,
  layouts,
  noValue,
  operators,
  reposition,
  showValue,
  standard,
  standardIndex,
  validRule,
  visibleOutput,
  type Column,
  type ColumnQuery,
  type ColumnRule,
  type Layout,
  type NamedLayout,
} from '../lib/filterColumns'
import { columnValues, referenceOptions } from '../lib/filterColumnValues'
import { period, pretty, type Data, type Output, type Task } from '../lib/filtersModel'
import { planReport, type PlanRange, type PlanCounts } from '../lib/filterPlanned'
import type { DashboardSource } from './ProjectTracker'

import { dimensions as getDimensions } from '../lib/filterDimensions'
import { basic, readOrder, makeFields, arrange as applyOrder, type Arrangement } from '../lib/filterSortGroup'
import { ArrangeButton, SortGroupDialog } from './FilterSortGroup'

type RefChoice = { baseline: string; previous: string }
type PersonalLayout = NamedLayout & { order?: Arrangement }
type Preferences = { current: Layout | null; layouts: PersonalLayout[]; order: Arrangement }
const blankPrefs = (): Preferences => ({ current: null, layouts: [], order: basic() })
const autoRefs: RefChoice = { baseline: '', previous: '' }
const entireSchedule = (): Arrangement => ({
  ...basic(),
  whole: true,
  mode: 'list',
  sorts: [{ key: 'finish', order: 'asc' }],
})
function readPrefs(key: string) {
  const result = blankPrefs()
  if (!key) return result
  try {
    const raw = JSON.parse(localStorage.getItem(key) || 'null')
    result.current = cleanLayout(raw?.current)
    result.order = readOrder(raw?.order)
    if (Array.isArray(raw?.layouts))
      for (const l of raw.layouts) {
        const layout = cleanLayout(l?.layout)
        if (layout && typeof l?.name === 'string' && l.name.trim() && l.name.length <= 80)
          result.layouts.push({ name: l.name, layout, order: l.order ? readOrder(l.order) : undefined })
      }
  } catch {}
  return result
}
export function useColumnView(p: DashboardSource, data: Data, source: Output, table: boolean, localDate: string) {
  const storage = p.actor?.id ? 'cpmreview:columns:v1:' + JSON.stringify([p.actor.id, p.project.id]) : ''
  const [prefs, setPrefs] = useState(blankPrefs),
    [query, setQuery] = useState<ColumnQuery>(clearColumns)
  const [popup, open] = useState<Column | 'layout' | 'arrangement' | null>(null),
    [err, issue] = useState('')
  const [refs, setRefs] = useState<RefChoice>(autoRefs)
  const choices = useMemo(() => referenceOptions(p), [p, data])
  const values = useMemo(() => {
    function get(id: string) {
      return id ? (choices.find((o) => o.id === id)?.source ?? null) : undefined
    }
    return columnValues(p, data, { baseline: get(refs.baseline), previous: get(refs.previous) })
  }, [data, p, choices, refs])
  const [loaded, loadedKey] = useState<string | null>(null)
  useEffect(() => {
    setPrefs(readPrefs(storage))
    loadedKey(storage)
  }, [storage])
  useEffect(() => {
    if (loaded !== storage || !storage) return
    const persist = () => {
      try {
        localStorage.setItem(storage, JSON.stringify(prefs))
        issue('')
      } catch {
        issue('The browser could not save this layout. It will last for this session only.')
      }
    }
    persist()
  }, [storage, loaded, prefs])
  const layout = useMemo(() => prefs.current ?? standard(table), [prefs.current, table])
  const cols = useMemo(() => layoutColumns(layout), [layout])
  const [rangePick, setRange] = useState<PlanRange | null>(null)
  const [within, scope] = useState(false)
  const planned = layout.report === 'planned',
    variance = layout.report === 'variance',
    order = prefs.order,
    whole = order.whole && !planned && !variance,
    allProject = planned || (variance && !within) || whole
  const range = useMemo<PlanRange>(() => {
    if (rangePick) return rangePick
    const ref = values.baseline || !values.previous ? 'baseline' : 'previous'
    const dates = Array.from(values.rows.values())
      .concat(Array.from((ref === 'baseline' ? values.baselineOnly : values.previousOnly).values()).map((v) => v.row))
      .flatMap((r) => (ref === 'baseline' ? [r.blStart, r.blFinish] : [r.prevStart, r.prevFinish]))
      .filter((x): x is string => typeof x === 'string' && !!x)
      .sort()
    const to = data.dataDate || dates[dates.length - 1] || ''
    return { ref, from: dates[0] && dates[0] < to ? dates[0] : to, to, event: 'Both', show: 'All' }
  }, [values, rangePick, data.dataDate])
  const extra = range.ref === 'baseline' ? values.baselineOnly : values.previousOnly
  const planRows = useMemo(() => {
    if (!planned || !extra.size) return values.rows
    const rows = new Map(values.rows)
    extra.forEach(({ row }, id) => rows.set(id, row))
    return rows
  }, [extra, values, planned])
  const report = useMemo(
    () => (planned ? planReport(planRows, range, data.dataDate) : null),
    [planRows, range, planned, data.dataDate],
  )
  const display = report?.rows || values.rows
  const view = useMemo<Output>(() => {
    if (!allProject) return source
    const rows = data.rows.filter((t) => display.has(t.id))
    if (planned)
      extra.forEach(({ task }, key) => {
        if (display.has(key)) rows.push(task)
      })
    const span = period(rows)
    return {
      ...span,
      trace: false,
      title: planned ? 'Planned vs. Achieved' : variance ? 'Variance' : 'All activities',
      method: '',
      notice: report?.warning || '',
      desc: planned
        ? 'Project activities in the selected reporting period'
        : variance
          ? 'All project activities · Baseline and previous update'
          : 'Entire project',
      count: rows.length,
      groups: rows.length ? [{ key: 'project-report', label: '', name: '', rows }] : [],
    }
  }, [data, source, display, report, allProject, planned, variance, extra])
  const shown = useMemo(
    () =>
      planned
        ? cols.map((c) => {
            const alt =
              range.ref === 'previous'
                ? ({ blStart: 'prevStart', blFinish: 'prevFinish' } as Record<string, string>)[c.key]
                : undefined
            if (alt && !layout.keys.includes(alt)) {
              const a = byKey.get(alt)!
              return { ...c, label: a.label, short: a.short, width: Math.max(a.width, c.width) }
            }
            return c
          })
        : cols,
    [cols, range.ref, planned, layout],
  )
  const cells = useMemo(() => {
    if (!report || range.ref !== 'previous') return display
    const mapped = new Map(display)
    for (const [k, v] of Array.from(mapped.entries()))
      mapped.set(k, {
        ...v,
        ...(!layout.keys.includes('prevStart') ? { blStart: v.prevStart } : {}),
        ...(!layout.keys.includes('prevFinish') ? { blFinish: v.prevFinish } : {}),
      })
    return mapped
  }, [report, display, range.ref, layout])
  const hasFloatPath = useMemo(() => data.rows.some((t) => t.floatPath != null), [data])
  const dimensions = useMemo(
    () =>
      getDimensions(
        p,
        planned && extra.size
          ? { ...data, rows: [...data.rows, ...Array.from(extra.values()).map((v) => v.task)] }
          : data,
      ),
    [p, data, planned, extra],
  )
  const fields = useMemo(
    () => makeFields(dimensions.wbs, dimensions.codes, planned, shown),
    [dimensions, planned, shown],
  )
  const activeOrder = useMemo<Arrangement>(
    () =>
      query.sort
        ? {
            ...order,
            sorts: [
              { key: query.sort.key, order: query.sort.desc ? 'desc' : 'asc' },
              ...order.sorts.filter((r) => r.key !== query.sort?.key),
            ],
          }
        : order,
    [order, query.sort],
  )
  const result = useMemo(
    () => applyOrder(visibleOutput(view, cells, { rules: query.rules }), cells, fields, activeOrder, localDate),
    [view, cells, query.rules, fields, activeOrder, localDate],
  )
  function arrange(next: Arrangement) {
    let clean = readOrder(next)
    if (variance) scope(!clean.whole)
    // A filter or trace needs its original path order when leaving this preset.
    const leavingAll = layout.allActivities && whole && !clean.whole
    if (
      leavingAll &&
      clean.mode === 'list' &&
      clean.sorts.length === 1 &&
      clean.sorts[0].key === 'finish' &&
      clean.sorts[0].order === 'asc'
    )
      clean = { ...basic(), branch: clean.branch, finishDates: clean.finishDates, hiddenWbs: clean.hiddenWbs }
    setPrefs((prev) => ({
      ...prev,
      current: leavingAll ? { ...layout, allActivities: undefined } : prev.current,
      order: { ...clean, whole: !planned && !variance && clean.whole },
    }))
    setQuery((q) => ({ rules: q.rules }))
  }
  function apply(next: Layout, saved = prefs.layouts, comparison = refs, savedOrder = order) {
    const clean = cleanLayout(next)
    if (!clean) return
    if (clean.report !== layout.report) {
      setRange(null)
      scope(false)
    }
    setPrefs({ current: clean, layouts: saved, order: clean.report ? { ...savedOrder, whole: false } : savedOrder })
    setQuery((q) => (clean.report !== layout.report ? clearColumns() : cleanQuery(q, clean)))
    setRefs(comparison)
  }
  function restore(c?: {
    layout: Layout
    query: ColumnQuery
    refs?: RefChoice
    range?: PlanRange
    within?: boolean
    order?: Arrangement
  }) {
    const clean = cleanLayout(c?.layout)
    if (clean) {
      apply(clean, prefs.layouts, c?.refs || autoRefs, readOrder(c?.order))
      setQuery(cleanQuery(c?.query, clean))
      setRange(c?.range || null)
      scope(!!c?.within)
    } else {
      setQuery(clearColumns())
      setPrefs((prev) => ({ ...prev, order: basic() }))
    }
  }
  function sort(key: string) {
    const initial = order.sorts.find((v) => v.key === key)
    if (!prefs.current || order.sorts.length)
      setPrefs({ ...prefs, current: layout, order: { ...order, sorts: order.sorts.filter((r) => r.key !== key) } })
    setQuery((q) => ({
      ...q,
      sort:
        q.sort?.key !== key ? { key, desc: initial?.order === 'asc' } : q.sort.desc ? undefined : { key, desc: true },
    }))
  }
  function rule(key: string, r?: ColumnRule) {
    if (!prefs.current) setPrefs({ ...prefs, current: layout })
    setQuery((q) => ({ ...q, rules: [...q.rules.filter((t) => t.key !== key), ...(r ? [r] : [])] }))
  }
  function resize(key: string, w: number) {
    setPrefs((old) => {
      const prior = old.current || layout
      return { ...old, current: { ...prior, widths: { ...prior.widths, [key]: colWidth(key, w) } } }
    })
  }
  return {
    layout,
    cols: shown,
    hasFloatPath,
    dimensions,
    order,
    activeOrder,
    fields,
    whole,
    arrange,
    totalCount: data.rows.length,
    range,
    setRange,
    within,
    scope,
    view,
    planned,
    variance,
    allProject,
    report,
    cells,
    dd: data.dataDate,
    localDate,
    pinned: frozenCount(layout),
    resize,
    query,
    setQuery,
    prefs,
    apply,
    restore,
    sort,
    rule,
    result,
    values,
    source,
    popup,
    open,
    err,
    storage,
    choices,
    refs,
  }
}
export type Grid = ReturnType<typeof useColumnView>
export function ColumnsButton({ grid }: { grid: Grid }) {
  return (
    <>
      <button
        className="flx-btn"
        onClick={() => grid.open('layout')}
        title="Choose a layout and arrange activity columns"
      >
        <Columns size={16} />
        Columns and Layouts
      </button>
      <ArrangeButton grid={grid} />
    </>
  )
}
function Dialog({
  title,
  children,
  close,
  compact = false,
}: {
  title: string
  children: ReactNode
  close: () => void
  compact?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      className={'fc-dialog' + (compact ? ' fc-compact' : '')}
      aria-label={title}
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div>
        <header>
          <Columns size={19} />
          <h2>{title}</h2>
          <button onClick={close} aria-label="Close columns">
            <X size={19} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
const groups = Array.from(new Set(catalog.map((c) => c.group)))
function LayoutPicker({ grid, close }: { grid: Grid; close: () => void }) {
  const [draft, set] = useState<Layout>(grid.layout),
    [drafts, save] = useState(grid.prefs.layouts)
  // Only an explicit preset choice clears filters. Editing widths, changing
  // columns or opening a saved filter must leave the current conditions intact.
  const [unfiltered, resetOnApply] = useState(false)
  const [storedOrder, chooseOrder] = useState<Arrangement | undefined>(undefined)
  const [ref, setRef] = useState(grid.refs),
    [q, search] = useState(''),
    [name, rename] = useState(''),
    [hint, tell] = useState('')
  const [selected, pick] = useState(() => {
      const i = layouts.findIndex(
        (l) =>
          (!l.layout.allActivities ||
            (grid.whole &&
              grid.layout.allActivities &&
              !grid.order.finishDates?.length &&
              !grid.order.branch &&
              !grid.query.rules.length &&
              !grid.query.sort &&
              grid.order.mode === 'list' &&
              grid.order.sorts.length === 1 &&
              grid.order.sorts[0].key === 'finish' &&
              grid.order.sorts[0].order === 'asc')) &&
          l.layout.keys.join(' ') === draft.keys.join(' ') &&
          draft.freeze &&
          !Object.keys(draft.widths).length,
      )
      return i < 0 ? '' : 'p' + i
    }),
    [drag, from] = useState(''),
    [over, mark] = useState('')
  const matching = catalog
    .filter((c) => draft.report === 'planned' || !c.key.endsWith('Outcome'))
    .filter((c) => (c.label + ' ' + c.group + ' ' + c.short).toLowerCase().includes(q.trim().toLowerCase()))
  const change = (d: Layout) => {
    set(cleanLayout(d) || { ...d, keys: [] })
    pick('')
    tell('')
  }
  const ids = draft.keys
  const swap = (a: string, b: string) => change(reposition(draft, a, b))
  function toggle(add: boolean, keys: string[]) {
    const s = new Set(keys)
    change({ ...draft, keys: add ? Array.from(new Set([...ids, ...keys])) : ids.filter((k) => !s.has(k)) })
  }
  function choose(v: string) {
    const l = v.startsWith('u') ? drafts[+v.slice(1)] : layouts[+v.slice(1)]
    if (!l) return
    const personal = v.startsWith('u')
    const all = !personal && l.layout.allActivities === true
    resetOnApply(all)
    chooseOrder(
      all ? entireSchedule() : personal ? drafts[+v.slice(1)].order : grid.layout.allActivities ? basic() : undefined,
    )
    set(l.layout)
    pick(v)
    rename(v.startsWith('u') ? l.name : '')
    tell('')
  }
  function finish(saveNew: boolean) {
    if (!ids.length) return
    let next = drafts
    if (saveNew) {
      const n = name.trim()
      if (!n) return
      if (layouts.some((v) => v.name.toLowerCase() === n.toLowerCase())) {
        tell('Choose a different name for your personal layout.')
        return
      }
      const replace = next.find((v) => v.name.toLowerCase() === n.toLowerCase())
      if (replace && !window.confirm('Replace your saved layout “' + replace.name + '”?')) return
      next = [{ name: n, layout: draft, order: storedOrder || grid.activeOrder }, ...next.filter((t) => t !== replace)]
    }
    grid.apply(draft, next, ref, storedOrder || grid.order)
    if (unfiltered) grid.setQuery(clearColumns())
    else if (storedOrder) grid.setQuery((q) => ({ rules: q.rules }))
    close()
  }
  return (
    <Dialog title="Columns and Layouts" close={close}>
      <div className="fc-layout">
        <label>
          Layout
          <select
            aria-label="Choose layout"
            className="flx-field"
            value={selected}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="" disabled>
              Current columns
            </option>
            <optgroup label="Project layouts">
              {layouts.map((v, i) => (
                <option key={v.name} value={'p' + i}>
                  {v.name}
                </option>
              ))}
            </optgroup>
            {drafts.length > 0 && (
              <optgroup label="My layouts">
                {drafts.map((v, i) => (
                  <option key={v.name} value={'u' + i}>
                    {v.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
        {selected.startsWith('u') && (
          <button
            className="flx-btn"
            title="Remove saved layout"
            aria-label="Remove saved layout"
            onClick={() => {
              if (window.confirm('Remove this saved layout when you apply changes?')) {
                save(drafts.filter((_, i) => i !== +selected.slice(1)))
                pick('')
                rename('')
              }
            }}
          >
            <Trash2 size={16} />
          </button>
        )}
        <label className="fc-check">
          <input
            type="checkbox"
            checked={draft.freeze}
            onChange={(e) => change({ ...draft, freeze: e.target.checked })}
          />{' '}
          Freeze Activity ID and name
        </label>
      </div>
      {grid.choices.length > 0 && (
        <div className="fc-refs">
          {(['baseline', 'previous'] as const).map((k) => (
            <label key={k}>
              {k === 'baseline' ? 'Baseline' : 'Previous update'}
              <select className="flx-field" value={ref[k]} onChange={(e) => setRef({ ...ref, [k]: e.target.value })}>
                <option value="">Use project reference</option>
                {!!ref[k] && !grid.choices.some((o) => o.id === ref[k]) && (
                  <option value={ref[k]}>Unavailable version</option>
                )}
                {grid.choices.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}
      <div className="fc-pane">
        <section>
          <div className="fc-caption">
            <h3>Available columns</h3>
            <button
              onClick={() =>
                toggle(
                  true,
                  matching.map((c) => c.key),
                )
              }
            >
              Select all
            </button>
            <button
              onClick={() =>
                toggle(
                  false,
                  matching.map((c) => c.key),
                )
              }
            >
              Deselect all
            </button>
          </div>
          <label className="fc-search">
            <Search size={16} />
            <input
              aria-label="Find columns"
              placeholder="Find a column"
              value={q}
              type="search"
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <div className="fc-options">
            {!matching.length && <p>No matching columns</p>}
            {groups.map((group) => {
              const options = matching.filter((c) => c.group === group)
              return (
                options.length > 0 && (
                  <details key={group} open>
                    <summary>
                      {group}
                      <small>
                        {options.filter((c) => ids.includes(c.key)).length} / {options.length}
                      </small>
                    </summary>
                    {options.map((c) => (
                      <label title={c.hint} key={c.key}>
                        <input
                          type="checkbox"
                          checked={ids.includes(c.key)}
                          onChange={(e) => toggle(e.target.checked, [c.key])}
                        />
                        {c.label}
                      </label>
                    ))}
                  </details>
                )
              )
            })}
          </div>
        </section>
        <section>
          <div className="fc-caption">
            <h3>
              Shown columns <span>{ids.length}</span>
            </h3>
            <button onClick={() => choose('p' + standardIndex)}>Reset to standard</button>
          </div>
          <div className="fc-key">
            Drag to reorder <span>Width (px)</span>
          </div>
          <div className="fc-selected">
            {!ids.length && <p>Choose at least one column.</p>}
            {layoutColumns(draft).map((c, i) => {
              const locked = draft.freeze && identity(c.key)
              const can = (k: string) => !!k && (!draft.freeze || locked === identity(k))
              return (
                <div
                  key={c.key}
                  className={'fc-order' + (over === c.key ? ' fc-over' : '')}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', c.key)
                    from(c.key)
                  }}
                  onDragEnd={() => {
                    from('')
                    mark('')
                  }}
                  onDragOver={(e) => {
                    if (can(drag)) {
                      e.preventDefault()
                      mark(c.key)
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    swap(drag, c.key)
                    mark('')
                    from('')
                  }}
                >
                  <GripVertical size={16} />
                  <span title={c.hint || c.label}>{c.label}</span>
                  {locked && <Lock size={13} />}
                  <input
                    key={c.key + '-' + selected}
                    type="number"
                    aria-label={'Width of ' + c.label}
                    min={colWidth(c.key, 0)}
                    max={580}
                    defaultValue={c.width}
                    onBlur={(e) => {
                      const width = e.currentTarget.value ? colWidth(c.key, +e.currentTarget.value) : c.width
                      e.currentTarget.value = String(width)
                      if (width !== c.width) change({ ...draft, widths: { ...draft.widths, [c.key]: width } })
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur()
                    }}
                  />
                  <button
                    aria-label={'Move ' + c.label + ' up'}
                    disabled={!can(ids[i - 1])}
                    onClick={() => swap(c.key, ids[i - 1])}
                  >
                    <ArrowUp size={15} />
                  </button>
                  <button
                    aria-label={'Move ' + c.label + ' down'}
                    disabled={!can(ids[i + 1])}
                    onClick={() => swap(c.key, ids[i + 1])}
                  >
                    <ArrowDown size={15} />
                  </button>
                  <button aria-label={'Remove ' + c.label} onClick={() => toggle(false, [c.key])}>
                    <X size={15} />
                  </button>
                </div>
              )
            })}
          </div>
        </section>
      </div>
      <p className="fc-note">
        Durations and float use working days (wd). Date changes use calendar days (cd). A dash means unavailable.
      </p>
      {hint && <p role="alert">{hint}</p>}
      <footer>
        <input
          className="flx-field"
          aria-label="Layout name"
          maxLength={80}
          placeholder="Name a personal layout"
          value={name}
          onChange={(e) => rename(e.target.value)}
        />
        <button
          className="flx-btn"
          disabled={!name.trim() || !ids.length || !grid.storage}
          onClick={() => finish(true)}
        >
          Save layout
        </button>
        <button className="flx-btn" onClick={close}>
          Cancel
        </button>
        <button className="flx-btn flx-pri" disabled={!ids.length} onClick={() => finish(false)}>
          Apply columns
        </button>
      </footer>
    </Dialog>
  )
}
function HeaderFilter({ grid, c, close }: { grid: Grid; c: Column; close: () => void }) {
  const cur = grid.query.rules.find((v) => v.key === c.key)
  const [rule, edit] = useState<ColumnRule>(cur || { key: c.key, value: '', end: '', op: operators(c)[0] })
  const type = c.kind === 'text' ? 'text' : c.kind === 'date' ? 'date' : 'number'
  const options =
    type === 'text'
      ? Array.from(
          new Set(
            Array.from(grid.cells.values())
              .map((r) => r[c.key])
              .filter((v) => v != null),
          ),
        ).slice(0, 160)
      : []
  const input = (k: 'value' | 'end') => (
    <input
      aria-label={k === 'value' ? 'Filter value' : 'Range end'}
      className="flx-field"
      type={type}
      list={options.length ? 'fc-choices' : undefined}
      step={type === 'number' ? 'any' : undefined}
      value={rule[k]}
      onChange={(e) => edit({ ...rule, [k]: e.target.value })}
      placeholder={k === 'value' ? 'Enter a value' : 'Through'}
    />
  )
  return (
    <Dialog title={c.label} close={close} compact>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (validRule(rule)) {
            grid.rule(c.key, rule)
            close()
          }
        }}
      >
        {c.hint && <p>{c.hint}</p>}
        <label>
          Show rows where this column
          <select className="flx-field" value={rule.op} onChange={(e) => edit({ ...rule, op: e.target.value })}>
            {operators(c).map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        </label>
        {!noValue(rule.op) && input('value')}
        {rule.op === 'Between' && input('end')}
        <datalist id="fc-choices">
          {options.map((o) => (
            <option key={String(o)} value={String(o)} />
          ))}
        </datalist>
        <footer>
          <button
            type="button"
            className="flx-btn"
            onClick={() => {
              grid.rule(c.key)
              close()
            }}
          >
            Clear filter
          </button>
          <button className="flx-btn flx-pri" disabled={!validRule(rule)}>
            Apply filter
          </button>
        </footer>
      </form>
    </Dialog>
  )
}
export function ColumnPopup({ grid }: { grid: Grid }) {
  const close = () => grid.open(null)
  if (grid.popup === 'arrangement') return <SortGroupDialog grid={grid} close={close} />
  return grid.popup === 'layout' ? (
    <LayoutPicker grid={grid} close={close} />
  ) : grid.popup ? (
    <HeaderFilter c={grid.popup} grid={grid} close={close} />
  ) : null
}
export function PlanPanel({ grid }: { grid: Grid }) {
  const { range: r, report, values } = grid
  if (!report) return null
  const change = (v: Partial<PlanRange>) => grid.setRange({ ...r, ...v })
  const stats = (label: 'Starts' | 'Finishes', n: PlanCounts) => {
    const cell = (key: PlanRange['show'], value: string | number) => (
      <button
        onClick={() => change({ event: label, show: key })}
        title={label + ' · ' + key}
        className={'fc-' + key.replace(' ', '')}
      >
        {value}
      </button>
    )
    return (
      <tr>
        <th>{label}</th>
        <td>{cell('Planned', n.planned)}</td>
        <td>{cell('Achieved', n.achieved)}</td>
        <td>{n.planned && report.cutoff ? ((n.achieved / n.planned) * 100).toFixed(1) + '%' : '—'}</td>
        <td>{cell('Missed', n.missed)}</td>
        <td>{cell('Upcoming', n.upcoming)}</td>
        <td>{cell('Verify', n.verify)}</td>
        <td>{cell('Actual in period', n.actual)}</td>
        <td>{cell('Off plan', n.offPlan)}</td>
      </tr>
    )
  }
  return (
    <div className="fc-report">
      <div className="fc-report-head">
        <h3>Planned vs. Achieved</h3>
        <span>Entire project · Data date {pretty(grid.dd, true)}</span>
        <button className="flx-link" onClick={() => grid.apply(standard())}>
          Back to filters
        </button>
      </div>
      <div className="flx-fields">
        <label>
          Plan source
          <select
            className="flx-field"
            value={r.ref}
            onChange={(e) => change({ ref: e.target.value as PlanRange['ref'] })}
          >
            <option value="baseline">Baseline</option>
            <option value="previous">Previous update</option>
          </select>
        </label>
        <label>
          From
          <input
            type="date"
            aria-label="Period from"
            className="flx-field"
            value={r.from}
            onChange={(e) => change({ from: e.target.value })}
          />
        </label>
        <label>
          Through
          <input
            type="date"
            aria-label="Period through"
            className="flx-field"
            value={r.to}
            onChange={(e) => change({ to: e.target.value })}
          />
        </label>
        <label>
          Event
          <select
            className="flx-field"
            value={r.event}
            onChange={(e) => change({ event: e.target.value as PlanRange['event'] })}
          >
            {['Both', 'Starts', 'Finishes'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          Show
          <select
            className="flx-field"
            value={r.show}
            onChange={(e) => change({ show: e.target.value as PlanRange['show'] })}
          >
            {['All', 'Planned', 'Achieved', 'Missed', 'Upcoming', 'Actual in period', 'Off plan', 'Verify'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
      </div>
      {!values[r.ref] ? (
        <p className="flx-alert">
          No {r.ref === 'baseline' ? 'baseline' : 'previous update'} is available for this version.{' '}
          {grid.choices.length
            ? 'Choose an available reference in Columns and Layouts.'
            : 'Load the reference in Project Tracker to compare.'}
        </p>
      ) : (
        <>
          <div className="fc-report-table">
            <table>
              <thead>
                <tr>
                  {[
                    'Full period',
                    'Planned',
                    'Achieved',
                    'Achieved %',
                    'Missed',
                    'Upcoming',
                    'Verify',
                    'Actual in period',
                    'Off plan',
                  ].map((v) => (
                    <th key={v}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {stats('Starts', report.starts)}
                {stats('Finishes', report.finishes)}
              </tbody>
            </table>
          </div>
          <p>
            {report.cutoff
              ? 'Achieved includes planned events completed by ' +
                pretty(report.cutoff, true) +
                ', including early completions.'
              : 'Check the selected dates before using the summary.'}{' '}
            Off plan counts events planned outside the period. The summary covers the full period regardless of detail
            filters.
          </p>
        </>
      )}
    </div>
  )
}
export function ColumnInfo({ grid }: { grid: Grid }) {
  const {
    query: { rules, sort },
    cols,
    values,
    planned,
    variance,
  } = grid
  const find = (k: string) => cols.find((c) => c.key === k) || byKey.get(k)
  const baseline = cols.some((c) => c.key.startsWith('bl')) && (!planned || grid.range.ref === 'baseline')
  const previous = cols.some((c) => c.key.startsWith('prev')) || (planned && grid.range.ref === 'previous')
  const changes = cols.some((c) => c.variance)
  if (!rules.length && !sort && !baseline && !previous && !grid.err && !variance) return null
  return (
    <div className="fc-info">
      {grid.err && <p role="alert">{grid.err}</p>}
      {variance && (
        <>
          <select
            className="flx-field"
            aria-label="Variance scope"
            value={grid.within ? 'current' : 'all'}
            onChange={(e) => grid.scope(e.target.value === 'current')}
          >
            <option value="all">Entire project</option>
            <option value="current">Current filter</option>
          </select>
        </>
      )}
      {baseline && (
        <span>
          Baseline <b>{values.baseline || 'Unavailable'}</b>
        </span>
      )}
      {previous && (
        <span>
          Previous update <b>{values.previous || 'Unavailable'}</b>
        </span>
      )}
      {changes && (
        <span>
          Negative values mean later dates, longer durations or float lost. Dates in calendar days. Duration and float
          in working days.
        </span>
      )}
      {(baseline || previous) && values.warnings.map((w) => <span key={w}>{w}</span>)}
      {rules.map((r) => (
        <button key={r.key} onClick={() => grid.rule(r.key)}>
          {find(r.key)?.short} {r.op} {!noValue(r.op) && r.value}
          {r.op === 'Between' ? ' to ' + r.end : ''}
          <X size={14} />
        </button>
      ))}
      {sort && (
        <button onClick={() => grid.setQuery({ rules })}>
          {find(sort.key)?.short}
          {sort.desc ? ' ↓' : ' ↑'}
          <X size={14} />
        </button>
      )}
      {!!(rules.length || sort) && (
        <>
          <button onClick={() => grid.setQuery(clearColumns())}>Clear column filters and sort</button>
          {grid.result.trace && <span>Connectors are hidden where activities were reordered or removed.</span>}
        </>
      )}
    </div>
  )
}
type Size = { pinned: Column[]; rest: Column[]; shift: number; max: number; set: (v: number) => void }
export function useColumnSize(grid: Grid, left: number) {
  const [offset, scroll] = useState(0)
  const key = grid.cols.map((c) => c.key).join(' ')
  useEffect(() => {
    scroll(0)
  }, [key, grid.pinned])
  const cols = grid.cols.map((c) => ({ ...c }))
  const pinned = cols.slice(0, grid.pinned),
    rest = cols.slice(grid.pinned)
  const sum = (v: Column[]) => v.reduce((a, c) => a + c.width, 0)
  // Keep room for at least one scrolling field when the chart is stretched.
  const available = left - (rest.length ? 120 : 0)
  let cut = sum(pinned) - available
  for (const c of pinned.slice().sort((a, b) => b.width - a.width)) {
    if (cut <= 0) break
    const shrink = Math.min(c.width - 76, cut)
    c.width -= shrink
    cut -= shrink
  }
  const gap = left - sum(cols)
  if (gap > 0 && cols.length) {
    const grow = cols.find((c) => c.key === 'name' && !grid.layout.widths.name) || cols[cols.length - 1]
    grow.width += gap
  }
  const max = Math.max(0, sum(cols) - left),
    shift = Math.min(max, offset)
  const set = (n: number) => scroll(Math.max(0, Math.min(max, n)))
  return { pinned, rest, max, shift, set }
}
export function ColumnPan({ size }: { size: Size }) {
  return (
    <div className="fc-pan">
      <b>Columns</b>
      <button disabled={!size.shift} aria-label="Scroll columns left" onClick={() => size.set(size.shift - 190)}>
        <ChevronLeft size={16} />
      </button>
      <input
        type="range"
        aria-label="Scroll activity columns"
        min={0}
        max={size.max}
        value={size.shift}
        onChange={(e) => size.set(+e.target.value)}
      />
      <button
        disabled={size.shift >= size.max}
        aria-label="Scroll columns right"
        onClick={() => size.set(size.shift + 190)}
      >
        <ChevronRight size={16} />
      </button>
    </div>
  )
}
function CellBands({ size, render }: { size: Size; render: (c: Column) => ReactNode }) {
  return (
    <>
      {size.pinned.length > 0 && <span className="fc-fixed">{size.pinned.map(render)}</span>}
      <span className="fc-clip">
        <span className="fc-band" style={{ transform: 'translateX(-' + size.shift + 'px)' }}>
          {size.rest.map(render)}
        </span>
      </span>
    </>
  )
}
export function ColumnHeader({ grid, size, fold }: { grid: Grid; size: Size; fold: ReactNode }) {
  const drag = useRef<{ key: string; px: number; width: number } | null>(null)
  const sizing = (e: PE, c: Column) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { px: e.clientX, width: c.width, key: c.key }
  }
  const moved = (e: PE) => {
    const m = drag.current
    if (m && e.currentTarget.hasPointerCapture(e.pointerId)) grid.resize(m.key, m.width + e.clientX - m.px)
  }
  const finish = () => {
    drag.current = null
  }
  const first = grid.cols[0].key
  function head(c: Column) {
    const sort = grid.activeOrder.sorts.find((r) => r.key === c.key && r.order !== 'native')
    const filtered = grid.query.rules.some((r) => r.key === c.key)
    return (
      <span
        key={c.key}
        className="fc-head"
        style={{ width: c.width }}
        draggable
        onDragStart={(e) => {
          if (drag.current) {
            e.preventDefault()
            return
          }
          e.dataTransfer.setData('application/x-cpm-column', c.key)
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          const id = e.dataTransfer.getData('application/x-cpm-column')
          if (id) grid.apply(reposition(grid.layout, id, c.key))
        }}
      >
        {first === c.key && fold}
        <button
          className="fc-sort"
          title={c.label + (c.hint ? ' · ' + c.hint : '') + ' · Click to sort'}
          aria-label={'Sort by ' + c.label}
          onClick={() => grid.sort(c.key)}
        >
          <span>{c.short}</span>
          {sort && (sort.order === 'desc' ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}
        </button>
        <button
          className="fc-funnel"
          aria-label={'Filter ' + c.label}
          aria-pressed={filtered}
          title={'Filter ' + c.label}
          onClick={() => grid.open(c)}
        >
          <Filter size={13} />
        </button>
        <span
          className="fc-size"
          role="separator"
          tabIndex={0}
          aria-label={'Resize ' + c.label}
          aria-valuenow={c.width}
          aria-valuemin={colWidth(c.key, 0)}
          aria-valuemax={Math.max(580, c.width)}
          aria-orientation="vertical"
          onPointerDown={(e) => sizing(e, c)}
          onPointerMove={moved}
          onPointerUp={finish}
          onPointerCancel={finish}
          onDoubleClick={() => grid.resize(c.key, byKey.get(c.key)!.width)}
          onKeyDown={(e) => {
            if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
              e.preventDefault()
              grid.resize(c.key, c.width + (e.key === 'ArrowLeft' ? -12 : 12))
            }
          }}
        />
      </span>
    )
  }
  return (
    <div className="fc-cells fc-labels">
      <CellBands size={size} render={head} />
    </div>
  )
}
export function ColumnRow({ grid, size, task, act }: { grid: Grid; size: Size; task: Task; act: () => void }) {
  const values = grid.cells.get(task.id)
  function cell(c: Column) {
    const v = values?.[c.key],
      value = showValue(v, c)
    const flag = c.variance || ['tf', 'freeFloat', 'blFloat', 'prevFloat'].includes(c.key)
    const style =
      flag && typeof v === 'number'
        ? v < 0 || (v === 0 && !c.variance)
          ? ' fc-negative'
          : v > 0
            ? ' fc-positive'
            : ''
        : c.key.endsWith('Outcome')
          ? ' fc-' + String(v || '').replace(' ', '')
          : ''
    return (
      <span
        key={c.key}
        data-field={c.key}
        className={'fc-cell fc-' + c.kind + style}
        title={c.label + ' · ' + value}
        style={{ width: c.width }}
      >
        {value}
      </span>
    )
  }
  return (
    <button
      className="fc-cells fc-row"
      title={task.status === 'Reference only' ? 'No matching activity in the selected version' : undefined}
      onClick={act}
    >
      <CellBands size={size} render={cell} />
    </button>
  )
}
