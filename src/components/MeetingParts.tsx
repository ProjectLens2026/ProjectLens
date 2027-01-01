import type {ReactNode} from 'react'
import {ArrowLeft, Building2, HardHat, ContactRound, Info} from 'lucide-react'
import type {Audience,BriefTone} from '@/lib/meetingTypes'

export const party={gc:'General contractor',sub:'Subcontractor',client:'Client'}
export function Back({onClick}:{onClick:()=>void}){
  return <button className="back" onClick={onClick}><ArrowLeft size={16}/>Meeting brief</button>
}
export function Role({audience,short=false}:{audience:Audience;short?:boolean}){
  const Icon={gc:Building2,sub:HardHat,client:ContactRound}[audience]
  return <span className={'role '+({gc:'blue',sub:'orange',client:'teal'}[audience])}>
    <Icon size={16}/>{short&&audience==='gc'?'GC':party[audience]}</span>
}
export function Pill({tone,children}:{tone:BriefTone;children:ReactNode}){
  return <span className={'pill '+tone}>{children}</span>
}
export function Foot({text,other}:{text:ReactNode;other:ReactNode}){
  return <div className="foot"><span><Info size={15}/>{text}</span><b>{other}</b></div>
}
