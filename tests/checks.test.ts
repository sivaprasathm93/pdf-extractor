import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, test } from 'vitest'
import { nextCheck } from '../src/checks'
import { layoutReport } from '../src/engine/report'
import type { PageWords, Transaction } from '../src/engine/types'
import { toXlsx } from '../src/export/xlsx'
import { interpret, isFlagged, verdict, withRows, type Statement } from '../src/statement'
import { readPdf } from './read-pdf'

const figures = (s: Statement) => s.result.transactions.map((t) => [t.date, t.description, t.debit, t.credit, t.balance])
const doubts = (s: Statement) => s.result.transactions.filter(isFlagged).length

/** Changes one digit, as a poor scan would. */
function misread(value: number, seed: number): number {
    const text = value.toFixed(2)
    const digits = [...text].flatMap((c, i) => (/\d/.test(c) ? [i] : []))
    const at = digits[seed % digits.length]
    const digit = (Number(text[at]) + 1 + (seed % 8)) % 10
    return Number(text.slice(0, at) + digit + text.slice(at + 1))
}

/** Statements with a balance on every row, in both printing orders. */
const accounts = ['tampered-fixed', 'split-columns', 'kotak-account', 'german-newest-first', 'hdfc-account']

async function load(name: string): Promise<Statement> {
    if (name !== 'tampered-fixed') return interpret(await readPdf(name))
    return nextCheck(interpret(await readPdf('tampered')), null)!.use!.after
}

test('a wrong balance is explained, and the suggestion settles the row after it too', async () => {
    const statement = interpret(await readPdf('tampered'))
    const check = nextCheck(statement, null)!
    expect(check.row).toBe(9)
    expect(check.title).toBe('The balance of 11 Nov does not add up')
    expect(check.text).toContain('also settles 12 Nov')
    expect(check.sum.map((l) => [l.label, l.sign, l.value])).toEqual([
        ['Balance before', undefined, 133060.72],
        ['Money out', '−', 379.85],
        ['Should leave', undefined, 132680.87],
        ['We read', undefined, 132681.87],
    ])
    expect(verdict(check.use!.after).text).toBe('All 20 rows add up')
    expect(nextCheck(check.use!.after, null)).toBeNull()

    const kept = check.keep!.after
    expect(verdict(kept)).toMatchObject({ text: '18 of 20 rows add up', tone: 'bad' })
    expect(kept.result.transactions.slice(9, 11).map((t) => [t.status, t.kept])).toEqual([['mismatch', true], ['mismatch', true]])
    expect(nextCheck(kept, null)).toBeNull()
})

describe.concurrent('one misread digit anywhere is found and put right', () => {
    test.each(accounts)('%s', async (name) => {
        const good = await load(name)
        const rows = good.result.transactions
        expect(doubts(good)).toBe(0)
        const wrong: string[] = []
        let offered = 0
        let twofold = 0
        for (let i = 0; i < rows.length; i++) {
            for (const key of ['balance', 'amount'] as const) {
                const field = key === 'balance' ? 'balance' : rows[i].debit === null ? 'credit' : 'debit'
                const bad = withRows(good, rows.map((t, k): Transaction => (k === i ? { ...t, [field]: misread(t[field]!, i * 7 + 3) } : t)))
                // The very first row can have nothing before it to compare with.
                if (!doubts(bad)) continue
                const check = nextCheck(bad, null)
                offered++
                const answers = [check?.use, check?.or].flatMap((c) => (c ? [JSON.stringify(figures(c.after))] : []))
                if (check?.or) twofold++
                if (!answers.includes(JSON.stringify(figures(good))))
                    wrong.push(`row ${i} ${key}: ${check?.title}, ${check?.use?.label}`)
            }
        }
        expect(offered).toBeGreaterThan(rows.length)
        // Two answers are for the ends of the statement, not an excuse everywhere.
        expect(twofold).toBeLessThanOrEqual(4)
        expect(wrong).toEqual([])
    })
})

/** Wipes the figures printed on a row, as a stamp or a fold would. */
function wipe(pages: PageWords[], t: Transaction, amounts: number[]): PageWords[] {
    const isAmount = (text: string) => amounts.includes(Number(text.replace(/[^\d.]/g, '')))
    return pages.map((p) => ({
        ...p,
        words: p.words.filter((w) => !(p.page === t.page && w.y > t.place!.top && w.y < t.place!.bottom && isAmount(w.text))),
    }))
}

test('a card line without an amount is found from the printed totals, whichever line it is', async () => {
    const pages = await readPdf('hdfc-card')
    const good = interpret(pages)
    expect(verdict(good).text).toBe('All 44 rows match the printed totals')
    const wrong: string[] = []
    for (const [i, t] of good.result.transactions.entries()) {
        const bad = interpret(wipe(pages, t, [t.debit ?? t.credit!]))
        const check = nextCheck(bad, null)
        const size = (t.debit ?? t.credit!).toFixed(2)
        if (!verdict(bad).text.startsWith(t.debit ? 'Spending is ' : 'Payments are ')) wrong.push(`row ${i}: ${verdict(bad).text}`)
        else if (check?.place?.top !== t.place!.top) wrong.push(`row ${i}: the wrong line is marked`)
        else if (JSON.stringify(check.use && figures(check.use.after)) !== JSON.stringify(figures(good))) wrong.push(`row ${i} (${size}): ${check.use?.label}`)
        else if (check.use!.after.result.warnings.some((w) => w.includes('no amount'))) wrong.push(`row ${i}: old remark`)
    }
    expect(wrong).toEqual([])
})

test('leaving the line out says so and asks no more', async () => {
    const pages = await readPdf('hdfc-card')
    const bad = interpret(wipe(pages, interpret(pages).result.transactions[4], [14255.4]))
    const left = nextCheck(bad, null)!.keep!.after
    expect(verdict(left)).toMatchObject({ text: `Spending is ${(14255.4).toLocaleString(undefined, { minimumFractionDigits: 2 })} short`, tone: 'bad' })
    expect(nextCheck(left, null)).toBeNull()
    // The file travels without the screen, so it has to say so itself, and only while it is true.
    const text = (s: Statement) => Object.values(unzipSync(toXlsx([{ name: 'card.pdf', result: s.result }]))).map((f) => strFromU8(f)).join('')
    const remark = 'do not add up to the totals that the statement prints'
    expect(text(bad)).toContain(remark)
    expect(text(left)).toContain(remark)
    expect(text(nextCheck(bad, null)!.use!.after)).not.toContain(remark)
})

test('the layout report shows neither names nor figures of a line that was left out', async () => {
    const pages = await readPdf('hdfc-card-no-amount')
    const { result } = interpret(pages)
    expect(result.skipped[0].description).toBe('INDIAN OIL CHENNAI')
    expect(layoutReport(pages, result)).not.toMatch(/INDIAN|OIL|CHENNAI|[0-8],[0-8]\d{2}/)
})

test('an account line without figures is found from the balances around it', async () => {
    const pages = await readPdf('split-columns')
    const good = interpret(pages)
    const rows = good.result.transactions
    const wrong: string[] = []
    for (let i = 1; i < rows.length - 1; i += 5) {
        const t = rows[i]
        const bad = interpret(wipe(pages, t, [t.debit ?? t.credit!, t.balance!]))
        const use = nextCheck(bad, null)?.use
        const same = use && JSON.stringify(figures(use.after).map((r) => r.slice(0, 4))) === JSON.stringify(figures(good).map((r) => r.slice(0, 4)))
        if (!same) wrong.push(`row ${i}: ${use?.label}`)
    }
    expect(wrong).toEqual([])
})

test('without printed totals nothing is claimed to be missing', async () => {
    for (const name of ['card-cr', 'hdfc-card-older']) {
        const statement = interpret(await readPdf(name))
        expect(verdict(statement)).toMatchObject({ tone: 'neutral' })
        expect(nextCheck(statement, null)).toBeNull()
    }
})

test('every row knows where it stands on its page', async () => {
    for (const name of ['hdfc-card', 'hdfc-account', 'landscape-rotated', 'wrapped-dates']) {
        const pages = await readPdf(name)
        for (const t of interpret(pages).result.transactions) {
            const { place } = t
            const text = pages[t.page - 1].words.filter((w) => w.y > place!.top && w.y < place!.bottom).map((w) => w.text).join(' ')
            expect(text, `${name} ${t.date}`).toContain(t.description.split(' ')[0])
            expect(place!.bottom - place!.top, `${name} ${t.date}`).toBeLessThan(80)
        }
    }
})

test('the first rows are shown as printed under each column, also when no row could be read', async () => {
    const pages = await readPdf('hdfc-account')
    const { result } = interpret(pages)
    expect(result.samples).toHaveLength(4)
    expect(result.samples[0]).toEqual([
        '01/01/2026',
        'IMPS-600504205743-TEST PERSON-HDFC- XXXXXXXX1234-RENT Value Dt 01/01/2026 Ref 600504205743',
        '1,188.58',
        '0.00',
        '83,312.17',
    ])
    // With every column left out nothing can be read, but the user still has to see what they hold.
    const nothing = interpret(pages, { roles: result.columns.map(() => 'ignore') }).result
    expect(nothing.transactions).toHaveLength(0)
    expect(nothing.samples[0]).toContain('01/01/2026')
    expect(nothing.columns).toHaveLength(result.columns.length)
})
