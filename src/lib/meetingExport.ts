import type {Audience,BriefFinding} from './meetingTypes'
import type {ActionFields} from './teamActions'
import {sourceDay} from './sourceScheduleDate'

export const audiences={gc:'General contractor',sub:'Subcontractors',client:'Client'}
export const audienceIds=Object.keys(audiences) as Audience[]
export function meetingDate(iso:string) {
  if(!sourceDay(iso))return 'Date to confirm'
  return new Date(iso+'T00:00Z').toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}).replace('Sept','Sep')
}
export function sameAction(a:ActionFields,b:ActionFields){
  return a.note.trim()===b.note.trim()&&a.owner.trim()===b.owner.trim()&&a.due===b.due&&a.state===b.state
}

// Allowlist the fields for both PDF and email. Meeting notes, team assignments,
// and activity comments are internal, even when a public question was edited.
export function agendaRows(items:BriefFinding[],audience:Audience|'all'){
  return items.filter(item=>audience==='all'||item.audience===audience)
    .map(item=>({title:item.title,id:item.row.t.task_code||'',question:item.question,
      // Even a previously saved draft must not surface a carried internal note.
      request:item.kind==='follow-up'&&(item.request===item.action||item.request===item.row.action?.note)
        ?'Confirm remaining work, responsible party and due date.':item.request,
      audience:audiences[item.audience]}))
}
export function agendaEmail(project:string,version:string,date:string,items:BriefFinding[],audience:Audience){
  const list=agendaRows(items,audience)
  if(!list.length||!audienceIds.includes(audience))return null
  const day=meetingDate(date)
  const subject=[project,'Coordination meeting',day,audiences[audience]].join(' | ').replace(/[\r\n]+/g,' ')
  const lines=list.map((item,i)=>[
    (i+1)+'. '+item.title+(item.id?' ('+item.id+')':''),
    item.question, 'Requested information · '+item.request
  ].join('\n'))
  const body=['Hi team,', 'Please review these items for our '+project+' coordination meeting on '+day+'.',
    'Schedule · '+version,...lines,'Please confirm the next step, responsible person and target date for each item.','Thank you.'].join('\n\n')
  return {subject,body}
}
