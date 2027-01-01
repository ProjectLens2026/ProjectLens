import type { Audience, BriefFinding, BriefInput } from './meetingTypes'
import type { TrackerRow } from './projectTracker'
import { buildTracker, candidate, days, displayDate, normalizeCode, trackerTasks } from './projectTracker'

type Rows=Map<string,TrackerRow>
const name=(r:TrackerRow)=>r.t.task_name?.trim()||r.code||'Unnamed activity'
const id=(r:TrackerRow)=>r.t.task_id
const label=(r:TrackerRow)=>r.code||name(r)
const date=(iso:string)=>iso ? displayDate(iso).replace(/\d\d$/,iso.slice(0,4)) : '—'
const group=(r:TrackerRow)=>['Whole project','Shared','Unassigned'].includes(r.phase)?r.area:r.phase
const severity=(r:TrackerRow)=>r.tf??Infinity
const nsort=new Intl.Collator('en',{numeric:true}).compare
const short=(s:string,n=54)=>s.length>n?s.slice(0,n-1).trim()+'…':s
const title=(r:TrackerRow)=>short(name(r).replace(/(\d)k[vV]\b/g,'$1 kV').replace(/\bOH RI\b/i,'overhead rough-in'))
const material=(r:TrackerRow)=>{
  const match=name(r).match(/\bdelivery of (.+?)(?:\s+[-–—|]\s+.*)?$/i)
  return match?short(match[1],32):''
}
const role=(r:TrackerRow):Audience=>r.area==='OFCI'?'client':r.area==='Construction'?'sub':'gc'
const owner=(audience:Audience)=>({gc:'GC project manager',sub:'Trade lead',client:'Client representative'})[audience]
const series=(items:string[])=>items.length<=2?items.join(' and '):items.slice(0,2).join(', ')+' and '+(items.length-2)+' more'
const lexical=(r:TrackerRow)=>r.unique?'code:'+r.code:'task:'+id(r)
const refShift=(r:TrackerRow)=>r.bl.match==='Matched'&&!r.bl.typeChanged?r.bl.deltaEvent:null
const issue=(r:TrackerRow)=>r.area==='Schedule issues'||/\b(?:RFI|fragnet|change order|delay letter)\b/i.test(name(r))

// Match only the numbering system already present on the linked activities.
// A phase range is distinct from an activity ID, a drawing number or an RFI number.
function phaseScope(text:string,linked:TrackerRow[]) {
  const phases=Array.from(new Set(linked.map(r=>r.phase))).sort(nsort)
  if(phases.length<2)return
  const parts=phases.map(s=>normalizeCode(s).match(/^(.+?)[ #_-]*(\d{1,4})$/))
  const prefix=parts[0]?.[1]
  if(!prefix||parts.some(p=>p?.[1]!==prefix))return
  const escaped=prefix.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
  const marker='(?:'+escaped+')S?[ #_-]*'
  const token=new RegExp('(?:^|[^A-Z0-9])'+marker+'(\\d{1,4})(?![A-Z0-9])','g')
  const more=new RegExp('^\\s*(-|TO\\b|THROUGH\\b|AND\\b|,|&|/)\\s*(?:'+marker+')?(\\d{1,4})(?![A-Z0-9])')
  const normalized=normalizeCode(text)
  const included=new Set<number>()
  for(const found of Array.from(normalized.matchAll(token))){
    let from=Number(found[1]),rest=normalized.slice((found.index||0)+found[0].length)
    included.add(from)
    for(let m=more.exec(rest);m;m=more.exec(rest)){
      const to=Number(m[2])
      if(['-','TO','THROUGH'].includes(m[1])){
        if(from>to||to-from>500)return
        for(let n=from;n<=to;n++)included.add(n)
      }else included.add(to)
      rest=rest.slice(m[0].length)
      from=to
    }
  }
  const stated=phases.filter((_,i)=>included.has(Number(parts[i]![2])))
  if(!stated.length||stated.length===phases.length)return
  const extra=phases.filter(s=>!stated.includes(s))
  const range=(labels:string[])=>{
    const numbers=labels.map(p=>Number(p.match(/\d+$/)?.[0]))
    if(labels.length<3||!numbers.every((n,i)=>n===numbers[0]+i))return series(labels)
    return labels[0]+'–'+labels[labels.length-1].match(/\d+$/)?.[0]
  }
  return {stated:range(stated),extra,range:range(phases)}
}

// This is a short, inspectable path, not proof of delay causation. Keep assumptions
// on the conservative side: no gaps, missing links, fabricated hops or cycles.
function scopePath(source:TrackerRow,extras:TrackerRow[],lookup:Rows) {
  const hints=new Set(extras.map(id))
  const allowed=(r:TrackerRow)=>r.succs.filter(e=>candidate(e)&&e.type==='FS'&&e.lag===0)
    .map(e=>lookup.get(e.id)).filter((s):s is TrackerRow=>!!s&&!s.complete)
  const candidates=allowed(source).filter(r=>hints.has(id(r))).sort((a,b)=>nsort(b.phase,a.phase))
  const seen=new Set([id(source)])
  const queue:TrackerRow[][]=[]
  const enqueue=(path:TrackerRow[],r:TrackerRow)=>{
    if(queue.length>=800||seen.has(id(r)))return
    seen.add(id(r));queue.push([...path,r])
  }
  for(const r of candidates)enqueue([source],r)
  for(let i=0;i<queue.length;i++){
    const path=queue[i],last=path[path.length-1]
    const next=allowed(last).filter(x=>x.phase===path[1].phase)
      .sort((a,b)=>severity(a)-severity(b)||nsort(a.code,b.code))
    if(last.milestone){
      // A same-day milestone pair often captures both internal readiness and turnover.
      const pair=next.find(r=>r.milestone&&r.event&&r.event===last.event&&!path.includes(r))
      return pair?[...path,pair]:path
    }
    if(path.length<10)for(const row of next)enqueue(path,row)
  }
  return undefined
}

function scope(source:TrackerRow,lookup:Rows) {
  const linked=Array.from(new Set(source.succs.map(s=>lookup.get(s.id)).filter((r):r is TrackerRow=>!!r&&r.delivery)))
    .sort((a,b)=>nsort(a.phase,b.phase)||nsort(a.code,b.code))
  const mapping=phaseScope(name(source),linked)
  if(!mapping)return
  const extras=linked.filter(r=>mapping.extra.includes(r.phase))
  const number=name(source).match(/\bRFI\s*[-#:]?\s*([A-Z]*\d[\w.-]*)/i)?.[1]?.replace(/[.]$/,'')
  const topic=number?'RFI '+number:label(source)
  const common=material(linked[0])
  const supplied=common&&linked.every(r=>material(r)===common)?common:'Delivery'
  const who=series(mapping.extra)
  return {
    title:topic+' · '+supplied+' release',group:mapping.range,
    question:'Why '+(mapping.extra.length===1?'is ':'are ')+who+' linked to '+(number?'this RFI':topic)+'?',
    detail:'The issue title names '+mapping.stated+'. '+linked.length+' '+(supplied==='Delivery'?'':supplied.toLowerCase()+' ')+'deliveries are linked.',
    flag:'Check scope',tone:'orange' as const,linked,checkIds:extras.map(id),path:scopePath(source,extras,lookup),
    request:'Marked-up scope and a release date for each affected phase.',
    action:'Confirm whether '+topic+' applies to '+who+'. Provide the release dates or correct the schedule links.'
  }
}

// Compare predecessor sets using normalized, unique activity codes. Internal P6
// task IDs are local to each XER. Unknown endpoints cannot establish a change.
function relationshipChanges({reference,comparison,tracker}:BriefInput,lookup:Rows){
  const changes=new Map<string,string>()
  if(!comparison||!reference?.traceRelationships?.length||!tracker.rows.some(r=>r.preds.length))return changes
  const prior=new Map<string,string>(),seen=new Set<string>(),duplicate=new Set<string>()
  for(const t of trackerTasks(reference)){
    const code=normalizeCode(t.task_code)
    if(seen.has(code))duplicate.add(code)
    prior.set(t.task_id,code)
    seen.add(code)
  }
  const before=new Map<string,Set<string>>(),unknown=new Set<string>()
  const rel=(code:string,type:string,lag:number)=>JSON.stringify([code,type,lag])
  for(const e of reference.traceRelationships){
    const to=e.task_id,code=prior.get(e.pred_task_id)
    const type=normalizeCode(e.pred_type).replace(/^PR_/,'')
    if(!code||duplicate.has(code)||!/^[FS][FS]$/.test(type)||!String(e.lag_hr_cnt??'').trim()||!Number.isFinite(Number(e.lag_hr_cnt))){
      unknown.add(to);continue
    }
    if(!before.has(to))before.set(to,new Set())
    before.get(to)!.add(rel(code,type,Number(e.lag_hr_cnt)))
  }
  for(const row of tracker.rows){
    const to=row.bl.task?.task_id
    if(!to||row.bl.match!=='Matched'||unknown.has(to)||!row.unique)continue
    if(row.preds.some(e=>!lookup.get(e.id)?.unique||!/^[FS][FS]$/.test(e.type)||!Number.isFinite(e.lag)))continue
    const old=before.get(to)||new Set<string>()
    const now=new Set(row.preds.map(e=>rel(lookup.get(e.id)!.code,e.type,e.lag)))
    const added=Array.from(now).filter(k=>!old.has(k)),removed=Array.from(old).filter(k=>!now.has(k))
    const sample=(links:string[],prefix:string)=>{
      if(!links.length)return ''
      const [code,type,hours]=JSON.parse(links.sort()[0]) as [string,string,number]
      return prefix+' '+short(code,25)+' '+type+(hours===0?'':' '+hours+' h')
    }
    if(added.length||removed.length)changes.set(id(row),added.length+' added, '+removed.length+' removed · '+
      [sample(removed,'−'),sample(added,'+')].filter(Boolean).join(' · '))
  }
  return changes
}

const flagFor=(r:TrackerRow,fallback:string)=>r.tf!==null&&r.tf<=5
  ? {flag:String(r.tf).replace('-', '−')+' d float',tone:r.tf<=0?'red' as const:'orange' as const}
  : {flag:fallback,tone:'blue' as const}

function startQuestion(row:TrackerRow,lookup:Rows) {
  const prior=Array.from(new Set(row.preds.map(e=>lookup.get(e.id)).filter((s):s is TrackerRow=>!!s)))
  const resolved=prior.filter(issue).sort((a,b)=>b.finish.localeCompare(a.finish))[0]
  if(resolved){
    const fact=resolved.finish?label(resolved)+' finished '+date(resolved.finish):label(resolved)+' is complete'
    return {kind:'release',question:'Is there an open RFI or a field restriction?',
      detail:fact+'. No start was recorded.',request:'Area release or a documented hold and the revised start date.',
      action:'Check whether '+label(resolved)+' still affects this work. Confirm area release and record the actual or planned start.'}
  }
  const events=prior.map(r=>r.finish||(r.milestone?r.start:''))
  const last=events.length&&events.every(Boolean)?' by '+date(events.sort().pop()!):''
  const detail=prior.length===1?'The predecessor was complete':prior.length===2?'Both predecessors were complete':'All predecessors were complete'
  const work=/install/i.test(name(row))?'installation':'work'
  return {kind:'start',question:'Has '+work+' started? If not, what is the hold?',
    detail:detail+last+'. No start recorded.',request:'Actual start date or a crew commitment and details of any hold.',
    action:'Verify the start of '+name(row)+'. Record actual progress or identify the hold, responsible party and new start date.'}
}

function deliveryQuestion(row:TrackerRow,lookup:Rows){
  const next=row.succs.filter(s=>s.type==='FS').map(s=>lookup.get(s.id))
    .filter((r):r is TrackerRow=>!!r&&!r.complete&&!!r.start&&!r.t.act_start_date)
    .sort((a,b)=>a.start.localeCompare(b.start)||Number(/install/i.test(name(b)))-Number(/install/i.test(name(a))))[0]
  const vendorName=material(row)
  const shortSubject=vendorName&&next&&vendorName.toLowerCase()===name(next).split(/\s/)[0].toLowerCase()+'s'?vendorName.slice(0,-1):vendorName
  const gap=next?days(next.start,row.finish):null
  const detail=next?(/install/i.test(name(next))?'Installation':short(name(next),36))+' is scheduled for '+
    (gap===1?'the next day, ':'')+date(next.start)+'.':row.finish?'Scheduled delivery is '+date(row.finish)+'.':'No delivery finish is recorded.'
  return {gap,title:shortSubject?shortSubject+' delivery':title(row),detail,
    question:row.finish?'Can the vendor confirm delivery on '+date(row.finish)+'?':'When can the vendor commit to delivery?',
    request:'Written vendor confirmation and an agreed unloading plan.',
    action:'Confirm the supplier date and unloading arrangements for '+name(row)+(next?'. Check readiness for '+label(next)+' on '+date(next.start):'')+'.'}
}

type Proposal=Pick<BriefFinding,'question'|'detail'|'request'|'action'> & Partial<BriefFinding>
type Ranked={finding:BriefFinding;score:number}
const priority=(a:Ranked,b:Ranked)=>{
  const left=a.finding.row,right=b.finding.row
  const earliest=(left.event||'9999').localeCompare(right.event||'9999')
  // For turnover planning surface the first affected milestone in the sequence.
  return b.score-a.score||(a.finding.kind==='milestone'&&b.finding.kind==='milestone'?earliest:0)||
    severity(left)-severity(right)||earliest||nsort(a.finding.key,b.finding.key)
}

// Stable, repeatable suggestions. A new upload changes the facts, never the
// identity of an activity in the source file. No company labels or target dates.
export function meetingFindings(input:BriefInput):BriefFinding[] {
  const {tracker,comparison,reference}=input
  const {rows,dd}=tracker
  const lookup=new Map(rows.map(r=>[id(r),r]))
  const changes=relationshipChanges(input,lookup)
  const points:Ranked[]=[]
  const scopeLinks=new Set<string>()
  const add=(row:TrackerRow,kind:string,audience:Audience,score:number,proposal:Proposal)=>{
    points.push({score,finding:{
      row,kind,key:kind+':'+lexical(row),title:title(row),group:group(row),audience,owner:owner(audience),
      ...flagFor(row,'Review'),...proposal
    }})
  }
  const scopes=new Set<string>()
  for(const r of rows){
    if(r.complete||!issue(r))continue
    const found=scope(r,lookup)
    if(!found)continue
    found.linked.forEach(t=>scopeLinks.add(id(t)))
    scopes.add(id(r))
    add(r,'scope','gc',110,found)
  }
  const hasLinks=rows.some(r=>r.preds.length||r.succs.length)
  for(const r of rows){
    if(scopes.has(id(r)))continue
    const delta=comparison?refShift(r):null
    const later=delta!==null&&delta<0
    const near=severity(r)<=5,critical=severity(r)<=0
    const until=days(r.event,dd),soon=until!==null&&until<=21
    const open=!r.complete
    const successors=r.succs.map(e=>lookup.get(e.id)).filter((x):x is TrackerRow=>!!x)
    if(!r.unique||comparison&&r.bl.match==='Ambiguous'){
      add(r,'logic','gc',58,{question:'Which activity ID should be used to track this work?',
        detail:'A missing or duplicate ID prevents a unique comparison.',flag:'Check ID',tone:'orange',
        request:'A unique activity ID and the matching reference ID.',action:'Reconcile the activity ID with the reference file.'})
      continue
    }
    if(open&&r.preds.some(l=>!l.task)){
      add(r,'logic','gc',critical?83:51,{question:'Which activity or external project supplies the missing link?',
        detail:'At least one predecessor is missing from this file.',flag:'Missing link',tone:'orange',
        request:'The full logic tie or external schedule reference.',action:'Locate the unresolved predecessor and verify the activity dates.'})
    }else if(open&&(r.succs.some(s=>s.type==='FS'&&s.task?.status_code==='TK_Complete')||r.status==='Not started'&&!!r.t.act_start_date)){
      const complete=r.succs.find(s=>s.type==='FS'&&s.task?.status_code==='TK_Complete')?.task
      add(r,'progress','gc',critical?87:72,{question:'Which progress record or logic tie needs correction?',
        detail:complete?'Finish-to-start successor '+(complete.task_code||complete.task_name)+' shows complete while this activity remains open.':'An actual start is recorded against a task marked not started.',
        flag:'Check status',tone:'orange',request:'Dated field records and corrected progress or schedule logic.',
        action:'Confirm site progress, actual dates and the sequence for '+label(r)+'.'})
    }else if(open&&issue(r)){
      const links=r.succs.length,possible=r.succs.filter(candidate).length
      add(r,'issue','gc',critical?78:48,{question:'Which work is on hold, and what is needed for release?',
        detail:!links?'No successor links are recorded.':possible?
          possible+' of '+links+' successor links may affect downstream dates.':'No driving successor is evident in the available logic.',
        request:'Issue record, release date and the affected path to a milestone.',
        action:'Verify scope, remaining hold and release dates. Confirm any effect on the linked milestones.'})
    }else if(open&&r.delivery&&(later||near||soon||r.ready||!r.finish)){
      const {gap,...delivery}=deliveryQuestion(r,lookup)
      const tight=gap!==null&&gap<=1
      const duplicate=scopeLinks.has(id(r))
      add(r,'delivery',r.area==='OFCI'?'client':'gc',duplicate?55:tight&&near?(r.area==='OFCI'?99:97):tight||near?81:62,
        {...delivery,...flagFor(r,later?Math.abs(delta!)+' d later':'Verify date')})
    }else if(open&&r.milestone&&(later||near||soon||!r.event)){
      const turnover=successors.some(t=>t.area==='Closeout')&&successors.every(t=>t.milestone||t.area==='Closeout')||
        /\b(handover|turnover|substantial completion|final completion)\b/i.test(name(r))
      const high=turnover&&later&&critical
      add(r,'milestone','gc',high?96:later&&critical?84:soon?77:57,{
        question:later?'How much time can the GC recover before '+(turnover?'turnover':'this milestone')+'?':
          'Which activities or decisions need attention before this milestone?',
        detail:later?date(r.base)+' → '+date(r.event)+' ('+Math.abs(delta!)+' calendar days later).':
          r.event?'Scheduled for '+date(r.event)+'.':'No milestone date is recorded.',
        ...(later?{flag:Math.abs(delta!)+' d later',tone:'red'}:flagFor(r,'Check date')),
        request:'Current driving path, recovery options and a supported milestone date.',
        action:'Review the driving sequence for '+name(r)+' and document the achievable date and recovery steps.'})
    }else if(open&&!r.milestone&&r.ready&&!r.t.act_start_date){
      const question=startQuestion(r,lookup)
      const field=r.area==='Construction'
      const score=(critical&&field&&soon?(question.kind==='release'?93:101):critical?82:soon?69:46)
      add(r,question.kind,role(r),score,{...question,...flagFor(r,'Check start')})
    }else if(open&&!r.milestone&&hasLinks&&(!r.preds.length||!r.succs.length)){
      add(r,'logic','gc',near?69:45,{question:'Is this an intended schedule boundary or a missing dependency?',
        detail:!r.preds.length?'No predecessor is recorded.':'No successor is recorded.',flag:'Check logic',tone:'orange',
        request:'Confirmed logic ties or a documented exception.',action:'Confirm missing dependencies or document the schedule boundary.'})
    }else if(open&&(critical||soon||later||!r.event)){
      const late=until!==null&&until<0
      add(r,'float',role(r),critical&&soon?79:critical?66:late?61:39,{
        question:late?'What progress has been made since the scheduled finish?':'What must be ready to meet this finish?',
        detail:r.event?'Finish '+date(r.event)+(later?' · '+Math.abs(delta!)+' calendar days later than the reference.':'.'):'No finish is recorded.',
        ...flagFor(r,late?'Past due':later?Math.abs(delta!)+' d later':'Check finish'),
        request:'Field status, open blockers and the expected finish.',
        action:'Verify remaining work and agree on the achievable finish for '+label(r)+'.'})
    }
    if(!comparison)continue
    if(r.bl.match==='New ID'){
      add(r,'new','gc',34,{question:'Is this new scope, a replacement or a changed activity ID?',
        detail:'This activity ID is absent from the comparison schedule.',flag:'New ID',tone:'blue',
        request:'Change record or old-to-new ID mapping.',action:'Verify the scope and supporting record for '+label(r)+'.'})
    }
    const duration=r.bl.durationChange
    if(r.bl.match==='Matched'&&!r.bl.typeChanged&&duration){
      const estimated=r.assumedHours||r.bl.assumedHours
      add(r,'change','gc',Math.abs(duration)>=10?52:29,{question:'What supports the revised original duration?',
        detail:r.bl.duration+' → '+r.duration+' working days.'+(estimated?' Some values use an assumed 8-hour day.':''),
        flag:'Duration',tone:'blue',request:'Production rates, crew plan or updated vendor schedule.',
        action:'Verify the duration change against the supporting record and activity calendar.'})
    }
    const detail=changes.get(id(r))
    if(detail)add(r,'relationship','gc',critical?53:33,{question:'Why did the predecessor relationships change?',detail,
      flag:'Logic change',tone:'blue',request:'Before-and-after relationships and the reason for the revision.',
      action:'Verify revised predecessor links and any resulting effect on the milestone path.'})
  }
  const missing=tracker.absent.filter(a=>a.from==='Baseline')
  if(comparison&&reference&&missing.length){
    const old=buildTracker({analysis:reference,tasks:missing.map(m=>m.task),network:new Map(),plan:{label:'Project',names:['Whole project']}})
    old.rows.forEach((r,i)=>add({...r,phase:missing[i].phase},'removed','gc',r.milestone?74:50,{
      removed:true,question:'Was the activity removed, renamed or replaced?',
      detail:'This reference ID is missing from the selected schedule.',flag:'Missing ID',tone:'orange',
      request:'A documented scope change or replacement activity ID.',action:'Reconcile '+label(r)+' with the current schedule.'}))
  }
  // Take the strongest example of each issue before filling the preview with
  // repeated items. Keep the entire ranked list for drill-down and filtering.
  points.sort(priority)
  const featured:BriefFinding[]=[],other:BriefFinding[]=[],kinds=new Set<string>(),activities=new Set<string>()
  for(const {finding:f} of points){
    const key=lexical(f.row)
    if(featured.length<5&&!kinds.has(f.kind)&&!activities.has(key)){
      featured.push(f);kinds.add(f.kind);activities.add(key)
    }else other.push(f)
  }
  return [...featured,...other]
}
