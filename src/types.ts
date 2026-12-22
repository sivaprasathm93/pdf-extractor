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

/** Tracked event names the backend accepts */
export type TrackedEvent = keyof AnalyticsStats
