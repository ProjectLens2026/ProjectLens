// Browser-only workbook writer. Plain values stay typed and no imported text
// is interpreted as an Excel formula. The same ordered columns feed both files.
export type ExportColumn = {
  key: string
  label: string
  width: number
  kind: 'text' | 'number' | 'date' | 'percent' | 'integer'
  variance?: boolean
}
type Row = Record<string, string | number | null>
type Value = Row[string] | undefined
const clean = (s: string) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '')
const numeric = (v: Value): v is number => typeof v === 'number' && Number.isFinite(v)

export function csvColumns(columns: ExportColumn[], rows: Row[]): string {
  const quote = (v: Value, percent = false) => {
    if (numeric(v)) return '"' + v + (percent ? '%' : '') + '"'
    let text = typeof v === 'string' ? clean(v) : ''
    if (/^\s*[=+@\-\t\r\n＝＋－＠]/.test(text)) text = "'" + text
    return '"' + text.replace(/"/g, '""') + '"'
  }
  return (
    '\ufeff' +
    [
      columns.map((c) => quote(c.label)).join(','),
      ...rows.map((row) => columns.map((c) => quote(row[c.key], c.kind === 'percent')).join(',')),
    ].join('\r\n')
  )
}

const xml = (value: string) =>
  clean(value)
    .slice(0, 32767)
    .replace(/[\ud800-\udbff]$/, '')
    .replace(/_(?=x[\da-f]{4}_)/gi, '_x005F_')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
const letter = (n: number) => {
  let s = ''
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}
function serial(value: string) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value) || value < '1900-01-01') return null
  const d = new Date(value + 'T00:00:00Z')
  if (!Number.isFinite(d.valueOf()) || d.toISOString().slice(0, 10) !== value) return null
  // Excel's legacy date system includes a fictitious 29 Feb 1900.
  return d.valueOf() / 86400000 + 25569 - (value < '1900-03-01' ? 1 : 0)
}

const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const types = 'application/vnd.openxmlformats-officedocument.spreadsheetml.'
const sheet = 'xl/worksheets/sheet1.xml'
const manifest = `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="${types}sheet.main+xml"/>
<Override PartName="/xl/styles.xml" ContentType="${types}styles+xml"/>
<Override PartName="/${sheet}" ContentType="${types}worksheet+xml"/></Types>`
const relationships = (entries: string[][]) =>
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  entries
    .map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${rel}/${type}" Target="${target}"/>`)
    .join('') +
  '</Relationships>'
const styles = `<styleSheet xmlns="${ns}">
<numFmts count="2"><numFmt numFmtId="164" formatCode="dd mmm yyyy"/><numFmt numFmtId="165" formatCode="0.0%"/></numFmts>
<fonts count="3">${['FF1B3651', 'FFFFFFFF', 'FFB42433']
  .map((color, i) => `<font>${i ? '<b/>' : ''}<sz val="11"/><color rgb="${color}"/><name val="Calibri"/></font>`)
  .join('')}</fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF123355"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="8">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
${[164, 165, 4, 3, 4, 3]
  .map(
    (id, i) =>
      `<xf numFmtId="${id}" fontId="${i >= 4 ? 2 : 0}" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>`,
  )
  .join('')}
</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`

function textCell(ref: string, v: string, style = 0) {
  return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`
}
function cell(ref: string, c: ExportColumn, v: Value) {
  if (v == null || v === '' || (typeof v === 'number' && !numeric(v))) return ''
  if (c.kind === 'text') return textCell(ref, String(v))
  const value = c.kind === 'date' ? serial(String(v)) : v
  if (!numeric(value)) return ''
  const s =
    c.kind === 'date'
      ? 2
      : c.kind === 'percent'
        ? 3
        : (c.kind === 'integer' ? 5 : 4) + (c.variance && value < 0 ? 2 : 0)
  return `<c r="${ref}" s="${s}"><v>${c.kind === 'percent' ? value / 100 : value}</v></c>`
}

// Store uncompressed OOXML parts in a standard ZIP, using short UTF-8 chunks
// for the large worksheet instead of constructing one enormous JS string.
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0)
  return n
})
type Write = (text: string) => void
function pack(files: Record<string, string | ((write: Write) => void)>) {
  const encoder = new TextEncoder()
  const chunks: Uint8Array[] = [],
    directory: Uint8Array[] = []
  let offset = 0
  for (const [file, source] of Object.entries(files)) {
    const name = encoder.encode(file),
      header = new Uint8Array(30 + name.length)
    const local = new DataView(header.buffer)
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true)
    local.setUint16(12, 33, true) // 1 Jan 1980, the first DOS date
    local.setUint16(26, name.length, true)
    header.set(name, 30)
    chunks.push(header)
    let crc = -1,
      size = 0
    const write: Write = (text) => {
      const bytes = encoder.encode(text)
      for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 255]
      size += bytes.length
      chunks.push(bytes)
    }
    if (typeof source === 'string') write(source)
    else source(write)
    local.setUint32(14, ~crc, true)
    local.setUint32(18, size, true)
    local.setUint32(22, size, true)
    const entry = new Uint8Array(46 + name.length),
      central = new DataView(entry.buffer)
    central.setUint32(0, 0x02014b50, true)
    central.setUint16(4, 20, true)
    entry.set(header.subarray(4, 30), 6)
    central.setUint32(42, offset, true)
    entry.set(name, 46)
    directory.push(entry)
    offset += header.length + size
    if (offset > 0xffffff00) throw new Error('The workbook is too large. Filter the results and export again.')
  }
  const end = new Uint8Array(22),
    footer = new DataView(end.buffer)
  const total = directory.reduce((n, entry) => n + entry.length, 0)
  footer.setUint32(0, 0x06054b50, true)
  footer.setUint16(8, directory.length, true)
  footer.setUint16(10, directory.length, true)
  footer.setUint32(12, total, true)
  footer.setUint32(16, offset, true)
  const result = new Uint8Array(offset + total + end.length)
  let n = 0
  for (const chunk of [...chunks, ...directory, end]) {
    result.set(chunk, n)
    n += chunk.length
  }
  return result
}

export function excelColumns(columns: ExportColumn[], rows: Row[], frozen: number): Uint8Array {
  if (!columns.length || columns.length > 16384 || rows.length > 1048575)
    throw new Error('Choose between 1 and 16,384 columns and up to 1,048,575 activities.')
  const letters = columns.map((_, i) => letter(i + 1))
  const range = 'A1:' + letters[columns.length - 1] + (rows.length + 1)
  const pin = Math.min(columns.length, Math.max(0, Math.floor(frozen) || 0))
  const pane =
    (pin ? 'xSplit="' + pin + '" ' : '') +
    'ySplit="1" topLeftCell="' +
    letter(pin + 1) +
    '2" activePane="' +
    (pin ? 'bottomRight' : 'bottomLeft') +
    '"'
  function worksheet(write: Write) {
    write(`<worksheet xmlns="${ns}"><dimension ref="${range}"/><sheetViews><sheetView workbookViewId="0">
      <pane ${pane} state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="17"/>
      <cols>${columns
        .map((c, i) => {
          const w = Math.max(12, Math.min(100, Math.ceil((Number(c.width) || 105) / 7) + 2))
          return `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`
        })
        .join('')}</cols><sheetData><row r="1" ht="36" customHeight="1">
      ${columns.map((c, i) => textCell(letters[i] + '1', c.label, 1)).join('')}</row>`)
    let batch = ''
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i],
        num = i + 2
      batch +=
        '<row r="' + num + '">' + columns.map((c, j) => cell(letters[j] + num, c, row[c.key])).join('') + '</row>'
      if (batch.length >= 131072) {
        write(batch)
        batch = ''
      }
    }
    write(batch + `</sheetData><autoFilter ref="${range}"/></worksheet>`)
  }
  return pack({
    '[Content_Types].xml': manifest,
    '_rels/.rels': relationships([['officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': `<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="Activities" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': relationships([
      ['worksheet', 'worksheets/sheet1.xml'],
      ['styles', 'styles.xml'],
    ]),
    'xl/styles.xml': styles,
    [sheet]: worksheet,
  })
}
