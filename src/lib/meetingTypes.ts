import type {TrackerRow,Tracker} from './projectTracker'
import type {ActionFields} from './teamActions'
import type {DashboardSource} from '../components/ProjectTracker'

export type Audience='gc'|'sub'|'client'
export type BriefTone='orange'|'red'|'blue'|'teal'|'violet'
export type BriefFinding={
  key:string; row:TrackerRow; audience:Audience; title:string; group:string
  question:string; detail:string; flag:string; tone:BriefTone
  request:string; action:string; owner:string; kind:string
  // Uniquely matched schedule successors and those needing scope confirmation.
  linked?:TrackerRow[]; checkIds?:string[]
  // Links below must be supported by the selected schedule. Never infer responsibility.
  path?:TrackerRow[]
  // Missing current activities have no editable task and must never be linked to actions.
  removed?:boolean
}
export type BriefInput={reference?:import('./xerParser').XERAnalysis; tracker:Tracker; comparison:boolean; referenceLabel:string; versionLabel:string}
export type BriefResponse=ActionFields & {carry:boolean; savedAt:string; by?:string}
export type BriefMeeting={provider:'teams'|'zoom';joinUrl:string;start:string;duration:number;title:string;uid:string;createdAt:string}
export type BriefDraft={
  meeting?:BriefMeeting
  date:string; picked:string[]; assigned:Record<string,Audience>; responses:Record<string,BriefResponse>
  overrides:Record<string,{question:string;request:string}>
}
export type BriefProps={
  priorMeeting?:BriefMeeting
  p:DashboardSource
  input:BriefInput
  draft:BriefDraft
  exit:()=>void
  open:(r:TrackerRow)=>void
  evidence:(item:BriefFinding)=>void
  update:(changes:Partial<BriefDraft>)=>Promise<boolean>
  saveAction:(item:BriefFinding,fields:ActionFields,carry:boolean)=>Promise<boolean>
}
