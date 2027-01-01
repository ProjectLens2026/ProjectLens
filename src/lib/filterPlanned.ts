/** Calendar-day event reporting over the complete selected version. The planned
 * cohort and actual work in a window are different measures. Keep them separate. */
export type PlanRange = {
  ref: 'baseline' | 'previous'
  from: string
  to: string
  event: 'Both' | 'Starts' | 'Finishes'
  show: 'All' | 'Planned' | 'Actual in period' | 'Missed' | 'Achieved' | 'Upcoming' | 'Off plan' | 'Verify'
}
export type PlanCounts = {
  planned: number
  achieved: number
  missed: number
  upcoming: number
  verify: number
  actual: number
  offPlan: number
}
type Outcome = Exclude<PlanRange['show'], 'All'> | null
type Row = Record<string, string | number | null>
type Report = { rows: Map<string, Row>; starts: PlanCounts; finishes: PlanCounts; cutoff: string; warning: string }
const counts = (): PlanCounts => ({ planned: 0, achieved: 0, missed: 0, upcoming: 0, verify: 0, actual: 0, offPlan: 0 })
function valid(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v) || v.startsWith('0000')) return false
  const stamp = Date.parse(v + 'T00:00:00Z')
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === v
}
export function planReport(rows: Map<string, Row>, range: PlanRange, dd: string): Report {
  const result: Report = { rows: new Map(), starts: counts(), finishes: counts(), cutoff: '', warning: '' }
  const { from, to, event, show } = range
  if (!valid(from) || !valid(to) || from > to) {
    result.warning = 'Choose valid start and end dates in chronological order.'
    return result
  }
  const reference = range.ref === 'baseline' ? 'bl' : 'prev'
  const issues = new Set<string>()
  const cutoff = (result.cutoff = valid(dd) ? (dd < to ? dd : to) : '')
  if (!cutoff)
    issues.add('A valid schedule data date is required to verify progress. Only planned counts are confirmed.')
  if (cutoff && cutoff < from)
    issues.add('This window starts after the schedule data date. No actuals in this window can be confirmed yet.')
  const inRange = (d: string) => d >= from && d <= to
  let hasReference = false,
    unverifiedDates = false
  function classify(row: Row, suffix: 'Start' | 'Finish', totals: PlanCounts): Outcome {
    const planned = row[reference + suffix],
      actual = row['actual' + suffix]
    const entered = actual != null && actual !== ''
    const known = valid(planned)
    if (known) hasReference = true
    const due = known && inRange(planned)
    const recorded = valid(actual) && inRange(actual)
    if (!due && !recorded) return null
    if (due) totals.planned++
    const verify = (): Outcome => {
      totals.verify++
      return 'Verify'
    }
    if (row.status === 'Reference only' && due) {
      issues.add('Reference only activities are missing from the selected version. Verify progress for due events.')
      if (cutoff && planned > cutoff) {
        totals.upcoming++
        return 'Upcoming'
      }
      return verify()
    }
    if (!cutoff) return verify()
    if (valid(actual)) {
      // Later than a historical cutoff is credible only through the upload's DD.
      if (actual > dd) {
        issues.add('Actual dates after the schedule data date need verification.')
        return verify()
      }
      if (recorded && actual <= cutoff) {
        totals.actual++
        // A new activity, a missing date or an ambiguous ID cannot prove that
        // this event was planned for a different period. Keep its actual count.
        if (!known) {
          unverifiedDates = true
          return verify()
        }
        if (!due) {
          totals.offPlan++
          return 'Off plan'
        }
      }
      if (due && actual <= cutoff) {
        totals.achieved++
        return 'Achieved'
      }
    } else if (entered) {
      issues.add('Invalid actual dates need verification.')
      return verify()
    }
    if (!due) return null
    if (planned > cutoff) {
      totals.upcoming++
      return 'Upcoming'
    }
    if (!valid(actual)) {
      const status = String(row.status ?? '').toLowerCase()
      if (status === 'completed' || (suffix === 'Start' && status === 'in progress')) {
        issues.add('Reported progress is missing supporting actual dates.')
        return verify()
      }
      if (status === 'unknown' && planned <= cutoff) {
        issues.add('Some due activities lack status and actual dates.')
        return verify()
      }
    }
    totals.missed++
    return 'Missed'
  }
  const matches = (v: Outcome, row: Row, suffix: 'Start' | 'Finish') => {
    if (v === null) return false
    if (show === 'Planned') {
      const d = row[reference + suffix]
      return valid(d) && inRange(d)
    }
    if (show === 'Actual in period') {
      const d = row['actual' + suffix]
      return valid(d) && inRange(d) && d <= cutoff
    }
    return show === 'All' || show === v
  }
  // Filtering the detail table must never change the denominators on the cards.
  rows.forEach((row, id) => {
    const startOutcome = classify(row, 'Start', result.starts)
    const finishOutcome = classify(row, 'Finish', result.finishes)
    if (
      (event !== 'Finishes' && matches(startOutcome, row, 'Start')) ||
      (event !== 'Starts' && matches(finishOutcome, row, 'Finish'))
    )
      result.rows.set(id, { ...row, startOutcome, finishOutcome })
  })
  if (!hasReference)
    issues.add(
      'No usable ' +
        (range.ref === 'baseline' ? 'baseline' : 'previous update') +
        ' dates. Planned performance cannot be assessed.',
    )
  else if (unverifiedDates)
    issues.add('Some actuals have no unique reference date. Check missing dates and activity IDs.')
  result.warning = Array.from(issues).join(' ')
  return result
}
