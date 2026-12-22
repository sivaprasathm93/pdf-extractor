import { toLines } from './tokens'
import type { PageWords, StatementResult } from './types'

/** Words that name columns and sections. Everything else is hidden. */
const KEEP = new Set(
    `date time dt value val post posting posted txn tran trans transaction transactions description particulars narration details detail remarks
  reference ref no number chq cheque check debit credit dr cr withdrawal withdrawals deposit deposits paid in out amount amt balance bal closing opening
  running available rewards reward points point feature pi type total due dues minimum payment payments received purchases purchase finance charges previous statement period billing
  domestic international summary page of to from emi eligible for gst card account rs inr usd eur gbp merchant category brought carried forward c l and
  jan feb mar apr may jun jul aug sep sept oct nov dec january february march april june july august september october november december am pm`.split(
        /\s+/,
    ),
)

/** Keeps the shape of a word: letters turn into x and digits into 9. */
export function maskWord(word: string): string {
    return word.replace(/[\p{L}\p{M}]+|\p{N}/gu, (part) =>
        /\p{N}/u.test(part) ? '9' : KEEP.has(part.toLowerCase()) ? part : 'x'.repeat([...part].length),
    )
}

const mask = (text: string) => text.split(' ').map(maskWord).join(' ')

/** Describes where text sits on each page without saying what it says. */
export function layoutReport(pages: PageWords[], result: StatementResult): string {
    const out = [
        'Layout report. Letters are replaced by x and digits by 9, except in common column and section names.',
        `Pages ${pages.length}, rows found ${result.transactions.length}, dates ${result.dateOrder}`,
        `Columns: ${result.columns.map((c) => `${c.role} "${mask(c.label)}" ${c.x0.toFixed(0)}-${c.x1.toFixed(0)}`).join(' | ') || 'none'}`,
    ]
    for (const page of pages) {
        out.push(
            '',
            `Page ${page.page}, ${page.width.toFixed(0)} x ${page.height.toFixed(0)}${page.ocr ? ', read as a picture' : ''}`,
        )
        for (const line of toLines(page, '.')) {
            out.push(
                `${line.y.toFixed(0).padStart(4)} h${line.h.toFixed(0)}  ${line.tokens.map((t) => `[${t.x0.toFixed(0)}-${t.x1.toFixed(0)}] ${mask(t.text)}`).join('  ')}`,
            )
        }
    }
    return `${out.join('\n')}\n`
}
