/**
 * A statement as the app holds it: what was read, how it was interpreted, and the
 * corrections made by hand. Pure functions, so React state is never changed in place.
 */

import { parseAmount } from './engine/amounts'
import { detectDateOrder, parseDate, resolveDate } from './engine/dates'
import { parseStatement } from './engine/parse'
import { recheck } from './engine/recheck'
import { fromUnits, toUnits } from './engine/reconcile'
import { sums } from './engine/totals'
import type { PageWords, ParseOptions, StatementResult, Transaction } from './engine/types'
import type { ServerRow } from './types'

export interface Statement {
    /** Words with their positions. Empty when the server read the file. */
    pages: PageWords[]
    options: ParseOptions
    result: StatementResult
    /** Opening balance the first row was proved against, for later checks. */
    opening: number | null
    edited: boolean
    /** The user has seen that the rows miss the printed totals and left it so. */
    gapKept?: boolean
}

export function interpret(pages: PageWords[], options: ParseOptions = {}): Statement {
    const result = parseStatement(pages, options)
    const { transactions, newestFirst, openingBalance } = result
    const oldest = newestFirst ? transactions.at(-1) : transactions[0]
    return { pages, options, result, opening: oldest?.status === 'ok' ? openingBalance : null, edited: false }
}

/** Replaces the rows after a correction and runs the balance check again. */
export function withRows(statement: Statement, transactions: Transaction[], skipped = statement.result.skipped): Statement {
    // recheck() writes to the rows, so it gets copies.
    const result = { ...statement.result, skipped, transactions: transactions.map((t) => ({ ...t })) }
    recheck(result, statement.opening)
    return { ...statement, result, edited: true, gapKept: false }
}

/** Gives rows from the Flask API the same shape and the same balance check. */
export function fromServer(rows: ServerRow[]): Statement {
    const dates = rows.map((row) => parseDate(row.date))
    const { order, ambiguous } = detectDateOrder(dates.filter((d) => d !== null))
    const money = (text: string) => {
        const amount = parseAmount(text)
        return amount && amount.value * (amount.marker === 'DR' ? -1 : 1)
    }
    // Some banks print 0.00 in the column that does not apply.
    const flow = (text: string) => Math.abs(money(text) ?? 0) || null
    const transactions = rows.map((row, i): Transaction => ({
        page: 0,
        date: dates[i] && resolveDate(dates[i], order, null),
        valueDate: null,
        description: row.details,
        reference: row.cheque,
        debit: flow(row.debit),
        credit: flow(row.credit),
        balance: money(row.balance),
        extra: {},
        status: 'unchecked',
        note: '',
    }))
    const known = transactions.map((t) => t.date).filter((d) => d !== null)
    const newestFirst = known.length > 1 && known[0] > known.at(-1)!
    const result: StatementResult = {
        transactions,
        columns: [],
        samples: [],
        extraLabels: [],
        openingBalance: null,
        closingBalance: (newestFirst ? transactions[0] : transactions.at(-1))?.balance ?? null,
        dateOrder: order,
        dateOrderAmbiguous: ambiguous,
        newestFirst,
        liability: false,
        warnings: [],
        skipped: [],
        totals: null,
        figures: [],
    }
    recheck(result, null)
    return { pages: [], options: {}, result, opening: null, edited: false }
}

/** In doubt: it does not add up, or part of it could not be read. */
export const isFlagged = (t: Transaction) => t.status === 'mismatch' || t.note !== ''
/** In doubt, and the user has not said yet that it should stay as it is. */
export const isOpen = (t: Transaction) => isFlagged(t) && !t.kept

/** What the statement prints as a whole against what the rows come to. */
export interface Gap {
    kind: 'spent' | 'paid' | 'net'
    printed: number
    read: number
    /** Positive when the rows come to less than the statement prints. */
    missing: number
}

export function gapOf({ transactions: rows, totals, openingBalance, closingBalance, liability }: StatementResult): Gap | null {
    if (!rows.length || rows.some((t) => t.balance !== null || t.status === 'ok' || t.unsure)) return null
    const { spent, paid } = sums(rows)
    const gap = (kind: Gap['kind'], printed: number, read: number): Gap | null =>
        printed === read
            ? null
            : { kind, printed: fromUnits(printed), read: fromUnits(read), missing: fromUnits(printed - read) }
    if (totals) return gap('spent', totals.spent, spent) ?? gap('paid', totals.paid, paid)
    if (openingBalance === null || closingBalance === null) return null
    const change = toUnits(closingBalance) - toUnits(openingBalance)
    return gap('net', liability ? -change : change, paid - spent)
}

/** One line that says how far the table can be trusted. */
export function verdict({ result, opening }: Statement): { text: string; detail?: string; tone: 'good' | 'bad' | 'neutral' } {
    const rows = result.transactions
    const flagged = rows.filter(isOpen).length
    const kept = rows.filter((t) => t.kept).length
    const proved = rows.filter((t) => t.status === 'ok').length
    const gap = gapOf(result)
    if (!rows.length) return { text: 'No transactions found', tone: 'bad' }
    if (flagged) return { text: `${flagged} of ${rows.length} rows ${flagged === 1 ? 'needs' : 'need'} checking`, tone: 'bad' }
    if (gap) {
        const size = formatMoney(Math.abs(gap.missing))
        const side = gap.missing > 0 ? 'short' : 'over'
        if (gap.kind === 'spent') return { text: `Spending is ${size} ${side}`, tone: 'bad' }
        if (gap.kind === 'paid') return { text: `Payments are ${size} ${side}`, tone: 'bad' }
        return { text: `The rows are ${size} off`, tone: 'bad' }
    }
    if (kept) return { text: `${proved} of ${rows.length} rows add up`, detail: 'The rows you kept as read stay marked in the file.', tone: 'bad' }
    if (proved === rows.length) {
        const byTotals = !rows.some((t) => t.balance !== null)
        return { text: byTotals ? `All ${rows.length} rows match the printed totals` : `All ${rows.length} rows add up`, tone: 'good' }
    }
    if (!proved)
        return {
            text: `${rows.length} rows, not checked`,
            detail: 'The statement prints no balance or totals that these rows could be compared with.',
            tone: 'neutral',
        }
    return {
        text: `${proved} of ${rows.length} rows add up`,
        detail: proved === rows.length - 1 && opening === null ? 'The oldest row has no earlier balance to compare with.' : undefined,
        tone: 'good',
    }
}

const moneyFormat = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 3 })
const dayFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

const longFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })

export const formatMoney = (n: number) => moneyFormat.format(n)
export const formatDay = (iso: string) => dayFormat.format(new Date(`${iso}T00:00:00Z`))
export const formatDate = (iso: string) => dateFormat.format(new Date(`${iso}T00:00:00Z`))
export const formatDayInFull = (iso: string) => longFormat.format(new Date(`${iso}T00:00:00Z`))

/** A printed date that means one day when read day first and another when read month first. */
export function unclearDate({ pages, result }: Statement): { printed: string; DMY: string; MDY: string } | null {
    if (!result.dateOrderAmbiguous) return null
    const texts = [...result.samples.flat(), ...pages.flatMap((p) => p.words.map((w) => w.text))]
    for (const text of texts) {
        const printed = text.match(/\b\d{1,2}[-/.]\d{1,2}[-/.](\d{4}|\d{2})\b/)?.[0]
        const raw = printed && parseDate(printed)
        if (!raw) continue
        const [DMY, MDY] = [resolveDate(raw, 'DMY', null), resolveDate(raw, 'MDY', null)]
        if (DMY && MDY && DMY !== MDY) return { printed, DMY, MDY }
    }
    return null
}

export interface Term {
    sign: '' | '+' | '−' | '='
    label: string
    value: number
}

/** Opening, money in, money out and closing. Signs appear only when the sum is true. */
export function terms({ result }: Statement): Term[] {
    const { transactions: rows, totals } = result
    if (!rows.length) return []
    const read = sums(rows)
    // On a card the printed totals are the reference. What the rows miss is said elsewhere.
    const { spent, paid } = totals ?? read
    const opening = totals ? totals.opening : result.openingBalance === null ? null : toUnits(result.openingBalance)
    const closing = totals ? totals.closing : result.closingBalance === null ? null : toUnits(result.closingBalance)
    const owed = result.liability || totals !== null
    const holds = opening !== null && closing !== null && opening + (owed ? spent - paid : paid - spent) === closing
    const term = (sign: Term['sign'], label: string, value: number): Term => ({ sign: holds ? sign : '', label, value: fromUnits(value) })
    return [
        ...(opening === null ? [] : [term('', owed ? 'Previous dues' : 'Opening', opening)]),
        ...(owed
            ? [term('+', 'Spent', spent), term('−', 'Paid', paid)]
            : [term('+', 'Money in', paid), term('−', 'Money out', spent)]),
        ...(closing === null ? [] : [term('=', owed ? 'Total due' : 'Closing', closing)]),
    ]
}

/** First and last date, as "1 Nov 2025 to 30 Nov 2025". */
export function period({ result }: Statement): string {
    const dates = result.transactions.map((t) => t.date).filter((d) => d !== null).sort()
    return dates.length ? `${formatDate(dates[0])} to ${formatDate(dates.at(-1)!)}` : ''
}
