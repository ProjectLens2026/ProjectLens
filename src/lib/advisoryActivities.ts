import type {Advice} from './advisoryTypes'
import type {TraceTask} from './xerParser'
import {defaultCheckLimits} from './scheduleStatistics'
import {analysisDataDate,sourceDay} from './sourceScheduleDate'
import {calendarDayDifference,formatCalendarDate} from './calendarDate'

const clean = (v:unknown) => String(v ?? '').trim()
const hours = (v:unknown) => {
  const s = clean(v)
  return /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(s) && Number.isFinite(+s) ? +s : null
}
const h = (v:number) => v+' h'
const when = (v:string) => formatCalendarDate(v,'short')
const start = (t:TraceTask) => sourceDay(t.restart_date)||sourceDay(t.early_start_date)
const finish = (t:TraceTask) => sourceDay(t.reend_date)||sourceDay(t.early_end_date)
const xml = (a:any) => (a?.sourceFormat || a?.projectSettings?.source_format)==='MS_PROJECT_XML'
const rows = (a:any) => (Object.values(a?.traceTasks ?? a?.tasks ?? {}) as TraceTask[]).filter(t=>!!clean(t?.task_id))
const dayCount = (n:number) => Math.abs(n)+' calendar day'+(Math.abs(n)===1?'':'s')
const deliveryWords = /\b(deliver(?:y|ies|ed|ing)?|ship(?:ment|ping)?|on[- ]site receipt|material arrival)\b/i
const purchaseWords = /\b(procure(?:ment)?|purchase(?: order)?|purchasing|fabricat\w*|manufactur\w*|buyout|long[- ]lead|lead time|material release)\b/i

// XML task UIDs survive outline changes. XER internal row IDs can be reassigned on import.
function uniqueIndex(tasks:TraceTask[],key:(t:TraceTask)=>string) {
  const index = new Map<string,TraceTask|null>()
  for(const t of tasks){
    const id=key(t)
    if(id) index.set(id,index.has(id)?null:t)
  }
  return index
}

export function activityAdvice(current:any,previous?:any):Advice[]{
  const list=rows(current), out:Advice[]=[]
  if(!list.length)return out
  const fromXml=xml(current)
  const keyOf=(t:TraceTask)=>clean(fromXml?t.task_id:t.task_code).toUpperCase()
  const matchLabel=fromXml?'Unique task UID':'Unique activity ID'
  const selected=uniqueIndex(list,keyOf)
  const reference=uniqueIndex(xml(previous)===fromXml?rows(previous):[],keyOf)
  const dd=analysisDataDate(current)
  const byId=uniqueIndex(list,t=>clean(t.task_id))
  const successors=new Map<string,TraceTask[]>()
  const relations=current.traceRelationships??current.relationships
  for(const r of Array.isArray(relations)?relations:[]){
    if(!r || !/^(PR_)?FS$/.test(r.pred_type) || (r.proj_id && r.pred_proj_id && r.proj_id!==r.pred_proj_id))continue
    const pred=clean(r.pred_task_id), s=byId.get(clean(r.task_id))
    if(!s || pred===clean(s.task_id) || s.status_code!=='TK_NotStart' || sourceDay(s.act_start_date) || !start(s))continue
    if(!successors.has(pred)) successors.set(pred,[])
    successors.get(pred)!.push(s)
  }

  for(const t of list){
    if(/^(TT_LOE|TT_WBS|TT_WBSSUM)$/i.test(t.task_type))continue
    const id=clean(t.task_id), code=clean(t.task_code)||id, name=clean(t.task_name)||code
    const node=t.wbs_id?current.wbsNodes?.[t.wbs_id]:undefined
    const path=t.wbs_path?.length?t.wbs_path:node?.full_path
    const names=(Array.isArray(path)?path:[path||t.wbs_name||node?.wbs_name]).map(clean).filter(Boolean)
    const section=names[1]||names[0]||'Unassigned'
    const wbs=names.join(' / ')
    const emit=(group:Advice['group'],kind:string,title:string,evidence:string,why:string,suggestion:string,basis:string,links?:Advice['links'])=>{
      out.push({key:'activity-'+kind+'-'+id,group,id,code,name,section,title,evidence,why,suggestion,basis,...(links?.length?{links}:{})})
    }
    const actualStart=sourceDay(t.act_start_date), actualFinish=sourceDay(t.act_end_date)
    const opened=t.status_code==='TK_NotStart'||t.status_code==='TK_Active'
    const startMilestone=/^TT_(Start)?Mile$/.test(t.task_type)
    const milestone=startMilestone||t.task_type==='TT_FinMile'
    const forecastStart=start(t), forecastFinish=finish(t)
    if(dd){
      const future=[actualStart>dd && 'actual start on '+when(actualStart),actualFinish>dd && 'actual finish on '+when(actualFinish)].filter(Boolean)
      if(future.length)emit('dates','future','Actual after data date',
        'The schedule shows an '+future.join(' and an ')+'. The data date is '+when(dd)+'.',
        'Progress after the reporting cutoff can overstate completed work.',
        'Consider checking the reported dates against field records and confirming the cutoff for this update. Keep verified actual dates.',
        'Actual dates compared with the schedule data date')
      const stale=[
        t.status_code==='TK_NotStart' && !actualStart && t.task_type!=='TT_FinMile' && forecastStart && forecastStart<dd && 'start on '+when(forecastStart),
        opened && !actualFinish && !startMilestone && forecastFinish && forecastFinish<dd && 'finish on '+when(forecastFinish),
      ].filter(Boolean)
      if(stale.length)emit('dates','stale','Open work before data date',
        'This open activity shows a forecast '+stale.join(' and ')+', before the data date of '+when(dd)+'.',
        'A past forecast can hide work that still needs to be scheduled.',
        'Consider checking field progress and the remaining forecast with the team before the next update.',
        'Remaining dates where available, otherwise early dates')
    }
    if(!opened || actualFinish)continue

    const prev=selected.get(keyOf(t))===t ? reference.get(keyOf(t)) : undefined
    const prior=prev && (!prev.task_type || !t.task_type || prev.task_type===t.task_type) ? prev : undefined
    const calHours=hours(current.calendars?.[t.clndr_id||'']?.day_hr_cnt)
    const xmlMinutes=hours(current.projectSettings?.minutes_per_day)
    const daily=fromXml && xmlMinutes && xmlMinutes>0 ? xmlMinutes/60 : calHours
    // MSP importer synthesizes 999 days for omitted TotalSlack. Avoid treating the placeholder as float.
    const rawFloat=hours(t.total_float_hr_cnt)
    const float=fromXml && rawFloat!==null && rawFloat>0 && (!daily||daily<=0||Math.abs(rawFloat-999*daily)<0.000001)?null:rawFloat
    if(float!==null && (float<0||float>defaultCheckLimits.largeFloat)){
      const negative=float<0
      emit('float','float',negative?'Negative total float':'High total float',
        'Total float is '+h(float)+(forecastFinish && !startMilestone?' with a forecast finish of '+when(forecastFinish):'')+'.',
        negative?'A date or constraint may be under pressure. Float alone cannot establish a milestone delay.':'A distant target or a missing downstream link can make the available time look larger than it is.',
        negative?'Consider tracing the path to the affected target and checking its constraints, calendars and options for recovering time.':'Consider tracing the successors to handover and checking the governing date and calendar before relying on this float.',
        negative?'Open work with total float below zero':'Review threshold above '+h(defaultCheckLimits.largeFloat))
    }

    const original=hours(t.target_drtn_hr_cnt), remaining=hours(t.remain_drtn_hr_cnt)
    const old=hours(prior?.target_drtn_hr_cnt)
    const durationLabel=fromXml?'Duration':'Original duration'
    const type=fromXml?'duration':'original duration'
    const limit=defaultCheckLimits.longDuration
    if(!milestone){
      if(original!==null && old!==null && original>=0 && old>=0 && (!fromXml || (original>0 && old>0)) && original!==old){
        emit('duration','changed',durationLabel+' changed',
          'The '+type+' changed from '+h(old)+' to '+h(original)+'.',
          'This change can alter the forecast without a change in actual progress.',
          'Consider comparing the scope, crew assumptions and calendar in both versions. Check what supports the revised duration.',
          matchLabel+' in both versions · Hours compared directly')
      }
      const long=[original!==null && original>limit && type+' of '+h(original),remaining!==null && remaining>limit && 'remaining duration of '+h(remaining)].filter(Boolean)
      if(long.length)emit('duration','long','Long activity duration',
        'The schedule shows '+long.join(' and ')+'.',
        'Long activities can make it harder to see how much work finished during an update.',
        'Consider tracking measurable handoffs by area or stage where practical. For continuous work, production quantities may give a clearer picture.',
        'Review threshold above '+h(limit)+' for '+type+' or remaining duration')
    }

    const words=name.replace(/_/g,' ')
    const delivery=deliveryWords.test(words) && !/\b(?:report|document|drawing|training|software|service)\s+delivery\b/i.test(words)
    const buying=delivery || purchaseWords.test(words) || /\b(procurement|purchasing|long[- ]lead)\b/i.test(wbs.replace(/_/g,' '))
    if(!buying)continue
    const event=startMilestone?forecastStart:forecastFinish
    const priorEvent=prior && prior.status_code!=='TK_Complete' && !sourceDay(prior.act_end_date) ? (startMilestone?start(prior):finish(prior)) : ''
    const shift=event && priorEvent ? calendarDayDifference(priorEvent,event) : null
    const changed=shift!==null && shift!==0
    const subject=delivery?'Delivery':'Procurement'
    const explicit=/\blong[- ]lead\b/i.test(words+' '+wbs)
    const longLead=!milestone && original!==null && daily!==null && daily>0 && original>=35*daily
    const near=delivery && event && !startMilestone ? (successors.get(id)||[]).filter(s=>start(s)<=event) : []
    if(!changed && !explicit && !longLead && !near.length && !(float!==null && float<=0)) continue
    const facts:string[]=[]
    if(changed)facts.push(subject+' moved from '+when(priorEvent)+' to '+when(event)+', '+dayCount(shift)+' '+(shift>0?'later':'earlier')+'.')
    else if(event)facts.push('The forecast date is '+when(event)+'.')
    if(longLead) facts.push(durationLabel+' is '+h(original)+' at '+h(daily)+' per day.')
    if(near.length) facts.push(near.length===1?'One linked activity starts on or before the delivery date.':near.length+' linked activities start on or before the delivery date.')
    if(float!==null && float<=0)facts.push('Total float is '+h(float)+'.')
    if(!facts.length)facts.push('The name or WBS identifies long-lead work.')
    const basis=[changed && matchLabel+' in both versions',longLead && 'At least 35 working-day equivalents',!longLead && explicit && 'Long-lead wording',near.length && 'Direct finish-to-start links by calendar date',float!==null && float<=0 && 'No positive float'].filter(Boolean)
    emit('procurement','proc',changed?subject+' moved '+(shift>0?'later':'earlier'):near.length?'Delivery handoff':longLead||explicit?'Long-lead item':'Procurement float',
      facts.join(' '),
      near.length?'Same-day or overlapping dates can leave little time for receipt and inspection.':'The time available for fabrication, shipping and site preparation depends on the supplier’s current dates.',
      near.length?'Consider checking the on-site delivery time, inspection allowance and planned start with the supplier and field team.':'Consider comparing the supplier’s latest release, fabrication and shipping dates with the required on-site date and the first linked installation.',
      basis.join(' · '),near.slice(0,4).map(s=>({code:clean(s.task_code)||s.task_id,name:clean(s.task_name),label:'Planned start '+when(start(s))})))
  }
  return out
}
