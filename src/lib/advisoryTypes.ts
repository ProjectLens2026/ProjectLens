export type Advice = {
  key:string
  group:'logic'|'progress'|'sequence'|'float'|'duration'|'procurement'|'dates'
  id:string
  code:string
  name:string
  section:string
  title:string
  evidence:string
  why:string
  suggestion:string
  basis:string
  links?:{code:string;name:string;label:string}[]
}
export type Metric = {label:string;value:string;basis:string;suggestion:string;ids:string[]}
