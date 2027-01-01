import type { Milestone } from './milestoneVariance'
import type { TrendRow } from './milestoneTrend'
import { sourceDay } from './sourceScheduleDate'

type ExportMeta = {
  scope: string
  project: string
  version: string
  baseline: string
  dataDate: string
  baselineDate: string
  notes: Record<string, string>
}

const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const pack = 'http://schemas.openxmlformats.org/package/2006/relationships'
const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.'
const xmlHead = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'

// All user and schedule text is stored as inline strings. Only fixed cell
// addresses and row numbers enter the variance formula.
function text(ref: string, style: number, value?: string) {
  if (!value) return `<c r="${ref}" s="${style}"/>`
  if (value.length > 32767) throw Error('An exported cell exceeds Excel’s 32,767-character limit.')
  const safe = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/_(?=x[0-9a-f]{4}_)/gi, '_x005F_')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${safe}</t></is></c>`
}
function number(ref: string, style: number, v: number | null) {
  return `<c r="${ref}" s="${style}">${Number.isFinite(v) ? '<v>' + v + '</v>' : ''}</c>`
}
function serial(value?: string) {
  const day = sourceDay(value)
  if (!day || day < '1900-03-01') return null
  return Date.parse(day + 'T00:00:00Z') / 86400000 + 25569
}
function delta(i: number, style: number, reference: number | null, event: number | null, column: 'H' | 'K' | 'M' = 'H') {
  const ref = (column === 'H' ? 'F' : column === 'K' ? 'J' : 'L') + i
  const date = (column === 'H' ? 'G' : 'H') + i
  const result = reference === null || event === null ? null : reference - event
  return `<c r="${column}${i}" s="${style}"${result === null ? ' t="str"' : ''}>` +
    `<f>IF(COUNT(${ref},${date})=2,${ref}-${date},"")</f><v>${result ?? ''}</v></c>`
}

function styles() {
  const faces: [string, number, boolean?][] = [
    ['213E5D', 10], ['FFFFFF', 16, true], ['204F89', 11, true], ['48627F', 10], ['FFFFFF', 10, true],
    ['1458AC', 10, true], ['AC2638', 10, true], ['146446', 10, true], ['845100', 10, true], ['143656', 10, true],
  ]
  const colors = ['102D4B', 'EAF2FF', 'F2F6FC', '1D4774', '1761CB', 'FFFFFF', 'F6F9FC', 'EAF3FF', 'FFF0F1', 'E9F7F1', 'FFF4D9']
  const formats = new Map<string, number>()
  function style(face: number, fill: number, format = 0, align: 'left' | 'center' = 'center') {
    const xf = `<xf xfId="0" numFmtId="${format}" fontId="${face}" fillId="${fill + 2}" borderId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="${align}" vertical="center"${align === 'left' ? ' indent="1"' : ''} wrapText="1"/></xf>`
    const id = formats.get(xf) ?? formats.size
    formats.set(xf, id)
    return id
  }
  style(0, 5)
  function xml() {
    const fonts = faces.map(([fg, sz, bold]) => `<font>${bold ? '<b/>' : ''}<sz val="${sz}"/><color rgb="FF${fg}"/><name val="Calibri"/></font>`).join('')
    const fills = colors.map(c => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`).join('')
    const dxfs = [6, 7].map(f => `<dxf><font><b/><color rgb="FF${faces[f][0]}"/></font><fill><patternFill><bgColor rgb="FF${colors[f + 2]}"/></patternFill></fill></dxf>`).join('')
    return `<styleSheet xmlns="${ns}">
      <numFmts count="2"><numFmt numFmtId="164" formatCode="dd mmm yyyy"/><numFmt numFmtId="165" formatCode="+0;-0;0"/></numFmts>
      <fonts count="${faces.length}">${fonts}</fonts>
      <fills count="${colors.length + 2}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fills}</fills>
      <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="${formats.size}">${Array.from(formats.keys()).join('')}</cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
      <dxfs count="2">${dxfs}</dxfs></styleSheet>`
  }
  return { style, xml }
}

const letters = 'ABCDEFGHIJKLMNOP'
const widths = [19, 18, 31, 12, 17, 16, 16, 17, 15, 35, 50, 42, 48]
const headings = [
  'Group', 'Activity ID', 'Milestone', 'Event', 'Status', 'Baseline', 'Update',
  'Variance (days)', 'Float (workdays)', 'Review flag', 'Review note', 'P6 activity name', 'WBS',
]
const row = (i: number, height: number, content: string) =>
  `<row r="${i}" ht="${Math.min(400, height)}" customHeight="1">${content}</row>`
function lines(s: string | undefined, width: number) {
  return (s || '').split(/\r?\n/).reduce((n, line) => n + Math.max(1, Math.ceil(line.length / (width - 4))), 0)
}

export async function milestoneWorkbook(rows: Milestone[], meta: ExportMeta): Promise<Blob> {
  const end = rows.length + 4
  const foot = end + 2
  if (foot + 3 > 1048576) throw Error('Too many rows for Excel. Filter the milestone list and try again.')
  const { style, xml } = styles()
  const columns = widths.map((width, j) => `<col min="${j + 1}" max="${j + 1}" width="${width}" customWidth="1"/>`).join('')
  const highlight = [5, 6, 7]
  const heading = ['CPMreview', meta.project, 'Milestone variance'].filter(Boolean).join('     |     ')
  const subtitle = [
    meta.scope, rows.length + (rows.length === 1 ? ' event' : ' events'),
    ['Baseline', meta.baseline || 'Unassigned', meta.baselineDate].filter(Boolean).join(' · '),
    ['Update', meta.version, meta.dataDate].filter(Boolean).join(' · '),
  ].join('     •     ')
  const stripe = (i: number, label: string, level: number) => row(i,
    level === 1 ? 34 * lines(label, 108) : 23 * lines(label, 155),
    text('A' + i, style(level, level - 1, 0, 'left'), label))
  const content = [
    stripe(1, heading, 1), stripe(2, subtitle, 2),
    stripe(3, 'Variance = baseline date − update date in calendar days. Negative values mean later. Float is in working days. Missing values stay blank.', 3),
    row(4, 36, headings.map((h, j) => text(letters[j] + '4', style(4, highlight.includes(j) ? 4 : 3), h)).join('')),
  ]
  rows.forEach((m, index) => {
    const i = index + 5
    const bg = index % 2 ? 6 : 5
    const update = serial(m.current), base = serial(m.baseline)
    const note = Object.prototype.hasOwnProperty.call(meta.notes, m.key) ? meta.notes[m.key] : ''
    let height = 23
    function label(col: string, value?: string, face = 0, color = bg) {
      height = Math.max(height, 16 * lines(value, widths[letters.indexOf(col)]) + 4)
      return text(col + i, style(face, color, 0, 'left'), value)
    }
    const cells = [
      label('A', m.phase, 9), label('B', m.id, 5), label('C', m.type || m.name),
      label('D', m.kind, 3), label('E', m.status),
      number('F' + i, style(0, bg, 164), base),
      number('G' + i, style(5, 7, 164), update),
      delta(i, style(3, bg, 165), base, update),
      number('I' + i, style((m.tf ?? 0) < 0 ? 6 : 0, bg), m.tf),
      label('J', m.issue, 8, m.issue ? 10 : bg), label('K', note),
      label('L', m.row.t.task_name), label('M', m.row.wbs),
    ]
    content.push(row(i, height, cells.join('')))
  })
  content.push(
    stripe(foot, 'Source notes     |     CPMreview', 2),
    stripe(foot + 1, 'Schedule dates use the recorded actual start or finish where available, then remaining or early dates for the same event.', 3),
    stripe(foot + 2, 'A variance requires a matching milestone in both schedules with a date for the same event. Start and finish milestones are evaluated separately.', 3),
    stripe(foot + 3, 'This report includes the filtered selection. The P6 activity name and WBS preserve the schedule wording.', 3),
  )
  const merges = [1, 2, 3, foot, foot + 1, foot + 2, foot + 3].map(i => `<mergeCell ref="A${i}:I${i}"/>`).join('')
  const conditional = !rows.length ? '' : `<conditionalFormatting sqref="H5:H${end}">
    <cfRule type="expression" dxfId="0" priority="1"><formula>AND(ISNUMBER(H5),H5&lt;0)</formula></cfRule>
    <cfRule type="expression" dxfId="1" priority="2"><formula>AND(ISNUMBER(H5),H5&gt;0)</formula></cfRule>
    </conditionalFormatting>`
  return workbook('Variance', xml(), `<worksheet xmlns="${ns}">
    <sheetPr><tabColor rgb="FF1761CB"/><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:M${foot + 3}"/>
    <sheetViews><sheetView workbookViewId="0" showGridLines="0" zoomScale="85">
    <pane xSplit="3" ySplit="4" topLeftCell="D5" activePane="bottomRight" state="frozen"/>
    <selection pane="topRight" activeCell="D1" sqref="D1"/><selection pane="bottomLeft" activeCell="A5" sqref="A5"/><selection pane="bottomRight" activeCell="D5" sqref="D5"/>
    </sheetView></sheetViews><sheetFormatPr defaultRowHeight="20"/><cols>${columns}</cols><sheetData>${content.join('')}</sheetData>
    <autoFilter ref="A4:M${end}"/><mergeCells count="7">${merges}</mergeCells>${conditional}
    <printOptions horizontalCentered="1"/><pageMargins left=".25" right=".25" top=".4" bottom=".45" header=".2" footer=".2"/>
    <pageSetup paperSize="8" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
    <headerFooter><oddFooter>&amp;LCPMreview   /   Milestone variance&amp;R&amp;P of &amp;N</oddFooter></headerFooter></worksheet>`)
}

async function workbook(tab: 'Variance' | 'Trend', formats: string, worksheet: string) {
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  const add = (name: string, body: string) => zip.file(name, xmlHead + body)
  add('xl/worksheets/sheet1.xml', worksheet)
  add('xl/styles.xml', formats)
  add('xl/workbook.xml', `<workbook xmlns="${ns}" xmlns:r="${rel}"><bookViews><workbookView activeTab="0"/></bookViews>
    <sheets><sheet name="${tab}" sheetId="1" r:id="rId1"/></sheets>
    <definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">${tab}!$1:$4,${tab}!$A:$C</definedName></definedNames>
    <calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`)
  function relationships(entries: string[][]) {
    return `<Relationships xmlns="${pack}">` + entries.map(([type, path], i) =>
      `<Relationship Id="rId${i + 1}" Type="${rel}/${type}" Target="${path}"/>`).join('') + '</Relationships>'
  }
  add('_rels/.rels', relationships([['officeDocument', 'xl/workbook.xml']]))
  add('xl/_rels/workbook.xml.rels', relationships([['worksheet', 'worksheets/sheet1.xml'], ['styles', 'styles.xml']]))
  add('[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/>
    <Override PartName="/xl/workbook.xml" ContentType="${mime}sheet.main+xml"/>
    <Override PartName="/xl/worksheets/sheet1.xml" ContentType="${mime}worksheet+xml"/>
    <Override PartName="/xl/styles.xml" ContentType="${mime}styles+xml"/></Types>`)
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: mime + 'sheet' })
}

type TrendExportMeta = {
  project: string
  versions: { label: string; dataDate: string; fileName: string }[]
}

// One row per event and schedule keeps every submission filterable. Snapshot
// the two reference dates on the same row so sorting never changes a result.
export async function trendWorkbook(rows: TrendRow[], meta: TrendExportMeta): Promise<Blob> {
  const { versions } = meta
  if (!rows.length || !versions.length) throw Error('Select milestones and schedules to export.')
  const end = 4 + rows.length * versions.length
  if (end > 1048576) throw Error('Too many rows for Excel. Select fewer milestones or schedules.')
  const { style, xml } = styles()
  const widths = [19, 18, 31, 12, 16, 28, 16, 16, 15, 16, 17, 16, 17, 36, 42, 42]
  const labels = [
    'Group', 'Activity ID', 'Milestone', 'Event', 'Sequence', 'Version', 'Data date',
    'Event date', 'Date type', 'Baseline date', 'vs baseline (days)', 'Previous date',
    'vs previous (days)', 'Review flag', 'Source file', 'P6 activity name',
  ]
  const columns = widths.map((width, j) => `<col min="${j + 1}" max="${j + 1}" width="${width}" customWidth="1"/>`).join('')
  const heading = ['CPMreview', meta.project, 'Milestone trend'].filter(Boolean).join('     |     ')
  const updates = versions.length - 1
  const subhead = [
    rows.length + (rows.length === 1 ? ' milestone' : ' milestones'),
    updates + (updates === 1 ? ' update' : ' updates'),
    'Baseline', versions[0].label || versions[0].fileName, versions[0].dataDate,
  ].filter(Boolean).join('     •     ')
  const hint = 'Variance = baseline or previous date − event date in calendar days. Negative means later. Missing dates leave the comparison blank. Each step uses the immediately preceding schedule.'
  const content = [
    row(1, 34 * lines(heading, 108), text('A1', style(1, 0, 0, 'left'), heading)),
    row(2, 23 * lines(subhead, 155), text('A2', style(2, 1, 0, 'left'), subhead)),
    row(3, 23 * lines(hint, 155), text('A3', style(3, 2, 0, 'left'), hint)),
    row(4, 36, labels.map((h, j) => text(letters[j] + '4', style(4, [7, 10, 12].includes(j) ? 4 : 3), h)).join('')),
  ]
  const sequence = versions.map((_, n) => n ? 'Update ' + String(n).padStart(String(updates).length, '0') : 'Baseline')
  for (const m of rows) {
    const dates = versions.map((_, j) => m.points[j]?.issue ? null : serial(m.points[j]?.date))
    const base = dates[0]
    versions.forEach((v, j) => {
      const point = m.points[j]
      const value = dates[j], previous = j ? dates[j - 1] : null
      const i = content.length + 1, bg = !j ? 1 : j % 2 ? 5 : 6
      const issue = point?.issue || (value === null ? 'Event date unavailable.' : '')
      const flag = issue || [
        j && base === null ? 'Baseline date unavailable.' : '',
        j > 1 && previous === null ? 'Previous date unavailable.' : '',
      ].filter(Boolean).join(' ')
      let height = 23
      function label(col: string, value: string, face = 0, color = bg) {
        height = Math.max(height, 16 * lines(value, widths[letters.indexOf(col)]) + 4)
        return text(col + i, style(face, color, 0, 'left'), value)
      }
      const cells = [
        label('A', m.phase, 9), label('B', m.id, 5), label('C', m.type || m.name),
        label('D', m.kind, 3), label('E', sequence[j], j ? 0 : 5), label('F', v.label),
        number('G' + i, style(0, bg, 164), serial(v.dataDate)),
        number('H' + i, style(5, 7, 164), value),
        label('I', value === null ? '' : point.actual ? 'Actual' : 'Forecast'),
        number('J' + i, style(0, bg, 164), base),
        j ? delta(i, style(9, bg, 165), base, value, 'K') : number('K' + i, style(3, bg), base === null ? null : 0),
        number('L' + i, style(0, bg, 164), previous),
        j ? delta(i, style(9, bg, 165), previous, value, 'M') : number('M' + i, style(0, bg), null),
        label('N', flag, 8, flag ? 10 : bg), label('O', v.fileName), label('P', m.name),
      ]
      content.push(row(i, height, cells.join('')))
    })
  }
  const merges = [1, 2, 3].map(i => `<mergeCell ref="A${i}:M${i}"/>`).join('')
  const conditional = ['K', 'M'].map((col, j) => `<conditionalFormatting sqref="${col}5:${col}${end}">
    <cfRule type="expression" dxfId="0" priority="${j * 2 + 1}"><formula>AND(ISNUMBER(${col}5),${col}5&lt;0)</formula></cfRule>
    <cfRule type="expression" dxfId="1" priority="${j * 2 + 2}"><formula>AND(ISNUMBER(${col}5),${col}5&gt;0)</formula></cfRule>
    </conditionalFormatting>`).join('')
  return workbook('Trend', xml(), `<worksheet xmlns="${ns}">
    <sheetPr><tabColor rgb="FF1761CB"/><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:P${end}"/>
    <sheetViews><sheetView workbookViewId="0" showGridLines="0" zoomScale="85">
    <pane xSplit="3" ySplit="4" topLeftCell="D5" activePane="bottomRight" state="frozen"/>
    <selection pane="topRight" activeCell="D1" sqref="D1"/><selection pane="bottomLeft" activeCell="A5" sqref="A5"/><selection pane="bottomRight" activeCell="D5" sqref="D5"/>
    </sheetView></sheetViews><sheetFormatPr defaultRowHeight="20"/><cols>${columns}</cols><sheetData>${content.join('')}</sheetData>
    <autoFilter ref="A4:P${end}"/><mergeCells count="3">${merges}</mergeCells>${conditional}
    <printOptions horizontalCentered="1"/><pageMargins left=".25" right=".25" top=".4" bottom=".45" header=".2" footer=".2"/>
    <pageSetup paperSize="8" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
    <headerFooter><oddFooter>&amp;LCPMreview   /   Milestone trend&amp;R&amp;P of &amp;N</oddFooter></headerFooter></worksheet>`)
}
