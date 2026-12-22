import { IN_OR_OUT, NO_DATE, NOT_THE_DIFFERENCE, NOT_THE_TOTALS, skippedNote } from './notes'
import { checkRows, fromUnits, mismatchNote, toUnits } from './reconcile'
import { provedByTotals } from './totals'
import type { StatementResult, Transaction } from './types'

/** Runs the balance check again after the user has changed or removed rows. */
export function recheck(result: StatementResult, confirmedOpening: number | null): void {
    const rows = result.transactions.map((t) => {
        const flow = toUnits(t.credit ?? 0) - toUnits(t.debit ?? 0)
        return {
            flow,
            size: Math.abs(flow),
            balance: t.balance === null ? null : toUnits(t.balance),
            openingBefore: t.openingBefore === undefined ? null : toUnits(t.openingBefore),
            startsSection: t.startsSection,
        }
    })
    const settle = (t: Transaction, status: Transaction['status'], expected: number | null) => {
        t.status = status
        delete t.expected
        const notes = t.date ? [] : [NO_DATE]
        if (status === 'mismatch') {
            notes.push(mismatchNote(expected))
            if (expected !== null) t.expected = fromUnits(expected)
        }
        // The balance can show which way the money went. Without it the doubt stays.
        if (status === 'ok') delete t.unsure
        else if (t.unsure) notes.push(IN_OR_OUT)
        t.note = notes.join(' ')
        if (!t.note) delete t.kept
    }

    let whole = true
    if (rows.some((r) => r.balance !== null)) {
        const opening = confirmedOpening === null ? [] : [toUnits(confirmedOpening)]
        const checked = checkRows(rows, result.newestFirst, result.liability ? -1 : 1, opening)
        result.transactions.forEach((t, i) => settle(t, checked.rows[i].status, checked.rows[i].expected))
    } else {
        // Without a balance per row only the whole can be proved.
        whole = provedByTotals(result)
        for (const t of result.transactions) settle(t, whole ? 'ok' : 'unchecked', null)
    }

    // The remarks go into the Excel file, so they have to follow the corrections.
    const { skipped, warnings } = result
    const list = warnings.filter((w) => !/^\d+ dated lines? ha/.test(w) && w !== NOT_THE_DIFFERENCE && w !== NOT_THE_TOTALS)
    if (!whole && result.totals) list.push(NOT_THE_TOTALS)
    else if (!whole && result.openingBalance !== null && result.closingBalance !== null) list.push(NOT_THE_DIFFERENCE)
    if (skipped.length) list.push(skippedNote(skipped.length))
    result.warnings = list
}
