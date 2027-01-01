'use client'
import { versionDataDate } from '@/lib/sourceScheduleDate'
import PhaseProgressStrip from '@/components/PhaseProgressStrip'
import { phaseDate } from '@/lib/phaseProgress'

export default function CurrentProjectSummary({ project, version }: { project: any; version: any }) {
  const a = version?.analysis || {}
  const basis = project?.controlBasis?.reviewBasisEnabled === true ? project.contractDates : undefined
  const forecast = phaseDate(a.finalCompletionForecast || a.finalCompletionDate || a.projectedEnd || a.projected_end || a.forecastFinish || a.forecast_finish || a.projectedFinish)
  const dataDate = versionDataDate(version)
  const dates = [
    ['Schedule start', phaseDate(a.projectStartDate || a.projectStart || a.project_start)],
    ['Data date', phaseDate(dataDate)],
    ['Current forecast', forecast],
    ['Original completion', phaseDate(basis?.originalContractCompletion)],
    ['Authorized completion', phaseDate(basis?.currentFinalCompletion || basis?.originalContractCompletion)],
    ['Scheduled substantial completion', phaseDate(a.substantialCompletionDate)],
  ]
  return <section className="space-y-3 mb-5" aria-label="Current project summary">
    <div className="rounded border border-slate-200 p-3 text-xs">
      <div className="font-semibold mb-1">Selected schedule</div>
      {version?.versionLabel || version?.fileName || 'Not selected'}
      <div className="mt-1 text-slate-500">{a.totalActivities ?? '—'} activities · {String(version?.scheduleType || 'schedule').replaceAll('_',' ')}</div>
    </div>
    <div className="grid grid-cols-3 gap-3 text-xs">
      {dates.map(([label, value]) => <div key={label}><div className="text-[10px] text-slate-500">{label}</div><div className="font-semibold">{value || 'Unavailable'}</div></div>)}
    </div>
    <PhaseProgressStrip analysis={a} originalBaseline={version?.scheduleType === 'baseline'} dataDate={dataDate} reportMode />
  </section>
}
