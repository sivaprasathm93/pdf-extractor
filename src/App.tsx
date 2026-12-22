/**
 * App.tsx — Main application orchestrator.
 * All UI is composed from smaller components; this file handles state, reading and export.
 *
 * PDFs are read, shown and exported in the browser. The server only counts clicks,
 * unless the user presses the button that uploads the file to its reader.
 */

import { useState, useMemo, useEffect, useRef, type ChangeEvent, type DragEvent } from 'react'
import { Alert, Box, Button, CssBaseline, ThemeProvider } from '@mui/material'
import axios from 'axios'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'

import { DISPLAY, getTheme } from './theme'
import type { ParseOptions } from './engine/types'
import { fromServer, interpret, verdict, withRows, type Statement } from './statement'
import type { AnalyticsStats, Progress, TrackedEvent, UploadResponse } from './types'

import AppHeader from './components/AppHeader'
import AppFooter from './components/AppFooter'
import StartScreen from './components/StartScreen'
import LockedScreen from './components/LockedScreen'
import ReadingScreen from './components/ReadingScreen'
import ResultHead from './components/ResultHead'
import ColumnPanel from './components/ColumnPanel'
import StatementPane from './components/StatementPane'
import TransactionTable from './components/TransactionTable'

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:5000/api'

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

type Stage = 'start' | 'locked' | 'reading' | 'result'

/** Read out by a screen reader but not shown. */
const HIDDEN = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' }

const OPENING: Progress = { message: 'Opening the PDF', done: null }

export default function App() {
    // ── Theme ────────────────────────────────────────────
    const [themeMode, setThemeMode] = useState<'light' | 'dark'>(() => {
        const saved = localStorage.getItem('themeMode')
        if (saved === 'light' || saved === 'dark') return saved
        return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
    })
    const theme = useMemo(() => getTheme(themeMode), [themeMode])

    const toggleTheme = () => {
        const next = themeMode === 'dark' ? 'light' : 'dark'
        setThemeMode(next)
        localStorage.setItem('themeMode', next)
    }

    // ── Analytics ─────────────────────────────────────────
    const [stats, setStats] = useState<AnalyticsStats | null>(null)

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
    const [stage, setStage] = useState<Stage>('start')
    const [file, setFile] = useState<File | null>(null)
    /** Opened once and kept, so the pages beside the table never ask for the password again. */
    const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
    const [statement, setStatement] = useState<Statement | null>(null)
    const [progress, setProgress] = useState<Progress>(OPENING)
    const [error, setError] = useState('')
    const [dragging, setDragging] = useState(false)
    const [exporting, setExporting] = useState(false)
    const [showPages, setShowPages] = useState(false)
    const [unlocking, setUnlocking] = useState(false)
    const [passwordWrong, setPasswordWrong] = useState(false)
    /** The password that opened the file. Only the server reader needs it again. */
    const password = useRef('')
    /** The work in hand. Starting something else, or Stop, ends it. */
    const work = useRef<AbortController | null>(null)
    const picker = useRef<HTMLInputElement>(null)

    // The loading task, not the document, owns what pdf.js holds in memory.
    useEffect(() => () => void doc?.loadingTask.destroy(), [doc])

    const startWork = () => {
        work.current?.abort()
        work.current = new AbortController()
        return work.current.signal
    }

    // ── Reading ──────────────────────────────────────────

    /** Leaves the current file. `next` is the one to go on with, if any. */
    const changeFile = (next: File | null) => {
        work.current?.abort()
        password.current = ''
        setFile(next)
        setDoc(null)
        setStatement(null)
        setError('')
        setShowPages(false)
        setUnlocking(false)
        setPasswordWrong(false)
        setStage('start')
    }

    // These take what they work on as arguments: right after a file is chosen, the state
    // seen here still belongs to the file before it.

    const readDocument = async (source: PDFDocumentProxy, signal: AbortSignal, forceOcr = false) => {
        setProgress(OPENING)
        setStage('reading')
        trackEvent('extract_click')
        const { readPages } = await loadReader()
        const pages = await readPages(source, {
            signal,
            forceOcr,
            onProgress: (step) => { if (!signal.aborted) setProgress(step) },
        })
        signal.throwIfAborted()
        setStatement(interpret(pages))
        setStage('result')
    }

    const openFile = async (chosen: File, typed: string) => {
        const signal = startWork()
        try {
            const { openPdf, closePdf } = await loadReader()
            const opened = await openPdf(await chosen.arrayBuffer(), typed)
            if (signal.aborted) return void closePdf(opened)
            password.current = typed
            setDoc(opened)
            await readDocument(opened, signal)
        } catch (err) {
            if (signal.aborted) return
            if (err instanceof Error && err.name === 'PasswordNeeded') {
                setPasswordWrong(typed !== '')
                setStage('locked')
            } else {
                changeFile(null)
                setError(explain(err))
            }
        } finally {
            if (!signal.aborted) setUnlocking(false)
        }
    }

    const mayLeave = (question: string) => !statement?.edited || confirm(question)

    const chooseFile = (chosen: File | undefined) => {
        if (!chosen) return
        if (chosen.type !== 'application/pdf' && !/\.pdf$/i.test(chosen.name)) {
            setError('That file is not a PDF. Choose the PDF statement from your bank.')
            return
        }
        if (!mayLeave('Open another file? The corrections you made by hand will be lost.')) return
        changeFile(chosen)
        setProgress(OPENING)
        setStage('reading')
        void openFile(chosen, '')
    }

    const handlePicked = (e: ChangeEvent<HTMLInputElement>) => {
        const chosen = e.target.files?.[0]
        // Without this, choosing the same file again would do nothing.
        e.target.value = ''
        chooseFile(chosen)
    }

    const handleUnlock = (typed: string) => {
        if (!file) return
        setUnlocking(true)
        void openFile(file, typed)
    }

    /** Runs another reading of the open file. The rows on screen stay until it succeeds. */
    const readAgain = async (run: (signal: AbortSignal) => Promise<void>) => {
        if (!mayLeave('Reading the statement again replaces the corrections you made by hand. Continue?')) return
        const signal = startWork()
        setError('')
        try {
            await run(signal)
        } catch (err) {
            if (signal.aborted) return
            setError(explain(err))
            setStage('result')
        }
    }

    const handleRead = (forceOcr: boolean) =>
        readAgain(async (signal) => { if (doc) await readDocument(doc, signal, forceOcr) })

    /** The only path that sends the PDF away from this device. */
    const handleUseServer = () =>
        readAgain(async (signal) => {
            if (!file) return
            setProgress({ message: 'Waiting for the server reader', done: null })
            setStage('reading')
            const formData = new FormData()
            formData.append('file', file)
            if (password.current) formData.append('password', password.current)
            const body = await axios
                .post<UploadResponse>(`${API_URL}/upload`, formData, { signal })
                .then((r) => r.data)
                .catch((err) => (err.response?.data ?? {}) as UploadResponse)
            signal.throwIfAborted()
            if (body.password_required) throw new Error('the server could not unlock it')
            if (!body.success) throw new Error(body.error || 'the server did not answer')
            setStatement(fromServer(body.data ?? []))
            setStage('result')
        })

    const handleStop = () => {
        if (!statement) return changeFile(null)
        work.current?.abort()
        setStage('result')
    }

    // ── Working with the result ──────────────────────────

    const handleInterpret = (options: ParseOptions) => {
        if (!statement || !mayLeave('Reading the statement again replaces the corrections you made by hand. Continue?')) return
        setStatement(interpret(statement.pages, options))
    }

    const handleSaveReport = async () => {
        if (!statement) return
        const { layoutReport } = await import('./engine/report')
        download('layout-report.txt', layoutReport(statement.pages, statement.result), 'text/plain;charset=utf-8')
    }

    const handleExport = async (kind: 'xlsx' | 'csv') => {
        if (!file || !statement) return
        setExporting(true)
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
        } catch {
            setError('The table could not be saved. Try again, or use the other file type.')
        } finally {
            setExporting(false)
        }
    }

    const handleShowPages = () => {
        if (!showPages) trackEvent('preview_click')
        setShowPages(!showPages)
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

    const openPicker = () => picker.current?.click()
    const byServer = stage === 'result' && statement !== null && !statement.pages.length
    const announcement = stage === 'reading' ? progress.message : stage === 'result' && statement ? verdict(statement).text : ''

    return (
        <ThemeProvider theme={theme}>
            <CssBaseline />
            <Box {...drop} data-drop-zone sx={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}>
                <input ref={picker} type="file" hidden accept=".pdf,application/pdf" onChange={handlePicked} />
                {/* Always in the page, because screen readers miss a region that arrives with its text. */}
                <Box role="status" sx={HIDDEN}>{announcement}</Box>

                <AppHeader
                    fileName={file?.name ?? null}
                    place={byServer ? 'Read by the server' : 'Read on this device'}
                    isDark={themeMode === 'dark'}
                    onOpenAnother={openPicker}
                    onLeave={() => {
                        if (mayLeave('Close this file? The corrections you made by hand will be lost.')) changeFile(null)
                    }}
                    onToggleTheme={toggleTheme}
                />

                <Box component="main" sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column' }}>
                    {error && stage !== 'start' && (
                        <Alert severity="error" onClose={() => setError('')} sx={{ borderRadius: 0 }}>{error}</Alert>
                    )}
                    {stage === 'start' && <StartScreen error={error} onChoose={openPicker} />}
                    {stage === 'locked' && (
                        <LockedScreen
                            wrong={passwordWrong}
                            busy={unlocking}
                            onUnlock={handleUnlock}
                            onChooseAnother={openPicker}
                        />
                    )}
                    {stage === 'reading' && <ReadingScreen progress={progress} onStop={handleStop} />}
                    {stage === 'result' && statement && (
                        <>
                            <ResultHead statement={statement} busy={exporting} onExport={handleExport} />
                            <Box
                                sx={{
                                    display: 'grid',
                                    gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 536fr) minmax(0, 736fr)' },
                                    alignItems: 'start',
                                    gap: 3,
                                    px: { xs: 2, sm: 4 },
                                    py: 3,
                                }}
                            >
                                <Box sx={{ display: { lg: 'contents' } }}>
                                    <Button variant="outlined" aria-expanded={showPages} onClick={handleShowPages} sx={{ display: { lg: 'none' }, mb: showPages ? 2 : 0 }}>
                                        {showPages ? 'Hide the statement' : 'Show the statement'}
                                    </Button>
                                    <Box sx={{ display: { xs: showPages ? 'block' : 'none', lg: 'contents' } }}>
                                        {doc && <StatementPane doc={doc} />}
                                    </Box>
                                </Box>
                                <Box sx={{ minWidth: 0 }}>
                                    <ColumnPanel
                                        // A new reading decides afresh whether the panel starts open.
                                        key={byServer ? 'server' : 'device'}
                                        statement={statement}
                                        busy={false}
                                        onInterpret={handleInterpret}
                                        onReadAsPictures={() => handleRead(true)}
                                        onSaveReport={handleSaveReport}
                                        onUseServer={handleUseServer}
                                        onReadAgain={() => handleRead(false)}
                                    />
                                    <TransactionTable
                                        statement={statement}
                                        onChange={(rows) => setStatement(withRows(statement, rows))}
                                    />
                                </Box>
                            </Box>
                        </>
                    )}
                </Box>

                <AppFooter stats={stats} />

                {dragging && (
                    <Box
                        aria-hidden="true"
                        sx={{
                            position: 'fixed',
                            inset: 12,
                            zIndex: 10,
                            display: 'grid',
                            placeItems: 'center',
                            pointerEvents: 'none',
                            border: '3px dashed',
                            borderColor: 'primary.main',
                            borderRadius: 1,
                            bgcolor: 'tone.selected',
                            fontFamily: DISPLAY,
                            fontSize: '2rem',
                            fontWeight: 600,
                        }}
                    >
                        Drop the PDF to read it
                    </Box>
                )}
            </Box>
        </ThemeProvider>
    )
}
