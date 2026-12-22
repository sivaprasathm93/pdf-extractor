import type { Word } from './types'

export interface OcrLine {
    baseline: { x0: number; y0: number; x1: number; y1: number }
    words: { text: string; bbox: { x0: number; y0: number; x1: number; y1: number } }[]
}

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1] ?? 0

/** Letters that OCR confuses with digits, changed only inside text that is mostly a figure. */
function fixFigure(text: string): string {
    if (!/^[-+(]?[\dOoIl|SB.,/]+[)-]?$/.test(text) || (text.match(/\d/g)?.length ?? 0) < 2) return text
    return text.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/S/g, '5').replace(/B/g, '8')
}

/** Converts recognised lines to words in PDF points and removes the tilt of the scan. */
export function ocrToWords(lines: OcrLine[], scale: number): { words: Word[]; tilt: number } {
    const slopes = lines
        .filter((l) => l.baseline.x1 - l.baseline.x0 > 100)
        .map((l) => Math.atan2(l.baseline.y1 - l.baseline.y0, l.baseline.x1 - l.baseline.x0))
    const tilt = median(slopes)
    const [cos, sin] = [Math.cos(-tilt), Math.sin(-tilt)]
    // Capitals and digits are about 0.7 of the font size.
    const h = median(lines.flatMap((l) => l.words.map((w) => w.bbox.y1 - w.bbox.y0))) / 0.75 / scale || 10

    const words = lines.flatMap((line) => {
        const { x0, y0, x1, y1 } = line.baseline
        const slope = x1 > x0 ? (y1 - y0) / (x1 - x0) : 0
        return line.words.flatMap((w): Word[] => {
            // Ruled lines come out as bars at the edge of a word or on their own.
            const text = fixFigure(w.text.replace(/^[|[\]_—~]+(?=.)|(?<=.)[|[\]_—~]+$/g, ''))
            if (!/[\p{L}\p{N}₹$€£#/&*+-]/u.test(text)) return []
            const middle = (w.bbox.x0 + w.bbox.x1) / 2
            const base = y0 + (middle - x0) * slope
            const x = (px: number) => (px * cos - base * sin) / scale
            return [{ text, x0: x(w.bbox.x0), x1: x(w.bbox.x1), y: (middle * sin + base * cos) / scale, h }]
        })
    })
    return { words, tilt }
}
