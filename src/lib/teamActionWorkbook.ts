import { createOverviewXlsx, type ExcelCell } from './overviewXlsx'
import { sourceDay } from './sourceScheduleDate'

export type ActionExportRow = {
  code: string
  name: string
  group: string
  note: string
  owner: string
  due: string
  state: string
  created: string
  updated: string
  author: string
  editor: string
  version: string
  unmatched: boolean
  newer?: boolean
}

// The tracker writer stores strings as literal text, including leading "=" and
// activity codes with leading zeroes. Escape Excel's own XML escape sequences.
function text(value: string) {
  return String(value ?? '').replace(/_(?=x[0-9a-f]{4}_)/gi, '_x005F_')
}

function dayCell(value: string): ExcelCell {
  const day = sourceDay(value)
  if (!day) return null
  if (day < '1900-03-01') return day
  return { value: Date.parse(day + 'T00:00:00Z') / 86400000 + 25569, format: 'date' }
}

export async function teamActionWorkbook(
  rows: ActionExportRow[], meta: { project: string; scope: string; day: string },
): Promise<Blob> {
  if (!rows.length) throw Error('Choose at least one action to export.')
  const bytes = createOverviewXlsx([{
    name: 'Team actions',
    headers: [
      'Activity ID', 'Activity name', 'Action item', 'Owner', 'Due date', 'Status', 'Group',
      'Created', 'Created by', 'Updated', 'Updated by', 'Schedule', 'Review flag',
    ],
    widths: [21, 40, 66, 23, 16, 15, 21, 16, 25, 16, 25, 32, 33],
    rows: rows.map(r => [
      text(r.code), text(r.name), text(r.note), text(r.owner), dayCell(r.due), text(r.state),
      text(r.group), dayCell(r.created), text(r.author), dayCell(r.updated), text(r.editor),
      text(r.version), [r.unmatched && 'Missing or duplicate activity ID', r.newer && 'A newer edit exists'].filter(Boolean).join(' · ') || null,
    ]),
    notes: [
      text(['CPMreview', meta.project, 'Team actions', meta.scope, meta.day].filter(Boolean).join('   ·   ')),
    ],
  }])
  return new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}
