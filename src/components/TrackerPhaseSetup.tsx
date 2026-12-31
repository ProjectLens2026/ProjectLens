'use client'

import { useDeferredValue, useMemo, useState } from 'react'
import type { TraceTask } from '@/lib/xerParser'
import { detectPhases, phaseChoices, makePhaseResolver, validatePhases, type PhasePlan } from '@/lib/trackerPhase'

type Props = {
  tasks: TraceTask[]
  initial?: PhasePlan
  onConfirm: (plan: PhasePlan) => void
  onCancel: () => void
}

const field = 'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 focus:outline-none'
const number = (n: number) => n.toLocaleString('en-US')
const groupName = (label: string, n: number, example?: string) => {
  const suffix = example?.match(/^(.*?)(\d+)$/)
  if (suffix && suffix[1].trim().toLowerCase() === label.trim().toLowerCase()) {
    return suffix[1] + String(n).padStart(suffix[2].startsWith('0') ? suffix[2].length : 1, '0')
  }
  return (label.trim() || 'Group') + ' ' + n
}

function draftFrom(plan: PhasePlan, custom = false) {
  return {
    label: plan.label,
    custom,
    count: String(plan.names.length),
    names: plan.names,
    // Keep the source name associated with each editable row, including
    // temporarily hidden rows when a count is being typed.
    source: plan.names,
    original: plan.sourceNames || plan.names,
    prefixes: plan.codePrefixes,
  }
}

function preview(tasks: TraceTask[], plan: PhasePlan) {
  const resolve = makePhaseResolver(plan)
  const totals = new Map<string, number>()
  const examples: TraceTask[] = []
  for (const task of tasks) {
    const group = resolve(task)
    totals.set(group, (totals.get(group) || 0) + 1)
    if (group === 'Unassigned' && examples.length < 5) examples.push(task)
  }
  const unassigned = totals.get('Unassigned') || 0
  const shared = totals.get('Shared') || 0
  return { totals, examples, unassigned, shared, matched: tasks.length - unassigned - shared }
}

export default function TrackerPhaseSetup({ tasks, initial, onConfirm, onCancel }: Props) {
  const options = useMemo(() => phaseChoices(tasks), [tasks])
  const detected = options[0] || {label:'Project', names:['Whole project']}
  const saved = initial && !validatePhases(initial) ? initial : undefined
  const groups = Array.from(new Set([...options.map(option => option.label), ...(saved ? [saved.label] : [])]))
    .filter(name => name !== 'Project')
  const [draft, setDraft] = useState(() => draftFrom(saved || detected))
  const [hint, setHint] = useState('')
  const count = Number(draft.count)
  const validCount = Number.isInteger(count) && count >= 1 && count <= 500
  const wholeProject = !draft.custom && draft.label === 'Project'

  function choose(label: string) {
    setHint('')
    if (label === '') {
      setDraft({ ...draftFrom({ label: '', names: ['Group 1'] },true), source: [], original: [] })
      return
    }
    const suggestion = options.find(option => option.label === label) || detectPhases(tasks, label)
    if (label !== 'Project' && suggestion.label === 'Project') {
      setHint('No groups found for this label. Enter the count and names below.')
      setDraft({ ...draftFrom({ label, names: [groupName(label, 1)] }, !groups.includes(label)), source: [], original: [] })
    } else {
      setDraft(draftFrom(suggestion, suggestion.label !== 'Project' && !groups.includes(suggestion.label)))
    }
  }

  function resize(value: string) {
    const n = Number(value)
    const names = draft.names.slice()
    if (Number.isInteger(n) && n > names.length && n <= 500) {
      const used = new Set(names.map(name => name.trim().toUpperCase()))
      let i = 1
      while (names.length < n) {
        const name = groupName(draft.label, i++, draft.original[0])
        if (!used.has(name.toUpperCase())) names.push(name)
      }
    }
    setDraft({ ...draft, names, count: value })
  }

  const { plan, dropped, error } = useMemo(() => {
    const label = draft.label.trim()
    const names = draft.names.slice(0, validCount ? count : 0).map(x => x.trim())
    const plan: PhasePlan = { label, names }
    const original = names.map((name,i) => draft.original[i] || name)
    if (original.some((name,i) => name !== names[i])) plan.sourceNames = original
    if (draft.prefixes?.length) plan.codePrefixes = draft.prefixes
    const entries = Object.entries(saved?.overrides || {})
    const retained: [string, string][] = []
    for (const [code, previous] of entries) {
      if (previous === 'Shared' || previous === 'Unassigned') {
        retained.push([code, previous])
      } else if (saved?.label === label) {
        const renamed = names[draft.source.indexOf(previous)]
        if (renamed || names.includes(previous)) retained.push([code, renamed || previous])
      }
    }
    if (retained.length) plan.overrides = Object.fromEntries(retained)
    const error = !validCount ? 'Enter a whole number from 1 to 500.'
      : draft.custom && label.toLowerCase() === 'project' ? 'Choose Whole project to track a single group.'
      : validatePhases(plan)
    return { plan, dropped: entries.length - retained.length, error }
  }, [draft, saved, count, validCount])

  const checked = useDeferredValue(error ? null : plan)
  const result = useMemo(() => checked ? preview(tasks, checked) : null, [tasks, checked])
  const checking = !error && checked !== plan

  return (
    <section aria-label="Project Tracker setup" className="overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-sm">
      <div className="border-b border-slate-200 p-5 sm:px-6">
        <div className="mb-1 text-[11px] font-bold uppercase tracking-widest text-blue-700">Project Tracker</div>
        <h2 className="text-xl font-bold tracking-tight">How is this project organized?</h2>
        <p className="mt-1 text-sm leading-5 text-slate-600">
          {saved ? 'Review your saved groups against this schedule. Changes apply across project versions.'
            : 'Use a grouping from this schedule or define your own. Saving applies these groups to this project.'}
        </p>
      </div>
      <div className="space-y-4 p-5 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <span>{number(tasks.length)} activities · {detected.label === 'Project'
            ? 'No clear phase breakdown detected' : `Detected ${detected.names.length} groups by ${detected.label}`}</span>
          <div className="flex flex-wrap gap-4 font-semibold text-blue-700">
            {saved && <button type="button" className="hover:underline" onClick={() => { setDraft(draftFrom(saved)); setHint('') }}>Restore saved</button>}
            <button type="button" className="hover:underline" onClick={() => { setDraft(draftFrom(detected)); setHint('') }}>Use detected setup</button>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-[9rem] flex-1 text-xs font-semibold text-slate-700">
            Group by
            <select className={field} value={draft.custom ? '' : draft.label} onChange={e => choose(e.target.value)}>
              {groups.map(group => <option key={group} value={group}>{group}</option>)}
              <option value="">Custom label</option>
              <option value="Project">Whole project</option>
            </select>
          </label>
          {draft.custom && <div className="flex min-w-[11rem] flex-1 items-end gap-2">
            <label className="min-w-0 flex-1 text-xs font-semibold text-slate-700">
              Custom label
              <input className={field} value={draft.label} maxLength={40} placeholder="e.g. Tower"
                onChange={e => {
                  const label = e.target.value
                  const names = draft.names.map((name, i) => name === groupName(draft.label, i + 1)
                    ? groupName(label, i + 1) : name)
                  setDraft({ ...draft, names, label, source: [], original: [], prefixes: undefined })
                  setHint('')
                }} />
            </label>
            <button type="button" disabled={!draft.label.trim()} onClick={() => choose(draft.label.trim())}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50">Detect</button>
          </div>}
          <label className="w-32 text-xs font-semibold text-slate-700">
            Number of groups
            <input className={field + ' disabled:bg-slate-50'} type="number" min={1} max={500} step={1}
              value={draft.count} disabled={wholeProject} onChange={e => resize(e.target.value)} />
          </label>
        </div>
        {hint && <p role="status" className="text-xs text-amber-800">{hint}</p>}
        <div>
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-700">
            <span>{wholeProject ? 'Group name' : 'Group names'}</span>
            <span className="font-normal text-slate-500">Activities per group</span>
          </div>
          {!wholeProject && <p className="mt-1 text-xs text-slate-500">Renamed groups keep their source references. Choose a custom label to define a new grouping.</p>}
          <div className="mt-2 grid max-h-64 gap-2 overflow-y-auto p-0.5 sm:grid-cols-2">
            {draft.names.slice(0, validCount ? count : 0).map((name, index) => (
              <label key={index} className="flex min-w-0 items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-100">
                {draft.original[index] && draft.original[index] !== name.trim() &&
                  <span className="max-w-[38%] truncate text-xs text-slate-500" title={draft.original[index]}>{draft.original[index]} →</span>}
                <input aria-label={`Group ${index + 1} name`} maxLength={80} value={name} placeholder={groupName(draft.label, index + 1, draft.original[0])}
                  className="min-w-0 flex-1 bg-transparent text-sm text-slate-900 outline-none" onChange={e => {
                    const names = draft.names.slice()
                    names[index] = e.target.value
                    setDraft({ ...draft, names })
                  }} />
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium tabular-nums text-slate-700">
                  {!checking && !error && result ? number(result.totals.get(name.trim()) || 0) : '—'}
                </span>
              </label>
            ))}
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {dropped > 0 && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
          This change removes {number(dropped)} manual {dropped === 1 ? 'assignment' : 'assignments'} to previous groups. Restore the saved setup to keep all assignments.
        </p>}
        {!error && <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-700" aria-live="polite">
          {checking || !result ? 'Checking activities…' : <>
            <div className="flex flex-wrap gap-x-5 gap-y-1 font-semibold tabular-nums">
              <span className="text-emerald-800">{number(result.matched)} matched</span>
              <span>{number(result.shared)} shared</span>
              <span className={result.unassigned ? 'text-amber-800' : ''}>{number(result.unassigned)} unassigned</span>
            </div>
            {result.unassigned > 0 && <details className="mt-2">
              <summary className="cursor-pointer text-blue-700">Review examples of unassigned work</summary>
              <ul className="my-2 space-y-1 break-words">
                {result.examples.map(t => <li key={t.task_id}><strong>{t.task_code}</strong> · {t.task_name}</li>)}
              </ul>
              Activities stay visible. You can assign them in Project Tracker after saving.
            </details>}
          </>}
        </div>}
      </div>
      <div className="flex items-center justify-end gap-3 border-t border-slate-200 px-5 py-4 sm:px-6">
        <button type="button" onClick={onCancel} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
        <button type="button" disabled={!!error || checking} onClick={() => onConfirm(plan)}
          className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">Confirm and save</button>
      </div>
    </section>
  )
}
