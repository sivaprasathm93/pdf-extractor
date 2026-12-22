import { CURRENCY_ONLY, detectDecimalMark, parseAmount, RUPEE_GLYPH_ONLY, type Amount, type DecimalMark } from './amounts'
import { detectDateOrder, isoToSerial, resolveDate, type RawDate } from './dates'
import { findHeaders } from './headers'
import { columnOf, computeSeparators, inferColumns, type Layout } from './layout'
import { IN_OR_OUT, NO_DATE, NOT_THE_DIFFERENCE, NOT_THE_TOTALS, skippedNote } from './notes'
import { fromUnits, mismatchNote, reconcile, toUnits, type CheckRow } from './reconcile'
import { splitMarkers, toLines, type Line } from './tokens'
import { findTotals, openingCandidates, printedFigures, sums } from './totals'
import type { Column, PageWords, ParseOptions, Place, PrintedTotals, Role, StatementResult, Transaction } from './types'

const OPENING =
    /^(opening bal|(balance )?(brought|carried)? ?forward from|balance (brought )?forward|balance b\/?f|brought forward|b\/f\b|previous (statement )?balance|start(ing)? balance|beginning balance|saldo (anterior|inicial|iniziale)|anfangssaldo|alter (konto)?(saldo|stand)|(ancien )?solde (initial|precedent|anterieur))/i
const CLOSING =
    /^(closing bal|balance (carried )?(forward )?(to|c\/?f)|balance carried|carried forward|c\/f\b|end(ing)? balance|new balance|saldo (final|finale)|endsaldo|neuer (konto)?(saldo|stand)|nouveau solde|solde final)/i
const TOTAL =
    /^((grand|sub|page|statement|transaction|period) ?-?totals?\b|totals?\b|\*+ ?end of|end of (statement|report|transactions))/i
const TIME = /^\(?\d{1,2}:\d{2}(:\d{2})?\)?$|^[ap]\.?m\.?$/i
const CARD = /credit card|card (statement|number|account)|minimum (payment|amount) due|payment due date|total amount due/i
const MONEY_IN =
    /\b(salary|deposit|refund|interest (paid|credit)|credit(ed)? interest|int\.? ?pd|cash ?back|neft cr|imps cr|by (transfer|cash|clearing)|payment (received|thank)|thank you|reversal|dividend)\b/i

type MoneyRole = 'debit' | 'credit' | 'amount' | 'balance'
const FLOW: MoneyRole[] = ['debit', 'credit', 'amount']

interface Row {
    line: Line
    kind: 'dated' | 'money' | 'text' | 'opening' | 'closing' | 'total' | 'stop'
    date?: RawDate
    valueDate?: RawDate
    year?: number
    time?: string
    text: Map<number, string>
    money: Partial<Record<MoneyRole, Amount>>
    type?: 'DR' | 'CR'
    /** Last figure on a summary line. */
    figure?: number
}

interface Draft {
    page: number
    /** The printed lines this entry was read from. */
    lines: Set<Line>
    date?: RawDate
    valueDate?: RawDate
    time?: string
    columns: Column[]
    text: Map<number, string[]>
    money: Partial<Record<MoneyRole, Amount>>
    type?: 'DR' | 'CR'
    openingBefore?: number | null
    startsSection?: boolean
}

const hasFlow = (m: Row['money']) => FLOW.some((r) => m[r] && m[r]!.value !== 0)

function readRow(line: Line, layout: Layout, decimal: DecimalMark): Row {
    const { columns, separators } = layout
    const plain = line.tokens
        .filter((t) => !t.date && !t.money)
        .map((t) => t.text)
        .join(' ')
        .trim()
    const cells = new Map<number, typeof line.tokens>()
    for (const t of line.tokens) {
        const at = columnOf(t, separators)
        if (!cells.has(at)) cells.set(at, [])
        cells.get(at)!.push(t)
    }

    const row: Row = { line, kind: 'text', text: new Map(), money: {} }
    const addText = (at: number, text: string) => row.text.set(at, [row.text.get(at), text].filter(Boolean).join(' '))
    const textColumnBefore = (at: number) => {
        for (let i = at; i >= 0; i--) if (columns[i].role === 'description' || columns[i].role === 'reference') return i
        return columns.findIndex((c) => c.role === 'description')
    }
    let strayDateText = false

    for (const [at, tokens] of cells) {
        const role = columns[at].role
        const text = tokens.map((t) => t.text).join(' ')
        if (role === 'date' || role === 'valueDate') {
            const dated = tokens.find((t) => t.date)
            if (dated) {
                row[role] = dated.date
                if (role === 'date') row.time = dated.text.match(/\d{1,2}:\d{2}(:\d{2})?(\s?[ap]m)?$/i)?.[0]
            }
            for (const t of tokens) {
                if (t.date) continue
                if (TIME.test(t.text)) {
                    row.time = [row.time, t.text].filter(Boolean).join(' ')
                    continue
                }
                if (/^(19|20)\d{2}$/.test(t.text) || (/^\d{2}$/.test(t.text) && tokens.length === 1)) row.year = Number(t.text)
                else if (dated && t.x0 > dated.x1 && role === 'date') addText(textColumnBefore(columns.length - 1), t.text)
                else if (!dated && role === 'date' && !/^\d{1,4}$/.test(t.text)) strayDateText = true
            }
        } else if (role === 'debit' || role === 'credit' || role === 'amount' || role === 'balance') {
            let amount = parseAmount(text, decimal)
            if (!amount) {
                // Something else shares the cell: keep the last figure, pass words to the text.
                const figure = tokens.findLast((t) => t.money && parseAmount(t.text, decimal))
                if (figure) amount = parseAmount(figure.text, decimal)
                for (const t of tokens) {
                    if (t === figure || !/[\p{L}\p{N}]/u.test(t.text)) continue
                    // The rupee sign, left behind by an amount that could not be read.
                    if (CURRENCY_ONLY.test(t.text) || RUPEE_GLYPH_ONLY.test(t.text)) continue
                    if (/^\(?(dr|cr)\.?\)?$/i.test(t.text))
                        row.type ??= /c/i.test(t.text[t.text.startsWith('(') ? 1 : 0]) ? 'CR' : 'DR'
                    else addText(textColumnBefore(at), t.text)
                }
            }
            if (amount) row.money[role] = amount
        } else if (role === 'type') {
            const m = text.match(/^\(?(dr|d|debit|withdrawal|cr|c|credit|deposit)\.?\)?$/i)
            if (m) row.type = /^c|^dep/i.test(m[1]) ? 'CR' : 'DR'
            else addText(at, text)
        } else if (role !== 'ignore') {
            addText(at, text)
        }
    }

    const last = line.tokens.findLast((t) => t.money)
    const figure = last ? parseAmount(last.text, decimal) : null
    const flowCount = FLOW.filter((r) => row.money[r] && row.money[r]!.value !== 0).length
    const summary = OPENING.test(plain) ? 'opening' : CLOSING.test(plain) ? 'closing' : TOTAL.test(plain) ? 'total' : null
    if (summary && (summary === 'total' ? !row.date : flowCount === 0 || (!row.money.balance && flowCount === 1))) {
        row.kind = summary
        if (figure) row.figure = signedBalance(figure)
    } else if (row.date) row.kind = 'dated'
    else if (row.money.debit?.value && row.money.credit?.value) row.kind = 'total'
    else if (strayDateText) row.kind = 'stop'
    else if (hasFlow(row.money) || row.money.balance) row.kind = 'money'
    return row
}

const signedBalance = (a: Amount) => (a.marker === 'DR' ? -Math.abs(a.value) : a.value)

/** Removes running titles and footers: text outside the table at the same height on most pages. */
function dropRepeated(pages: Line[][]): Line[][] {
    if (pages.length < 2) return pages
    const seen = new Map<string, { y: number; pages: number }[]>()
    const keyOf = (l: Line) => l.text.replace(/\d+/g, '#')
    // Inside the table, a wrapped line can fall at the same height on several pages.
    const beside = new Set<Line>()
    const outside = pages.map((lines) => {
        const headers = findHeaders(lines)
        const rows = tableLines(lines)
        const from = headers.length ? headers[0].start : lines.indexOf(rows[0])
        let to = Math.max(
            lines.lastIndexOf(rows.at(-1)!),
            headers.length ? headers.at(-1)!.start + headers.at(-1)!.count - 1 : -1,
        )
        const free = (l: Line) => !l.tokens.some((t) => t.money) && !OPENING.test(l.text) && !CLOSING.test(l.text)
        const result = lines.filter((l, i) => (i < from || i > to) && free(l))
        // Text right below the last row may still belong to it. A stray footer in a
        // description is easy to see, a lost line is not, so these lines need more proof.
        while (to >= 0 && lines[to + 1] && lines[to + 1].y - lines[to].y < lines[to].h * 2) beside.add(lines[++to])
        return result
    })
    for (const l of outside.flat()) {
        const slots = seen.get(keyOf(l)) ?? seen.set(keyOf(l), []).get(keyOf(l))!
        const slot = slots.find((s) => Math.abs(s.y - l.y) < 3)
        if (slot) slot.pages++
        else slots.push({ y: l.y, pages: 1 })
    }
    const needed = Math.max(2, Math.ceil(pages.length * 0.5))
    const repeated = new Set(
        outside
            .flat()
            .filter((l) =>
                seen
                    .get(keyOf(l))!
                    .some((s) => Math.abs(s.y - l.y) < 3 && s.pages >= (beside.has(l) ? Math.max(3, pages.length) : needed)),
            ),
    )
    return pages.map((lines) => lines.filter((l) => !repeated.has(l)))
}

interface Block {
    layout: Layout
    /** Lines of one page. */
    lines: Line[]
    headed: boolean
    /** The lines sit above another heading, so they may be letterhead, not rows. */
    doubtful: boolean
}

const sameLayout = (a: Column[], b: Column[]) =>
    a.length === b.length && a.every((c, i) => c.role === b[i].role && Math.abs(c.x0 + c.x1 - b[i].x0 - b[i].x1) < 12)

function buildBlocks(pages: Line[][], roles?: Role[]): Block[] {
    const layouts: Layout[] = []
    const blocks: Block[] = []
    let current: Layout | null = null
    for (const lines of pages) {
        const headers = findHeaders(lines)
        const first = headers[0]?.start ?? lines.length
        if (current && first > 0)
            blocks.push({ layout: current, lines: lines.slice(0, first), headed: false, doubtful: headers.length > 0 })
        headers.forEach((h, i) => {
            const columns = roles?.length === h.columns.length ? h.columns.map((c, k) => ({ ...c, role: roles[k] })) : h.columns
            current = layouts.find((l) => sameLayout(l.columns, columns)) ?? null
            if (!current) layouts.push((current = { columns, separators: [], lines: [] }))
            const end = headers[i + 1]?.start ?? lines.length
            blocks.push({ layout: current, lines: lines.slice(h.start + h.count, end), headed: true, doubtful: false })
        })
    }
    for (const b of blocks) if (b.layout.columns.some((c) => c.role === 'type')) b.lines = b.lines.map(splitMarkers)
    for (const b of blocks) if (!b.doubtful) b.layout.lines.push(...tableLines(b.lines))
    for (const l of layouts) l.separators = computeSeparators(l.columns, l.lines)
    return blocks.filter(
        (b) =>
            !b.doubtful ||
            b.lines.some(
                (l) =>
                    l.tokens.some((t) => t.date && b.layout.columns[columnOf(t, b.layout.separators)].role === 'date') &&
                    l.tokens.some((t) => t.money),
            ),
    )
}

/** From the first to the last dated line with a figure: leaves out notes around the table. */
function tableLines(lines: Line[]): Line[] {
    const isRow = (l: Line) => l.tokens.some((t) => t.date) && l.tokens.some((t) => t.money)
    const first = lines.findIndex(isRow)
    return first < 0 ? [] : lines.slice(first, lines.findLastIndex(isRow) + 1)
}

function inferBlocks(pages: Line[][], roles?: Role[]): Block[] {
    let columns = inferColumns(pages.flat())
    if (!columns) return []
    if (roles?.length === columns.length) columns = columns.map((c, i) => ({ ...c, role: roles[i] }))
    const layout: Layout = { columns, separators: [], lines: pages.flatMap(tableLines) }
    layout.separators = computeSeparators(columns, layout.lines)
    return pages.map((lines) => ({ layout, lines: tableLines(lines), headed: false, doubtful: false }))
}

interface Assembly {
    drafts: Draft[]
    opening: number | null
    closing: number | null
    sections: number
}

function assemble(blocks: Block[], decimal: DecimalMark): Assembly {
    const tables = blocks.map((b) => ({ ...b, rows: b.lines.map((l) => readRow(l, b.layout, decimal)) }))
    const allRows = tables.flatMap((t) => t.rows)

    // Some banks print the figure on the last line of an entry instead of the first.
    const dated = allRows.filter((r) => r.kind === 'dated')
    const amountLast = dated.filter((r) => !hasFlow(r.money)).length > dated.length * 0.4

    // Others centre the date beside a tall description, so text starts above the date.
    const steps = tables.flatMap((t) =>
        t.rows
            .filter((r) => r.kind === 'dated')
            .map((r, i, all) => (i ? r.line.y - all[i - 1].line.y : 0))
            .filter((s) => s > 0),
    )
    const pitch = steps.sort((a, b) => a - b)[steps.length >> 1] ?? 0
    const centred = !amountLast && tables.some((t, i) => textLeadsDate(t.rows, i === 0 ? pitch : 0))

    const drafts: Draft[] = []
    let current: Draft | null = null
    let open = false
    let lastDate: RawDate | undefined
    let openingBefore: number | null = null
    let startsSection = false
    let opening: number | null = null
    let closing: number | null = null
    let sections = 1

    const addText = (d: Draft, row: Row) => {
        d.lines.add(row.line)
        for (const [at, text] of row.text) {
            if (!d.text.has(at)) d.text.set(at, [])
            d.text.get(at)!.push(text)
        }
        if (row.year !== undefined && d.date && d.date.year === undefined) {
            d.date = { ...d.date, year: row.year < 100 ? 2000 + row.year : row.year }
            lastDate = d.date
        }
        d.valueDate ??= row.valueDate
        d.time ??= row.time
    }
    const addMoney = (d: Draft, row: Row) => {
        d.lines.add(row.line)
        for (const role of [...FLOW, 'balance'] as MoneyRole[])
            if (row.money[role] && !d.money[role]?.value) d.money[role] = row.money[role]
        d.type ??= row.type
    }
    const begin = (row: Row, lead: Row[], columns: Column[], date: RawDate | undefined) => {
        current = {
            page: row.line.page,
            lines: new Set(),
            date,
            valueDate: row.valueDate,
            columns,
            text: new Map(),
            money: {},
            openingBefore,
            startsSection,
        }
        openingBefore = null
        startsSection = false
        for (const r of [...lead, row]) addText(current, r)
        addMoney(current, row)
        drafts.push(current)
        open = true
    }

    for (const { rows, layout, headed } of tables) {
        let i = 0
        let lead: Row[] = []
        while (i < rows.length) {
            const row = rows[i]
            if (row.kind === 'text') {
                let end = i
                while (end < rows.length && rows[end].kind === 'text') end++
                const run = rows.slice(i, end)
                const split = splitRun(run, rows[i - 1], rows[end], { current, open, amountLast, centred, headed })
                if (current) for (const r of run.slice(0, split.toCurrent)) addText(current, r)
                lead = split.restToNext ? run.slice(split.toCurrent) : []
                i = end
                continue
            }
            const active = current as Draft | null
            if (row.kind === 'dated') {
                begin(row, lead, layout.columns, row.date)
                lastDate = (current as Draft | null)!.date
            } else if (row.kind === 'money' && open && active) {
                if (!hasFlow(active.money) && !lead.length) {
                    addText(active, row)
                    addMoney(active, row)
                } else if (hasFlow(row.money) && (lead.length || row.text.size)) {
                    begin(row, lead, layout.columns, lastDate)
                } else if (!active.money.balance) addMoney(active, row)
            } else if (row.kind === 'money' && hasFlow(row.money) && row.text.size && lastDate && openingBefore !== null) {
                begin(row, lead, layout.columns, lastDate)
            } else if (row.kind === 'opening') {
                if (row.figure !== undefined) {
                    const previous = drafts.at(-1)?.money.balance
                    if (drafts.length && previous && signedBalance(previous) !== row.figure) {
                        startsSection = true
                        sections++
                    }
                    openingBefore = row.figure
                    opening ??= row.figure
                }
                if (row.date) lastDate = row.date
                open = false
            } else if (row.kind === 'closing') {
                if (row.figure !== undefined) closing = row.figure
                open = false
            } else if (row.kind === 'total' || row.kind === 'stop') open = false
            lead = []
            i++
        }
    }
    return { drafts, opening, closing, sections }
}

/**
 * True when some text clearly sits closer to the dated line below it than to the one above.
 * Text above the very first date counts only if it is closer than rows normally are, given
 * by `pitch`. Otherwise it is a line of its own, such as the cardholder's name.
 */
function textLeadsDate(rows: Row[], pitch: number): boolean {
    for (let i = 0; i < rows.length; i++) {
        if (rows[i].kind !== 'text') continue
        let end = i
        while (rows[end]?.kind === 'text') end++
        if (rows[end]?.kind === 'dated') {
            const gaps = rows.slice(Math.max(i, 1), end + 1).map((r, k) => r.line.y - rows[Math.max(i, 1) + k - 1].line.y)
            if (i === 0 ? gaps.at(-1)! < Math.min(rows[end].line.h * 1.9, pitch / 1.2) : gaps.at(-1)! * 1.2 < Math.max(...gaps))
                return true
        }
        i = end
    }
    return false
}

/** Decides how many lines of a run of plain text belong to the entry above it. */
function splitRun(
    run: Row[],
    before: Row | undefined,
    after: Row | undefined,
    s: { current: Draft | null; open: boolean; amountLast: boolean; centred: boolean; headed: boolean },
): { toCurrent: number; restToNext: boolean } {
    const n = run.length
    const next = after && (after.kind === 'dated' || after.kind === 'money') ? after : undefined
    if (s.open && s.current && !hasFlow(s.current.money) && after?.kind === 'money') return { toCurrent: n, restToNext: false }

    if (!before) {
        // Top of a page: an entry carried over from the page before, or a centred first entry.
        if (s.centred) return { toCurrent: 0, restToNext: Boolean(next) }
        return { toCurrent: s.open && s.headed ? Math.min(n, 4) : 0, restToNext: false }
    }
    if (!s.open) return { toCurrent: 0, restToNext: Boolean(next) && (s.centred || (s.amountLast && after!.kind === 'money')) }

    const ys = [before, ...run, ...(next ? [next] : [])].map((r) => r.line.y)
    const gaps = ys.slice(1).map((y, i) => y - ys[i])
    if (!next) {
        // Bottom of the table: stop at the first gap wider than normal line spacing.
        let keep = 0
        while (keep < n && gaps[keep] < run[keep].line.h * 2 && gaps[keep] < (gaps[keep - 1] ?? Infinity) * 1.3) keep++
        return { toCurrent: keep, restToNext: false }
    }
    const widest = gaps.indexOf(Math.max(...gaps))
    const others = Math.max(...gaps.filter((_, i) => i !== widest))
    if (gaps[widest] > others * 1.2) return { toCurrent: widest, restToNext: true }
    if (s.amountLast && after!.kind === 'money') return { toCurrent: 0, restToNext: true }
    if (s.centred) {
        const middle = (ys[0] + ys.at(-1)!) / 2
        return { toCurrent: run.filter((r) => r.line.y <= middle).length, restToNext: true }
    }
    return { toCurrent: n, restToNext: true }
}

function findPeriod(lines: Line[], order: 'DMY' | 'MDY'): { from: number; to: number } | null {
    const serials: number[] = []
    for (const line of lines) {
        const own = line.tokens
            .filter((t) => t.date?.year !== undefined)
            .map((t) => resolveDate(t.date!, order, null))
            .filter((d) => d !== null)
            .map(isoToSerial)
        if (
            own.length === 2 &&
            own[1] > own[0] &&
            own[1] - own[0] < 800 &&
            /period|from|\bto\b|through|until|[-–]/i.test(line.text)
        ) {
            return { from: own[0], to: own[1] }
        }
        serials.push(...own)
    }
    if (serials.length) {
        const to = Math.max(...serials)
        return { from: to - 40, to }
    }
    const years = lines.flatMap((l) => l.text.match(/\b20\d{2}\b/g) ?? []).map(Number)
    return years.length
        ? { from: isoToSerial(`${Math.max(...years)}-01-01`), to: isoToSerial(`${Math.max(...years)}-12-31`) }
        : null
}

interface Flow {
    debit: number | null
    credit: number | null
    /** Null when nothing printed says whether the money went in or out. */
    signed: number | null
    size: number
}

/** Turns the printed debit, credit or single amount into a signed movement. */
function readFlows(drafts: Draft[], card: boolean): Flow[] {
    const singles = drafts.map((d) => d.money.amount).filter((a) => a !== undefined)
    const marker = (d: Draft) => d.money.amount?.marker ?? d.type ?? null
    const anyDr = drafts.some((d) => marker(d) === 'DR')
    const anyCr = drafts.some((d) => marker(d) === 'CR')
    const anyPlus = singles.some((a) => a.plus)
    const anyNegative = singles.some((a) => a.value < 0)
    const mostlyNegative = (role: 'debit' | 'credit') => {
        const values = drafts.map((d) => d.money[role]?.value ?? 0).filter((v) => v !== 0)
        return values.filter((v) => v < 0).length * 2 > values.length
    }
    const flip = { debit: mostlyNegative('debit'), credit: mostlyNegative('credit') }

    return drafts.map((d) => {
        let signed: number | null = 0
        let size = 0
        const { debit, credit, amount } = d.money
        if (debit?.value || credit?.value) {
            // A negative figure among positive debits is a reversal, so it counts as money in.
            const out = (debit?.value ?? 0) * (flip.debit ? -1 : 1)
            const into = (credit?.value ?? 0) * (flip.credit ? -1 : 1)
            signed = toUnits(into) - toUnits(out)
            size = Math.abs(signed)
        } else if (amount) {
            size = Math.abs(toUnits(amount.value))
            const m = marker(d)
            if (m) signed = (m === 'CR' ? 1 : -1) * toUnits(amount.value)
            else if (anyCr && !anyDr) signed = -toUnits(amount.value)
            else if (anyDr && !anyCr) signed = toUnits(amount.value)
            else if (anyPlus) signed = amount.plus ? toUnits(amount.value) : -Math.abs(toUnits(amount.value))
            else if (anyNegative) signed = toUnits(amount.value) * (card ? -1 : 1)
            else signed = null
        }
        return { debit: null, credit: null, signed, size }
    })
}

function attempt(blocks: Block[], pages: Line[][], decimal: DecimalMark, inferred: boolean, options: ParseOptions) {
    const { drafts: all, opening, closing, sections } = assemble(blocks, decimal)
    const drafts = all.filter((d) => hasFlow(d.money))
    // A figure sitting on a left-out row still anchors the balance for the next one.
    const skipped = all.filter((d) => !hasFlow(d.money) && (d.money.balance || d.text.size))

    const lines = pages.flat()
    const tableDates = drafts.flatMap((d) => [d.date, d.valueDate]).filter((d) => d !== undefined)
    const detected = detectDateOrder(
        tableDates.some((d) => (d.a ?? 0) > 12 || (d.b ?? 0) > 12)
            ? tableDates
            : [
                  ...tableDates,
                  ...lines.flatMap((l) =>
                      l.tokens.flatMap((t) => (t.date && ((t.date.a ?? 0) > 12 || (t.date.b ?? 0) > 12) ? [t.date] : [])),
                  ),
              ],
    )
    const dateOrder = options.dateOrder ?? detected.order
    const period = findPeriod(lines, dateOrder)
    const isoOf = (d: Draft) => (d.date ? resolveDate(d.date, dateOrder, period) : null)
    const isoDates = drafts.map(isoOf)

    const card = CARD.test(lines.map((l) => l.text).join('\n'))
    const flows = readFlows(drafts, card)
    const checks: CheckRow[] = drafts.map((d, i) => ({
        flow: flows[i].signed,
        size: flows[i].size,
        balance: d.money.balance ? toUnits(signedBalance(d.money.balance)) : null,
        openingBefore: d.openingBefore != null ? toUnits(d.openingBefore) : null,
        startsSection: d.startsSection,
    }))

    let falling = 0
    for (let i = 1; i < isoDates.length; i++) {
        const [a, b] = [isoDates[i - 1], isoDates[i]]
        if (a && b && a !== b) falling += a > b ? 1 : -1
    }
    const result = reconcile(checks, falling > 0, openingCandidates(pages, decimal))
    // With no heading to go by, balances that move the wrong way mean the guess was swapped.
    const swap = inferred && result.liability && !options.roles
    return { drafts, isoOf, isoDates, detected, dateOrder, flows, checks, result, swap, opening, closing, sections, skipped, card }
}

function placeOf({ page, lines }: Draft): Place {
    // A long entry can run on to the next page. The part with its date is the one to show.
    const own = [...lines].filter((l) => l.page === page)
    const tokens = own.flatMap((l) => l.tokens)
    return {
        page,
        x0: Math.min(...tokens.map((t) => t.x0)),
        x1: Math.max(...tokens.map((t) => t.x1)),
        top: Math.min(...own.map((l) => l.y - l.h)),
        bottom: Math.max(...own.map((l) => l.y + l.h * 0.35)),
    }
}

/** The first entries as printed. Without entries, the first lines that could have been one. */
function samplesOf(columns: Column[], blocks: Block[], drafts: Draft[]): string[][] {
    const own = blocks.filter((b) => b.layout.columns === columns)
    if (!own.length) return []
    const { separators } = own[0].layout
    const entries = drafts.filter((d) => d.columns === columns).map((d) => [...d.lines])
    const lines = own.flatMap((b) => b.lines).filter((l) => l.tokens.some((t) => t.date || t.money)).map((l) => [l])
    return (entries.length ? entries : lines).slice(0, 4).map((entry) => {
        const tokens = entry.flatMap((l) => l.tokens)
        return columns.map((_, at) => tokens.filter((t) => columnOf(t, separators) === at).map((t) => t.text).join(' '))
    })
}

export function parseStatement(input: PageWords[], options: ParseOptions = {}): StatementResult {
    const decimal = detectDecimalMark(input.flatMap((p) => p.words.map((w) => w.text)))
    const pages = dropRepeated(input.map((p) => toLines(p, decimal)))

    let blocks = buildBlocks(pages, options.roles)
    let read = attempt(blocks, pages, decimal, false, options)
    let inferred = false
    const rowsLikeEntries = pages
        .flat()
        .filter((l) => l.tokens.slice(0, 2).some((t) => t.date) && l.tokens.some((t) => t.money)).length
    if (read.drafts.length < rowsLikeEntries * 0.5) {
        const guess = inferBlocks(pages, options.roles)
        const other = attempt(guess, pages, decimal, true, options)
        if (other.drafts.length > read.drafts.length * 1.5) {
            blocks = guess
            read = other
            inferred = true
        }
    }

    const { drafts, isoDates, detected, dateOrder, checks, result, swap, card } = read
    const warnings: string[] = []
    const extraLabels: string[] = []
    const hasTimes = drafts.some((d) => d.time)
    if (hasTimes) extraLabels.push('Time')
    const typeIsText = drafts.some((d) => d.columns.some((c, i) => c.role === 'type' && d.text.has(i)))
    const isExtra = (c: Column) => c.role === 'other' || (c.role === 'type' && typeIsText)
    // Two unrecognised columns can share a heading, so the position keeps them apart.
    const extraName = (columns: Column[], i: number) => {
        const label = columns[i].label || `Column ${i + 1}`
        const earlier = columns.slice(0, i).filter((c) => isExtra(c) && (c.label || '') === columns[i].label).length
        return earlier ? `${label} ${earlier + 1}` : label
    }

    /** What an entry says, without its amounts. */
    const describe = (d: Draft, date: string | null) => {
        const pick = (role: Role, glue: string) => {
            const parts: string[] = []
            d.columns.forEach((c, at) => c.role === role && parts.push(...(d.text.get(at) ?? [])))
            return parts.join(glue).replace(/\s+/g, ' ').trim()
        }
        const extra: Record<string, string> = {}
        if (hasTimes) extra.Time = d.time ?? ''
        d.columns.forEach((c, at) => {
            if (!isExtra(c)) return
            const name = extraName(d.columns, at)
            if (!extraLabels.includes(name)) extraLabels.push(name)
            extra[name] = (d.text.get(at) ?? []).join(' ')
        })

        return {
            page: d.page,
            place: placeOf(d),
            date,
            valueDate: d.valueDate ? (resolveDate(d.valueDate, dateOrder, null) ?? null) : null,
            description: pick('description', ' '),
            reference: pick('reference', ''),
            extra,
        }
    }

    const transactions = drafts.map((d, i): Transaction => {
        const text = describe(d, isoDates[i])
        const checked = result.rows[i]
        const notes: string[] = []
        let flow = checked.flow
        if (flow === null) {
            flow = MONEY_IN.test(text.description) ? checks[i].size : -checks[i].size
            notes.push(IN_OR_OUT)
        } else if (swap) flow = -flow
        if (checked.status === 'mismatch') {
            notes.push(mismatchNote(checked.expected))
        }
        if (!isoDates[i]) {
            const raw = d.date
            const written = raw ? [raw.day ?? raw.a, raw.month ?? raw.b].join('/') : ''
            notes.push(
                raw && raw.year === undefined ? `Date ${written} has no year in this document.` : NO_DATE,
            )
        }
        return {
            ...text,
            debit: flow < 0 ? fromUnits(-flow) : null,
            credit: flow > 0 ? fromUnits(flow) : null,
            balance: checks[i].balance === null ? null : fromUnits(checks[i].balance!),
            status: checked.status,
            note: notes.join(' '),
            ...(checked.status === 'mismatch' && checked.expected !== null && { expected: fromUnits(checked.expected) }),
            ...(checked.flow === null && { unsure: true }),
            ...(d.openingBefore != null && { openingBefore: d.openingBefore }),
            ...(d.startsSection && { startsSection: true }),
        }
    })

    const ordered = result.newestFirst ? checks.toReversed() : checks
    const lastBalance = ordered.findLast((c) => c.balance !== null)?.balance ?? null
    let opening = result.opening ?? (read.opening === null ? null : toUnits(read.opening))
    let closing = lastBalance ?? (read.closing === null ? null : toUnits(read.closing))
    let liability = !swap && result.liability && result.closed > 0

    // Without a balance per row, the opening and closing figures can still prove the total.
    if (lastBalance === null && opening !== null && closing !== null && transactions.length) {
        const net = transactions.reduce((sum, t) => sum + toUnits(t.credit ?? 0) - toUnits(t.debit ?? 0), 0)
        if (Math.abs(closing - opening) === Math.abs(net) && result.rows.every((r) => r.flow !== null)) {
            for (const t of transactions) t.status = 'ok'
        } else warnings.push(NOT_THE_DIFFERENCE)
    }
    let totals: PrintedTotals | null = null
    let figures: number[] = []
    // Card statements print what was spent and what was paid. Matching both proves the rows.
    if (lastBalance === null && opening === null && transactions.length > 1) {
        const printed = printedFigures(pages, decimal)
        const { spent, paid } = sums(transactions)
        figures = [...printed]
        if ((!spent || printed.has(spent)) && (!paid || printed.has(paid)) && result.rows.every((r) => r.flow !== null)) {
            for (const t of transactions) t.status = 'ok'
            const start = openingCandidates(pages, decimal).find((o) => printed.has(o + spent - paid))
            if (start !== undefined) {
                opening = start
                closing = start + spent - paid
                liability = true
                totals = { opening, spent, paid, closing }
            }
        } else {
            totals = findTotals(pages, decimal, transactions)
            if (totals) warnings.push(NOT_THE_TOTALS)
        }
    }
    if (lastBalance !== null && read.closing !== null && read.sections === 1 && toUnits(read.closing) !== lastBalance) {
        warnings.push(
            `The statement prints a closing balance of ${read.closing.toFixed(2)}, but the last row shows ${fromUnits(lastBalance).toFixed(2)}.`,
        )
    }
    if (read.skipped.length) warnings.push(skippedNote(read.skipped.length))
    if (read.sections > 1)
        warnings.push(`This file seems to hold ${read.sections} accounts or statements. Their rows are listed one after another.`)

    // The layout that produced most rows is the one worth showing and correcting.
    const uses = new Map<Column[], number>()
    for (const d of drafts) uses.set(d.columns, (uses.get(d.columns) ?? 0) + 1)
    const main = [...uses].sort((a, b) => b[1] - a[1])[0]?.[0] ?? blocks[0]?.layout.columns ?? []
    if (inferred && transactions.length)
        warnings.push('No column headings were found, so the columns were worked out from the figures.')

    return {
        transactions,
        columns: main,
        samples: samplesOf(main, blocks, drafts),
        extraLabels: extraLabels.filter((l) => transactions.some((t) => t.extra[l])),
        openingBalance: opening === null ? null : fromUnits(opening),
        closingBalance: closing === null ? null : fromUnits(closing),
        dateOrder,
        dateOrderAmbiguous: detected.ambiguous,
        newestFirst: result.newestFirst,
        liability: liability || (card && result.liability),
        warnings,
        skipped: read.skipped.map((d) => ({
            ...describe(d, read.isoOf(d)),
            debit: null,
            credit: null,
            balance: d.money.balance ? signedBalance(d.money.balance) : null,
            status: 'unchecked',
            note: '',
        })),
        totals,
        figures,
    }
}
