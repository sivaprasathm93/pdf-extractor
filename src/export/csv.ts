import type { StatementResult } from '../engine/types'
import { exportColumns } from './table'

/** A cell that starts with one of these would run as a formula when a sheet opens the file. */
const FORMULA = /^[=+\-@\t\r]/

export function toCsv(result: StatementResult): string {
    const columns = exportColumns(result)
    const quote = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s)
    const lines = [columns.map((c) => quote(c.label))]
    for (const t of result.transactions) {
        lines.push(
            columns.map((c) => {
                const v = c.value(t)
                if (v === null) return ''
                if (typeof v === 'number') return c.kind === 'money' ? v.toFixed(2) : String(v)
                return quote(FORMULA.test(v) ? `'${v}` : v)
            }),
        )
    }
    // The byte order mark makes Excel read the file as UTF-8.
    return `\ufeff${lines.map((l) => l.join(',')).join('\r\n')}\r\n`
}
