import { strToU8, zipSync } from 'fflate'
import { isoToSerial } from '../engine/dates'
import type { StatementResult } from '../engine/types'
import { exportColumns, type CellValue, type ExportColumn } from './table'

export interface NamedStatement {
    name: string
    result: StatementResult
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PKG = 'http://schemas.openxmlformats.org/package/2006'

/** Positions in the cellXfs list below. */
const STYLE = {
    text: 0,
    date: 1,
    money: 2,
    integer: 3,
    title: 4,
    label: 5,
    flaggedText: 6,
    flaggedDate: 7,
    flaggedMoney: 8,
    flaggedInteger: 9,
}

const STYLES = `${XML}<styleSheet xmlns="${MAIN}">
<numFmts count="1"><numFmt numFmtId="164" formatCode="dd\\-mmm\\-yyyy"/></numFmts>
<fonts count="3"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="14"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFBD9D5"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="10">${[
    [0, 0, 0],
    [164, 0, 0],
    [4, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
    [0, 2, 0],
    [0, 0, 2],
    [164, 0, 2],
    [4, 0, 2],
    [1, 0, 2],
]
    .map(
        ([fmt, font, fill]) =>
            `<xf numFmtId="${fmt}" fontId="${font}" fillId="${fill}" borderId="0" xfId="0"${fmt ? ' applyNumberFormat="1"' : ''}${font ? ' applyFont="1"' : ''}${fill ? ' applyFill="1"' : ''}/>`,
    )
    .join('')}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`

const escape = (s: string) =>
    s
        // Characters that XML 1.0 cannot hold at all.
        .replace(
            /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g,
            '',
        )
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')

function columnName(index: number): string {
    let name = ''
    for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name
    return name
}

class SharedStrings {
    private readonly ids = new Map<string, number>()
    private uses = 0

    id(s: string): number {
        // Excel refuses files with more than 32,767 characters in a cell.
        const text = s.slice(0, 32_767)
        this.uses++
        if (!this.ids.has(text)) this.ids.set(text, this.ids.size)
        return this.ids.get(text)!
    }

    xml(): string {
        const items = [...this.ids.keys()].map((s) => `<si><t xml:space="preserve">${escape(s)}</t></si>`).join('')
        return `${XML}<sst xmlns="${MAIN}" count="${this.uses}" uniqueCount="${this.ids.size}">${items}</sst>`
    }
}

const EXCEL_EPOCH = 25_569

function cellXml(ref: string, value: CellValue, kind: ExportColumn['kind'], style: number, strings: SharedStrings): string {
    if (value === null || value === '') return `<c r="${ref}" s="${style}"/>`
    if (kind === 'date') return `<c r="${ref}" s="${style}"><v>${isoToSerial(String(value)) + EXCEL_EPOCH}</v></c>`
    if (typeof value === 'number') return `<c r="${ref}" s="${style}"><v>${value}</v></c>`
    return `<c r="${ref}" s="${style}" t="s"><v>${strings.id(value)}</v></c>`
}

function statementSheet(result: StatementResult, columns: ExportColumn[], strings: SharedStrings): string {
    const rows = [
        `<row r="1">${columns.map((c, i) => `<c r="${columnName(i)}1" t="s"><v>${strings.id(c.label)}</v></c>`).join('')}</row>`,
    ]
    result.transactions.forEach((t, r) => {
        const flagged = t.status === 'mismatch' || t.note !== ''
        const cells = columns.map((c, i) => {
            const style = STYLE[c.kind] + (flagged ? STYLE.flaggedText : 0)
            return cellXml(`${columnName(i)}${r + 2}`, c.value(t), c.kind, style, strings)
        })
        rows.push(`<row r="${r + 2}">${cells.join('')}</row>`)
    })
    const widths = columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"/>`).join('')
    return `${XML}<worksheet xmlns="${MAIN}" xmlns:r="${REL}"><dimension ref="A1:${columnName(columns.length - 1)}${rows.length}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${widths}</cols><sheetData>${rows.join('')}</sheetData><pageMargins left="0.5" right="0.5" top="0.75" bottom="0.75" header="0.3" footer="0.3"/><tableParts count="1"><tablePart r:id="rId1"/></tableParts></worksheet>`
}

function tableXml(id: number, columns: ExportColumn[], rowCount: number): string {
    const ref = `A1:${columnName(columns.length - 1)}${rowCount + 1}`
    const list = columns.map((c, i) => `<tableColumn id="${i + 1}" name="${escape(c.label)}"/>`).join('')
    return `${XML}<table xmlns="${MAIN}" id="${id}" name="Transactions${id}" displayName="Transactions${id}" ref="${ref}" totalsRowShown="0"><autoFilter ref="${ref}"/><tableColumns count="${columns.length}">${list}</tableColumns><tableStyleInfo name="TableStyleLight11" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/></table>`
}

interface SheetInfo {
    name: string
    statement: NamedStatement
    columns: ExportColumn[]
}

function summarySheet(sheets: SheetInfo[], strings: SharedStrings): string {
    const rows: string[] = []
    let r = 0
    const text = (ref: string, s: string, style: number) => cellXml(ref, s, 'text', style, strings)
    const add = (label: string, cell: (ref: string) => string) => {
        r++
        rows.push(`<row r="${r}">${text(`A${r}`, label, STYLE.label)}${cell(`B${r}`)}</row>`)
    }
    const money = (value: number | null) => (ref: string) => cellXml(ref, value, 'money', STYLE.money, strings)
    const date = (value: string | null) => (ref: string) => cellXml(ref, value, 'date', STYLE.date, strings)
    const count = (value: number) => (ref: string) => cellXml(ref, value, 'integer', STYLE.integer, strings)

    for (const { name, statement, columns } of sheets) {
        const { transactions: all, openingBalance, closingBalance } = statement.result
        const dates = all
            .map((t) => t.date)
            .filter((d) => d !== null)
            .sort()
        // Live formulas, so the totals follow any correction made in the sheet.
        const sum = (field: 'debit' | 'credit') => (ref: string) => {
            const column = columnName(columns.findIndex((c) => c.field === field))
            const total = all.reduce((s, t) => s + Math.round((t[field] ?? 0) * 1000), 0) / 1000
            const range = `'${name.replaceAll("'", "''")}'!${column}2:${column}${all.length + 1}`
            return `<c r="${ref}" s="${STYLE.money}"><f>SUM(${escape(range)})</f><v>${total}</v></c>`
        }
        if (r) r++
        r++
        rows.push(`<row r="${r}">${text(`A${r}`, statement.name, STYLE.title)}</row>`)
        add('Sheet', (ref) => text(ref, name, STYLE.text))
        add('First date', date(dates[0] ?? null))
        add('Last date', date(dates.at(-1) ?? null))
        add('Transactions', count(all.length))
        add('Opening balance', money(openingBalance))
        add('Total debit', sum('debit'))
        add('Total credit', sum('credit'))
        add('Closing balance', money(closingBalance))
        add('Rows to check', count(all.filter((t) => t.status === 'mismatch' || t.note).length))
        for (const w of statement.result.warnings) add('Note', (ref) => text(ref, w, STYLE.text))
    }
    return `${XML}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols><col min="1" max="1" width="22" customWidth="1"/><col min="2" max="2" width="24" customWidth="1"/></cols><sheetData>${rows.join('')}</sheetData></worksheet>`
}

function sheetNames(statements: NamedStatement[]): string[] {
    const used = new Set(['summary', 'history'])
    return statements.map(({ name }) => {
        const base =
            statements.length === 1
                ? 'Transactions'
                : name
                      .replace(/\.pdf$/i, '')
                      .replace(/[\\/?*[\]:\u0000-\u001f]/g, ' ')
                      .replace(/^'+|'+$/g, '')
                      .trim()
                      .slice(0, 31) || 'Statement'
        let unique = base
        for (let n = 2; used.has(unique.toLowerCase()); n++) unique = `${base.slice(0, 30 - String(n).length)} ${n}`
        used.add(unique.toLowerCase())
        return unique
    })
}

/** Builds a workbook with one Excel table per statement and a summary sheet. */
export function toXlsx(statements: NamedStatement[]): Uint8Array<ArrayBuffer> {
    const names = sheetNames(statements)
    const sheets = statements.map((statement, i): SheetInfo => ({
        name: names[i],
        statement,
        columns: exportColumns(statement.result),
    }))
    const strings = new SharedStrings()
    const files: Record<string, Uint8Array> = {}
    const put = (path: string, xml: string) => (files[path] = strToU8(xml))

    sheets.forEach(({ statement, columns }, i) => {
        const n = i + 1
        put(`xl/worksheets/sheet${n}.xml`, statementSheet(statement.result, columns, strings))
        put(
            `xl/worksheets/_rels/sheet${n}.xml.rels`,
            `${XML}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/table" Target="../tables/table${n}.xml"/></Relationships>`,
        )
        put(`xl/tables/table${n}.xml`, tableXml(n, columns, statement.result.transactions.length))
    })
    const last = sheets.length + 1
    put(`xl/worksheets/sheet${last}.xml`, summarySheet(sheets, strings))
    put('xl/sharedStrings.xml', strings.xml())
    put('xl/styles.xml', STYLES)

    const all = [...names, 'Summary']
    put(
        'xl/workbook.xml',
        `${XML}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${all.map((s, i) => `<sheet name="${escape(s)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    )
    put(
        'xl/_rels/workbook.xml.rels',
        `${XML}<Relationships xmlns="${PKG}/relationships">${all.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${last + 1}" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId${last + 2}" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
    )
    put(
        '_rels/.rels',
        `${XML}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    )
    const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
    put(
        '[Content_Types].xml',
        `${XML}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/>${all.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type}.worksheet+xml"/>`).join('')}${names.map((_, i) => `<Override PartName="/xl/tables/table${i + 1}.xml" ContentType="${type}.table+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="${type}.sharedStrings+xml"/></Types>`,
    )
    return zipSync(files, { level: 6 }) as Uint8Array<ArrayBuffer>
}
