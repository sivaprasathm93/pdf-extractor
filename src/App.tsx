/**
 * App.tsx — Main application orchestrator.
 * All UI is composed from smaller components; this file handles state, reading and export.
 *
 * PDFs are read, shown and exported in the browser. The server only counts clicks,
 * unless the user presses the button that uploads the file to its reader.
 */

import { lazy, Suspense, useState, useMemo, useEffect, useRef, type ChangeEvent, type DragEvent } from 'react'
import { Alert, Box, Button, CssBaseline, ThemeProvider, useMediaQuery } from '@mui/material'
import axios from 'axios'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'

import { DISPLAY, getTheme } from './theme'
import type { ParseOptions, Role } from './engine/types'
import { nextCheck, remarks, type Choice } from './checks'
import { fromServer, interpret, unclearDate, formatDayInFull, verdict, withRows, type Statement } from './statement'
import type { AnalyticsStats, Progress, TrackedEvent, UploadResponse } from './types'

import AppHeader from './components/AppHeader'
import AppFooter from './components/AppFooter'
import StartScreen from './components/StartScreen'
import LockedScreen from './components/LockedScreen'
import ReadingScreen from './components/ReadingScreen'
import ResultHead from './components/ResultHead'
import ChangeNotice from './components/ChangeNotice'
import CheckCard from './components/CheckCard'
import ColumnsScreen, { ROLE_NAMES } from './components/ColumnsScreen'
import Downloads from './components/Downloads'
import Notice from './components/Notice'
import OtherWays from './components/OtherWays'
import StatementLine from './components/StatementLine'
import StatementPane, { type Mark } from './components/StatementPane'
import TransactionTable from './components/TransactionTable'

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:5000/api'

/** The owner's page. main.tsx reloads when this part of the address changes. */
const SHOW_STATS = location.hash === '#stats'
const StatsScreen = lazy(() => import('./components/StatsScreen'))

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

/** How a reading ended, as a name only. */
function outcomeOf(statement: Statement): TrackedEvent {
    if (!statement.result.transactions.length) return 'read_none'
    return ({ good: 'read_ok', bad: 'read_doubt', neutral: 'read_unchecked' } as const)[verdict(statement).tone]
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

    /** Too narrow to show the statement beside the table. */
    const narrow = useMediaQuery(theme.breakpoints.down('lg'))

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
        // The owner looking at the numbers should not change them.
        if (SHOW_STATS || hasTrackedVisit.current) return
        hasTrackedVisit.current = true
        trackEvent('page_visit')
    }, []) // eslint-disable-line react-hooks/exhaustive-deps

    // ── Core State ───────────────────────────────────────
    const [stage, setStage] = useState<Stage>('start')
    const [file, setFile] = useState<File | null>(null)
    /** Opened once and kept, so the pages beside the table never ask for the password again. */
    const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
    const [statement, setStatement] = useState<Statement | null>(null)
    /** Each statement before a correction, with what the correction did. The last is undone first. */
    const [past, setPast] = useState<{ before: Statement; done: string }[]>([])
    /** Row whose line is shown on the statement. `picked` when the user chose it. */
    const [selected, setSelected] = useState<{ row: number; picked: boolean } | null>(null)
    const [progress, setProgress] = useState<Progress>(OPENING)
    const [error, setError] = useState('')
    const [dragging, setDragging] = useState(false)
    const [exporting, setExporting] = useState(false)
    const [showPages, setShowPages] = useState(false)
    const [columnsOpen, setColumnsOpen] = useState(false)
    const [unlocking, setUnlocking] = useState(false)
    const [passwordWrong, setPasswordWrong] = useState(false)
    /** True once this file was sent to the server, even if it is read here again later. */
    const [uploaded, setUploaded] = useState(false)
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

    /** Puts a fresh reading on screen. Earlier corrections belong to the one before it. */
    const showStatement = (next: Statement | null) => {
        setStatement(next)
        setPast([])
        setSelected(null)
        setColumnsOpen(false)
    }

    /** Goes on with a changed statement. The one before it is kept for Undo. */
    const correct = (after: Statement, done: string, row: number | null = null) => {
        if (!statement) return
        setPast([...past, { before: statement, done }])
        setStatement(after)
        setSelected(row === null ? null : { row, picked: false })
    }

    /** Leaves the current file. `next` is the one to go on with, if any. */
    const changeFile = (next: File | null) => {
        work.current?.abort()
        password.current = ''
        setFile(next)
        setDoc(null)
        showStatement(null)
        setError('')
        setShowPages(false)
        setUnlocking(false)
        setPasswordWrong(false)
        setUploaded(false)
        setStage('start')
    }

    // These take what they work on as arguments: right after a file is chosen, the state
    // seen here still belongs to the file before it.

    const readDocument = async (source: PDFDocumentProxy, signal: AbortSignal, again?: { forceOcr: boolean; done: string }) => {
        setProgress(OPENING)
        setStage('reading')
        trackEvent('extract_click')
        const { readPages } = await loadReader()
        const pages = await readPages(source, {
            signal,
            forceOcr: again?.forceOcr,
            onProgress: (step) => { if (!signal.aborted) setProgress(step) },
        })
        signal.throwIfAborted()
        const read = interpret(pages)
        trackEvent(outcomeOf(read))
        if (pages.some((p) => p.ocr)) trackEvent('scan')
        if (again) correct(read, again.done)
        else showStatement(read)
        setColumnsOpen(false)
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
                if (!typed) trackEvent('locked')
                setPasswordWrong(typed !== '')
                setStage('locked')
            } else {
                trackEvent('read_failed')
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

    /** Added when a new reading takes the place of rows that were corrected by hand. */
    const replacing = statement?.edited ? ' Undo brings your corrections back.' : ''

    const handleRead = (forceOcr: boolean, done: string) =>
        readAgain(async (signal) => { if (doc) await readDocument(doc, signal, { forceOcr, done: done + replacing }) })

    /** The only path that sends the PDF away from this device. */
    const handleUseServer = () =>
        readAgain(async (signal) => {
            if (!file) return
            trackEvent('upload_click')
            setUploaded(true)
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
            correct(fromServer(body.data ?? []), `The server read the statement.${replacing}`)
            setColumnsOpen(false)
            setStage('result')
        })

    const handleStop = () => {
        if (!statement) return changeFile(null)
        work.current?.abort()
        setStage('result')
    }

    // ── Working with the result ──────────────────────────

    const interpretAgain = (options: ParseOptions, done: string) => {
        if (statement) correct(interpret(statement.pages, { ...statement.options, ...options }), done + replacing)
    }

    const handleSetRole = (index: number, role: Role) => {
        if (!statement) return
        const { columns } = statement.result
        const roles = columns.map((c) => c.role)
        // A role belongs to one column, so the previous holder takes the old one of this column.
        const holder = roles.indexOf(role)
        if (holder >= 0 && role !== 'other' && role !== 'ignore') roles[holder] = roles[index]
        roles[index] = role
        const name = columns[index].label || index + 1
        interpretAgain({ roles }, role === 'ignore' ? `You left out the column ${name}.` : `You set the column ${name} to ${ROLE_NAMES[role]}.`)
    }

    /** The statement before its columns were changed, with the corrections made until then. */
    const isChanged = ({ options }: Statement) => options.roles !== undefined || options.dateOrder !== undefined
    const asFirstRead =
        statement && isChanged(statement)
            ? past.findLast(({ before }) => before.pages === statement.pages && !isChanged(before))?.before
            : undefined

    const undo = () => {
        const last = past.at(-1)
        if (!last) return
        setPast(past.slice(0, -1))
        setStatement(last.before)
        setSelected(null)
    }

    const picked = selected?.picked ? selected.row : null
    const check = useMemo(() => (statement ? nextCheck(statement, picked) : null), [statement, picked])
    const choose = ({ after, done, row }: Choice) => correct(after, done, row)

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

    // ── What the statement beside the table points at ─────

    const selectedPlace = selected ? statement?.result.transactions[selected.row]?.place : undefined
    const marks: Mark[] = []
    if (check?.place) marks.push({ place: check.place, tone: 'check' })
    if (selectedPlace && selectedPlace.top !== check?.place?.top) marks.push({ place: selectedPlace, tone: 'chosen' })
    const show = (selected?.picked ? selectedPlace : check?.place) ?? selectedPlace
    const linePage = check?.place && statement?.pages[check.place.page - 1]

    const unclear = statement && !statement.options.dateOrder ? unclearDate(statement) : null
    const doubted = statement?.result.transactions.filter((t) => t.status === 'mismatch' && !t.kept).length ?? 0
    const manyDoubts = statement !== null && doubted > Math.max(3, statement.result.transactions.length * 0.3)

    // ── Render ────────────────────────────────────────────

    const openPicker = () => picker.current?.click()
    const ways = {
        onReadAsPictures: () => handleRead(true, 'You had the pages read as pictures.'),
        onSaveReport: handleSaveReport,
        onUseServer: handleUseServer,
    }
    const openColumns = () => {
        trackEvent('columns_open')
        setColumnsOpen(true)
    }
    const byServer = stage === 'result' && statement !== null && !statement.pages.length
    const noRows = !statement?.result.transactions.length
    const announcement = stage === 'reading' ? progress.message : stage === 'result' && statement ? verdict(statement).text : ''

    return (
        <ThemeProvider theme={theme}>
            <CssBaseline />
            <Box {...(SHOW_STATS ? {} : drop)} data-drop-zone sx={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}>
                <input ref={picker} type="file" hidden accept=".pdf,application/pdf" onChange={handlePicked} />
                {/* Always in the page, because screen readers miss a region that arrives with its text. */}
                <Box role="status" sx={HIDDEN}>{announcement}</Box>

                <AppHeader
                    fileName={file?.name ?? null}
                    uploaded={uploaded}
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
                    {SHOW_STATS && <Suspense><StatsScreen apiUrl={API_URL} /></Suspense>}
                    {!SHOW_STATS && stage === 'start' && <StartScreen error={error} onChoose={openPicker} />}
                    {stage === 'locked' && (
                        <LockedScreen
                            wrong={passwordWrong}
                            busy={unlocking}
                            onUnlock={handleUnlock}
                            onChooseAnother={openPicker}
                        />
                    )}
                    {stage === 'reading' && <ReadingScreen progress={progress} onStop={handleStop} />}
                    {stage === 'result' && statement && columnsOpen && (
                        <ColumnsScreen
                            {...ways}
                            statement={statement}
                            onSetRole={handleSetRole}
                            onSetDateOrder={(dateOrder) => interpretAgain({ dateOrder }, `You set the dates to ${dateOrder === 'DMY' ? 'day' : 'month'} first.`)}
                            onUndo={asFirstRead && (() => correct(asFirstRead, `You went back to the columns as they were first read.${replacing}`))}
                            onBack={() => setColumnsOpen(false)}
                        />
                    )}
                    {stage === 'result' && statement && !columnsOpen && (
                        <>
                            <ResultHead statement={statement} disabled={noRows || exporting} onExport={handleExport} />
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
                                        {doc && <StatementPane doc={doc} pages={statement.pages} marks={marks} show={show} />}
                                    </Box>
                                </Box>
                                <Box sx={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                                    {past.length > 0 && <ChangeNotice text={past.at(-1)!.done} onUndo={undo} />}
                                    {/* So many doubts seldom come from misread figures. */}
                                    {manyDoubts && !byServer && (
                                        <Notice text="With so many rows in doubt, a column was probably taken for another." action="Check the columns" onAction={openColumns} />
                                    )}
                                    {check && (
                                        <CheckCard
                                            check={check}
                                            line={
                                                narrow && doc && check.place && linePage && !linePage.turned ? (
                                                    <StatementLine doc={doc} page={linePage} place={check.place} />
                                                ) : undefined
                                            }
                                            onChoose={choose}
                                        />
                                    )}
                                    {remarks(statement, check).map((text) => <Notice key={text} text={text} />)}
                                    {unclear && (
                                        <Notice
                                            text={`${unclear.printed} was read as ${formatDayInFull(unclear[statement.result.dateOrder])}. It could also be ${formatDayInFull(unclear[statement.result.dateOrder === 'DMY' ? 'MDY' : 'DMY'])}.`}
                                            action="Change"
                                            onAction={openColumns}
                                        />
                                    )}
                                    {noRows && !byServer && <OtherWays {...ways} statement={statement} onSetColumns={openColumns} />}
                                    <TransactionTable
                                        statement={statement}
                                        selected={selected?.row ?? null}
                                        asked={check?.row ?? null}
                                        aside={
                                            <Button
                                                onClick={byServer ? () => handleRead(false, 'The statement was read again on this device.') : openColumns}
                                                sx={{ ml: 'auto', mr: -1 }}
                                            >
                                                {byServer ? 'Read again on this device' : 'Columns are wrong?'}
                                            </Button>
                                        }
                                        onSelect={(row) => {
                                            if (selected?.row !== row || !selected.picked) setSelected({ row, picked: true })
                                        }}
                                        onChange={(rows, done, row) => correct(withRows(statement, rows), done, row)}
                                    />
                                </Box>
                            </Box>
                            <Box
                                sx={{
                                    display: { sm: 'none' },
                                    position: 'sticky',
                                    bottom: 0,
                                    zIndex: 3,
                                    mt: 'auto',
                                    px: 2,
                                    pt: 1.5,
                                    pb: 'max(12px, env(safe-area-inset-bottom))',
                                    bgcolor: 'background.paper',
                                    borderTop: '1px solid',
                                    borderColor: 'tone.line',
                                }}
                            >
                                <Downloads disabled={noRows || exporting} onExport={handleExport} />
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
