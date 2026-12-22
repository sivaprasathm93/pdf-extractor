import { parseAmount, type Amount, type DecimalMark } from './amounts'
import { toUnits } from './reconcile'
import type { Line, Token } from './tokens'
import type { PrintedTotals, StatementResult, Transaction } from './types'

/** Everything here counts in thousandths, like the balance check. */
const signedBalance = (a: Amount) => (a.marker === 'DR' ? -Math.abs(a.value) : a.value)

export const sums = (rows: Pick<Transaction, 'debit' | 'credit'>[]) => ({
    spent: rows.reduce((sum, t) => sum + toUnits(t.debit ?? 0), 0),
    paid: rows.reduce((sum, t) => sum + toUnits(t.credit ?? 0), 0),
})

/** Figures printed near "Opening balance" anywhere in the document. */
export function openingCandidates(pages: Line[][], decimal: DecimalMark): number[] {
    const label = /(opening|previous|starting|beginning) (statement )?(bal|dues)|brought forward|\bb\/f\b/i
    const found = new Set<number>()
    for (const lines of pages) {
        lines.forEach((line, i) => {
            if (!label.test(line.text)) return
            for (const l of [line, lines[i + 1]]) {
                for (const t of l?.tokens ?? []) {
                    const a = t.money ? parseAmount(t.text, decimal) : null
                    if (a) found.add(toUnits(signedBalance(a)))
                }
            }
        })
    }
    return [...found]
}

/** Every figure outside the dated rows, such as those in the statement's summary. */
export function printedFigures(pages: Line[][], decimal: DecimalMark): Set<number> {
    const lines = pages.flat().filter((l) => !l.tokens.slice(0, 2).some((t) => t.date))
    const amounts = lines.flatMap((l) => l.tokens.filter((t) => t.money).map((t) => parseAmount(t.text, decimal)))
    return new Set(amounts.filter((a) => a !== null).map((a) => Math.abs(toUnits(a.value))))
}

/** Figures that belong to a word: the next one on its line, or the one right below it. */
function figuresOf(pages: Line[][], label: RegExp, decimal: DecimalMark): number[] {
    const found = new Set<number>()
    const add = (t: Token | undefined) => {
        const a = t && parseAmount(t.text, decimal)
        if (a) found.add(Math.abs(toUnits(a.value)))
    }
    for (const lines of pages) {
        lines.forEach((line, i) => {
            if (line.tokens.slice(0, 2).some((t) => t.date)) return
            line.tokens.forEach((t, at) => {
                if (t.money || !label.test(t.text)) return
                const beside = line.tokens.slice(at + 1).find((other) => other.money)
                if (beside) return add(beside)
                const below = lines.slice(i + 1, i + 3).find((l) => l.tokens.some((other) => other.money))
                const distance = (other: Token) => Math.min(Math.abs(other.x0 - t.x0), Math.abs(other.x1 - t.x1))
                add(below?.tokens.filter((other) => other.money && distance(other) < 60).sort((a, b) => distance(a) - distance(b))[0])
            })
        })
    }
    return [...found]
}

/**
 * The totals of a card statement, when it prints all four and they add up by themselves:
 * previous dues + spent - paid = total due. Anything less certain gives null, because the
 * app tells people what is missing on the strength of these figures.
 */
export function findTotals(pages: Line[][], decimal: DecimalMark, rows: Transaction[]): PrintedTotals | null {
    const printed = printedFigures(pages, decimal)
    const read = sums(rows)
    const matches: PrintedTotals[] = []
    for (const opening of figuresOf(pages, /^(previous|opening|last)\b/i, decimal))
        for (const spent of figuresOf(pages, /^(purchases?|spends?|debits?|new)\b/i, decimal))
            for (const paid of figuresOf(pages, /^(payments?|credits?)\b/i, decimal)) {
                const closing = opening + spent - paid
                // One side has to match the rows. Otherwise these may be some other figures.
                if (spent && printed.has(Math.abs(closing)) && (spent === read.spent || paid === read.paid))
                    matches.push({ opening, spent, paid, closing })
            }
    const distinct = new Set(matches.map((m) => `${m.spent} ${m.paid}`))
    return distinct.size === 1 ? matches[0] : null
}

/** Checks the rows as a whole, for statements that print no balance on each row. */
export function provedByTotals(result: StatementResult): boolean {
    const { transactions, totals, openingBalance, closingBalance, figures } = result
    if (transactions.some((t) => t.unsure)) return false
    const { spent, paid } = sums(transactions)
    if (totals) return totals.spent === spent && totals.paid === paid
    if (openingBalance !== null && closingBalance !== null)
        return Math.abs(toUnits(closingBalance) - toUnits(openingBalance)) === Math.abs(paid - spent)
    const has = (total: number) => !total || figures.includes(total)
    return openingBalance === null && transactions.length > 1 && has(spent) && has(paid)
}
