/** A piece of text with its position. Origin is top-left, units are PDF points. */
export interface Word {
    text: string
    x0: number
    x1: number
    /** Baseline, measured from the top of the page. */
    y: number
    /** Font height. */
    h: number
}

export interface PageWords {
    page: number
    width: number
    height: number
    words: Word[]
    /** True when the words came from OCR instead of the PDF's own text. */
    ocr?: boolean
}

export type Role =
    'date' | 'valueDate' | 'description' | 'reference' | 'debit' | 'credit' | 'amount' | 'type' | 'balance' | 'other' | 'ignore'

export interface Column {
    role: Role
    label: string
    x0: number
    x1: number
}

export type DateOrder = 'DMY' | 'MDY'

/** ok: the balance adds up. mismatch: it does not. unchecked: nothing to check against. */
export type RowStatus = 'ok' | 'mismatch' | 'unchecked'

export interface Transaction {
    page: number
    /** ISO yyyy-mm-dd, or null when the date could not be read. */
    date: string | null
    valueDate: string | null
    description: string
    reference: string
    debit: number | null
    credit: number | null
    balance: number | null
    /** Columns the engine did not recognise, keyed by their heading. */
    extra: Record<string, string>
    status: RowStatus
    note: string
    /** Balance printed just before this row, such as "Balance brought forward". */
    openingBefore?: number
    /** The row starts another account or statement within the same file. */
    startsSection?: boolean
}

export interface StatementResult {
    transactions: Transaction[]
    columns: Column[]
    extraLabels: string[]
    openingBalance: number | null
    closingBalance: number | null
    dateOrder: DateOrder
    /** True when no date in the document settles day-first against month-first. */
    dateOrderAmbiguous: boolean
    newestFirst: boolean
    /** Balances that rise when money is spent, as on cards and loans. */
    liability: boolean
    warnings: string[]
}

export interface ParseOptions {
    /** Replaces the detected role of each column, by position. */
    roles?: Role[]
    dateOrder?: DateOrder
}
