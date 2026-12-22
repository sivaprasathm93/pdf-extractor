/**
 * Shared TypeScript types for PDF Extractor
 */

/** A row as the Flask API returns it: text, exactly as printed */
export interface ServerRow {
    date: string
    details: string
    cheque: string
    debit: string
    credit: string
    balance: string
}

/** Progress of a reading */
export interface Progress {
    message: string
    /** 0 to 1, or null when nobody can tell */
    done: number | null
    /** The page is read as a picture, which takes longer */
    scan?: boolean
}

/**
 * Backend response to an upload.
 *
 * Only one of the three shapes arrives at a time: a success (`success` with
 * `data`), a password prompt (`password_required`), or a failure (`error`), so
 * everything past the discriminators is optional.
 */
export interface UploadResponse {
    success?: boolean
    data?: ServerRow[]
    count?: number
    filename?: string
    preview_url?: string
    password_required?: boolean
    error?: string
}

/** Event counters shown in the footer (GET /api/analytics, POST /api/track) */
export interface AnalyticsStats {
    page_visit: number
    extract_click: number
    export_click: number
    preview_click: number
}

/**
 * Event names the backend accepts (EVENT_TYPES in analytics.py). A name is all that is
 * ever sent, so an event cannot carry anything from a statement.
 */
export type TrackedEvent =
    | keyof AnalyticsStats
    | 'read_ok'
    | 'read_doubt'
    | 'read_unchecked'
    | 'read_none'
    | 'read_failed'
    | 'scan'
    | 'locked'
    | 'columns_open'
    | 'upload_click'

/** What the owner sees (GET /api/analytics/summary) */
export interface UsageSummary {
    /** False when the counts are lost with the next restart of the server */
    permanent: boolean
    /** Day of the first event, as YYYY-MM-DD */
    since: string | null
    visitors: number
    totals: Record<TrackedEvent, number>
    /** Newest first, without the days on which nothing happened */
    days: ({ day: string; visitors: number } & Record<TrackedEvent, number>)[]
}
