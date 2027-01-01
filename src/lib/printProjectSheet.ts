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
  const header=put(report,'div','border-bottom:2pt solid #1760c2;padding-bottom:8pt;break-inside:avoid;break-after:avoid')
  put(header,'strong','color:#175eb6;font-size:11pt','CPMreview   /   '+sheet.project)
  put(header,'h1','margin:3pt 0;font-size:19pt;font-weight:bold;line-height:1.25',sheet.title)
  const muted='margin:2pt 0;color:#49627a;font-size:9pt'
  for(const line of sheet.context)if(line)put(header,'p',muted,line)
  for(const section of sheet.sections){
    put(report,'h2','margin:12pt 0 1pt;font-size:12pt;color:#1456a5;font-weight:bold;break-after:avoid',section.heading)
    if(!section.entries.length)put(report,'p',muted,section.empty||'No matching items.')
    for(const item of section.entries){
      // Do not trap lengthy notes inside a single page or a fixed-height row.
      const entry=put(report,'div','border-bottom:0.6pt solid #cfdae5;padding:6pt 0;'+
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
