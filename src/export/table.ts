import type { StatementResult, Transaction } from '../engine/types'

export type CellValue = string | number | null

export interface ExportColumn {
    field?: 'debit' | 'credit'
    label: string
    kind: 'date' | 'money' | 'text' | 'integer'
    width: number
    value: (t: Transaction) => CellValue
}

export const STATUS_TEXT = { ok: 'OK', mismatch: 'Check', unchecked: 'Not checked' } as const

/** The columns worth exporting: optional ones appear only when they hold something. */
export function exportColumns(result: StatementResult): ExportColumn[] {
    const rows = result.transactions
    const some = (f: (t: Transaction) => unknown) => rows.some((t) => f(t))
    const columns: (ExportColumn | false)[] = [
        { label: 'Date', kind: 'date', width: 13, value: (t) => t.date },
        some((t) => t.valueDate) && { label: 'Value date', kind: 'date', width: 13, value: (t) => t.valueDate },
        { label: 'Description', kind: 'text', width: 52, value: (t) => t.description },
        some((t) => t.reference) && { label: 'Reference', kind: 'text', width: 22, value: (t) => t.reference },
        ...result.extraLabels.map((label): ExportColumn => ({
            label,
            kind: 'text',
            width: 18,
            value: (t) => t.extra[label] ?? '',
        })),
        { field: 'debit', label: 'Debit', kind: 'money', width: 16, value: (t) => t.debit },
        { field: 'credit', label: 'Credit', kind: 'money', width: 16, value: (t) => t.credit },
        some((t) => t.balance !== null) && { label: 'Balance', kind: 'money', width: 18, value: (t) => t.balance },
        { label: 'Balance check', kind: 'text', width: 15, value: (t) => STATUS_TEXT[t.status] },
        some((t) => t.note) && { label: 'Note', kind: 'text', width: 46, value: (t) => t.note },
        // Rows read by the server do not say which page they came from.
        some((t) => t.page) && { label: 'PDF page', kind: 'integer', width: 10, value: (t) => t.page },
    ]
    const kept = columns.filter((c) => c !== false)
    // Excel tables need every heading to be unique, whatever its case.
    const used = new Set<string>()
    for (const c of kept) {
        const base = c.label.trim() || 'Column'
        let label = base
        for (let n = 2; used.has(label.toLowerCase()); n++) label = `${base} ${n}`
        used.add(label.toLowerCase())
        c.label = label
    }
    return kept
}
