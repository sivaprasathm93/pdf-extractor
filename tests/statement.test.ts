import { expect, test } from 'vitest'
import { layoutReport } from '../src/engine/report'
import { fromServer, interpret, verdict, withRows } from '../src/statement'
import { readPdf } from './read-pdf'

const row = (date: string, debit: string, credit: string, balance: string) => ({ date, details: 'UPI-TEST', cheque: '', debit, credit, balance })

test('rows from the server get the same balance check', () => {
    const { result } = fromServer([
        row('01 Jan, 2026', '100.00', '', '900.00'),
        row('02 Jan, 2026', '0.00', '1,50,000.00', '1,50,900.00'),
        row('13 Jan, 2026', '10.00', '0.00', '1,50,000.00'),
    ])
    expect(result.transactions.map(({ date, debit, credit, balance, status }) => [date, debit, credit, balance, status])).toEqual([
        ['2026-01-01', 100, null, 900, 'unchecked'],
        ['2026-01-02', null, 150000, 150900, 'ok'],
        ['2026-01-13', 10, null, 150000, 'mismatch'],
    ])
    expect(result.closingBalance).toBe(150000)
})

test('a correction reruns the balance check and leaves the old statement alone', async () => {
    const before = interpret(await readPdf('tampered'))
    expect(verdict(before).text).toBe('2 of 20 rows need checking')
    const at = before.result.transactions.findIndex((t) => t.status === 'mismatch')
    const should = Number(before.result.transactions[at].note.match(/should be ([\d.]+)/)![1])
    const after = withRows(before, before.result.transactions.map((t, i) => (i === at ? { ...t, balance: should } : t)))
    expect(verdict(after).text).toBe('All 20 rows add up')
    expect(verdict(before).text).toBe('2 of 20 rows need checking')
})

test('a layout report hides names and numbers', async () => {
    const { pages, result } = interpret(await readPdf('hdfc-card'))
    const report = layoutReport(pages, result)
    expect(report).not.toMatch(/SWIGGY|AMAZON|TEST PERSON|GSTIN|997113|\d,\d*[0-8]\d*\.\d\d/)
    expect(report).toMatch(/99\/99\/9999 99:99/)
})
