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
    /** How far a scan is tilted, in radians. The words are already set straight. */
    tilt?: number
    /** The text runs sideways on the page, so positions do not fit the page as shown. */
    turned?: boolean
}

/** Where an entry stands on its page, in the same units as the words. */
export interface Place {
    page: number
    x0: number
    x1: number
    top: number
    bottom: number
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
    place?: Place
    /** The balance that the rows before this one lead to, when the printed one differs. */
    expected?: number
    /** Nothing printed says whether the money went in or out. */
    unsure?: boolean
    /** Corrected by the user. */
    changed?: boolean
    /** The user looked at the doubt and left the row as it was read. */
    kept?: boolean
    /** Balance printed just before this row, such as "Balance brought forward". */
    openingBefore?: number
    /** The row starts another account or statement within the same file. */
    startsSection?: boolean
}

/** Totals that a card statement prints, in thousandths. */
export interface PrintedTotals {
    opening: number
    spent: number
    paid: number
    closing: number
}

export interface StatementResult {
    transactions: Transaction[]
    columns: Column[]
    /** The first entries as printed, with one text for each of the columns. */
    samples: string[][]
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
    /** Dated lines that were left out because no amount could be read. */
    skipped: Transaction[]
    totals: PrintedTotals | null
    /** Every figure printed outside the rows, in thousandths. Empty when rows have a balance. */
    figures: number[]
}

export interface ParseOptions {
    /** Replaces the detected role of each column, by position. */
    roles?: Role[]
    dateOrder?: DateOrder
}
