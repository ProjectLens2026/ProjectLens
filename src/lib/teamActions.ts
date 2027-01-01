import type {TrackerAction, TrackerRow} from './projectTracker'
import type {ActionExportRow} from './teamActionWorkbook'

export type ActionActor = {id:string; displayName:string}
export type ActionFields = {note:string; owner:string; due:string; state:'Open'|'Blocked'|'Closed'}
export type ActionSnapshot = ActionFields & {
  updatedAt?:string; updatedBy?:ActionActor; activityName?:string; group?:string; version?:string
}
export type ActionRecord = ActionSnapshot & {
  createdAt?:string; createdBy?:ActionActor; history?:ActionSnapshot[]
}

// Supabase stores instants in UTC. The workday is the local day of the
// reviewer, independent of the XER data date, activity dates and due date.
export function actionDay(instant?:string){
  if(!instant)return ''
  const d=new Date(instant)
  return Number.isFinite(d.valueOf())?[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'):''
}
export function actionStamp(instant?:string){
  return actionDay(instant)?new Date(instant!).toLocaleString('en-GB',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'Date unavailable'
}

export function recordAction(previous:TrackerAction|undefined, fields:ActionFields, actor:ActionActor|undefined,
  activityName:string,group:string,version:string,at=new Date().toISOString()):TrackerAction|undefined {
  const note=fields.note.trim(),owner=fields.owner.trim()
  if(!note || (previous && previous.note===note && previous.owner===owner &&
    previous.state===fields.state && previous.due===fields.due))return previous
  // The action owner can be a trade or company. The author is the signed-in user.
  const by=actor?.id?{id:actor.id,displayName:actor.displayName}:undefined
  const next:TrackerAction={note,owner,state:fields.state,due:fields.due,activityName,group,version,
    updatedAt:at,updatedBy:by,createdAt:previous?previous.createdAt:at,createdBy:previous?previous.createdBy:by}
  if(previous){
    const {history,createdAt,createdBy,...prior}=previous
    next.history=[prior,...(history||[])]
  }
  return next
}

export type ActionView = 'mine'|'today'|'all'|'overdue'
export type ActionItem = ActionExportRow & {
  key:string; task?:string; time:string; newer:boolean; overdue:boolean; mine:boolean; today:boolean
  value:TrackerAction; myEdit?:ActionSnapshot
}
export function userSaveToday(value:TrackerAction,today:string,userId?:string){
  const mySave=(s:ActionSnapshot)=>!!userId&&s.updatedBy?.id===userId&&actionDay(s.updatedAt)===today
  return mySave(value)?value:value.history?.find(mySave)
}

export function actionItems(actions:Record<string,TrackerAction>|undefined, rows:TrackerRow[],today:string,userId?:string) {
  const index=new Map(rows.filter(r=>r.unique).map(r=>[r.code,r]))
  const result:ActionItem[]=[]
  for(const [key,value] of Object.entries(actions||{})) {
    if(!value || !value.note?.trim())continue
    const row=index.get(key)
    const myEdit=userSaveToday(value,today,userId)
    result.push({
      key,value,myEdit,task:row?.t.task_id,unmatched:!row,
      code:row?.t.task_code||key,name:row?.t.task_name||value.activityName||'Activity unavailable',
      group:row?.phase||value.group||'', note:value.note,owner:value.owner,due:value.due,state:value.state,
      author:value.createdBy?.displayName||'',editor:value.updatedBy?.displayName||'',
      created:actionDay(value.createdAt),updated:actionDay(value.updatedAt),time:value.updatedAt||'',
      mine:!!myEdit,today:actionDay(value.updatedAt)===today,version:value.version||'',newer:false,
      overdue:value.state!=='Closed'&&!!value.due&&value.due<today
    })
  }
  return result.sort((a,b)=>b.time.localeCompare(a.time)||a.code.localeCompare(b.code,undefined,{numeric:true}))
}

export function findActions(items:ActionItem[],view:ActionView,status='',search=''){
  const words=search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const result:ActionItem[]=[]
  for(const item of items){
    if(view!=='all'&&!item[view])continue
    // If a colleague edited this after me, keep my actual text in my daily
    // report. "All actions" and the activity editor always show the latest.
    const edit=view==='mine'?item.myEdit:undefined
    const current=edit&&edit!==item.value?{...item,note:edit.note,owner:edit.owner,due:edit.due,state:edit.state,
      time:edit.updatedAt||'',updated:actionDay(edit.updatedAt),editor:edit.updatedBy?.displayName||'',
      version:edit.version||'',newer:true,overdue:false}:item
    if(status&&status!==current.state)continue
    const text=[current.code,current.name,current.note,current.owner,current.group,current.editor,current.author].join(' ').toLowerCase()
    if(words.every(w=>text.includes(w)))result.push(current)
  }
  if(view==='overdue')result.sort((a,b)=>a.due.localeCompare(b.due))
  if(view==='mine')result.sort((a,b)=>b.time.localeCompare(a.time))
  return result
}

export function actionDraft(project:string,day:string,items:ActionItem[]){
  const subject=[project.replace(/[\r\n]+/g,' ').trim(),'Action items',day].join(' | ')
  const lines=items.map((a,i)=>[
    (i+1)+'. '+a.code+' — '+a.name+(a.group?' ('+a.group+')':''),
    a.note,
    'Owner: '+(a.owner||'Unassigned')+'   |   Due: '+(a.due||'No date')+'   |   Status: '+a.state,
    a.newer?'A later edit exists. Check the current action before proceeding.':'',
    a.unmatched?'Verify the activity ID in the selected schedule.':''
  ].filter(Boolean).join('\n'))
  return {subject,body:['Hi team,','Please review the following action items for '+project+' and confirm the next steps.',...lines,'Thank you.'].join('\n\n')}
}

// Encode all user text as data. Compose only after the user explicitly picks
// an app. Never truncate a long list or silently drop part of a note.
export function draftLinks(subject:string,body:string){
  const encode=(s:string)=>encodeURIComponent(s.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g,c=>c.length===2?c:'\uFFFD'))
  const title=encode(subject.replace(/[\r\n]+/g,' ').trim())
  const content=encode(body.replace(/\r?\n/g,'\r\n'))
  const links=(suffix:string)=>({
    gmail:'https://mail.google.com/mail/?view=cm&fs=1&su='+title+suffix,
    outlook:'https://outlook.office.com/mail/deeplink/compose?subject='+title+suffix,
    mail:'mailto:?subject='+title+suffix
  })
  const full=links('&body='+content)
  const paste=Object.values(full).some(url=>url.length>1800)
  return {paste,...(paste?links(''):full)}
}
