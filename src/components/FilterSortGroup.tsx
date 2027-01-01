'use client'
import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Layers, Plus, X } from 'lucide-react'
import {
  basic,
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
export function ArrangementInfo({ grid }: { grid: Grid }) {
  const { order, fields } = grid
  if (order.mode === 'default' && !order.whole && !order.sorts.length) return null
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
      <button onClick={() => grid.arrange({ ...basic(), whole: grid.variance && grid.allProject })}>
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
  const group = (groups: GroupRule[]) => set({ mode: groups.length ? 'groups' : 'list', groups })
  const update = (i: number, change: Partial<GroupRule>) =>
    group(display.map((v, j) => (i === j ? { ...v, ...change } : v)))
  const updateSort = (i: number, change: Partial<SortRule>) =>
    set({ sorts: sorts.map((v, j) => (i === j ? { ...v, ...change } : v)) })
  const active = grid.planned ? grid.view.count : s.whole ? grid.totalCount : grid.source.count
  function toggleWbs() {
    group(hasWbs ? display.filter((g) => g.key !== 'wbs') : [makeGroup('wbs'), ...display])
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
              {grid.query.rules.length ? ' before column filters' : ''}
            </span>
          </div>
          <div className="sg-presets" aria-label="Grouping shortcuts">
            <button aria-pressed={s.mode === 'list'} onClick={() => group([])}>
              Activities only
            </button>
            <button aria-pressed={hasWbs && display.length === 1} onClick={() => group([makeGroup('wbs')])}>
              WBS hierarchy
            </button>
            <button
              aria-pressed={groups.length === 1 && groups[0].key === 'floatPath'}
              onClick={() =>
                set({ mode: 'groups', groups: [makeGroup('floatPath')], sorts: [{ key: 'floatOrder', order: 'asc' }] })
              }
            >
              Float path
            </button>
            <button
              aria-pressed={groups.length === 1 && groups[0].key === 'finish' && groups[0].period === 'Week'}
              onClick={() =>
                set({
                  mode: 'groups',
                  groups: [{ ...makeGroup('finish'), period: 'Week' }],
                  sorts: [{ key: 'finish', order: 'asc' }],
                })
              }
            >
              Finish by week
            </button>
          </div>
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
            disabled={!!missing.length}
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
