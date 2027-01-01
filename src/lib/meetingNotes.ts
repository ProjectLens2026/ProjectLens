import type {TrackerRow} from './projectTracker'
import type {ActionActor} from './teamActions'
import type {ExcelSheet} from './overviewXlsx'

export const reviewSections=['General','Milestones','Procurement','Construction','Design','Commissioning','Closeout',
  'Schedule issues','Critical path','Float paths','Progress','Forensic analysis','Recommendations']
export type NoteActivity={taskId:string;code:string;name:string;group:string;ambiguous:boolean}
type Revision={section:string;text:string;activity?:NoteActivity;at:string;author?:ActionActor}
export type ReviewNote=Revision & {id:string;version:string;history:Revision[]}

export function activityLink(row:TrackerRow):NoteActivity{
  return {taskId:row.t.task_id,code:row.t.task_code||row.code,name:row.t.task_name,group:row.phase,ambiguous:!row.unique}
}
export function activityLabel(a?:NoteActivity){
  if(!a)return ''
  return [a.code,a.name,a.group,a.ambiguous?'Task '+a.taskId:''].filter(Boolean).join(' · ')
}

// The containing project book uses the schedule UUID. Keep the version label and
// activity caption at entry time, even if a phase name is subsequently edited.
export function recordReviewNote(
  previous:ReviewNote|undefined,id:string,version:string,section:string,text:string,
  activity:NoteActivity|undefined,actor?:ActionActor,at=new Date().toISOString()
):ReviewNote{
  const note=text.trim(),category=section.trim()||'General'
  if(!note)throw Error('Enter a review note.')
  if(previous&&previous.section===category&&previous.text===note&&previous.activity?.taskId===activity?.taskId)return previous
  const author=actor?.id?{id:actor.id,displayName:actor.displayName}:undefined
  const revision={text:note,section:category,at,author,activity}
  if(!previous)return {id,version,...revision,history:[]}
  const {history,id:key,version:original,...last}=previous
  return {id:key,version:original,...revision,history:[last,...history]}
}
const match=(s:string,query:string)=>query.toLowerCase().trim().split(/\s+/).every(w=>s.toLowerCase().includes(w))
export function findNoteActivities(items:NoteActivity[],query:string){
  return items.filter(a=>match(activityLabel(a),query)).slice(0,30)
}
export function findReviewNotes(notes:ReviewNote[],section:string,query:string){
  return notes.filter(n=>(!section||n.section===section)&&match(
    [n.section,n.text,n.author?.displayName,activityLabel(n.activity)].join(' '),query))
}
export function reviewText(notes:ReviewNote[],project:string,version:string){
  return [project+' · '+version+' · Internal review notes',...notes.map(n=>[
    n.section,activityLabel(n.activity),n.text,[n.author?.displayName,n.at].filter(Boolean).join(' · ')
  ].filter(Boolean).join('\n'))].join('\n\n')
}
export function reviewSheets(notes:ReviewNote[],project:string):ExcelSheet[]{
  const literal=(s:string)=>s.replace(/_(?=x[0-9a-f]{4}_)/gi,'_x005F_')
  const sheet=(name:string,prior:boolean):ExcelSheet=>({
    name,headers:['Section','Review note','Activity ID','Activity','Group','P6 task ID','Author','Recorded (UTC)','Schedule','Project','Note ID'],
    widths:[25,65,20,39,21,15,24,28,36,24,38],notes:['Internal project review'],
    rows:notes.flatMap(n=>(prior?n.history:[n]).map(v=>[
      v.section,v.text,v.activity?.code||'',v.activity?.name||'',v.activity?.group||'',v.activity?.taskId||'',
      v.author?.displayName||'',v.at,n.version,project,n.id
    ].map(literal)))
  })
  return [sheet('Review notes',false),...(notes.some(n=>n.history.length)?[sheet('Edit history',true)]:[])]
}
