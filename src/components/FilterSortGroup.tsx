'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Layers, Plus, X } from 'lucide-react'
import {
  basic,
  branchOptions,
  finishBounds,
  type FinishDate,
  makeGroup,
  periods,
  floatKey,
  unavailable,
  type Arrangement,
  type GroupRule,
  type Direction,
  type SortRule,
  type Fields,
  type Field,
} from '../lib/filterSortGroup'
import { pretty } from '../lib/filtersModel'
import type { Grid } from './FilterColumns'

export function ArrangeButton({ grid }: { grid: Grid }) {
  return (
    <button className="flx-btn" title="Group activities and set sort priority" onClick={() => grid.open('arrangement')}>
      <Layers size={16} />
      Sort and Group
    </button>
  )
}

function label(fields: Fields, key: string) {
  return fields.get(key)?.label || key.replace(/^code:/, '') + ' (unavailable)'
}
const describe = (date: FinishDate, today: string) => {
  const span = finishBounds(date, today)
  if (!span) return ''
  return (
    (date.kind === 'thisWeek' ? 'This week · ' : '') +
    pretty(span.from, true) +
    (span.from === span.to ? '' : ' – ' + pretty(span.to, true))
  )
}
export function ArrangementInfo({ grid }: { grid: Grid }) {
  const { order, fields } = grid
  const dates = order.finishDates || []
  const branch = useMemo<string>(
    () =>
      order.branch ? branchOptions(grid.dimensions.wbs).get(JSON.stringify(order.branch)) || 'Unavailable branch' : '',
    [grid.dimensions.wbs, order.branch],
  )
  if (order.mode === 'default' && !order.whole && !order.sorts.length && !dates.length && !branch) return null
  const scope = { ...grid.activeOrder, whole: grid.variance ? grid.allProject : order.whole }

  const parts = order.groups.map(
    (g) =>
      label(fields, g.key) +
      (fields.get(g.key)?.dim && g.level ? ' L' + g.level : fields.get(g.key)?.kind === 'date' ? ' · ' + g.period : ''),
  )
  const sort = grid.activeOrder.sorts.map(
    (s) => label(fields, s.key) + (s.order === 'desc' ? ' ↓' : s.order === 'asc' ? ' ↑' : ' · hierarchy'),
  )
  return (
    <div className="sg-info">
      <button onClick={() => grid.open('arrangement')}>
        <Layers size={15} />
        {order.mode === 'list'
          ? 'Activities only'
          : parts.length
            ? parts.join(' / ')
            : order.whole
              ? 'Entire project'
              : 'Default grouping'}
      </button>
      {sort.length > 0 && <span>Sorted by {sort.join(', ')}</span>}
      {dates.map((d, i) => (
        <button
          key={i}
          className="sg-applied"
          aria-label={'Remove finish filter ' + (i + 1)}
          onClick={() => grid.arrange({ ...scope, finishDates: dates.filter((_, j) => i !== j) })}
        >
          Finish · {describe(d, grid.localDate)}
          <X size={13} />
        </button>
      ))}
      {branch && (
        <button
          className="sg-applied"
          aria-label="Clear WBS branch"
          title={branch}
          onClick={() => grid.arrange({ ...scope, branch: undefined })}
        >
          WBS · {branch}
          <X size={13} />
        </button>
      )}
      <button
        onClick={() =>
          grid.arrange({
            ...basic(),
            whole: grid.variance && grid.allProject,
            finishDates: order.finishDates,
            branch: order.branch,
          })
        }
      >
        Restore default order
      </button>
    </div>
  )
}
function PickField({
  fields,
  selected,
  used,
  title,
  change,
}: {
  fields: Fields
  selected: string
  used: string[]
  title: string
  change: (k: string) => void
}) {
  const families = new Map<string, Field[]>()
  fields.forEach((f) => {
    const list = families.get(f.family) || []
    list.push(f)
    families.set(f.family, list)
  })
  return (
    <select className="flx-field" aria-label={title} value={selected} onChange={(e) => change(e.target.value)}>
      {!fields.has(selected) && <option value={selected}>{label(fields, selected)}</option>}
      {Array.from(families, ([name, list]) => (
        <optgroup label={name} key={name}>
          {list.map((f) => (
            <option value={f.key} key={f.key} disabled={used.includes(f.key) && f.key !== selected}>
              {f.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  )
}
function Order({
  title,
  rule,
  tree,
  change,
}: {
  title: string
  rule: SortRule
  tree: boolean
  change: (v: Direction) => void
}) {
  return (
    <select
      className="flx-field"
      aria-label={title}
      value={rule.order}
      onChange={(e) => change(e.target.value as Direction)}
    >
      {tree && <option value="native">Hierarchy</option>}
      <option value="asc">Ascending</option>
      <option value="desc">Descending</option>
    </select>
  )
}
function Controls({
  i,
  n,
  title,
  move,
  remove,
}: {
  i: number
  n: number
  title: string
  move: (delta: number) => void
  remove: () => void
}) {
  const name = title + ' ' + (i + 1)
  return (
    <div className="sg-move">
      <button aria-label={'Move ' + name + ' up'} disabled={i === 0} title="Move up" onClick={() => move(-1)}>
        <ArrowUp size={15} />
      </button>
      <button aria-label={'Move ' + name + ' down'} disabled={i === n - 1} title="Move down" onClick={() => move(1)}>
        <ArrowDown size={15} />
      </button>
      <button aria-label={'Remove ' + name} title="Remove" onClick={remove}>
        <X size={16} />
      </button>
    </div>
  )
}
const moved = <T,>(items: T[], i: number, delta: number) => {
  const next = items.slice()
  next.splice(i + delta, 0, ...next.splice(i, 1))
  return next
}

function DateChoices({
  dates,
  localDate,
  change,
}: {
  dates: FinishDate[]
  localDate: string
  change: (dates: FinishDate[]) => void
}) {
  const rolling = dates.some((d) => d.kind === 'thisWeek')
  const remove = (i: number) => change(dates.filter((_, j) => i !== j))
  const update = (i: number, rule: FinishDate) => change(dates.map((d, j) => (i === j ? rule : d)))
  const fixed = dates.filter((d) => d.kind !== 'thisWeek')
  return (
    <section className="sg-dates" aria-label="Finish dates">
      <div className="sg-title">
        <h3>Finish dates</h3>
        <label title={describe({ kind: 'thisWeek' }, localDate)}>
          <input
            type="checkbox"
            checked={rolling}
            onChange={() => change(rolling ? fixed : [...fixed, { kind: 'thisWeek' }])}
          />
          Finish this week
        </label>
        <button onClick={() => change([...dates, { kind: 'date', from: '' }])}>
          <Plus size={15} />
          Add date
        </button>
      </div>
      {dates.map((d, i) => {
        const name = 'Finish ' + (i + 1)
        if (d.kind === 'thisWeek')
          return (
            <div className="sg-time" key="week">
              <span>{describe(d, localDate)} · Mon–Sun</span>
            </div>
          )
        const bounds = finishBounds(d, localDate)
        return (
          <div className="sg-time" key={i}>
            <select
              className="flx-field"
              aria-label={name + ' option'}
              value={d.kind}
              onChange={(e) => {
                const kind = e.target.value
                update(
                  i,
                  kind === 'range'
                    ? { kind, from: d.from, to: d.from }
                    : { kind: kind === 'week' ? 'week' : 'date', from: d.from },
                )
              }}
            >
              <option value="date">On date</option>
              <option value="week">Week of</option>
              <option value="range">Date range</option>
            </select>
            <input
              className="flx-field"
              type="date"
              aria-label={name + ' date'}
              value={d.from}
              onChange={(e) => update(i, { ...d, from: e.target.value })}
            />
            {d.kind === 'range' && (
              <>
                <span>through</span>
                <input
                  type="date"
                  className="flx-field"
                  aria-label={name + ' through'}
                  min={d.from}
                  value={d.to}
                  onChange={(e) => update(i, { ...d, to: e.target.value })}
                />
              </>
            )}
            {bounds && d.kind === 'week' && <span>{describe(d, localDate)}</span>}
            <button aria-label={'Remove finish date ' + (i + 1)} onClick={() => remove(i)}>
              <X size={16} />
            </button>
          </div>
        )
      })}
      {dates.length > 0 && (
        <div className="sg-caption">
          {dates.some((d) => !finishBounds(d, localDate)) ? (
            <span role="alert">Choose a valid date or range. The end must be on or after the start.</span>
          ) : dates.length > 1 ? (
            'A finish can match any selected date. Other filters still apply.'
          ) : (
            'Only activities with a matching finish are shown. Other filters still apply.'
          )}
          <button onClick={() => change([])}>Clear dates</button>
        </div>
      )}
    </section>
  )
}
export function SortGroupDialog({ grid, close }: { grid: Grid; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  const [s, change] = useState<Arrangement>(() => ({
    ...grid.activeOrder,
    whole: grid.variance ? grid.allProject : grid.order.whole,
  }))
  const { groups, sorts } = s,
    { fields } = grid
  const missing = unavailable(s, fields)
  const WBS = fields.get('wbs')?.dim
  const hasFloatPath = grid.hasFloatPath
  const implicit =
    s.mode === 'default' && !s.whole && !grid.planned && !grid.source.trace && grid.source.groups.some((g) => !!g.name)
  const display = implicit ? [makeGroup('wbs')] : groups
  const hasWbs = display.some((g) => g.key === 'wbs')
  const groupsUsed = display.map((g) => g.key),
    sortsUsed = sorts.map((g) => g.key)
  const next = (keys: string[], fav: string[]) =>
    [...fav, ...Array.from(fields.keys())].find((k) => !keys.includes(k) && fields.has(k))
  const nextGroup = next(groupsUsed, [
    'wbs',
    ...grid.dimensions.codes.map((c) => c.key),
    'status',
    'group',
    'floatPath',
    'tf',
    'finish',
  ])
  const nextSort = next(sortsUsed, ['finish', 'tf', 'start', 'code'])
  const set = (patch: Partial<Arrangement>) => change((old) => ({ ...old, ...patch }))
  const dates = s.finishDates || []
  const invalid = dates.some((d) => !finishBounds(d, grid.localDate))
  const branches = useMemo(() => branchOptions(grid.dimensions.wbs), [grid.dimensions.wbs])
  const branch = s.branch ? JSON.stringify(s.branch) : ''
  const missingBranch = !!branch && !branches.has(branch)
  const group = (groups: GroupRule[], patch: Partial<Arrangement> = {}) => {
    const index = display.findIndex((g) => g.key === 'wbs')
    const hiddenWbs = groups.some((g) => g.key === 'wbs')
      ? undefined
      : index < 0
        ? s.hiddenWbs
        : { rule: display[index], index }
    set({ mode: groups.length ? 'groups' : 'list', groups, hiddenWbs, ...patch })
  }
  const float = groupsUsed.includes('floatPath')
  const byWeek = display.some((g) => g.key === 'finish' && g.period === 'Week')
  const toggle = (key: 'finish' | 'floatPath') => {
    if (key === 'finish' ? byWeek : float) {
      group(display.filter((g) => g.key !== key))
      return
    }
    const old = display.find((g) => g.key === key)
    const updated = { ...(old || makeGroup(key)), ...(key === 'finish' ? { period: 'Week' as const } : {}) }
    const sortKey = key === 'finish' ? 'finish' : 'floatOrder'
    group(old ? display.map((g) => (g.key === key ? updated : g)) : [...display, updated], {
      sorts: sortsUsed.includes(sortKey) ? sorts : [...sorts, { key: sortKey, order: 'asc' }],
    })
  }
  const update = (i: number, change: Partial<GroupRule>) =>
    group(display.map((v, j) => (i === j ? { ...v, ...change } : v)))
  const updateSort = (i: number, change: Partial<SortRule>) =>
    set({ sorts: sorts.map((v, j) => (i === j ? { ...v, ...change } : v)) })
  const active = grid.planned ? grid.view.count : s.whole ? grid.totalCount : grid.source.count
  function toggleWbs() {
    if (hasWbs) return group(display.filter((g) => g.key !== 'wbs'))
    const restored = display.slice()
    restored.splice(s.hiddenWbs?.index ?? 0, 0, s.hiddenWbs?.rule ?? makeGroup('wbs'))
    group(restored)
  }
  return (
    <dialog
      className="fc-dialog sg-dialog"
      aria-label="Sort and Group"
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div>
        <header>
          <Layers size={19} />
          <h2>Sort and Group</h2>
          <button aria-label="Close Sort and Group" onClick={close}>
            <X size={18} />
          </button>
        </header>
        <div className="sg-body">
          <div className="sg-scope">
            {grid.planned ? (
              <strong>Planned vs. Achieved · Selected period</strong>
            ) : (
              <label>
                Apply to
                <select
                  className="flx-field"
                  aria-label="Apply to"
                  value={s.whole ? 'all' : 'current'}
                  onChange={(e) => set({ whole: e.target.value === 'all' })}
                >
                  <option value="current">Current filter</option>
                  <option value="all">Entire project</option>
                </select>
              </label>
            )}
            <span>
              {active.toLocaleString()} {active === 1 ? 'activity' : 'activities'}
              {grid.query.rules.length || dates.length || branch ? ' before column, date and WBS filters' : ''}
            </span>
          </div>
          <div className="sg-presets" aria-label="Grouping shortcuts">
            <button
              aria-pressed={s.mode === 'list'}
              onClick={() => group([])}
              title="Remove group headings and keep the filters and sort order"
            >
              Activities only
            </button>
            <button aria-pressed={hasWbs} disabled={!hasWbs && display.length >= 20} onClick={toggleWbs}>
              WBS hierarchy
            </button>
            <button aria-pressed={float} disabled={!float && display.length >= 20} onClick={() => toggle('floatPath')}>
              Float path
            </button>
            <button
              aria-pressed={byWeek}
              disabled={!groupsUsed.includes('finish') && display.length >= 20}
              onClick={() => toggle('finish')}
              title="Group finishes into Monday–Sunday weeks. Use Finish dates to limit the results."
            >
              Finish by week
            </button>
          </div>
          <DateChoices dates={dates} localDate={grid.localDate} change={(finishDates) => set({ finishDates })} />
          {(branches.size > 0 || branch) && (
            <div className="sg-branch">
              <label>
                WBS branch
                <select
                  className="flx-field"
                  value={branch}
                  onChange={(e) => set({ branch: e.target.value ? JSON.parse(e.target.value) : undefined })}
                >
                  <option value="">All branches</option>
                  {missingBranch && (
                    <option disabled value={branch}>
                      Unavailable branch
                    </option>
                  )}
                  {Array.from(branches.entries()).map(([k, v]) => (
                    <option value={k} key={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              {missingBranch ? (
                <span role="alert">Choose an available WBS branch.</span>
              ) : (
                <span>Includes lower levels, even with WBS headings hidden.</span>
              )}
            </div>
          )}
          <section>
            <div className="sg-title">
              <h3>Group by</h3>
              <label>
                <input
                  type="checkbox"
                  checked={hasWbs}
                  disabled={!hasWbs && display.length >= 20}
                  onChange={toggleWbs}
                />
                Show WBS
              </label>
              <button
                disabled={display.length >= 20 || !nextGroup}
                onClick={() => nextGroup && group([...display, makeGroup(nextGroup)])}
              >
                <Plus size={15} />
                Add group
              </button>
            </div>
            {!display.length ? (
              <p>
                {s.mode === 'default' && !s.whole && grid.source.trace
                  ? 'Keep the selected paths in their original groups.'
                  : 'Activities appear in one list without group headings.'}
              </p>
            ) : (
              <>
                <div className="sg-head sg-g">
                  <span />
                  <span>Field</span>
                  <span>Levels or interval</span>
                  <span>Group order</span>
                </div>
                {display.map((g, i) => {
                  const f = fields.get(g.key),
                    dim = f?.dim
                  return (
                    <div className="sg-g sg-item" key={g.key}>
                      <b>{i + 1}</b>
                      <PickField
                        fields={fields}
                        title={'Group field ' + (i + 1)}
                        selected={g.key}
                        used={groupsUsed}
                        change={(key) => update(i, makeGroup(key))}
                      />
                      <div className="sg-extra">
                        {dim ? (
                          <>
                            <select
                              aria-label={'To level ' + (i + 1)}
                              className="flx-field"
                              value={g.level > dim.levels ? 0 : g.level}
                              onChange={(e) => update(i, { level: +e.target.value })}
                            >
                              <option value={0}>All levels</option>
                              {Array.from({ length: dim.levels }, (_, n) => (
                                <option key={n} value={n + 1}>
                                  Level {n + 1}
                                </option>
                              ))}
                            </select>
                            {dim.levels > 1 && (
                              <label title="Show the selected level and its parents as nested headings">
                                <input
                                  type="checkbox"
                                  aria-label={'Show parent levels ' + (i + 1)}
                                  checked={g.parents}
                                  onChange={() => update(i, { parents: !g.parents })}
                                />
                                Parents
                              </label>
                            )}
                          </>
                        ) : f?.kind === 'date' ? (
                          <select
                            aria-label={'Date interval ' + (i + 1)}
                            className="flx-field"
                            value={g.period}
                            onChange={(e) => update(i, { period: e.target.value as GroupRule['period'] })}
                          >
                            {periods.map((p) => (
                              <option key={p} value={p}>
                                {p === 'Week' ? 'Week (Mon–Sun)' : p}
                              </option>
                            ))}
                          </select>
                        ) : floatKey(g.key) ? (
                          <select
                            className="flx-field"
                            aria-label={'Float grouping ' + (i + 1)}
                            value={g.sign ? 'sign' : 'exact'}
                            onChange={(e) => update(i, { sign: e.target.value === 'sign' })}
                          >
                            <option value="exact">Exact value</option>
                            <option value="sign">Negative / zero / positive</option>
                          </select>
                        ) : (
                          <span>Each value</span>
                        )}
                      </div>
                      <Order
                        title={'Group order ' + (i + 1)}
                        rule={g}
                        tree={!!dim}
                        change={(order) => update(i, { order })}
                      />
                      <Controls
                        title="group"
                        i={i}
                        n={display.length}
                        move={(d) => group(moved(display, i, d))}
                        remove={() => group(display.filter((_, j) => j !== i))}
                      />
                    </div>
                  )
                })}
              </>
            )}
          </section>
          <section>
            <div className="sg-title">
              <h3>Sort activities</h3>
              <button
                disabled={!nextSort}
                onClick={() => nextSort && set({ sorts: [...sorts, { key: nextSort, order: 'asc' }] })}
              >
                <Plus size={15} />
                Add sort
              </button>
            </div>
            {!sorts.length ? (
              <p>Keep the existing activity order. Add a sort field to change it.</p>
            ) : (
              <>
                <div className="sg-s sg-head">
                  <span />
                  <span>Field</span>
                  <span>Sort order</span>
                </div>
                {sorts.map((r, i) => (
                  <div className="sg-s sg-item" key={r.key}>
                    <b>{i + 1}</b>
                    <PickField
                      fields={fields}
                      title={'Sort field ' + (i + 1)}
                      selected={r.key}
                      used={sortsUsed}
                      change={(key) => updateSort(i, { key, order: makeGroup(key).order })}
                    />
                    <Order
                      title={'Sort order ' + (i + 1)}
                      rule={r}
                      tree={!!fields.get(r.key)?.dim}
                      change={(order) => updateSort(i, { order })}
                    />
                    <Controls
                      title="sort"
                      i={i}
                      n={sorts.length}
                      move={(d) => set({ sorts: moved(sorts, i, d) })}
                      remove={() => set({ sorts: sorts.filter((_, j) => j !== i) })}
                    />
                  </div>
                ))}
              </>
            )}
          </section>
          {display.length > 0 && (
            <label className="sg-export">
              <input type="checkbox" checked={s.exportPath} onChange={() => set({ exportPath: !s.exportPath })} />
              Include the group path in Excel and CSV
            </label>
          )}
          <div className="sg-help">
            {!hasFloatPath && [...groups, ...sorts].some((r) => r.key === 'floatPath' || r.key === 'floatOrder') && (
              <p role="status">
                This version has no P6 float path numbers. Use the Float paths filter to review candidate paths.
              </p>
            )}
            {hasWbs && (
              <p>
                {WBS?.levels
                  ? WBS.levels +
                    ' WBS ' +
                    (WBS.levels === 1 ? 'level' : 'levels') +
                    ' available. A level limit keeps all activities beneath it.'
                  : 'No WBS paths were supplied. Activities will appear under Unassigned.'}
              </p>
            )}
            {!!grid.dimensions.codes.length && (
              <p>
                {grid.dimensions.codes.length} assigned code {grid.dimensions.codes.length === 1 ? 'type' : 'types'}{' '}
                available in the field lists.
              </p>
            )}
            {!grid.dimensions.codes.length && <p>No assigned activity codes are available in this version.</p>}
            {grid.dimensions.warnings.length > 0 && (
              <details>
                <summary>Check grouping data ({grid.dimensions.warnings.length})</summary>
                {grid.dimensions.warnings.map((w) => (
                  <p key={w}>{w}</p>
                ))}
              </details>
            )}
            {missing.length > 0 && <p role="alert">Remove or replace unavailable fields before applying.</p>}
          </div>
        </div>
        <footer>
          <button className="flx-btn" onClick={() => change(basic())}>
            Reset to default
          </button>
          <button className="flx-btn" onClick={close}>
            Cancel
          </button>
          <button
            className="flx-btn flx-pri"
            disabled={!!missing.length || invalid || missingBranch}
            onClick={() => {
              const next = implicit ? { ...s, groups: display, mode: 'groups' as const } : s
              grid.arrange({ ...next, whole: !grid.planned && next.whole })
              close()
            }}
          >
            Apply
          </button>
        </footer>
      </div>
    </dialog>
  )
}
