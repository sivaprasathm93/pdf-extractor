import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { parseStatement } from '../src/engine/parse'
import { readPdf } from './read-pdf'

interface Expected {
    opening: number
    rows: {
        date: string
        description: string
        debit: number | null
        credit: number | null
        balance: number | null
        page: number
        time?: string
    }[]
    dateOrder?: string
    skipOpening?: boolean
    extras?: string[]
    /** No balance per row, but the printed totals prove the rows. */
    proved?: boolean
    mismatch?: number[]
}

const load = (name: string): Expected => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'))

/** These print no opening balance, so nothing can prove their oldest row. */
const noOpening = [
    'split-columns',
    'password',
    'wrapped-dates',
    'german-newest-first',
    'no-heading-fixed',
    'marker-column-centred',
    'landscape-rotated',
    'hdfc-account',
]

const cases: [string, string?][] = [
    ['split-columns'],
    ['password', 'test1234'],
    ['wrapped-dates'],
    ['signed-no-year'],
    ['day-groups'],
    ['german-newest-first'],
    ['card-cr'],
    ['hdfc-card'],
    ['hdfc-card-split-heading'],
    ['hdfc-card-older'],
    ['hdfc-account'],
    ['kotak-account'],
    ['kotak-account-minus'],
    ['kotak-account-one-column'],
    ['kotak-account-plus-only'],
    ['no-heading-fixed'],
    ['marker-column-centred'],
    ['unsigned-amount'],
    ['landscape-rotated'],
    ['tampered'],
]

describe.concurrent('statements', () => {
    test.each(cases)('%s', async (name, password) => {
        const expected = load(name)
        const result = parseStatement(await readPdf(name, password))
        expect(
            result.transactions.map(({ date, description, debit, credit, balance, page, extra }) => ({
                ...{ date, description, debit, credit, balance, page },
                ...(expected.rows[0].time && { time: extra.Time }),
            })),
        ).toEqual(expected.rows)
        if (!expected.skipOpening) expect(result.openingBalance).toBe(expected.opening)
        if (expected.dateOrder) expect(result.dateOrder).toBe(expected.dateOrder)
        if (expected.extras) expect(result.extraLabels).toEqual(expected.extras)

        const flagged = result.transactions.flatMap((t, i) => (t.status === 'mismatch' ? [i] : []))
        expect(flagged).toEqual(expected.mismatch ?? [])
        if (!expected.skipOpening) {
            const oldest = result.newestFirst ? result.transactions.length - 1 : 0
            const unchecked = result.transactions.flatMap((t, i) => (t.status === 'unchecked' ? [i] : []))
            expect(unchecked).toEqual(noOpening.includes(name) ? [oldest] : [])
        }
    })
})
