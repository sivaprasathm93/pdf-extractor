import type { Word } from './types'

/** The fields of a pdf.js text item that matter here. */
export interface TextItem {
    str: string
    transform: number[]
    width: number
    height: number
    fontName: string
}

type Matrix = number[]

const multiply = (a: Matrix, b: Matrix): Matrix => [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
]

/** Rough Helvetica widths. Only the proportions inside one item matter. */
function charWeight(c: string): number {
    if (/[ .,:;'|!iIjl/\\()[\]ft-]/.test(c)) return 0.3
    if (/[mwMW@%]/.test(c)) return 0.87
    if (/[A-Z&]/.test(c)) return 0.69
    return 0.55
}

/**
 * Converts pdf.js text items to words in top-left page coordinates. One item can hold
 * several cells, so it is cut at spaces and each part gets its share of the width.
 */
export function itemsToWords(
    items: TextItem[],
    viewport: { transform: Matrix; width: number; height: number },
    isMonospace: (fontName: string) => boolean,
): { words: Word[]; width: number; height: number; turned?: boolean } {
    const placed = items
        .filter((i) => i.str.trim() && i.width > 0)
        .map((item) => {
            const m = multiply(viewport.transform, item.transform)
            const turn = ((Math.round((Math.atan2(m[1], m[0]) * 180) / Math.PI) % 360) + 360) % 360
            return { item, m, turn }
        })

    // Keep the main reading direction. This drops watermarks and text printed up the margin.
    const share = new Map<number, number>()
    for (const p of placed) if (p.turn % 90 === 0) share.set(p.turn, (share.get(p.turn) ?? 0) + p.item.str.length)
    const main = [...share].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0
    const { width: W, height: H } = viewport

    const words: Word[] = []
    for (const { item, m, turn } of placed) {
        if (Math.abs(turn - main) > 1) continue
        const [px, py] = [m[4], m[5]]
        const [x, y] = main === 90 ? [py, W - px] : main === 180 ? [W - px, H - py] : main === 270 ? [H - py, px] : [px, py]
        const h = item.height || Math.hypot(m[2], m[3]) || 8
        const mono = isMonospace(item.fontName)
        const weights = [...item.str].map((c) => (mono ? 1 : charWeight(c)))
        const total = weights.reduce((a, b) => a + b, 0)
        let at = 0
        let word: Word | null = null
        ;[...item.str].forEach((c, i) => {
            const x0 = x + (at / total) * item.width
            at += weights[i]
            const x1 = x + (at / total) * item.width
            if (/\s/.test(c)) {
                word = null
            } else if (word) {
                word.text += c
                word.x1 = x1
            } else {
                word = { text: c, x0, x1, y, h }
                words.push(word)
            }
        })
    }
    const sideways = main === 90 || main === 270
    return { words, width: sideways ? H : W, height: sideways ? W : H, ...(main !== 0 && { turned: true }) }
}

/** True when a page's own text is missing or unreadable, so OCR is the better source. */
export function needsOcr(words: Word[]): boolean {
    const text = words.map((w) => w.text).join('')
    if (text.length < 40) return true
    // Fonts without a character map come out as control or private-use characters.
    const broken = text.match(/[\u0000-\u001f\u007f-\u009f\ue000-\uf8ff\ufffd]/g)?.length ?? 0
    return broken > text.length * 0.2
}
