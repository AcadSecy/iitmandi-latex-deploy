import { expect } from 'chai'
import sinon from 'sinon'
import { openFile } from '../../frontend/js/read-file'
import { FileProblem, MAX_ROWS } from '../../frontend/js/sheet'
import { firstRows } from '../../frontend/js/xlsx'
import { Zip } from '../../frontend/js/zip'
import { makeXlsx, makeZip, rowsXml } from './make-file'

const read = async (bytes: Uint8Array, index = 0, name = 'a.xlsx') =>
  await (await openFile(bytes, name)).read(index)
const texts = (sheet: { rows: ({ text: string } | undefined)[][] }) =>
  sheet.rows.map(row => row.map(cell => cell?.text ?? ''))
const problemOf = async (bytes: Uint8Array, name = 'a.xlsx') => {
  try {
    await read(bytes, 0, name)
    return null
  } catch (error) {
    if (error instanceof FileProblem) return error.problem
    throw error
  }
}

const STYLES = `<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;₹&quot;#,##0.00"/></numFmts>
<fonts><font/><font><b/></font><font><b val="0"/><i/></font></fonts>
<cellXfs><xf numFmtId="0" fontId="0"/><xf numFmtId="0" fontId="1"><alignment horizontal="center"/></xf><xf numFmtId="14" fontId="0"/><xf numFmtId="164" fontId="2"/><xf numFmtId="10" fontId="0"/></cellXfs>`

describe('reading a spreadsheet file', function () {
  it('stops feeding packed data when only a prefix is needed', async function () {
    let fed = 0
    const mock = sinon.stub(globalThis, 'DecompressionStream').returns(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          fed += chunk.byteLength
          controller.enqueue(chunk)
        },
      })
    )
    try {
      const tokens = Array.from({ length: 20_000 }, (_, i) =>
        i.toString(36).padStart(4, '0')
      ).join(' ')
      const packed = makeZip({ cells: tokens })
      const part = await new Zip(packed).read('cells', 20)
      expect(part?.isCut).to.equal(true)
      expect(part?.bytes).to.have.length(20)
      expect(fed).to.be.below(16 * 1024)
    } finally {
      mock.restore()
    }
  })

  it('reads shared and inline strings, numbers, dates and bold', async function () {
    const sheet = await read(
      makeXlsx(
        {
          Marks: `<sheetData>
            <row r="1"><c r="A1" t="s" s="1"><v>0</v></c><c r="B1" t="s" s="1"><v>1</v></c><c r="C1" t="inlineStr"><is><t>दिनांक</t></is></c></row>
            <row r="3"><c r="A3" t="s"><v>2</v></c><c r="B3" s="3"><v>1234.5</v></c><c r="C3" s="2"><v>46387</v></c><c r="D3" s="4"><v>0.256</v></c></row>
            <row r="4"><c r="A4" t="str"><f>A3&amp;"x"</f><v>A &lt; B</v></c><c r="B4" t="b"><v>1</v></c><c r="C4" t="e"><v>#N/A</v></c><c r="D4"><f>1+1</f></c></row>
          </sheetData>`,
        },
        {
          styles: STYLES,
          strings:
            '<si><t>Name</t></si><si><r><t xml:space="preserve">Fee </t></r><r><t>(Rs)</t></r><rPh sb="0" eb="1"><t>x</t></rPh></si><si><t>आशा &amp; Ravi_x000D_</t></si>',
        }
      )
    )
    expect(texts(sheet)).to.deep.equal([
      ['Name', 'Fee (Rs)', 'दिनांक', ''],
      ['', '', '', ''],
      ['आशा & Ravi', '₹1,234.50', '31-12-2026', '25.60%'],
      ['A < B', 'TRUE', '#N/A', ''],
    ])
    expect(sheet.rows[0][0]).to.include({ bold: true, align: 'center' })
    expect(sheet.rows[2][1]).to.include({ kind: 'number', italic: true })
    expect(sheet.rows[2][1]).to.not.have.property('bold')
    expect(sheet.rows[2][2]).to.include({ kind: 'date', systemDate: 46387 })
    expect(sheet.emptyFormulas).to.equal(1)
  })

  it('keeps small raised letters and words in bold', async function () {
    const sheet = await read(
      makeXlsx(
        { A: '<sheetData><row><c t="s"><v>0</v></c></row></sheetData>' },
        {
          strings:
            '<si><r><t>m</t></r><r><rPr><vertAlign val="superscript"/></rPr><t>2</t></r><r><rPr><b/></rPr><t> area</t></r></si>',
        }
      )
    )
    expect(sheet.rows[0][0]?.parts).to.deep.equal([
      { text: 'm' },
      { text: '2', shift: 'up' },
      { text: ' area', bold: true },
    ])
  })

  it('leaves hidden rows, columns and sheets out, and keeps merged cells', async function () {
    const book = await openFile(
      makeXlsx(
        {
          Secret: rowsXml([['x']]),
          Open: `<cols><col min="2" max="2" hidden="1" width="0"/></cols><sheetData>
            <row r="1"><c r="A1" t="inlineStr"><is><t>Group</t></is></c></row>
            <row r="2" hidden="1"><c r="A2"><v>9</v></c></row>
            <row r="3"><c r="A3"><v>1</v></c><c r="B3"><v>2</v></c><c r="C3"><v>3</v></c><c r="D3"><v>4</v></c></row>
          </sheetData><mergeCells><mergeCell ref="A1:C1"/><mergeCell ref="D1:D3"/></mergeCells>`,
        },
        { hidden: ['Secret'] }
      ),
      'a.xlsx'
    )
    expect(book.names).to.deep.equal(['Open'])
    const sheet = await book.read(0)
    expect(texts(sheet)).to.deep.equal([
      ['Group', '', ''],
      ['1', '3', ''],
    ])
    expect(sheet.hidden).to.equal(2)
    expect(sheet.merges).to.deep.equal([
      { top: 0, left: 0, bottom: 0, right: 1 },
      { top: 0, left: 2, bottom: 1, right: 2 },
    ])
  })

  it('reads dates that are counted from 1904', async function () {
    const sheet = await read(
      makeXlsx(
        { A: '<sheetData><row><c s="2"><v>1</v></c></row></sheetData>' },
        { styles: STYLES, workbook: '<workbookPr date1904="1"/>' }
      )
    )
    expect(sheet.rows[0][0]?.text).to.equal('02-01-1904')
  })

  it('shows the first rows of a very long sheet', async function () {
    const rows = Array.from(
      { length: 30000 },
      (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>${i}</v></c></row>`
    ).join('')
    const sheet = await read(
      makeXlsx({
        A: `<sheetData>${rows}</sheetData><mergeCells><mergeCell ref="A1:B1"/></mergeCells>`,
      })
    )
    expect(sheet.rowCount).to.equal(MAX_ROWS)
    expect(sheet.isCut).to.equal(true)
    expect(sheet.merges).to.have.length(1)
    const far = await read(
      makeXlsx({
        A: '<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="XFD1"><v>2</v></c></row></sheetData>',
      })
    )
    expect(far.columnCount).to.equal(1)
    expect(far.isCut).to.equal(true)
  })

  it('cuts XML with a prefix in the right place', function () {
    const xml =
      '<x:worksheet><x:sheetData><x:row><x:c/></x:row><x:row/><x:row></x:row></x:sheetData><x:mergeCells/></x:worksheet>'
    expect(firstRows(xml, 1)).to.deep.equal({
      xml: '<x:worksheet><x:sheetData><x:row><x:c/></x:row></x:sheetData><x:mergeCells/></x:worksheet>',
      isCut: true,
    })
    expect(firstRows(xml, 5).isCut).to.equal(false)
  })

  it('explains files that it can not read', async function () {
    const old = (word: string) =>
      new Uint8Array([
        0xd0,
        0xcf,
        0x11,
        0xe0,
        0xa1,
        0xb1,
        0x1a,
        0xe1,
        ...[...word].flatMap(letter => [letter.charCodeAt(0), 0]),
      ])
    expect(await problemOf(old('Workbook'))).to.equal('old_excel')
    expect(await problemOf(old('EncryptedPackage'))).to.equal('locked')
    const good = makeXlsx({ A: rowsXml([['x']]) })
    expect(await problemOf(good.slice(0, 700))).to.equal('damaged')
    expect(await problemOf(makeZip({ 'word/document.xml': '<a/>' }))).to.equal(
      'unknown_kind'
    )
    expect(
      await problemOf(makeZip({ 'xl/workbook.xml': '<a/>' }, { flags: 1 }))
    ).to.equal('locked')
    expect(
      await problemOf(
        new TextEncoder().encode('<html><table></table></html>'),
        'a.csv'
      )
    ).to.equal('unknown_kind')
    expect(
      await problemOf(makeXlsx({ A: '<sheetData><row></sheetData>' }))
    ).to.equal('damaged')
  })

  it('refuses entities and parts that grow without end', async function () {
    const more = {
      'xl/sharedStrings.xml':
        '<!DOCTYPE a [<!ENTITY b "bbbb">]><sst><si><t>&b;</t></si></sst>',
    }
    expect(
      await problemOf(makeXlsx({ A: rowsXml([['x']]) }, { more }))
    ).to.equal('damaged')
    const bomb = {
      'xl/sharedStrings.xml': ' '.repeat(65 * 1024 * 1024),
    }
    expect(
      await problemOf(makeXlsx({ A: rowsXml([['x']]) }, { more: bomb }))
    ).to.equal('too_large')
  })

  it('reads an .ods file', async function () {
    const content = `<office:document-content xmlns:office="o" xmlns:table="t" xmlns:text="x" xmlns:style="s" xmlns:fo="f">
      <office:automatic-styles><style:style style:name="ce1" style:family="table-cell"><style:text-properties fo:font-weight="bold"/></style:style></office:automatic-styles>
      <office:body><office:spreadsheet><table:table table:name="One"><table:table-column table:number-columns-repeated="3"/>
      <table:table-row><table:table-cell table:style-name="ce1" office:value-type="string" table:number-columns-spanned="2"><text:p>Head<text:s text:c="2"/>x</text:p></table:table-cell><table:covered-table-cell/></table:table-row>
      <table:table-row table:number-rows-repeated="2"><table:table-cell office:value-type="float" office:value="1.5"><text:p>1.50</text:p></table:table-cell><table:table-cell table:number-columns-repeated="2" office:value-type="date"><text:p>01/02/26</text:p></table:table-cell></table:table-row>
      <table:table-row table:number-rows-repeated="1048573"><table:table-cell table:number-columns-repeated="16384"/></table:table-row>
      </table:table></office:spreadsheet></office:body></office:document-content>`
    const sheet = await read(makeZip({ 'content.xml': content }), 0, 'a.ods')
    expect(texts(sheet)).to.deep.equal([
      ['Head  x', '', ''],
      ['1.50', '01/02/26', '01/02/26'],
      ['1.50', '01/02/26', '01/02/26'],
    ])
    expect(sheet.rows[0][0]?.bold).to.equal(true)
    expect(sheet.rows[1][0]?.kind).to.equal('number')
    expect(sheet.merges).to.have.length(1)
    expect(sheet.isCut).to.equal(false)
  })

  it('reads a CSV file with any separator', async function () {
    const csv = (text: string) =>
      read(new TextEncoder().encode(text), 0, 'data/my file.csv')
    const sheet = await csv('a;b\r\n"x; ""y""";1,5\r\n\r\nआशा;-2\r\n')
    expect(texts(sheet)).to.deep.equal([
      ['a', 'b'],
      ['x; "y"', '1,5'],
      ['', ''],
      ['आशा', '-2'],
    ])
    expect(sheet.name).to.equal('my file')
    expect(sheet.rows[1][1]?.kind).to.equal('number')
    expect(texts(await csv('sep=,\na,b'))).to.deep.equal([['a', 'b']])
    expect(texts(await csv('a\tb, c\n1\t2'))[0]).to.deep.equal(['a', 'b, c'])
    const old = new Uint8Array([0x63, 0x61, 0x66, 0xe9, 0x2c, 0x31])
    expect(texts(await read(old, 0, 'a.csv'))).to.deep.equal([['café', '1']])
  })

  it('keeps rows whose r attribute is invalid or non-positive', async function () {
    const sheet = await read(
      makeXlsx({
        S: '<sheetData><row r="0"><c r="A1"><v>1</v></c></row><row r="-5"><c r="A1"><v>2</v></c></row><row r="abc"><c r="A1"><v>3</v></c></row></sheetData>',
      })
    )
    expect(texts(sheet)).to.deep.equal([['1'], ['2'], ['3']])
  })

  it('reports a self-closing encryption-data element in an .ods as locked', async function () {
    const ods = makeZip({
      'content.xml': '<office:document-content/>',
      'META-INF/manifest.xml':
        '<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"><manifest:file-entry><manifest:encryption-data/></manifest:file-entry></manifest:manifest>',
    })
    expect(await problemOf(ods, 'locked.ods')).to.equal('locked')
  })

  it('caps very wide CSV rows while reading and marks them as cut', async function () {
    const wide = `${'a,'.repeat(500)}z`
    const sheet = await read(new TextEncoder().encode(wide), 0, 'wide.csv')
    expect(sheet.columnCount).to.equal(100)
    expect(sheet.isCut).to.equal(true)
    const trailing = `${'a,'.repeat(100)}`
    const exact = await read(new TextEncoder().encode(trailing), 0, 'exact.csv')
    expect(exact.columnCount).to.equal(100)
    expect(exact.isCut).to.equal(false)
  })

  it('refuses a single .xlsx row holding far more cells than Excel allows', async function () {
    const xml = `<worksheet><sheetData><row r="1">${'<c r="DA1"/>'.repeat(25_000)}</row></sheetData></worksheet>`
    expect(() => firstRows(xml, MAX_ROWS)).to.throw(FileProblem, 'too_large')
  })

  it('counts cells rather than markup printed inside them in a 5000-row workbook', async function () {
    const text = '<c /></row>'.repeat(1100) + '<c />'.repeat(2300)
    const first = ['A', 'B', 'C', 'D', 'E', 'F']
      .map(
        column =>
          `<c r="${column}1" t="inlineStr"><is><t><![CDATA[${text}]]></t></is></c>`
      )
      .join('')
    const rest = Array.from({ length: 4999 }, (_, i) =>
      i === MAX_ROWS - 1
        ? '<row><c t="inlineStr"><is><t><![CDATA[</sheetData>]]></t></is></c></row>'
        : `<row r="${i + 2}"><c r="A${i + 2}"><v>${i + 2}</v></c></row>`
    ).join('')
    const sheet = await read(
      makeXlsx({
        Data: `<sheetData><row r="1">${first}</row>${rest}</sheetData>`,
      })
    )
    expect(sheet.isCut).to.equal(true)
    expect(sheet.rowCount).to.equal(MAX_ROWS)
    expect(sheet.rows[0][0]?.text).to.equal(text)
    expect(sheet.rows[MAX_ROWS - 1][0]?.text).to.equal(String(MAX_ROWS))
  })

  it('uses the real row prefix when closing a clipped worksheet', function () {
    const kept =
      '<x:worksheet xmlns:x="urn:sheet"><x:sheetData><x:row>' +
      '<x:c><x:is><x:t><![CDATA[</row>]]></x:t></x:is></x:c></x:row>'
    expect(firstRows(kept + '<x:row><x:c>', 1)).to.deep.equal({
      xml: kept + '</x:sheetData></x:worksheet>',
      isCut: true,
    })
  })

  it('ignores inherited property names in .ods text alignment', async function () {
    const ods = makeZip({
      'content.xml': `<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"><office:automatic-styles><style:style style:name="s1"><style:paragraph-properties fo:text-align="constructor"/></style:style></office:automatic-styles><office:body><office:spreadsheet><table:table table:name="T"><table:table-row><table:table-cell table:style-name="s1"><text:p>hi</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>`,
    })
    const sheet = await read(ods, 0, 'align.ods')
    expect(sheet.rows[0][0]?.align).to.equal(undefined)
  })
})
