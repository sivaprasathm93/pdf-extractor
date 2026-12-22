/**
 * Turns a doubt into one question with a suggested answer.
 *
 * A suggestion is never a guess about what looks odd. Each possible correction is tried on
 * a copy of the statement, and it is offered only when fewer rows are in doubt afterwards.
 */

import { NOT_THE_DIFFERENCE, NOT_THE_TOTALS, skippedNote } from './engine/notes'
import { fromUnits, toUnits } from './engine/reconcile'
import type { Place, Transaction } from './engine/types'
import { formatDay, formatMoney, gapOf, isFlagged, isOpen, withRows, type Statement } from './statement'

export interface Choice {
    label: string
    /** The statement after this choice. */
    after: Statement
    /** Said once the choice is made. */
    done: string
    /** Row the choice was about, to show it afterwards. */
    row: number | null
}

export interface SumLine {
    label: string
    value: number
    sign?: '+' | '−'
    /** `result` closes the sum, `doubt` is the figure in question. */
    kind?: 'result' | 'doubt'
}

export interface Check {
    /** Row in doubt, or null when the doubt is about a line outside the table. */
    row: number | null
    place?: Place
    /** The question is about lines that were left out of the table. */
    leftOut?: boolean
    title: string
    text: string
    sum: SumLine[]
    /** The suggested correction, when there is one. */
    use?: Choice
    /** A second correction that fits just as well. */
    or?: Choice
    keep?: Choice
}

const dayOf = (t: Transaction) => (t.date ? formatDay(t.date) : 'the undated row')
const inDoubt = (s: Statement) => s.result.transactions.filter(isFlagged).length
const flowOf = (t: Transaction) => toUnits(t.credit ?? 0) - toUnits(t.debit ?? 0)
const asFlow = (flow: number) => ({ debit: flow < 0 ? fromUnits(-flow) : null, credit: flow > 0 ? fromUnits(flow) : null })
const replaced = (rows: Transaction[], at: number, changes: Partial<Transaction>) =>
    rows.map((t, i) => (i === at ? { ...t, ...changes, changed: true, kept: undefined, unsure: undefined } : t))

/** How many digits differ. Misread figures usually differ in one or two. */
function digitsApart(a: number, b: number): number {
    const [x, y] = [Math.abs(a).toFixed(2), Math.abs(b).toFixed(2)]
    return x.length === y.length ? [...x].filter((c, i) => c !== y[i]).length : 99
}

/** Where a line that was left out belongs among the rows. */
function positionOf(rows: Transaction[], place: Place): number {
    const before = (p: Place | undefined) => p && (p.page < place.page || (p.page === place.page && p.top < place.top))
    return rows.findLastIndex((t) => before(t.place)) + 1
}

/** Adds a line that was left out, now that its amount is known. */
function added(statement: Statement, line: Transaction, flow: number): { after: Statement; row: number } {
    const { transactions: rows, skipped } = statement.result
    const row = positionOf(rows, line.place!)
    const next = [...rows.slice(0, row), { ...line, ...asFlow(flow), changed: true }, ...rows.slice(row)]
    return { after: withRows(statement, next, skipped.filter((t) => t !== line)), row }
}

const nameOf = (t: Transaction) => [t.description, t.date && formatDay(t.date)].filter(Boolean).join(', ') || 'the line'

function balanceCheck(statement: Statement, row: number): Check {
    const { transactions: rows, newestFirst, liability, skipped } = statement.result
    const t = rows[row]
    const day = dayOf(t)
    const balance = t.balance!
    const compare = t.place ? 'Compare it with the marked line on the statement.' : 'Compare it with your statement.'
    const keep = keepChoice(statement, row)
    if (t.expected === undefined) {
        return { row, place: t.place, title: `The balance of ${day} does not add up`, text: compare, sum: [], keep }
    }

    // Rows without a balance of their own count towards the next one that has it.
    const back = newestFirst ? 1 : -1
    const group = [row]
    for (let i = row + back; rows[i] && rows[i].balance === null; i += back) group.push(i)
    const direction = liability ? -1 : 1
    const flow = group.reduce((sum, i) => sum + flowOf(rows[i]), 0)
    const expected = toUnits(t.expected)
    const before = expected - direction * flow
    const missing = direction * (toUnits(balance) - expected)
    const previous = row + group.length * back

    const now = inDoubt(statement)
    const better = (s: Statement) => inDoubt(s) < now

    const newBalance = withRows(statement, replaced(rows, row, { balance: t.expected }))
    const newFlow = flowOf(t) + missing
    const newAmount = withRows(statement, replaced(rows, row, asFlow(newFlow)))
    // An amount that would change sides is no misread digit.
    const amountDigits = Math.sign(newFlow) === Math.sign(flowOf(t)) ? digitsApart(newFlow, flowOf(t)) : 99

    /** `figure` names the corrected value, for when two corrections fit equally well. */
    type Option = { after: Statement; digits: number; figure?: string; make: () => Pick<Check, 'title' | 'text' | 'sum' | 'use' | 'leftOut'> & { place?: Place; keep?: Choice } }
    const options: Option[] = []

    /** Names the other rows that a correction puts right. */
    const settles = (after: Statement) => {
        const others = rows.filter((other, i) => i !== row && isFlagged(other) && !isFlagged(after.result.transactions[i]))
        if (!others.length) return ''
        return others.length === 1 ? ` Changing it also settles ${others[0].date === t.date ? 'the next row' : dayOf(others[0])}.` : ` Changing it also settles ${others.length} other rows.`
    }
    const movement = (): SumLine => {
        const change = expected - before
        return {
            label: group.length > 1 ? `${group.length} entries` : flow < 0 ? 'Money out' : 'Money in',
            value: Math.abs(fromUnits(change)),
            sign: change < 0 ? '−' : '+',
        }
    }

    options.push({
        after: newBalance,
        digits: digitsApart(t.expected, balance),
        figure: `Balance is ${formatMoney(t.expected)}`,
        make: () => ({
            title: `The balance of ${day} does not add up`,
            text: compare + settles(newBalance),
            sum: [
                { label: 'Balance before', value: fromUnits(before) },
                movement(),
                { label: 'Should leave', value: t.expected!, kind: 'result' },
                { label: 'We read', value: balance, kind: 'doubt' },
            ],
            use: {
                label: `Use ${formatMoney(t.expected!)}`,
                after: newBalance,
                done: `You changed the balance of ${day} from ${formatMoney(balance)} to ${formatMoney(t.expected!)}.`,
                row,
            },
        }),
    })
    if (group.length === 1 && newFlow !== 0) {
        options.push({
            after: newAmount,
            digits: amountDigits,
            figure: `Amount is ${formatMoney(fromUnits(Math.abs(newFlow)))}`,
            make: () => ({
                title: `The amount of ${day} does not add up`,
                text: compare + settles(newAmount),
                sum: [
                    { label: 'Balance after', value: balance },
                    { label: 'Balance before', value: fromUnits(before), sign: '−' },
                    { label: newFlow < 0 ? 'Money out should be' : 'Money in should be', value: fromUnits(Math.abs(newFlow)), kind: 'result' },
                    { label: flowOf(t) < 0 ? 'We read, money out' : 'We read, money in', value: fromUnits(Math.abs(flowOf(t))), kind: 'doubt' },
                ],
                use: {
                    label: `Use ${formatMoney(fromUnits(Math.abs(newFlow)))}`,
                    after: newAmount,
                    done: `You changed the amount of ${day} to ${formatMoney(fromUnits(Math.abs(newFlow)))}, money ${newFlow < 0 ? 'out' : 'in'}.`,
                    row,
                },
                keep: { ...keep, label: `Keep ${formatMoney(fromUnits(Math.abs(flowOf(t))))}` },
            }),
        })
    }
    // Nothing proves the balance of the oldest row, so it can be the wrong one as well.
    const older = rows[previous]
    if (older?.status === 'unchecked' && older.balance !== null) {
        const value = fromUnits(toUnits(balance) - direction * flow)
        const after = withRows(statement, replaced(rows, previous, { balance: value }))
        options.push({
            after,
            digits: digitsApart(value, older.balance),
            figure: `Balance of ${dayOf(older)} is ${formatMoney(value)}`,
            make: () => ({
                place: older.place,
                title: `The balance of ${dayOf(older)} does not lead to the next one`,
                text: compare,
                sum: [
                    { label: `Balance of ${day}`, value: balance },
                    { ...movement(), sign: direction * flow < 0 ? '+' : '−' },
                    { label: 'Should be', value, kind: 'result' },
                    { label: 'We read', value: older.balance!, kind: 'doubt' },
                ],
                use: {
                    label: `Use ${formatMoney(value)}`,
                    after,
                    done: `You changed the balance of ${dayOf(older)} from ${formatMoney(older.balance!)} to ${formatMoney(value)}.`,
                    row: previous,
                },
                keep: { ...keep, label: `Keep ${formatMoney(older.balance!)}` },
            }),
        })
    }
    // A line without an amount between this row and the one before it explains a gap best.
    const between = skipped.filter((line) => {
        if (!line.place || !rows.every((r) => r.place)) return false
        const at = positionOf(rows, line.place)
        return newestFirst ? at > row && at <= previous : at > previous && at <= row
    })
    if (between.length === 1) {
        const line = between[0]
        const { after, row: at } = added(statement, line, missing)
        const size = formatMoney(fromUnits(Math.abs(missing)))
        options.push({
            after,
            // One wrong digit in this row is still the simpler story.
            digits: 1.5,
            make: () => ({
                leftOut: true,
                place: line.place,
                title: 'One line has no readable amount',
                text: `${nameOf(line)}, is marked on the statement. An amount of ${size} would make the balances add up.`,
                sum: [
                    { label: 'Balance should be', value: t.expected! },
                    { label: `Balance of ${day}`, value: balance },
                    { label: 'Missing', value: fromUnits(Math.abs(missing)), kind: 'doubt' },
                ],
                use: { label: `Add it as ${size}`, after, done: `You added ${nameOf(line)}, as ${size}.`, row: at },
                keep: { ...keep, label: 'Leave it out', done: `You left out ${nameOf(line)}. The row after the gap stays marked in the file.` },
            }),
        })
    }

    const [best, second] = options
        .filter((o) => better(o.after))
        .sort((a, b) => inDoubt(a.after) - inDoubt(b.after) || a.digits - b.digits)
    const plain = options[0].make()
    if (!best)
        return {
            row,
            place: t.place,
            ...plain,
            text: `${compare} No single change makes it fit, so change the wrong value in the table.`,
            use: undefined,
            keep,
        }
    // At either end of a statement two figures can be wrong with the same effect. Then only
    // the printed line can tell, so both are offered.
    const undecided = second && inDoubt(best.after) === inDoubt(second.after) && (best.digits === second.digits || best.digits > 2)
    if (undecided && best.figure && second.figure) {
        return {
            row,
            place: t.place,
            title: `The row of ${day} does not add up`,
            text: 'One figure is misread, and either of these would fit. The statement shows which one is right.',
            sum: plain.sum,
            use: { ...best.make().use!, label: best.figure },
            or: { ...second.make().use!, label: second.figure },
            keep: { ...keep, label: 'Keep as read' },
        }
    }
    return { row, place: t.place, keep, ...best.make() }
}

/** Accepts a row as it was read, and with it the rows that are in doubt only because of it. */
function keepChoice(statement: Statement, row: number): Choice {
    const { transactions: rows } = statement.result
    const t = rows[row]
    const settled =
        t.expected === undefined ? null : withRows(statement, replaced(rows, row, { balance: t.expected })).result.transactions
    const same = (i: number) => i === row || (settled !== null && isFlagged(rows[i]) && !isFlagged(settled[i]))
    const others = rows.filter((_, i) => i !== row && same(i)).length
    return {
        label: t.expected === undefined ? 'Keep it as read' : `Keep ${formatMoney(t.balance!)}`,
        after: withRows(statement, rows.map((r, i) => (same(i) ? { ...r, kept: true } : r))),
        done: `You kept ${dayOf(t)} as read. ${others ? 'It and the row after it stay' : 'It stays'} marked in the file.`,
        row,
    }
}

function unsureCheck(statement: Statement, row: number): Check {
    const { transactions: rows } = statement.result
    const t = rows[row]
    const flow = flowOf(t)
    const size = formatMoney(fromUnits(Math.abs(flow)))
    const choice = (signed: number): Choice => ({
        label: signed < 0 ? `Money out ${size}` : `Money in ${size}`,
        after: withRows(statement, replaced(rows, row, asFlow(signed))),
        done: `You set ${dayOf(t)}, ${size}, as money ${signed < 0 ? 'out' : 'in'}.`,
        row,
    })
    return {
        row,
        place: t.place,
        title: `Was ${size} on ${dayOf(t)} money in or out?`,
        text: `The statement does not print it. The wording suggests money ${flow < 0 ? 'out' : 'in'}.`,
        sum: [],
        use: choice(flow),
        keep: choice(-flow),
    }
}

function gapCheck(statement: Statement): Check | null {
    const { skipped } = statement.result
    const gap = gapOf(statement.result)
    if (!gap || statement.gapKept) return null
    const size = formatMoney(Math.abs(gap.missing))
    const name = { spent: 'spent', paid: 'paid', net: 'change in balance' }[gap.kind]
    const sum: SumLine[] = [
        { label: `Printed as ${name}`, value: gap.printed },
        { label: 'Rows come to', value: Math.abs(gap.read), sign: gap.read < 0 ? '+' : '−' },
        { label: gap.missing > 0 || gap.kind === 'net' ? 'Missing' : 'Too much', value: Math.abs(gap.missing), kind: 'result' },
    ]
    const line = skipped.length === 1 && skipped[0].place ? skipped[0] : null
    if (line) {
        const { after, row } = added(statement, line, toUnits(gap.missing) * (gap.kind === 'spent' ? -1 : 1))
        // Offered only when it settles the whole statement, not just this side of it.
        if ((gap.kind === 'net' || gap.missing > 0) && after.result.transactions.every((t) => t.status === 'ok')) {
            return {
                row: null,
                leftOut: true,
                place: line.place,
                title: 'One line has no readable amount',
                text: `${nameOf(line)}, is marked on the statement. An amount of ${size} would close the gap.`,
                sum,
                use: { label: `Add it as ${size}`, after, done: `You added ${nameOf(line)}, as ${size}.`, row },
                keep: {
                    label: 'Leave it out',
                    after: { ...withRows(statement, statement.result.transactions, []), gapKept: true },
                    done: `You left out ${nameOf(line)}. The totals still differ by ${size}.`,
                    row: null,
                },
            }
        }
    }
    return {
        row: null,
        leftOut: skipped.length > 0,
        place: skipped[0]?.place,
        title: 'The rows do not match the printed totals',
        text: skipped.length
            ? `${skipped.length === 1 ? 'One line has' : `${skipped.length} lines have`} no readable amount. The first is marked on the statement.`
            : 'Look for an amount that differs from the statement, a missing row, or money in that was read as money out.',
        sum,
        keep: {
            label: 'Leave it as it is',
            after: { ...statement, edited: true, gapKept: true },
            done: `You left the difference of ${size} as it is.`,
            row: null,
        },
    }
}

/** The question to ask next. A row in doubt that the user picked comes before the first one. */
export function nextCheck(statement: Statement, picked: number | null): Check | null {
    const { transactions: rows, newestFirst } = statement.result
    const open = rows.flatMap((t, i) => (isOpen(t) ? [i] : []))
    if (!open.length) return gapCheck(statement)
    // An early mistake explains later ones, so the questions follow time.
    const row = picked !== null && open.includes(picked) ? picked : newestFirst ? open.at(-1)! : open[0]
    const t = rows[row]
    if (t.status === 'mismatch') return balanceCheck(statement, row)
    if (t.unsure && flowOf(t)) return unsureCheck(statement, row)
    return {
        row,
        place: t.place,
        title: 'The date of this row could not be read',
        text: `${t.description || 'The row'}${t.place ? ' is marked on the statement' : ''}. Click the empty date in the table to type it.`,
        sum: [],
        keep: keepChoice(statement, row),
    }
}

/** Remarks about the whole statement, without those that the verdict or the question makes. */
export function remarks({ result }: Statement, check: Check | null): string[] {
    const said = [...(gapOf(result) ? [NOT_THE_DIFFERENCE, NOT_THE_TOTALS] : []), check?.leftOut && skippedNote(result.skipped.length)]
    return result.warnings.filter((w) => !said.includes(w))
}
