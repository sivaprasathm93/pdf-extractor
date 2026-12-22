import { expect, test } from 'vitest'
import { parseAmount } from '../src/engine/amounts'
import { detectDateOrder, parseDate, resolveDate } from '../src/engine/dates'
import { headingRole } from '../src/engine/headers'

test.each<[string, number, ('DR' | 'CR' | null)?, ('.' | ',')?]>([
    ['1,234.56', 1234.56],
    ['12,34,567.89', 1234567.89],
    ['1.234,56', 1234.56, null, ','],
    ['1 234 567,89', 1234567.89, null, ','],
    ["1'234.50", 1234.5],
    ['(500.00)', -500],
    ['500.00-', -500],
    ['-$1,000.00', -1000],
    ['$-5.25', -5.25],
    ['₹ 2,500.00', 2500],
    ['Rs.99.00', 99],
    ['5,000.00 Cr', 5000, 'CR'],
    ['750.00(Dr)', 750, 'DR'],
    ['10,000', 10000],
    ['C 1,35,372.00', 135372],
    ['+ C 5,000.00', 5000],
    ['` 42.00', 42],
    ['.75', 0.75],
    ['1.250', 1250, null, ','],
])('reads %s', (text, value, marker = null, decimal = '.') => {
    expect(parseAmount(text, decimal)).toMatchObject({ value, marker })
})

test.each(['01.04.2024', '12:30', 'UPI', '01/04/24', '', '-', '12-34'])('does not read %s as money', (text) => {
    expect(parseAmount(text)).toBeNull()
})

const iso = (s: string, order: 'DMY' | 'MDY' = 'DMY') => resolveDate(parseDate(s)!, order, null)

test.each([
    ['01/04/2024', '2024-04-01'],
    ['1-Apr-24', '2024-04-01'],
    ['01APR2024', '2024-04-01'],
    ['1st April 2024', '2024-04-01'],
    ['Apr 1, 2024', '2024-04-01'],
    ['2024-04-01', '2024-04-01'],
    ['3 März 2024', '2024-03-03'],
    ['01-04-2024 10:22:31', '2024-04-01'],
    ['31/02/2024', null],
])('reads the date %s', (text, expected) => {
    expect(iso(text)).toBe(expected)
})

test('one date settles the order for the whole statement', () => {
    const dates = ['04/05/2024', '04/06/2024', '04/28/2024'].map((s) => parseDate(s)!)
    expect(detectDateOrder(dates)).toEqual({ order: 'MDY', ambiguous: false })
})

test('a December row in a period ending in January gets the earlier year', () => {
    const period = { from: Date.UTC(2023, 11, 12) / 864e5, to: Date.UTC(2024, 0, 25) / 864e5 }
    expect(resolveDate(parseDate('12/30')!, 'MDY', period)).toBe('2023-12-30')
    expect(resolveDate(parseDate('01/02')!, 'MDY', period)).toBe('2024-01-02')
})

test.each([
    ['Txn Date', 'date'],
    ['Value Dt', 'valueDate'],
    ['Narration', 'description'],
    ['Transaction Remarks', 'description'],
    ['Chq./Ref.No.', 'reference'],
    ['Withdrawal Amt.', 'debit'],
    ['Withdrawal Amount (INR )', 'debit'],
    ['Withdrawals (Dr)', 'debit'],
    ['Paid in', 'credit'],
    ['Deposits', 'credit'],
    ['Withdrawal (Dr)/ Deposit (Cr)', 'amount'],
    ['Dr / Cr', 'type'],
    ['Closing Balance', 'balance'],
    ['Balance (₹)', 'balance'],
    ['Branch', null],
])('heading %s', (text, role) => {
    expect(headingRole(text)).toBe(role)
})
