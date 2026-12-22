import type { RowStatus } from './types'

/** Integer thousandths, so that sums are exact and three-decimal currencies work. */
export const toUnits = (n: number) => Math.round(n * 1000)
export const fromUnits = (n: number) => n / 1000

export interface CheckRow {
    /** Money in minus money out. Null when the statement does not say which it is. */
    flow: number | null
    /** Size of the movement, used when `flow` is null. */
    size: number
    balance: number | null
    /** Balance stated just before this row, such as "Balance brought forward". */
    openingBefore?: number | null
    /** The row starts a separate account or statement. */
    startsSection?: boolean
}

export interface CheckResult {
    newestFirst: boolean
    liability: boolean
    opening: number | null
    rows: { status: RowStatus; flow: number | null; expected: number | null }[]
    closed: number
    checked: number
}

/** Walks the rows in time order and compares each printed balance with the computed one. */
export function checkRows(rows: CheckRow[], newestFirst: boolean, sign: 1 | -1, candidates: number[]): CheckResult {
    const out: CheckResult['rows'] = rows.map((r) => ({ status: 'unchecked', flow: r.flow, expected: null }))
    const order = rows.map((_, i) => i)
    if (newestFirst) order.reverse()

    let previous: number | null = null
    let opening: number | null = null
    let pending: number[] = []
    let closed = 0
    let checked = 0

    for (const [step, i] of order.entries()) {
        const row = rows[i]
        if (!newestFirst && row.startsSection) {
            previous = null
            pending = []
        }
        if (!newestFirst && row.openingBefore != null && (previous === null || row.startsSection)) previous = row.openingBefore
        if (step === 0) opening = previous

        if (row.balance === null) {
            pending.push(i)
            continue
        }

        const group = [...pending, i]
        const unknown = group.filter((g) => rows[g].flow === null)
        const known = group.reduce((sum, g) => sum + sign * (rows[g].flow ?? 0), 0)
        const target = row.balance

        const closes = (start: number): boolean => {
            const rest = target - start - known
            if (!unknown.length) return rest === 0
            return unknown.length === 1 && Math.abs(rest) === rows[unknown[0]].size
        }

        if (previous === null) {
            const start = candidates.find((c) => closes(c))
            if (start !== undefined) previous = start
        }

        if (previous !== null) {
            checked++
            if (closes(previous)) {
                closed++
                if (unknown.length === 1) out[unknown[0]].flow = sign * (target - previous - known)
                for (const g of group) out[g].status = 'ok'
            } else {
                out[i].status = 'mismatch'
                if (!unknown.length) out[i].expected = previous + known
                else if (unknown.length === 1 && target !== previous) {
                    // The size is off but the balance still shows which way the money went.
                    out[unknown[0]].flow = Math.sign(sign * (target - previous)) * rows[unknown[0]].size
                }
            }
        }
        if (opening === null && step === pending.length) {
            opening = previous ?? (unknown.length ? null : target - known)
        }
        previous = target
        pending = []
    }
    return { newestFirst, liability: sign === -1, opening, rows: out, closed, checked }
}

/**
 * Tests the rows against their running balance, trying both printing orders and both
 * balance directions, and keeps the reading under which most rows add up.
 */
export function reconcile(rows: CheckRow[], datesDescend: boolean, candidates: number[] = []): CheckResult {
    const orders = datesDescend ? [true, false] : [false, true]
    let best: CheckResult | null = null
    for (const sign of [1, -1] as const) {
        for (const newestFirst of orders) {
            const result = checkRows(rows, newestFirst, sign, candidates)
            if (!best || result.closed > best.closed) best = result
        }
    }
    return best!
}

export const mismatchNote = (expected: number | null) =>
    expected === null
        ? 'The balance does not follow from the row before.'
        : `Balance should be ${fromUnits(expected).toFixed(2)} from the rows before it.`
