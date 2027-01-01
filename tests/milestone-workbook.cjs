// Run with node tests/milestone-workbook.cjs. Supply a path to keep the example workbook.
const fs = require('node:fs')
const assert = require('node:assert/strict')
const ts = require('typescript')
const JSZip = require('jszip')
require.extensions['.ts'] = (mod, path) => mod._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true }
}).outputText, path)
const { milestoneWorkbook, trendWorkbook } = require('../src/lib/milestoneWorkbook')

async function test() {
  const meta = { scope: 'East wing only', project: 'School & library', version: 'Issue 2', baseline: 'Original',
    dataDate: '2027-03-01', baselineDate: '2026-12-01', notes: { event: '=HYPERLINK("do not execute")' } }
  const row = { phase: 'East wing', id: '0002', key: 'event', type: 'Handover', name: 'Finish',
    kind: 'Finish', status: 'Not started', current: '2027-04-05', baseline: '2027-04-02', tf: -0.25,
    row: { t: { task_name: 'School <design> & build' }, wbs: 'School / Classroom' },
    issue: '' }
  const missing = { ...row, id: '0004', key: 'missing', baseline: '', tf: null, issue: 'Missing baseline ID' }
  const blob = await milestoneWorkbook([
    row, missing, { ...row, key: 'same', id: '0003', baseline: row.current },
    { ...row, key: 'early', kind: 'Start', id: '0005', baseline: '2027-04-06' },
    { ...row, key: 'invalid', id: '0006', current: '2027-02-30' },
  ], meta)
  assert.equal(blob.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  const buffer = Buffer.from(await blob.arrayBuffer())
  const zip = await JSZip.loadAsync(buffer, { checkCRC32: true })
  const sheet = await zip.file('xl/worksheets/sheet1.xml').async('text')
  assert.match(sheet, /autoFilter ref="A4:M9"/)
  assert.match(sheet, /state="frozen"/)
  assert.match(sheet, /East wing only/)
  assert.match(sheet, /0002/)
  assert.match(sheet, /School &lt;design&gt; &amp; build/)
  assert.match(sheet, /School \/ Classroom/)
  assert.match(sheet, /Missing baseline ID/)
  assert.match(sheet, /Handover/)
  assert.match(sheet, /<c r="K5" [^>]+t="inlineStr"><is><t xml:space="preserve">=HYPERLINK/)
  assert.match(sheet, /<c r="F4" [^>]+>.*?>Baseline<\/t>/)
  assert.match(sheet, /<c r="G4" [^>]+>.*?>Update<\/t>/)
  assert.match(sheet, /conditionalFormatting sqref="H5:H9"/)
  assert.equal((sheet.match(/<f>/g) || []).length, 5)
  assert.match(sheet, /<c r="H5" [^>]+><f>IF\(COUNT\(F5,G5\)=2,F5-G5,""\)<\/f><v>-3<\/v>/)
  assert.match(sheet, /<c r="I5" [^>]+><v>-0.25<\/v>/)
  assert.match(sheet, /<c r="H6" [^>]+t="str"><f>[^<]+<\/f><v><\/v>/)
  assert.match(sheet, /<c r="H7" [^>]+><f>[^<]+<\/f><v>0<\/v>/)
  assert.match(sheet, /<c r="H8" [^>]+><f>[^<]+<\/f><v>1<\/v>/)
  assert.match(sheet, /<c r="H9" [^>]+t="str"><f>[^<]+<\/f><v><\/v>/)
  if (process.argv[2]) fs.writeFileSync(process.argv[2], buffer)
  console.log('PASS milestone workbook, baseline vs update, missing dates, custom labels and safe text')
}

async function testTrend(count) {
  const versions = Array.from({ length: count + 1 }, (_, i) => ({
    label: i ? 'Submission ' + i : 'Original', dataDate: '2027-03-' + String(i + 1).padStart(2, '0'),
    fileName: '=A' + i + '.xer',
  }))
  const item = {
    phase: 'East wing', id: '0002', key: 'event', type: 'Handover', name: 'Finish event', kind: 'Finish',
    points: versions.map((_, i) => ({ date: '2027-04-' + String(i + 1).padStart(2, '0'),
      actual: i === count, issue: '', delta: -i, change: i ? -1 : null })),
  }
  const gap = { ...item, id: '0003', key: 'second', kind: 'Start', points: item.points.map(p => ({ ...p })) }
  gap.points[2] = { date: '', actual: false, issue: 'Duplicate activity ID', delta: null, change: null }
  gap.points[3].change = null
  const blob = await trendWorkbook([item, gap], { project: 'School', versions })
  const zip = await JSZip.loadAsync(await blob.arrayBuffer(), { checkCRC32: true })
  const sheet = await zip.file('xl/worksheets/sheet1.xml').async('text')
  const first = 5, second = first + versions.length
  assert.match(await zip.file('xl/workbook.xml').async('text'), /sheet name="Trend"/)
  assert.ok(sheet.includes('autoFilter ref="A4:P' + (4 + 2 * versions.length) + '"'))
  assert.match(sheet, /<c r="O5" [^>]+t="inlineStr"><is><t xml:space="preserve">=A0.xer/)
  assert.match(sheet, /<c r="K6" [^>]+><f>IF\(COUNT\(J6,H6\)=2,J6-H6,""\)<\/f><v>-1<\/v>/)
  assert.match(sheet, /<c r="M6" [^>]+><f>IF\(COUNT\(L6,H6\)=2,L6-H6,""\)<\/f><v>-1<\/v>/)
  assert.equal((sheet.match(/<f>/g) || []).length, 4 * count)
  const cell = (col, i) => sheet.match(new RegExp('<c r="' + col + i + '" [^>]*?(?:/>|>.*?</c>)'))[0]
  for (let i = 0; i < versions.length; i++) {
    assert.ok(cell('F', first + i).includes(versions[i].label))
    assert.ok(cell('O', second + i).includes(versions[i].fileName))
    assert.ok(cell('G', first + i).includes('<v>' + (Date.parse(versions[i].dataDate) / 86400000 + 25569) + '</v>'))
  }
  assert.ok(cell('I', first + count).includes('Actual'))
  assert.ok(cell('K', first + count).includes('<v>-' + count + '</v>'))
  assert.match(cell('K', second), /<v>0<\/v>/)
  assert.match(cell('N', second + 2), /Duplicate activity ID/)
  assert.doesNotMatch(cell('H', second + 2), /<v>/)
  assert.match(cell('K', second + 2), /<v><\/v>/)
  assert.match(cell('M', second + 3), /<v><\/v>/)
  assert.match(cell('K', second + 3), /<v>-3<\/v>/)
  assert.match(cell('M', second + 4), /<v>-1<\/v>/)
  if (process.argv[3] && count === 10) fs.writeFileSync(process.argv[3], Buffer.from(await blob.arrayBuffer()))
  console.log('PASS trend workbook with', count, 'updates, multiple events, date gaps, metadata and safe text')
}
test().then(() => testTrend(10)).then(() => testTrend(15)).catch(err => { console.error(err); process.exitCode = 1 })
