export interface Amount {
    /** Signed only by an explicit minus or parentheses, never by a DR/CR marker. */
    value: number
    marker: 'DR' | 'CR' | null
    /** Printed with a plus sign, which card statements use for money in. */
    plus: boolean
    /** Has decimals, grouping, a currency sign or a marker, so it is clearly money. */
    explicit: boolean
}

export type DecimalMark = '.' | ','

const CURRENCY = String.raw`(?:₹|rs\.?|inr|us\$|usd|eur|gbp|aed|sgd|aud|cad|nzd|zar|myr|rm|chf|jpy|lkr|npr|bdt|pkr|php|[$€£¥])`
/** Some fonts store the rupee sign under another character, so it reads as C or `. */
const RUPEE_GLYPH = '[C`](?=\\s*\\d[\\d,]*\\.\\d{2}(?!\\d))'
const LEADING_CURRENCY = new RegExp(`^(?:${CURRENCY}\\s*(?=[-+(\\d])|${RUPEE_GLYPH})`, 'i')
const TRAILING_CURRENCY = new RegExp(`(?<=[\\d)])\\s*${CURRENCY}$`, 'i')
const TRAILING_MARKER = /(?<=[\d)\s])\(?(dr|cr|db|d|c)\.?\)?$/i
const LEADING_MARKER = /^\(?(dr|cr)\.?\)?\s*(?=[-+\d])/i

export const CURRENCY_ONLY = new RegExp(`^${CURRENCY}$`, 'i')
export const RUPEE_GLYPH_ONLY = /^[C`]$/
export const MARKER_ONLY = /^\(?(dr|cr|db)\.?\)?$/i

const toMarker = (s: string): 'DR' | 'CR' => (/^c/i.test(s) ? 'CR' : 'DR')

/** Reads one money value, or returns null when the text is not a number. */
export function parseAmount(text: string, decimal: DecimalMark = '.'): Amount | null {
    let s = text
        .replace(/[\u2212\u2013\u2014]/g, '-')
        .replace(/[\u00a0\u202f\u2009]/g, ' ')
        .trim()
    if (!/\d/.test(s) || s.length > 32) return null

    let marker: Amount['marker'] = null
    let negative = false
    let plus = false
    let explicit = false

    const trailing = s.match(TRAILING_MARKER)
    if (trailing) {
        marker = toMarker(trailing[1])
        s = s.slice(0, trailing.index).trim()
    } else {
        const leading = s.match(LEADING_MARKER)
        if (leading) {
            marker = toMarker(leading[1])
            s = s.slice(leading[0].length).trim()
        }
    }

    // Signs, brackets and currency can be nested either way: -$5, $-5, ($5), 5-.
    for (let pass = 0; pass < 3; pass++) {
        const before = s
        if (/^\(.*\)$/.test(s)) {
            negative = true
            s = s.slice(1, -1).trim()
        }
        if (/^[-+]/.test(s)) {
            negative ||= s[0] === '-'
            plus ||= s[0] === '+'
            s = s.slice(1).trim()
        }
        if (/\d\s*[-+]$/.test(s)) {
            negative ||= s.endsWith('-')
            s = s.slice(0, -1).trim()
        }
        const bare = s.replace(LEADING_CURRENCY, '').replace(TRAILING_CURRENCY, '').trim()
        if (bare !== s) explicit = true
        s = bare
        if (s === before) break
    }

    if (/^[.,]\d{2}$/.test(s)) s = `0${s}`
    if (!/^\d[\d.,' ]*$/.test(s) || !/\d$/.test(s)) return null

    const value = readNumber(s, decimal)
    if (value === null) return null
    explicit ||= marker !== null || /[.,]/.test(s)
    return { value: negative ? -value : value, marker, plus, explicit }
}

function readNumber(s: string, preferred: DecimalMark): number | null {
    const lastDot = s.lastIndexOf('.')
    const lastComma = s.lastIndexOf(',')
    let decimalAt = -1

    if (lastDot >= 0 && lastComma >= 0) {
        decimalAt = Math.max(lastDot, lastComma)
    } else {
        const at = Math.max(lastDot, lastComma)
        if (at >= 0) {
            const mark = s[at] as DecimalMark
            const single = s.indexOf(mark) === at
            const after = s.length - at - 1
            // "1.234" is a thousand unless this document writes decimals with that mark
            // and the integer part could not have been grouped that way.
            if (single && after <= 2) decimalAt = at
            else if (single && after === 3 && mark === preferred && mark === '.' && at > 3) decimalAt = at
        }
    }

    const whole = decimalAt >= 0 ? s.slice(0, decimalAt) : s
    const fraction = decimalAt >= 0 ? s.slice(decimalAt + 1) : ''
    if (fraction && !/^\d{1,3}$/.test(fraction)) return null
    if (decimalAt >= 0 && whole.includes(s[decimalAt])) return null

    const groups = whole.split(/[.,' ]/)
    if (groups.length > 1) {
        // Accepts 1,234,567 and the Indian 12,34,567, and rejects 01.04.2024.
        if (groups[0].length > 3 || groups.at(-1)!.length !== 3) return null
        if (groups.slice(1).some((g) => g.length < 2 || g.length > 3)) return null
    }
    const digits = groups.join('')
    if (digits.length > 15) return null
    return Number(`${digits}.${fraction || '0'}`)
}

/** Works out whether the document writes 1,234.56 or 1.234,56. */
export function detectDecimalMark(texts: Iterable<string>): DecimalMark {
    let dot = 0
    let comma = 0
    for (const t of texts) {
        const m = t.match(/\d([.,])\d{2}(?!\d)\D{0,5}$/)
        if (m?.[1] === '.') dot++
        else if (m) comma++
    }
    return comma > dot ? ',' : '.'
}
