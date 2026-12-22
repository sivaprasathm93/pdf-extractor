import { CURRENCY_ONLY, MARKER_ONLY, RUPEE_GLYPH_ONLY, parseAmount, type DecimalMark } from './amounts'
import { parseDate, type RawDate } from './dates'
import type { PageWords, Word } from './types'

export interface Token extends Word {
    date?: RawDate
    /** Set when the text is clearly money: decimals, grouping, a currency sign or DR/CR. */
    money?: boolean
    /** The figure and its DR/CR marker as printed, when a gap separates them. */
    parts?: [Token, Token]
}

export interface Line {
    page: number
    y: number
    h: number
    tokens: Token[]
    text: string
}

const joinText = (words: Word[]) => words.map((w) => w.text).join(' ')

/** Groups words that share a baseline, then reads dates and amounts out of each group. */
export function toLines(page: PageWords, decimal: DecimalMark): Line[] {
    const words = page.words.filter((w) => w.text.trim()).sort((a, b) => a.y - b.y)
    const rows: { y: number; h: number; words: Word[] }[] = []
    for (const w of words) {
        const row = rows.at(-1)
        // Compare with the row's own baseline so a slope cannot chain rows together.
        if (row && w.y - row.y <= Math.max(1.5, Math.min(row.h, w.h) * (page.ocr ? 0.6 : 0.4))) {
            row.words.push(w)
            row.h = Math.max(row.h, w.h)
        } else {
            rows.push({ y: w.y, h: w.h, words: [w] })
        }
    }
    return rows.map((r) => {
        const merged = joinFragments(r.words.sort((a, b) => a.x0 - b.x0)).flatMap(dropBars)
        const tokens = tokenize(merged, decimal)
        return { page: page.page, y: r.y, h: r.h, tokens, text: joinText(tokens) }
    })
}

/** Rejoins words the PDF drew in pieces, and drops text drawn twice to look bold. */
function joinFragments(words: Word[]): Word[] {
    const out: Word[] = []
    for (const w of words) {
        const prev = out.at(-1)
        if (prev) {
            const gap = w.x0 - prev.x1
            if (w.text === prev.text && Math.abs(w.x0 - prev.x0) < w.h * 0.15) continue
            if (gap < w.h * 0.08 && gap > -w.h * 0.5) {
                prev.text += w.text
                prev.x1 = Math.max(prev.x1, w.x1)
                continue
            }
        }
        out.push({ ...w })
    }
    return out
}

/** Removes table bars printed as text, as in "23/08/2026|" or "23/08/2026|11:04". */
function dropBars(word: Word): Word[] {
    if (!word.text.includes('|')) return [word]
    const joined = word.text.match(/^\|*(\d[\d/.-]*\d)\|+(.+?)\|*$/)
    if (joined) {
        const cut = word.x0 + ((word.x1 - word.x0) * joined[1].length) / word.text.length
        return [
            { ...word, text: joined[1], x1: cut },
            { ...word, text: joined[2], x0: cut + word.h * 0.2 },
        ]
    }
    const text = word.text.replace(/^\|+|\|+$/g, '')
    return text ? [{ ...word, text }] : []
}

function span(words: Word[]): Word {
    const last = words[words.length - 1]
    return { text: joinText(words), x0: words[0].x0, x1: last.x1, y: words[0].y, h: words[0].h }
}

function tokenize(words: Word[], decimal: DecimalMark): Token[] {
    const tokens: Token[] = []
    let i = 0
    while (i < words.length) {
        const token = readDate(words, i) ?? readMoney(words, i, decimal)
        if (token) {
            tokens.push(token.token)
            i += token.used
        } else {
            tokens.push({ ...words[i] })
            i++
        }
    }
    return tokens
}

const gapAfter = (words: Word[], i: number) => (words[i + 1].x0 - words[i].x1) / words[i].h

function readDate(words: Word[], i: number) {
    let best: { token: Token; used: number } | null = null
    for (let n = 1; n <= 4 && i + n <= words.length; n++) {
        if (n > 1 && gapAfter(words, i + n - 2) > 0.9) break
        const slice = words.slice(i, i + n)
        const date = parseDate(joinText(slice))
        if (date) best = { token: { ...span(slice), date }, used: n }
    }
    return best
}

function readMoney(words: Word[], i: number, decimal: DecimalMark) {
    let j = i
    const parts: Word[] = []

    // A sign, a currency or both, printed apart from the number: "+ ₹ 500.00".
    const isPrefix = (k: number) =>
        /^[-+(]$/.test(words[k].text) ||
        CURRENCY_ONLY.test(words[k].text) ||
        (RUPEE_GLYPH_ONLY.test(words[k].text) && /^\d[\d,]*\.\d{2}$/.test(words[k + 1].text))
    while (parts.length < 2 && j + 1 < words.length && gapAfter(words, j) < 1.5 && isPrefix(j)) parts.push(words[j++])
    if (!/\d/.test(words[j].text)) return null
    parts.push(words[j])

    // Thousands separated by spaces: 1 234 567,89
    if (/^[-+(]?\d{1,3}$/.test(words[j].text)) {
        let k = j
        while (k + 1 < words.length && gapAfter(words, k) < 0.45 && /^\d{3}([.,]\d{2}\)?-?)?$/.test(words[k + 1].text)) {
            k++
            if (/[.,]/.test(words[k].text)) {
                parts.push(...words.slice(j + 1, k + 1))
                j = k
                break
            }
        }
    }

    const parsed = parseAmount(joinText(parts), decimal)
    if (!parsed) return null
    let split: [Token, Token] | undefined
    while (j + 1 < words.length && gapAfter(words, j) < 1.1) {
        const next = words[j + 1].text
        const isTail = (MARKER_ONLY.test(next) && !parsed.marker) || /^[-)]$/.test(next) || CURRENCY_ONLY.test(next)
        if (!isTail) break
        if (MARKER_ONLY.test(next)) split = [{ ...span(parts), money: parsed.explicit }, { ...words[j + 1] }]
        parts.push(words[++j])
    }
    const text = joinText(parts)
    const amount = parseAmount(text, decimal) ?? parsed
    return { token: { ...span(parts), text, money: amount.explicit, parts: split }, used: j - i + 1 }
}

/** Separates "500.00 DR" again, for tables that give the marker a column of its own. */
export function splitMarkers(line: Line): Line {
    return line.tokens.some((t) => t.parts) ? { ...line, tokens: line.tokens.flatMap((t) => t.parts ?? [t]) } : line
}
