import {printBrand} from './printBrand'
import {printReport} from './printReport'

// Each caller passes only printable fields from its current filtered results.
// Do not clone interactive panels, internal notes, hidden pages or navigation.
export type SheetItem = {title:string; meta?:string; text?:string}
export type ProjectSheet = {
  title:string
  project:string
  context:string[]
  sections:Array<{heading:string; entries:SheetItem[]; empty?:string}>
}

let serial=0
export function printProjectSheet(sheet:ProjectSheet){
  if(typeof document==='undefined')return
  const host=document.createElement('div')
  host.hidden=true
  host.id='cpm-project-sheet-'+(++serial)
  const put=(parent:HTMLElement,tag:string,style:string,content?:string)=>{
    const node=document.createElement(tag)
    node.style.cssText=style
    if(content)node.textContent=content
    parent.appendChild(node)
    return node
  }
  const report=put(host,'div','font:10pt/1.42 Arial,sans-serif;color:#173551;overflow-wrap:anywhere;white-space:pre-wrap')
  const header=put(report,'div','break-inside:avoid;break-after:avoid')
  const strip=put(header,'div','display:flex;justify-content:space-between;align-items:center;gap:15pt;border-bottom:.7pt solid #bdcddc;padding:0 0 8pt')
  strip.insertAdjacentHTML('afterbegin',printBrand)
  const project=put(strip,'div','font-size:9pt;color:#102c48;font-weight:bold;padding-left:12pt;border-left:.65pt solid #cfdae4')
  put(project,'small','display:block;font-size:6.7pt;color:#506983;letter-spacing:.58pt;margin-bottom:2pt','PROJECT')
  put(project,'span','',sheet.project)
  put(header,'h1','margin:10pt 0 4pt;font-size:19pt;letter-spacing:-.55pt;color:#102c48;font-weight:bold;line-height:1.12',sheet.title)
  const muted='margin:2pt 0;color:#435e77;font-size:9pt'
  for(const line of sheet.context)if(line)put(header,'p',muted,line)
  for(const section of sheet.sections){
    put(report,'h2','margin:12pt 0 1pt;padding:5pt 6pt;font-size:10pt;color:#112f4f;background:#eaf1f8;border-top:1.4pt solid #174c83;border-bottom:.65pt solid #b5c7d7;font-weight:bold;break-after:avoid',section.heading)
    if(!section.entries.length)put(report,'p',muted,section.empty||'No matching items.')
    for(const item of section.entries){
      // Do not trap lengthy notes inside a single page or a fixed-height row.
      const entry=put(report,'div','border-bottom:0.6pt solid #dbe4ed;padding:6pt;'+
        (item.title.length+(item.meta?.length||0)+(item.text?.length||0)<750?'break-inside:avoid':''))
      put(entry,'h3','margin:0;font-size:10pt;font-weight:bold;break-after:avoid',item.title)
      if(item.meta)put(entry,'p',muted+';break-after:avoid',item.meta)
      if(item.text)put(entry,'p','margin:2pt 0 0;color:#152c42;orphans:2;widows:2',item.text)
    }
  }
  document.body.appendChild(host)
  try{
    // printReport takes an isolated snapshot synchronously before the dialog opens.
    printReport(host.id,{title:[sheet.project,sheet.title].join(' - '),footerLabel:'CPMreview'})
  }finally{host.remove()}
}
