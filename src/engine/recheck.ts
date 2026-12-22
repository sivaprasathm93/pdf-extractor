import { checkRows, mismatchNote, toUnits } from './reconcile'
import type { StatementResult } from './types'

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
    if (!rows.some((r) => r.balance !== null)) {
        // Without a balance per row only the whole can be proved, and it has just changed.
        for (const t of result.transactions) {
            t.status = 'unchecked'
            t.note = t.date ? '' : 'The date could not be read.'
        }
        return
    }
    const opening = confirmedOpening === null ? [] : [toUnits(confirmedOpening)]
    const checked = checkRows(rows, result.newestFirst, result.liability ? -1 : 1, opening)
    result.transactions.forEach((t, i) => {
        t.status = checked.rows[i].status
        const notes = t.date ? [] : ['The date could not be read.']
        if (t.status === 'mismatch') notes.push(mismatchNote(checked.rows[i].expected))
        t.note = notes.join(' ')
    })
}
