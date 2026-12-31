'use client'

import { useEffect } from 'react'
import { allDates, dateFields, dateWindow, periods, type DateFilter } from '@/lib/trackerDates'
import { sourceDay } from '@/lib/sourceScheduleDate'

type Props = {value: DateFilter; onChange: (v: DateFilter) => void; dataDate: string}
const control = 'min-w-0 max-w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[13px] font-medium text-slate-800'
const label = 'flex min-w-0 items-center gap-2 text-xs font-semibold text-slate-600'
const asDate = (day: string) => new Date(day + 'T00:00:00Z').toLocaleDateString('en-US', {
  timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric',
})

export default function TrackerDates({value, onChange, dataDate}: Props) {
  const {period, anchor} = value
  const selected = period !== 'all'
  const custom = period === 'custom'
  const relative = selected && !custom
  const scheduleDay = sourceDay(dataDate)
  const choices = anchor === 'dataDate'
    ? {...periods, today: 'Data date', tomorrow: 'Following day', week: 'Week of data date'}
    : periods
  const {from, to, error} = dateWindow(value, dataDate)
  const patch = (part: Partial<DateFilter>) => onChange({...value, ...part})

  // Refresh an open lookahead at local midnight, including a DST transition.
  useEffect(() => {
    if (!relative || anchor !== 'today') return
    const now = new Date(), midnight = new Date(now)
    midnight.setHours(24, 0, 0, 0)
    const id = setTimeout(() => onChange({...value}), midnight.getTime() - now.getTime() + 100)
    return () => clearTimeout(id)
  }, [value, relative, anchor, onChange])

  return <div role="group" aria-label="Filter by date" data-navigation-controls
    className="mt-3 mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
    <label className={label}>Date range
      <select className={control} aria-label="Date range" value={period} onChange={e => {
        const period = e.target.value as DateFilter['period']
        if (period === 'all') onChange(allDates)
        else if (period === 'custom' && !value.from && !value.to) patch({period, from, to})
        else patch({period})
      }}>
        {Object.entries(choices).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
      </select>
    </label>
    {!selected && <div className="pt-presets">
      {(['today','tomorrow','nextWeek','next14','last20'] as const).map(p =>
        <button key={p} type="button" onClick={()=>patch({period:p})}>{periods[p]}</button>)}
    </div>}
    {(period === 'last'  || period === 'next') && <label className={label}>
      <input type="number" min={1} step={1} value={value.days} aria-label="Number of days"
        className={control + ' w-20'} onChange={e=>patch({days:e.target.value})}/> days
    </label>}
    {custom && <>
      <label className={label}>From
        <input type="date" aria-label="From date" className={control} value={value.from}
          onChange={e=>patch({from:e.target.value})}/>
      </label>
      <label className={label}>To
        <input type="date" aria-label="To date" className={control} value={value.to}
          onChange={e=>patch({to:e.target.value})}/>
      </label>
    </>}
    {selected && <label className={label}>Show
      <select className={control} aria-label="Date field" value={value.field}
        onChange={e=>patch({field:e.target.value as DateFilter['field']})}>
        {Object.entries(dateFields).map(([key,title])=><option key={key} value={key}>{title}</option>)}
      </select>
    </label>}
    {relative && <label className={label}>Reference
      <select className={control} aria-label="Reference date" value={anchor}
        onChange={e=>patch({anchor:e.target.value as DateFilter['anchor']})}>
        <option value="today">Today</option>
        <option value="dataDate" disabled={!scheduleDay}>
          {scheduleDay ? 'Data date · ' + asDate(scheduleDay) : 'Data date unavailable'}
        </option>
      </select>
    </label>}
    {error ? <span role="alert" className="text-xs font-medium text-red-700">{error}</span>
      : selected && <span role="status" className="text-xs font-semibold tabular-nums text-blue-800">
        {asDate(from)}{to !== from ? ' – ' + asDate(to) + ' · inclusive' : ''}
      </span>}
    {selected && <button type="button" className="pt-link ml-auto text-xs" onClick={()=>onChange(allDates)}>Clear dates</button>}
  </div>
}
