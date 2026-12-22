/**
 * A statement as the app holds it: what was read, how it was interpreted, and the
 * corrections made by hand. Pure functions, so React state is never changed in place.
 */

import { parseAmount } from './engine/amounts'
import { detectDateOrder, parseDate, resolveDate } from './engine/dates'
import { parseStatement } from './engine/parse'
import { recheck } from './engine/recheck'
import { fromUnits, toUnits } from './engine/reconcile'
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
}

export function interpret(pages: PageWords[], options: ParseOptions = {}): Statement {
    const result = parseStatement(pages, options)
    const { transactions, newestFirst, openingBalance } = result
    const oldest = newestFirst ? transactions.at(-1) : transactions[0]
    return { pages, options, result, opening: oldest?.status === 'ok' ? openingBalance : null, edited: false }
}

/** Replaces the rows after a correction and runs the balance check again. */
export function withRows(statement: Statement, transactions: Transaction[]): Statement {
    // recheck() writes to the rows, so it gets copies.
    const result = { ...statement.result, transactions: transactions.map((t) => ({ ...t })) }
    recheck(result, statement.opening)
    return { ...statement, result, edited: true }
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
        extraLabels: [],
        openingBalance: null,
        closingBalance: (newestFirst ? transactions[0] : transactions.at(-1))?.balance ?? null,
        dateOrder: order,
        dateOrderAmbiguous: ambiguous,
        newestFirst,
        liability: false,
        warnings: [],
    }
    recheck(result, null)
    return { pages: [], options: {}, result, opening: null, edited: false }
}

export const isFlagged = (t: Transaction) => t.status === 'mismatch' || t.note !== ''

/** One line that says how far the table can be trusted. */
export function verdict({ result, opening }: Statement): { text: string; detail?: string; tone: 'good' | 'bad' | 'neutral' } {
    const rows = result.transactions
    const flagged = rows.filter(isFlagged).length
    const proved = rows.filter((t) => t.status === 'ok').length
    if (!rows.length) return { text: 'No transactions found', tone: 'bad' }
    if (flagged) return { text: `${flagged} of ${rows.length} rows ${flagged === 1 ? 'needs' : 'need'} checking`, tone: 'bad' }
    if (proved === rows.length) return { text: `All ${rows.length} rows add up`, tone: 'good' }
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

export const formatMoney = (n: number) => moneyFormat.format(n)
export const formatDay = (iso: string) => dayFormat.format(new Date(`${iso}T00:00:00Z`))
export const formatDate = (iso: string) => dateFormat.format(new Date(`${iso}T00:00:00Z`))

export interface Term {
    sign: '' | '+' | '−' | '='
    label: string
    value: number
}

/** Opening, money in, money out and closing. Signs appear only when the sum is true. */
export function terms({ result }: Statement): Term[] {
    const { transactions: rows, openingBalance: opening, closingBalance: closing, liability } = result
    if (!rows.length) return []
    // Summed in thousandths, so that adding many amounts cannot drift.
    const sum = (key: 'debit' | 'credit') => rows.reduce((total, t) => total + toUnits(t[key] ?? 0), 0)
    const [into, out] = [sum('credit'), sum('debit')]
    const net = liability ? out - into : into - out
    const holds = opening !== null && closing !== null && toUnits(opening) + net === toUnits(closing)
    const term = (sign: Term['sign'], label: string, value: number): Term => ({ sign: holds ? sign : '', label, value })
    const flows = liability
        ? [term('+', 'Spent', fromUnits(out)), term('−', 'Paid', fromUnits(into))]
        : [term('+', 'Money in', fromUnits(into)), term('−', 'Money out', fromUnits(out))]
    return [
        ...(opening === null ? [] : [term('', liability ? 'Previous dues' : 'Opening', opening)]),
        ...flows,
        ...(closing === null ? [] : [term('=', liability ? 'Total due' : 'Closing', closing)]),
    ]
}

/** First and last date, as "1 Nov 2025 to 30 Nov 2025". */
export function period({ result }: Statement): string {
    const dates = result.transactions.map((t) => t.date).filter((d) => d !== null).sort()
    return dates.length ? `${formatDate(dates[0])} to ${formatDate(dates.at(-1)!)}` : ''
}
