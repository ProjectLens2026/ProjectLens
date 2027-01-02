'use client'
import {useEffect, useRef} from 'react'
import {printBrand} from '../lib/printBrand'

// Only controlled report builders supply body markup. They escape all schedule,
// filter and action text at the point of insertion. No interactive UI is cloned.
export type ReportDocument = {
  title:string; project:string; version?:string; dataDate?:string
  subtitle?:string; body:string; footer?:string
}
function escape(value:string){
  return value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;')
}
function formatted(input:string){
  if(!/^\d{4}-\d\d-\d\d$/.test(input))return input
  const d=new Date(input+'T00:00:00Z')
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===input?
    new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',day:'2-digit',month:'short',year:'numeric'}).format(d):input
}
const paper=`
@page{size:letter portrait;margin:.38in .46in .48in;
 @bottom-right{content:"Page " counter(page) " of " counter(pages);font:7.5pt Arial;color:#496480}
 @bottom-left{content:"CPMreview     /     Nobel Project Management Services";font:7.5pt Arial;color:#496480}}
.crp-paper,.crp-paper *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
table.crp-paper{width:100%!important;table-layout:fixed!important;color:#102d4b;border-collapse:separate!important;border-spacing:0;overflow-wrap:anywhere;font:9pt/1.32 Arial,sans-serif;font-variant-numeric:tabular-nums;letter-spacing:normal}
.crp-paper>thead{display:table-header-group}
.crp-paper>thead>tr>th,.crp-paper>tbody>tr>td{border:0!important;background:#fff!important;vertical-align:top!important;padding:0!important;text-align:left!important;font:inherit}
.crp-paper>tbody,.crp-paper>tbody>tr,.crp-paper>tbody>tr>td{page-break-inside:auto!important;break-inside:auto!important}
.crp-paper>thead>tr>th{padding-bottom:8pt!important}
.crp-paper .crp-top{display:flex;justify-content:flex-end;align-items:center;gap:11pt;border-bottom:.7pt solid #afc4d8;padding:0 0 8pt;break-after:avoid}
.crp-top .brand{margin-right:auto}
.crp-top>div:not(.brand){font-size:8.8pt;font-weight:700;max-width:32%;padding-left:9pt;border-left:.65pt solid #cad7e4}
.crp-top small{display:block;font-size:6.8pt;font-weight:bold;letter-spacing:.55pt;color:#516980;text-transform:uppercase;margin-bottom:2pt}
.crp-paper .crp-title{font:bold 18pt/1.12 Arial;letter-spacing:-.48pt;margin:9pt 0 0;color:#0d2c4d}
.crp-paper .crp-sub{font:8.4pt/1.32 Arial;margin:3pt 0 0;color:#435e78}
.crp-paper .crp-body{color:#13314d;font:9pt/1.32 Arial,sans-serif}
.crp-body h2,.crp-body h3{font-weight:700;color:#0d2e50;break-after:avoid;break-inside:avoid}
.crp-body h2{font-size:11.5pt;line-height:1.2;letter-spacing:-.15pt;margin:10pt 0 4pt}
.crp-body h3{font-size:9.3pt;margin:5pt 0 2pt}
.crp-body p{margin:3pt 0;orphans:2;widows:2}
.crp-body table{table-layout:fixed;border-collapse:collapse;width:100%;font:8.4pt/1.24 Arial;color:#183a58}
.crp-body tr{break-inside:avoid}
.crp-body thead{display:table-header-group}
.crp-body td,.crp-body th{padding:4pt 5pt;border-bottom:.55pt solid #d6e1eb;vertical-align:top;text-align:left;white-space:normal}
.crp-body th{border-top:1.2pt solid #245689;border-bottom:.65pt solid #b9cbdc;background:#eaf1f9;font-size:7.8pt;color:#163550;font-weight:bold}
.crp-body .crp-num{text-align:right}
.crp-body .crp-muted{color:#51667d;font-size:8.1pt}
.crp-body .crp-neg{color:#ab243a;font-weight:700}
.crp-body .crp-kpis{display:flex;gap:0;align-items:stretch;margin:1pt 0 8pt;border-block:.7pt solid #c4d7ea;background:#f2f7fc;padding:6pt 0;break-inside:avoid;break-after:avoid}
.crp-body .crp-kpis>div{flex:1 1 0%;min-width:0;padding:0 8pt}
.crp-body .crp-kpis>div+div{border-left:.55pt solid #bfd2e3}
.crp-body .crp-kpis strong{font-size:15pt;color:#104e96;line-height:1.15;display:block}
.crp-body .crp-kpis span{color:#294963;display:block;font-size:7.8pt;font-weight:600;margin-top:2pt}
.crp-body .crp-break{break-before:page}
.crp-paper .crp-footer{margin-top:7pt;padding-top:5pt;color:#526a83;font-size:7.6pt;border-top:.7pt solid #b9cde0;break-inside:avoid;break-before:avoid}
`
function contents(doc:ReportDocument){
  const field=(label:string,value?:string)=>value?'<div><small>'+label+'</small>'+escape(value)+'</div>':''
  return '<table class="crp-paper" role="presentation"><thead><tr><th>'+
    '<div class="crp-top">'+printBrand+field('Project',doc.project)+field('Schedule version',doc.version)+
    field('Data date',doc.dataDate&&formatted(doc.dataDate))+'</div>'+
    '<div class="crp-title">'+escape(doc.title)+'</div>'+
    (doc.subtitle?'<div class="crp-sub">'+escape(doc.subtitle)+'</div>':'')+
    '</th></tr></thead><tbody><tr><td><div class="crp-body">'+doc.body+'</div>'+
    (doc.footer?'<div class="crp-footer">'+escape(doc.footer)+'</div>':'')+
    '</td></tr></tbody></table>'
}
export function reportHTML(doc:ReportDocument){
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
    '<title>'+escape([doc.project,doc.title,'CPMreview'].filter(Boolean).join(' · '))+'</title>'+
    '<style>body{margin:0;background:white}@media screen{body{max-width:8.5in;margin:auto;padding:20px}}'+paper+'</style></head><body>'+
    contents(doc)+'</body></html>'
}

// Put the active report directly under body. Some mobile system print sheets
// print the top page even when a web app has requested printing of a subframe.
const nativeStyle=`
[data-crp-document]{display:none!important}
@media print{
  html:has(body[data-crp-print]),body[data-crp-print]{display:block!important;margin:0!important;padding:0!important;height:auto!important;overflow:visible!important;background:white!important}
  body[data-crp-print]>:not([data-crp-document]){display:none!important}
  body[data-crp-print]>[data-crp-document]{display:block!important;position:static!important;width:100%!important;margin:0!important;padding:0!important;background:white!important}
  body[data-crp-extra]>[data-crp-document="base"]{display:none!important}
}
`
function mount(doc:ReportDocument,kind:'base'|'choice'){
  const node=document.createElement('article')
  node.setAttribute('data-crp-document',kind)
  node.setAttribute('aria-hidden','true')
  node.innerHTML='<style>'+nativeStyle+paper+'</style>'+contents(doc)
  document.body.appendChild(node)
  document.body.setAttribute('data-crp-print','')
  if(kind==='choice')document.body.setAttribute('data-crp-extra','')
  return ()=>{
    node.remove()
    if(!document.body.querySelector('[data-crp-document="choice"]'))document.body.removeAttribute('data-crp-extra')
    if(!document.body.querySelector('[data-crp-document]'))document.body.removeAttribute('data-crp-print')
  }
}
let cleanup:(()=>void)|null=null
export function openReport(doc:ReportDocument){
  if(typeof window==='undefined')return
  cleanup?.()
  const remove=mount(doc,'choice')
  const original=document.title
  document.title=[doc.project,doc.title,'CPMreview'].filter(Boolean).join(' - ')
  const close=()=>{
    window.removeEventListener('afterprint',close)
    window.removeEventListener('pagehide',close)
    window.removeEventListener('pointerdown',close,true)
    document.title=original
    remove()
    cleanup=null
  }
  cleanup=close
  window.addEventListener('afterprint',close)
  window.addEventListener('pagehide',close)
  window.addEventListener('pointerdown',close,true)
  try{window.print()}catch{
    close()
    window.alert('Unable to open the print dialog. Use Print in your browser for the current report.')
  }
}

// Mount the default selection before the OS asks for a print snapshot. Never
// depend on an asynchronous React state update during beforeprint.
export function NativeReport({document:doc}:{document:ReportDocument|(()=>ReportDocument)}){
  const active=useRef<(()=>void)|null>(null)
  useEffect(()=>{
    active.current?.()
    active.current=mount(typeof doc==='function'?doc():doc,'base')
    return ()=>{active.current?.();active.current=null}
  },[doc])
  useEffect(()=>()=>{cleanup?.()},[])
  return null
}
