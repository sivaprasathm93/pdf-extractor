/**
 * App.tsx — Main application orchestrator.
 * All UI is composed from smaller components; this file handles state, reading and export.
 *
 * PDFs are read, previewed and exported in the browser. The server only counts clicks,
 * unless the user presses the button that uploads the file to its reader.
 */

import { useState, useMemo, useEffect, useRef, type ChangeEvent, type DragEvent } from 'react'
import { ThemeProvider, CssBaseline, Box, Container, Alert, Snackbar } from '@mui/material'
import axios from 'axios'

import { getTheme } from './theme'
import type { ParseOptions } from './engine/types'
import { fromServer, interpret, withRows, type Statement } from './statement'
import type { AnalyticsStats, Progress, SnackbarState, TrackedEvent, UploadResponse } from './types'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'

import AppHeader from './components/AppHeader'
import AppFooter from './components/AppFooter'
import ActionBar from './components/ActionBar'
import ColumnPanel from './components/ColumnPanel'
import PdfPreview from './components/PdfPreview'
import TransactionTable from './components/TransactionTable'
import EmptyState from './components/EmptyState'
import PasswordDialog from './components/PasswordDialog'

import './App.css'

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:5000/api'

const NO_STATS: AnalyticsStats = { page_visit: 0, extract_click: 0, export_click: 0, preview_click: 0 }

/** Loaded with the first file, so the page itself opens quickly. */
const loadReader = () => import('./read/pdf')

/** Hands a file made in memory to the browser's download. */
function download(name: string, content: BlobPart, type: string) {
    const url = URL.createObjectURL(new Blob([content], { type }))
    const link = document.createElement('a')
    link.href = url
    link.download = name
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

function explain(error: unknown): string {
    const { name = '', message = 'unknown problem' } = error instanceof Error ? error : {}
    if (name === 'InvalidPDFException') return 'This is not a readable PDF. Download the statement again from your bank and retry.'
    if (error instanceof RangeError) return 'The file is too large for this browser tab. Split it into smaller PDFs and retry.'
    return `The PDF could not be read (${message}).`
}

/** What the password dialog goes back to once a password is typed. */
type Action = 'extract' | 'pictures' | 'preview' | 'server'

export default function App() {
    // ── Theme ────────────────────────────────────────────
    const [themeMode, setThemeMode] = useState<'light' | 'dark'>(() => {
        const saved = localStorage.getItem('themeMode')
        if (saved === 'light' || saved === 'dark') return saved
        return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
    })
    const theme = useMemo(() => getTheme(themeMode), [themeMode])
    const isDark = themeMode === 'dark'

    const toggleTheme = () => {
        const next = isDark ? 'light' : 'dark'
        setThemeMode(next)
        localStorage.setItem('themeMode', next)
    }

    // ── Analytics ─────────────────────────────────────────
    const [stats, setStats] = useState<AnalyticsStats>(NO_STATS)

    /** Record a click. /api/track answers with the new totals, so one round-trip. */
    const trackEvent = (event: TrackedEvent) => {
        axios
            .post<{ stats?: AnalyticsStats }>(`${API_URL}/track`, { event })
            .then((r) => { if (r.data.stats) setStats(r.data.stats) })
            .catch(() => { /* counters are cosmetic — never surface a failure */ })
    }

    const hasTrackedVisit = useRef(false)

    useEffect(() => {
        if (hasTrackedVisit.current) return
        hasTrackedVisit.current = true
        trackEvent('page_visit')
    }, []) // eslint-disable-line react-hooks/exhaustive-deps

    // ── Core State ───────────────────────────────────────
    const [file, setFile] = useState<File | null>(null)
    const [previewDoc, setPreviewDoc] = useState<PDFDocumentProxy | null>(null)
    const [statement, setStatement] = useState<Statement | null>(null)
    const [progress, setProgress] = useState<Progress | null>(null)
    const [dragging, setDragging] = useState(false)
    /** Goes up when the file changes, so that work on the previous file is dropped. */
    const fileTurn = useRef(0)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const [snackbar, setSnackbar] = useState<SnackbarState>({ open: false, message: '' })
    const [extracting, setExtracting] = useState(false)
    const [showPreview, setShowPreview] = useState(false)
    const [previewLoading, setPreviewLoading] = useState(false)

    // ── Password State ───────────────────────────────────
    const [inlinePassword, setInlinePassword] = useState('')
    const [passwordDialogOpen, setPasswordDialogOpen] = useState(false)
    const [pdfPassword, setPdfPassword] = useState('')
    const [passwordError, setPasswordError] = useState('')
    // Which action the password dialog should resume once a password is entered.
    const [pendingAction, setPendingAction] = useState<Action>('extract')

    const askForPassword = (action: Action, message: string) => {
        setPendingAction(action)
        setPasswordDialogOpen(true)
        // An empty field needs no complaint; the dialog already says what to do.
        setPasswordError(message)
    }

    const dismissPasswordDialog = () => {
        setPasswordDialogOpen(false)
        setPdfPassword('')
        setPasswordError('')
    }

    // ── Handlers ─────────────────────────────────────────

    const changeFile = (next: File | null) => {
        fileTurn.current++
        setFile(next)
        // The loading task, not the document, owns what pdf.js holds in memory.
        void previewDoc?.loadingTask.destroy()
        setPreviewDoc(null)
        setStatement(null)
        setProgress(null)
        setExtracting(false)
        setPreviewLoading(false)
        setError('')
        setInlinePassword('')
        setShowPreview(false)
        dismissPasswordDialog()
    }

    const chooseFile = (chosen: File | undefined) => {
        if (!chosen) return
        if (chosen.type !== 'application/pdf' && !/\.pdf$/i.test(chosen.name)) {
            setError('Please select a valid PDF file')
            return
        }
        if (statement?.edited && !confirm('Open another file? The corrections you made by hand will be lost.')) return
        changeFile(chosen)
    }

    const handleFileSelect = (e: ChangeEvent<HTMLInputElement>) => {
        const chosen = e.target.files?.[0]
        // Without this, choosing the same file again would do nothing.
        e.target.value = ''
        chooseFile(chosen)
    }

    /**
     * Runs one action on the current file. A missing or wrong password opens the dialog,
     * which then runs the same action again with what was typed.
     */
    const withPassword = async (action: Action, typed: string, run: (password: string, isCurrent: () => boolean) => Promise<void>) => {
        const turn = fileTurn.current
        const isCurrent = () => turn === fileTurn.current
        const password = typed || inlinePassword.trim()
        const { PasswordNeeded } = await loadReader()
        try {
            await run(password, isCurrent)
            if (!isCurrent()) return
            // The password worked, so the other buttons can use it too.
            setInlinePassword(password)
            dismissPasswordDialog()
        } catch (err) {
            if (!isCurrent()) return
            if (err instanceof PasswordNeeded) {
                askForPassword(action, err.wrong ? err.message : '')
            } else {
                dismissPasswordDialog()
                setError(explain(err))
            }
        }
    }

    const handlePreview = async (typed = '') => {
        if (!file) return
        if (showPreview || previewDoc) {
            setShowPreview(!showPreview)
            return
        }

        setPreviewLoading(true)
        setError('')
        trackEvent('preview_click')
        await withPassword('preview', typed, async (password, isCurrent) => {
            const { openPdf, closePdf } = await loadReader()
            const doc = await openPdf(await file.arrayBuffer(), password)
            if (!isCurrent()) return void closePdf(doc)
            setPreviewDoc(doc)
            setShowPreview(true)
        })
        setPreviewLoading(false)
    }

    const keepCorrections = () =>
        !!statement?.edited && !confirm('Reading the statement again replaces the corrections you made by hand. Continue?')

    const showStatement = (next: Statement) => {
        setStatement(next)
        const count = next.result.transactions.length
        if (count) setSnackbar({ open: true, message: `Extracted ${count} transactions successfully!` })
    }

    const handleExtract = async (typed = '', forceOcr = false) => {
        if (!file || keepCorrections()) return
        setExtracting(true)
        setError('')
        trackEvent('extract_click')
        await withPassword(forceOcr ? 'pictures' : 'extract', typed, async (password, isCurrent) => {
            const { readPdf } = await loadReader()
            const pages = await readPdf(await file.arrayBuffer(), {
                password,
                forceOcr,
                onProgress: (message, done, total) => isCurrent() && setProgress({ message, done: total ? done / total : 0 }),
            })
            if (isCurrent()) showStatement(interpret(pages))
        })
        setProgress(null)
        setExtracting(false)
    }

    /** The only path that sends the PDF away from this device. */
    const handleUseServer = async (typed = '') => {
        if (!file || keepCorrections()) return
        setExtracting(true)
        setError('')
        await withPassword('server', typed, async (password, isCurrent) => {
            const { PasswordNeeded } = await loadReader()
            const formData = new FormData()
            formData.append('file', file)
            if (password) formData.append('password', password)
            const body = await axios
                .post<UploadResponse>(`${API_URL}/upload`, formData)
                .then((r) => r.data)
                .catch((err) => (err.response?.data ?? {}) as UploadResponse)
            if (body.password_required) throw new PasswordNeeded(!!password)
            if (!body.success) throw new Error(body.error || 'the server did not answer')
            if (isCurrent()) showStatement(fromServer(body.data ?? []))
        })
        setExtracting(false)
    }

    const handleInterpret = (options: ParseOptions) => {
        if (statement && !keepCorrections()) setStatement(interpret(statement.pages, options))
    }

    const handleSaveReport = async () => {
        if (!statement) return
        const { layoutReport } = await import('./engine/report')
        download('layout-report.txt', layoutReport(statement.pages, statement.result), 'text/plain;charset=utf-8')
    }

    const handlePasswordSubmit = () => {
        if (!pdfPassword.trim()) {
            setPasswordError('Please enter a password')
            return
        }
        setPasswordError('')
        if (pendingAction === 'preview') handlePreview(pdfPassword)
        else if (pendingAction === 'server') handleUseServer(pdfPassword)
        else handleExtract(pdfPassword, pendingAction === 'pictures')
    }

    const handleExport = async (kind: 'xlsx' | 'csv') => {
        if (!file || !statement) return
        setLoading(true)
        trackEvent('export_click')
        const base = file.name.replace(/\.pdf$/i, '')
        try {
            if (kind === 'csv') {
                const { toCsv } = await import('./export/csv')
                download(`${base}.csv`, toCsv(statement.result), 'text/csv;charset=utf-8')
            } else {
                const { toXlsx } = await import('./export/xlsx')
                const workbook = toXlsx([{ name: file.name, result: statement.result }])
                download(`${base}.xlsx`, workbook, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
            }
            setSnackbar({ open: true, message: kind === 'csv' ? 'CSV file downloaded!' : 'Excel file downloaded!' })
        } catch {
            setError('Failed to export the table')
        } finally {
            setLoading(false)
        }
    }

    const handleClear = () => {
        if (statement?.edited && !confirm('Remove this file and the corrections you made by hand?')) return
        changeFile(null)
    }

    // Files can be dropped anywhere. Without this the browser would open the PDF itself.
    const drop = {
        onDragOver: (e: DragEvent) => {
            if (!e.dataTransfer.types.includes('Files')) return
            e.preventDefault()
            setDragging(true)
        },
        onDragLeave: (e: DragEvent) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
        },
        onDrop: (e: DragEvent) => {
            if (!e.dataTransfer.types.includes('Files')) return
            e.preventDefault()
            setDragging(false)
            chooseFile(e.dataTransfer.files[0])
        },
    }

    // ── Render ────────────────────────────────────────────

    const transactionCount = statement?.result.transactions.length ?? 0

    return (
        <ThemeProvider theme={theme}>
            <CssBaseline />
            <Box
                {...drop}
                sx={{
                    minHeight: '100vh',
                    bgcolor: 'background.default',
                    display: 'flex',
                    flexDirection: 'column',
                    outline: dragging ? '3px dashed' : 'none',
                    outlineColor: 'primary.main',
                    outlineOffset: -8,
                }}
            >
                <AppHeader
                    fileName={file?.name ?? null}
                    isDark={isDark}
                    onClear={handleClear}
                    onToggleTheme={toggleTheme}
                />

                <Container maxWidth="xl" sx={{ py: 2.5, px: { xs: 2, sm: 3 }, flexGrow: 1 }}>
                    {error && (
                        <Alert
                            severity="error"
                            sx={{ mb: 2, borderRadius: '8px', fontSize: '0.875rem' }}
                            onClose={() => setError('')}
                        >
                            {error}
                        </Alert>
                    )}

                    <ActionBar
                        file={file}
                        showPreview={showPreview}
                        inlinePassword={inlinePassword}
                        extracting={extracting}
                        loading={loading}
                        previewLoading={previewLoading}
                        transactionCount={transactionCount}
                        progress={progress}
                        isDark={isDark}
                        onFileSelect={handleFileSelect}
                        onClear={handleClear}
                        onTogglePreview={() => handlePreview()}
                        onExtract={() => handleExtract()}
                        onExport={handleExport}
                        onPasswordChange={setInlinePassword}
                    />

                    {statement && (
                        <ColumnPanel
                            // A new reading decides afresh whether the panel starts open.
                            key={statement.pages.length ? 'device' : 'server'}
                            statement={statement}
                            busy={extracting}
                            isDark={isDark}
                            onInterpret={handleInterpret}
                            onReadAsPictures={() => handleExtract('', true)}
                            onSaveReport={handleSaveReport}
                            onUseServer={() => handleUseServer()}
                        />
                    )}

                    {/* ── Split-screen: preview left | table right (stacked when narrow) ── */}
                    {(statement || showPreview) && (
                        <Box sx={{ display: 'flex', flexDirection: { xs: 'column', lg: 'row' }, gap: 2, alignItems: { lg: 'flex-start' } }}>
                            {showPreview && previewDoc && (
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                    <PdfPreview doc={previewDoc} isDark={isDark} />
                                </Box>
                            )}
                            {statement && (
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                    <TransactionTable
                                        statement={statement}
                                        isDark={isDark}
                                        onChange={(rows) => setStatement(withRows(statement, rows))}
                                    />
                                </Box>
                            )}
                        </Box>
                    )}

                    {!file && <EmptyState isDark={isDark} />}
                </Container>

                <PasswordDialog
                    open={passwordDialogOpen}
                    password={pdfPassword}
                    error={passwordError}
                    busy={extracting || previewLoading}
                    onClose={dismissPasswordDialog}
                    onPasswordChange={(val) => {
                        setPdfPassword(val)
                        setPasswordError('')
                    }}
                    onSubmit={handlePasswordSubmit}
                />

                <Snackbar
                    open={snackbar.open}
                    autoHideDuration={4000}
                    onClose={() => setSnackbar({ ...snackbar, open: false })}
                    message={snackbar.message}
                    anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
                    className="google-snackbar"
                />

                <AppFooter stats={stats} isDark={isDark} />
            </Box>
        </ThemeProvider>
    )
}
