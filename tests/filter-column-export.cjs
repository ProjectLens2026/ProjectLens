const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const fileName = path.join(__dirname, '../src/lib/filterColumnExport.ts')
const { outputText, diagnostics } = ts.transpileModule(fs.readFileSync(fileName, 'utf8'), {
  fileName,
  reportDiagnostics: true,
  compilerOptions: { target: ts.ScriptTarget.ES2018, module: ts.ModuleKind.CommonJS },
})
assert.deepEqual(diagnostics?.map((d) => d.messageText) || [], [])
const mod = {}
Function('exports', outputText)(mod)
const { excelColumns, csvColumns } = mod
const cols = [
  ['code', 'Activity ID', 'text', 110],
  ['name', 'Activity name', 'text', 255],
  ['start', 'Start', 'date', 100],
  ['pct', 'Activity %', 'percent', 99],
  ['var', 'Start variance', 'integer', 120, true],
  ['tf', 'Total float', 'number', 110],
  ['change', 'Float variance', 'number', 110, true],
].map(([key, label, kind, width, variance]) => ({ key, label, kind, width, variance }))
const rows = [
  { code: '0007', name: '=1+2', start: '2027-03-14', pct: 52.5, var: -10, tf: 0, change: -1.5 },
  { code: '+B', name: 'Grüezi, "<台>" & 🧰\u0002', start: null, pct: null, var: 0, tf: NaN, change: 1 },
  { code: ' -1', name: '\t@SUM(1,2)', start: '2027-02-29', pct: 100, var: null, tf: Infinity, change: 0 },
]
const csv = csvColumns(cols, rows)
assert(
  csv.startsWith(
    '\ufeff"Activity ID","Activity name","Start","Activity %","Start variance","Total float","Float variance"\r\n',
  ),
)
assert(csv.includes(`"0007","'=1+2","2027-03-14","52.5%","-10","0","-1.5"`))
assert(csv.includes(`"'+B","Grüezi, ""<台>"" & 🧰","","","0","","1"`))
assert(csv.includes(`"' -1","'\t@SUM(1,2)"`))
function sheet(xlsx) {
  const bytes = Buffer.from(xlsx)
  assert.equal(bytes.readUInt32LE(bytes.length - 22), 0x06054b50)
  assert.equal(bytes.readUInt16LE(bytes.length - 12), 6)
  let i = 0
  const entries = new Map()
  while (bytes.readUInt32LE(i) === 0x04034b50) {
    const length = bytes.readUInt32LE(i + 18)
    assert.equal(bytes.readUInt16LE(i + 8), 0)
    const end = i + 30 + bytes.readUInt16LE(i + 26)
    entries.set(bytes.toString('utf8', i + 30, end), bytes.toString('utf8', end, end + length))
    i = end + length
  }
  assert.equal(i, bytes.readUInt32LE(bytes.length - 6))
  assert.equal(entries.size, 6)
  assert(entries.get('xl/styles.xml').includes('FFB42433'))
  return entries.get('xl/worksheets/sheet1.xml')
}
const xlsx = excelColumns(cols, rows, 2)
const xml = sheet(xlsx)
assert(xml.includes('<pane xSplit="2" ySplit="1" topLeftCell="C2"'))
assert(xml.includes('<autoFilter ref="A1:G4"'))
assert(xml.includes('>0007</t>'))
assert(xml.includes('>=1+2</t>'))
assert(!xml.includes('<f>'))
assert(xml.includes('Grüezi, "&lt;台&gt;" &amp; 🧰</t>'))
assert(xml.includes('<c r="C2" s="2"><v>46460</v>'))
assert(xml.includes('<c r="D2" s="3"><v>0.525</v>'))
assert(xml.includes('<c r="E2" s="7"><v>-10</v>'))
assert(xml.includes('<c r="F2" s="4"><v>0</v>'))
assert(xml.includes('<c r="G2" s="6"><v>-1.5</v>'))
assert(!/<c r="(?:C3|D3|C4|F3|F4)"/.test(xml))
const many = Array.from({ length: 28 }, (_, i) => ({ ...cols[1], label: 'Col ' + (i + 1) }))
const wide = sheet(
  excelColumns(
    many,
    Array.from({ length: 110 }, () => rows[1]),
    0,
  ),
)
assert(wide.includes('topLeftCell="A2"'))
assert(wide.includes('r="AB111"'))
assert(wide.includes('ref="A1:AB111"'))
assert(sheet(excelColumns([cols[1], cols[0]], [], 0)).includes('ref="A1:B1"'))
assert.throws(() => excelColumns([], [], 0))
assert.throws(() => excelColumns(cols, new Array(1048576), 0))
console.log(
  'PASS column workbook and CSV, selected order, types, date validity, blanks, UTF-8, formula safety, frozen panes and wide tables',
)
