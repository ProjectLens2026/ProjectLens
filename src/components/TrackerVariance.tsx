import {displayDate as date, type TrackerRow} from '@/lib/projectTracker'

export type ReferenceKey='bl'|'ls'
export const shift=(n:number|null)=>n===null?'—':!n?'No change':Math.abs(n)+' day'+(Math.abs(n)===1?'':'s')+(n<0?' later':' earlier')
export const shiftClass=(n:number|null)=>n===null?'':n<0?'pt-bad':n>0?'pt-good':''
export const changes:Record<string,(r:TrackerRow,ref:ReferenceKey)=>boolean>={
  'Any date change':(r,k)=>!!r[k].deltaStart||!!r[k].deltaFinish,
  'Starts later':(r,k)=>(r[k].deltaStart??0)<0,
  'Finishes later':(r,k)=>(r[k].deltaFinish??0)<0,
  'Starts earlier':(r,k)=>(r[k].deltaStart??0)>0,
  'Finishes earlier':(r,k)=>(r[k].deltaFinish??0)>0,
  'Duration changed':(r,k)=>!!r[k].durationChange,
  'WBS changed':(r,k)=>r[k].wbsChange==='Changed',
  'Name changed':(r,k)=>r[k].renamed,
  'Type changed':(r,k)=>r[k].typeChanged,
  'New ID':(r,k)=>r[k].match==='New ID',
  'Ambiguous ID':(r,k)=>r[k].match==='Ambiguous',
  'Dates unchanged':(r,k)=>(r[k].deltaStart===0||r[k].deltaFinish===0)&&r[k].start===r.start&&r[k].finish===r.finish&&!r[k].typeChanged,
}
export function DateCell({row:r,reference:k,field,compare}:{row:TrackerRow;reference:ReferenceKey;field:'start'|'finish';compare:boolean}){
  const prev=r[k],n=field==='start'?prev.deltaStart:prev.deltaFinish
  if(!r[field]&&!prev[field])return <td>—</td>
  return <td className="pt-dcell"><strong>{date(r[field])}</strong>
    {compare&&<><small>{k==='bl'?'BL':'Prev'} · {date(prev[field])}</small>
      <small className={shiftClass(n)}>{prev.match==='Matched'?shift(n):prev.match}</small></>}</td>
}
