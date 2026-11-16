/**
 * App.tsx — Main application orchestrator.
 * All UI is composed from smaller components; this file handles state and API calls.
 */

import { useState, useMemo, useEffect, useRef, ChangeEvent } from 'react'
import { ThemeProvider, CssBaseline, Box, Container, Alert, Snackbar } from '@mui/material'
import axios from 'axios'

import { getTheme } from './theme'
import type { AnalyticsStats, SnackbarState, TrackedEvent, Transaction, UploadResponse } from './types'

import AppHeader from './components/AppHeader'
import AppFooter from './components/AppFooter'
import ActionBar from './components/ActionBar'
import PdfPreview from './components/PdfPreview'
import TransactionTable from './components/TransactionTable'
import EmptyState from './components/EmptyState'
import PasswordDialog from './components/PasswordDialog'

import './App.css'

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:5000/api'

const NO_STATS: AnalyticsStats = { page_visit: 0, extract_click: 0, export_click: 0, preview_click: 0 }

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
    const [pdfUrl, setPdfUrl] = useState<string | null>(null)
    const [transactions, setTransactions] = useState<Transaction[]>([])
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
    const [pendingAction, setPendingAction] = useState<'extract' | 'preview'>('extract')

    // ── API helpers ──────────────────────────────────────

    /**
     * POST the selected file to an upload route. Both routes answer with the
     * same shape, including the 200 "password_required" prompt, so transport
     * errors are folded into that shape too and callers only read the body.
     */
    const uploadFile = async (route: 'upload' | 'preview-upload', password: string): Promise<UploadResponse> => {
        const formData = new FormData()
        formData.append('file', file!)
        if (password) formData.append('password', password)

        try {
            const response = await axios.post<UploadResponse>(`${API_URL}/${route}`, formData)
            return response.data
        } catch (err) {
            const body = axios.isAxiosError(err) ? (err.response?.data as UploadResponse | undefined) : undefined
            return body ?? { error: 'Server error. Is the backend running?' }
        }
    }

    const askForPassword = (action: 'extract' | 'preview', message = '') => {
        setPendingAction(action)
        setPasswordDialogOpen(true)
        setPasswordError(message)
    }

    const dismissPasswordDialog = () => {
        setPasswordDialogOpen(false)
        setPdfPassword('')
        setPasswordError('')
    }

    // ── Handlers ─────────────────────────────────────────

    const handleFileSelect = (e: ChangeEvent<HTMLInputElement>) => {
        const selectedFile = e.target.files?.[0]
        if (!selectedFile || selectedFile.type !== 'application/pdf') {
            setError('Please select a valid PDF file')
            return
        }
        setFile(selectedFile)
        setPdfUrl(null)
        setTransactions([])
        setError('')
        setInlinePassword('')
        setShowPreview(false)
    }

    const handlePreview = async (password = '') => {
        if (!file) return

        if (showPreview) {
            setShowPreview(false)
            return
        }
        // This file was already uploaded (by a preview or an extract) — the
        // backend still has it, so just show the pane again.
        if (pdfUrl) {
            setShowPreview(true)
            return
        }

        setPreviewLoading(true)
        setError('')
        trackEvent('preview_click')

        const body = await uploadFile('preview-upload', password || inlinePassword.trim())
        if (body.success && body.preview_url) {
            setPdfUrl(body.preview_url)
            setShowPreview(true)
            dismissPasswordDialog()
        } else if (body.password_required) {
            askForPassword('preview', body.error)
        } else {
            setError(body.error || 'Failed to preview PDF')
        }
        setPreviewLoading(false)
    }

    const handleExtract = async (password = '') => {
        if (!file) return
        setExtracting(true)
        setError('')
        trackEvent('extract_click')

        const body = await uploadFile('upload', password || inlinePassword.trim())
        if (body.success) {
            setTransactions(body.data ?? [])
            setSnackbar({ open: true, message: `Extracted ${body.count ?? 0} transactions successfully!` })
            if (body.preview_url) setPdfUrl(body.preview_url)
            dismissPasswordDialog()
        } else if (body.password_required) {
            askForPassword('extract', body.error)
        } else {
            setError(body.error || 'Failed to extract data')
        }
        setExtracting(false)
    }

    const handlePasswordSubmit = () => {
        if (!pdfPassword.trim()) {
            setPasswordError('Please enter a password')
            return
        }
        setPasswordError('')
        if (pendingAction === 'preview') {
            handlePreview(pdfPassword)
        } else {
            handleExtract(pdfPassword)
        }
    }

    const handleExport = async () => {
        if (transactions.length === 0) return
        setLoading(true)
        trackEvent('export_click')
        try {
            const response = await axios.post(`${API_URL}/export`, { transactions }, { responseType: 'blob' })
            const url = window.URL.createObjectURL(new Blob([response.data]))
            const link = document.createElement('a')
            link.href = url
            link.download = file?.name?.replace(/\.pdf$/i, '.xlsx') || 'bank_statement.xlsx'
            document.body.appendChild(link)
            link.click()
            link.remove()
            window.URL.revokeObjectURL(url)
            setSnackbar({ open: true, message: 'Excel file downloaded!' })
        } catch {
            setError('Failed to export Excel')
        } finally {
            setLoading(false)
        }
    }

    const handleClear = () => {
        setFile(null)
        setPdfUrl(null)
        setTransactions([])
        setError('')
        setShowPreview(false)
    }

    // ── Render ────────────────────────────────────────────

    const hasResults = showPreview || transactions.length > 0

    return (
        <ThemeProvider theme={theme}>
            <CssBaseline />
            <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', display: 'flex', flexDirection: 'column' }}>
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
                        transactionCount={transactions.length}
                        isDark={isDark}
                        onFileSelect={handleFileSelect}
                        onClear={handleClear}
                        onTogglePreview={() => handlePreview()}
                        onExtract={() => handleExtract()}
                        onExport={handleExport}
                        onPasswordChange={setInlinePassword}
                    />

                    {/* ── Split-screen: preview left | table right ── */}
                    {hasResults && (
                        <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-start' }}>
                            {showPreview && pdfUrl && (
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                    <PdfPreview pdfUrl={pdfUrl} isDark={isDark} />
                                </Box>
                            )}
                            {transactions.length > 0 && (
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                    <TransactionTable transactions={transactions} isDark={isDark} />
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
