// =============================================================================
// src/lib/printReport.ts
// =============================================================================
// One shared print path for every CPMreview report. Instead of window.print()
// (which inherits the app shell, the tangled global @media print rules, and the
// browser's own header/URL banner), this renders ONLY the report node into a
// clean isolated document and prints that.
//
// Result, identical for every report that uses it:
//   • no browser "CPMreview — …/URL" header banner
//   • no app sidebar / toolbar / shell interference
//   • no blank first page
//   • our own footer with page numbers (kept), no URL/date browser line
//
// Usage from any report:
//   import { printReport } from '@/lib/printReport'
//   <button onClick={() => printReport('my-print-area', { title: 'X Report' })}>
//   ...and give the printable container  id="my-print-area".
// =============================================================================

interface PrintOptions {
  /** Document title (used as the PDF's default filename in most browsers). */
  title?: string
  /** Show a page-number footer ("Page X of Y"). Default true. */
  pageNumbers?: boolean
  /** Optional small left-footer label (e.g. a report number). No URL/date. */
  footerLabel?: string
}

export function printReport(areaId: string, opts: PrintOptions = {}): void {
  if (typeof window === 'undefined') return
  const source = document.getElementById(areaId)
  if (!source) {
    // fall back to normal print rather than doing nothing
    window.print()
    return
  }

  const { title = 'Schedule Review Report', pageNumbers = true, footerLabel = '' } = opts

  // Collect the page's own styles so Tailwind classes render identically in
  // the isolated document (link tags + inline <style>).
  let headStyles = ''
  document.querySelectorAll('link[rel="stylesheet"], style').forEach(node => {
    headStyles += node.outerHTML
  })

  // Lock every exported report to US Letter portrait.  The previous print path
  // left page size to the browser, which could produce different scaling / margins
  // between pages and printers.  Keep all printable geometry owned here.
  const label = !footerLabel || footerLabel === 'CPMreview' ? 'CPMreview     /     Nobel Project Management Services' : footerLabel
  const footerCss = pageNumbers
    ? `@page { size: Letter portrait; margin: 0.48in 0.52in 0.58in 0.52in; }
       @page { @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 7.5pt Arial; color: #586e82; } }
       ${label ? `@page { @bottom-left { content: ${JSON.stringify(label).replace(/</g,'\\\\3c ')}; font: 7.5pt Arial; color: #586e82; } }` : ''}`
    : `@page { size: Letter portrait; margin: 0.5in; }`

  const printCss = `
    * { box-sizing: border-box !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    html, body { width: 100% !important; height: auto !important; overflow: visible !important; margin: 0 !important; padding: 0 !important; background: #fff !important; color: #111827 !important; }
    #__print_root { max-width: none !important; width: 100% !important; min-width: 0 !important; margin: 0 !important; padding: 0 !important; border: 0 !important; box-shadow: none !important; background: #fff !important; }
    #__print_root .print\\:hidden, #__print_root .no-print { display: none !important; }
    [class*="rounded"] { border-radius: 0 !important; }
    [class*="shadow"] { box-shadow: none !important; }
    .print-break-inside-avoid, [class*="break-inside-avoid"] { break-inside: avoid; page-break-inside: avoid; }
    .report-section-bar { break-after: avoid-page !important; page-break-after: avoid !important; }
    .report-section-bar + * { break-before: avoid-page !important; page-break-before: avoid !important; }
    table { width: 100% !important; max-width: 100% !important; table-layout: fixed !important; border-collapse: collapse !important; }
    td, th, div, span { overflow-wrap: anywhere; word-break: normal; }
    img, svg { max-width: 100% !important; }
    #__print_root .truncate { white-space:normal!important; overflow:visible!important }
    #__print_root thead{display:table-header-group}
    #__print_root tr{break-inside:avoid}
    #__print_root [class*="overflow-"] {overflow:visible!important;height:auto!important;max-height:none!important}
    #__print_root table {min-width:0!important}
    #__print_root table td,#__print_root table th{white-space:normal!important}
    #__print_root > .cqa-paper {font:10pt/1.35 Arial,sans-serif}
    #__print_root > .cqa-paper section {break-inside:avoid-page}
    #__print_root .cqa-rec {padding:8px 12px;margin:8px 0}
    #__print_root .cqa-paper h3 {font-size:12pt}
    ${footerCss}
  `

  // Keep report-specific CSS and avoid printing interactive controls.
  const copy = source.cloneNode(true) as HTMLElement
  copy.removeAttribute('hidden')
  copy.querySelectorAll('script,iframe,object,embed,.no-print,[data-no-print]').forEach(n => n.remove())
  copy.querySelectorAll('img').forEach(img=>{ img.loading='eager' })
  copy.querySelectorAll('details').forEach(d=>{ d.open=true })
  // Build the isolated document.
  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<base href="${escapeHtml(window.location.origin + '/')}" />
${headStyles}
<style>${printCss}</style>
</head>
<body>
<div id="__print_root">${copy.outerHTML}</div>
</body>
</html>`

  // Use srcdoc so the printable document has a neutral about:srcdoc address
  // instead of inheriting the application's /dashboard/... URL. Browsers may
  // still show their own header/footer when that print option is enabled, but
  // the application route is no longer exposed there.
  const iframe = document.createElement('iframe')
  iframe.setAttribute('aria-hidden', 'true')
  iframe.style.position = 'fixed'
  iframe.style.left = '-12000px'
  iframe.style.bottom = '0'
  iframe.style.width = '816px'
  iframe.style.height = '1056px'
  iframe.style.border = '0'

  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe)
    }, 500)
  }

  iframe.onload = () => {
    iframe.onload=null
    const win = iframe.contentWindow
    const doc = win?.document
    if (!win || !doc) {
      cleanup()
      return
    }

    const doPrint = () => {
      try {
        win.addEventListener('afterprint', cleanup, {once:true})
        win.focus()
        win.print()
        setTimeout(cleanup,300000)
      } catch {
        cleanup()
        window.alert('The print dialog could not open. Allow printing in this browser and try again.')
      }
    }

    if ((doc as any).fonts && (doc as any).fonts.ready) {
      ;(doc as any).fonts.ready.then(() => setTimeout(doPrint, 150)).catch(() => setTimeout(doPrint, 400))
    } else {
      setTimeout(doPrint, 400)
    }
  }

  iframe.srcdoc = html
  document.body.appendChild(iframe)

}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
