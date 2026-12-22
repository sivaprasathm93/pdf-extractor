import { expect, test } from 'vitest'
import { parseStatement } from '../src/engine/parse'
import type { PageWords, Word } from '../src/engine/types'

/** Small seeded generator, so a failing layout can be drawn again. */
function random(seed: number) {
    let s = seed * 2654435761
    const next = () => {
        s = (s + 0x6d2b79f5) | 0
        let t = Math.imul(s ^ (s >>> 15), 1 | s)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    return {
        chance: (p: number) => next() < p,
        int: (a: number, b: number) => a + Math.floor(next() * (b - a + 1)),
        pick: <T>(a: readonly T[]) => a[Math.floor(next() * a.length)],
    }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad = (n: number) => String(n).padStart(2, '0')
const DATE_STYLES: ((y: number, m: number, d: number) => string)[] = [
    (y, m, d) => `${pad(d)}/${pad(m)}/${y}`,
    (y, m, d) => `${pad(d)}-${pad(m)}-${y}`,
    (y, m, d) => `${pad(d)}-${MONTHS[m - 1]}-${y}`,
    (y, m, d) => `${d} ${MONTHS[m - 1]} ${y}`,
    (y, m, d) => `${pad(d)} ${MONTHS[m - 1].toUpperCase()} ${String(y).slice(2)}`,
    (y, m, d) => `${y}-${pad(m)}-${pad(d)}`,
    (y, m, d) => `${pad(d)}.${pad(m)}.${y}`,
    (y, m, d) => `${MONTHS[m - 1]} ${pad(d)}, ${y}`,
]
const TEXTS = [
    'UPI/DR/4099/COFFEE SHOP',
    'NEFT ACME LTD SALARY MAR',
    'ATM CASH 0042',
    'Card purchase GROCERY WORLD',
    'POS 55 FUEL',
    'Rent',
    'Interest',
    'Mobile recharge 98XXXX1234',
    'Transfer to A Person ref 88',
    'CHQ PAID 000123',
]
const MORE = ['BRANCH 0042 CHENNAI', 'Ref 77812 online', 'Card ending 4312']
const HEAD = {
    date: ['Date', 'Txn Date', 'Transaction Date', 'Tran Date', 'Posting Date'],
    description: ['Description', 'Particulars', 'Narration', 'Transaction Details', 'Remarks', 'Details'],
    reference: ['Chq No', 'Ref No.', 'Cheque No.', 'Reference'],
    debit: ['Debit', 'Withdrawal', 'Withdrawals', 'Paid Out', 'Debit Amount', 'Withdrawal Amt'],
    credit: ['Credit', 'Deposit', 'Deposits', 'Paid In', 'Credit Amount', 'Deposit Amt'],
    amount: ['Amount', 'Transaction Amount', 'Amount (INR)'],
    type: ['Dr/Cr', 'DR / CR', 'Type'],
    balance: ['Balance', 'Closing Balance', 'Running Balance', 'Available Balance'],
}
type Key = keyof typeof HEAD

function draw(seed: number) {
    const r = random(seed)
    const size = r.int(7, 10)
    const width = (s: string) =>
        [...s].reduce(
            (w, c) => w + (/[ .,:;'|iIl/()-]/.test(c) ? 0.28 : /[mwMW]/.test(c) ? 0.85 : /[A-Z]/.test(c) ? 0.68 : 0.55),
            0,
        ) * size
    const single = r.chance(0.35)
    const marked = single && r.chance(0.5)
    const withRef = r.chance(0.5)
    const money: Key[] = single
        ? ['amount', ...(marked ? (['type'] as Key[]) : [])]
        : r.chance(0.8)
          ? ['debit', 'credit']
          : ['credit', 'debit']
    const keys: Key[] = [
        'date',
        ...(withRef && r.chance(0.3)
            ? (['reference', 'description'] as Key[])
            : (['description', ...(withRef ? ['reference'] : [])] as Key[])),
        ...money,
        'balance',
    ]

    const dateStyle = r.pick(DATE_STYLES)
    const european = r.chance(0.2)
    const lakh = !european && r.chance(0.4)
    const figure = (cents: number) => {
        const [whole, frac] = (Math.abs(cents) / 100).toFixed(2).split('.')
        const grouped = whole.replace(lakh ? /(\d)(?=(\d\d)*\d{3}$)/g : /\B(?=(\d{3})+$)/g, lakh ? '$1,' : ',')
        return european ? `${grouped.replaceAll(',', '.')},${frac}` : `${grouped}.${frac}`
    }
    const suffix = r.chance(0.2) ? r.pick([' Cr', 'CR', ' (Cr)']) : ''

    // Right-aligned figures, left-aligned text, headings set any way.
    const label = Object.fromEntries(keys.map((k) => [k, r.pick(HEAD[k])])) as Record<Key, string>
    const box: Record<string, { x0: number; x1: number }> = {}
    let x = r.int(20, 45)
    for (const k of keys) {
        const body =
            {
                date: 13 * 0.6,
                description: 27 * 0.6,
                reference: 8 * 0.6,
                type: 2 * 0.7,
                amount: 12 * 0.55,
                debit: 12 * 0.55,
                credit: 12 * 0.55,
                balance: 17 * 0.55,
            }[k] * size
        const w = Math.max(body, width(label[k]))
        box[k] = { x0: x, x1: x + w }
        x += w + r.int(6, 14)
    }
    const headAlign = r.pick(['match', 'center', 'left'])
    const isMoney = (k: Key) => !['date', 'description', 'reference', 'type'].includes(k)

    const pages: PageWords[] = []
    let words: Word[] = []
    let y = 0
    const put = (s: string, left: number, at: number) => {
        let cx = left
        for (const part of s.split(' ')) {
            if (part) words.push({ text: part, x0: cx, x1: cx + width(part), y: at, h: size })
            cx += width(part) + 0.28 * size
        }
    }
    const cell = (k: Key, s: string, at: number, align = isMoney(k) ? 'right' : 'left') => {
        const { x0, x1 } = box[k]
        put(s, align === 'right' ? x1 - width(s) : align === 'center' ? (x0 + x1 - width(s)) / 2 : x0, at)
    }
    const line = size * 1.25
    const pitch = line + r.pick([0, 0, 4, 8])
    const repeatHead = r.chance(0.7)
    const footer = r.chance(0.6)
    const wrap = r.chance(0.5) ? 0.4 : 0
    // A date centred beside its text can only be told apart when entries are spaced out.
    const centred = wrap > 0 && pitch > line + 3 && r.chance(0.3)
    const newPage = () => {
        if (words.length) pages.push({ page: pages.length + 1, width: x + 20, height: 842, words })
        words = []
        const n = pages.length + 1
        put(`Statement of account ${n === 1 ? 'for A Person' : 'continued'}`, 40, 30)
        if (footer) {
            put(`Page ${n} of 9`, 40, 820)
            put('This is a computer generated statement and needs no signature', 40, 806)
        }
        y = 60
        if (n === 1 || repeatHead) {
            for (const k of keys) cell(k, label[k], y, headAlign === 'match' ? undefined : headAlign)
            y += pitch + 2
        }
    }
    newPage()

    let balance = r.int(100_000, 90_000_000)
    const opening = balance
    const printsOpening = r.chance(0.5)
    if (printsOpening) {
        cell('description', 'Opening Balance', y)
        cell('balance', figure(balance) + suffix, y)
        y += pitch
    }
    const count = r.int(8, 70)
    const rows = []
    let day = Date.UTC(2024, r.int(0, 11), r.int(1, 28))
    for (let i = 0; i < count; i++) {
        const lines = [r.pick(TEXTS), ...(r.chance(wrap) ? [r.pick(MORE)] : []), ...(r.chance(wrap / 2) ? [r.pick(MORE)] : [])]
        if (y + lines.length * line > 780) newPage()
        day += r.int(0, 3) * 864e5
        const amount = r.pick([r.int(100, 99_999), r.int(100_000, 9_999_999)])
        const credit = balance <= amount || r.chance(0.4)
        balance += credit ? amount : -amount
        const d = new Date(day)
        const at = centred ? y + ((lines.length - 1) * line) / 2 : y
        cell('date', dateStyle(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()), at)
        lines.forEach((s, k) => cell('description', s, y + k * line))
        if (withRef && r.chance(0.7)) cell('reference', String(100_000 + i), at)
        if (!single) cell(credit ? 'credit' : 'debit', figure(amount), at)
        else {
            cell('amount', `${!marked && !credit ? '-' : ''}${figure(amount)}`, at)
            if (marked) cell('type', credit ? 'CR' : 'DR', at)
        }
        cell('balance', figure(balance) + suffix, at)
        y += (lines.length - 1) * line + pitch
        rows.push({
            date: d.toISOString().slice(0, 10),
            description: lines.join(' '),
            debit: credit ? null : amount / 100,
            credit: credit ? amount / 100 : null,
            balance: balance / 100,
        })
    }
    if (r.chance(0.5)) {
        cell('description', 'Closing Balance', y + 4)
        cell('balance', figure(balance) + suffix, y + 4)
    }
    pages.push({ page: pages.length + 1, width: x + 20, height: 842, words })
    const style = {
        keys: keys.join(),
        headAlign,
        size,
        pitch,
        centred,
        wrap,
        repeatHead,
        footer,
        date: dateStyle(2024, 4, 3),
        figure: figure(1234567) + suffix,
        heads: Object.values(label).join('|'),
        pages: pages.length,
    }
    return { pages, rows, opening: opening / 100, printsOpening, style }
}

/** Set FIRST_SEED to try layouts that no one has tuned the engine for. */
const FIRST = Number(process.env.FIRST_SEED ?? 1)
const LAYOUTS = Number(process.env.LAYOUTS ?? 600)

test(`${LAYOUTS} random layouts`, () => {
    const problems: string[] = []
    for (let seed = FIRST; seed < FIRST + LAYOUTS; seed++) {
        const { pages, rows, style } = draw(seed)
        const result = parseStatement(pages)
        const got = result.transactions.map(({ date, description, debit, credit, balance }) => ({
            date,
            description,
            debit,
            credit,
            balance,
        }))
        const at = rows.findIndex((row, i) => JSON.stringify(row) !== JSON.stringify(got[i]))
        if (at >= 0 || got.length !== rows.length) {
            problems.push(
                `seed ${seed}: ${got.length}/${rows.length} rows, first difference at ${at}\n  want ${JSON.stringify(rows[at])}\n  got  ${JSON.stringify(got[at])}\n  ${JSON.stringify(style)}\n  ${result.columns.map((c) => `${c.role}:${c.label}`).join(' | ')}`,
            )
        } else if (result.transactions.some((t) => t.status === 'mismatch')) problems.push(`seed ${seed}: false alarm`)
    }
    expect(`${problems.length} of ${LAYOUTS} failed\n${problems.slice(0, 8).join('\n')}`).toBe(`0 of ${LAYOUTS} failed\n`)
}, 60_000)
