/**
 * TransactionTable — Google Sheets-style data table with gray header row.
 * Shows how each row fared in the balance check, and lets any value be corrected.
 */

import { useEffect, useRef, useState } from 'react'
import {
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    TablePagination,
    Paper,
    Box,
    Button,
    IconButton,
    Typography,
} from '@mui/material'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import { parseAmount } from '../engine/amounts'
import { parseDate, resolveDate } from '../engine/dates'
import type { StatementResult, Transaction } from '../engine/types'
import { STATUS_TEXT } from '../export/table'
import { facts, formatDate, formatMoney, isFlagged, verdict, type Statement } from '../statement'
import EditableCell from './EditableCell'

interface Column {
    label: string
    width: number
    align?: 'left' | 'right'
    kind: 'date' | 'text' | 'debit' | 'credit' | 'balance'
    show: (t: Transaction) => string
    edit: (t: Transaction) => string
    /** The changes to make to the row, or null when the text cannot be used. */
    parse: (t: Transaction, text: string) => Partial<Transaction> | null
}

const dateColumn = (label: string, key: 'date' | 'valueDate', result: StatementResult): Column => {
    const show = (t: Transaction) => (t[key] ? formatDate(t[key]) : '')
    return {
        label,
        width: 110,
        kind: 'date',
        show,
        edit: show,
        parse: (_, text) => {
            if (!text.trim()) return { [key]: null }
            const raw = parseDate(text)
            const iso = raw && resolveDate(raw, result.dateOrder, null)
            return iso ? { [key]: iso } : null
        },
    }
}

const moneyColumn = (label: string, key: 'debit' | 'credit' | 'balance'): Column => ({
    label,
    width: 130,
    align: 'right',
    kind: key,
    show: (t) => (t[key] === null ? '' : formatMoney(t[key])),
    edit: (t) => t[key]?.toFixed(2) ?? '',
    parse: (_, text) => {
        if (!text.trim()) return { [key]: null }
        const amount = parseAmount(text)
        return amount && { [key]: amount.value * (key === 'balance' && amount.marker === 'DR' ? -1 : 1) }
    },
})

const textColumn = (label: string, width: number, key: 'description' | 'reference'): Column => ({
    label,
    width,
    kind: 'text',
    show: (t) => t[key],
    edit: (t) => t[key],
    parse: (_, text) => ({ [key]: text.trim() }),
})

/** Optional columns appear only when the statement has something in them. */
function columnsFor(result: StatementResult): Column[] {
    const rows = result.transactions
    return [
        dateColumn('Date', 'date', result),
        ...(rows.some((t) => t.valueDate) ? [dateColumn('Value date', 'valueDate', result)] : []),
        textColumn('Transaction Details', 350, 'description'),
        ...(rows.some((t) => t.reference) ? [textColumn('Cheque / Ref No.', 140, 'reference')] : []),
        ...result.extraLabels.map((label): Column => ({
            label,
            width: 100,
            kind: 'text',
            show: (t) => t.extra[label] ?? '',
            edit: (t) => t.extra[label] ?? '',
            parse: (t, text) => ({ extra: { ...t.extra, [label]: text.trim() } }),
        })),
        moneyColumn('Debit', 'debit'),
        moneyColumn('Credit', 'credit'),
        ...(rows.some((t) => t.balance !== null) ? [moneyColumn('Balance', 'balance')] : []),
    ]
}

interface TransactionTableProps {
    statement: Statement
    isDark?: boolean
    onChange: (rows: Transaction[]) => void
}

export default function TransactionTable({ statement, isDark = false, onChange }: TransactionTableProps) {
    const { result } = statement
    const rows = result.transactions
    const [page, setPage] = useState(0)
    const [rowsPerPage, setRowsPerPage] = useState(100)
    /** Row the "Show next" button last went to. */
    const [target, setTarget] = useState<number | null>(null)
    const targetRow = useRef<HTMLTableRowElement>(null)

    useEffect(() => {
        targetRow.current?.scrollIntoView({ block: 'center' })
    }, [target])

    const handleChangePage = (_: unknown, newPage: number) => setPage(newPage)
    const handleChangeRowsPerPage = (e: React.ChangeEvent<HTMLInputElement>) => {
        setRowsPerPage(parseInt(e.target.value, 10))
        setPage(0)
    }

    const showNext = () => {
        const after = rows.findIndex((t, i) => i > (target ?? -1) && isFlagged(t))
        const next = after >= 0 ? after : rows.findIndex(isFlagged)
        setPage(Math.floor(next / rowsPerPage))
        setTarget(next)
    }

    const columns = columnsFor(result)
    // Removing rows can leave the last page empty.
    const shownPage = Math.min(page, Math.max(0, Math.ceil(rows.length / rowsPerPage) - 1))
    const first = shownPage * rowsPerPage
    const visibleRows = rows.slice(first, first + rowsPerPage)

    const dividerColor = isDark ? '#3c4043' : '#e8eaed'
    const text = isDark ? '#e8eaed' : '#202124'
    const muted = isDark ? '#9aa0a6' : '#5f6368'
    const good = isDark ? '#81c995' : '#137333'
    const bad = isDark ? '#f28b82' : '#c5221f'
    const cellColor = { date: text, text, debit: bad, credit: good, balance: text }
    const statusColor = { ok: good, mismatch: bad, unchecked: muted }

    const summary = verdict(statement)
    const summaryColor = { good, bad, neutral: text }[summary.tone]

    const headCell = {
        fontWeight: 500,
        fontSize: '0.75rem',
        textTransform: 'uppercase',
        letterSpacing: '0.5px',
        color: muted,
        bgcolor: isDark ? '#292a2d' : '#f8f9fa',
        borderBottom: `2px solid ${dividerColor}`,
        py: 1.25,
        whiteSpace: 'nowrap',
    } as const
    const bodyCell = { fontSize: '0.875rem', borderBottom: `1px solid ${dividerColor}`, py: 1.25 } as const

    return (
        <Paper elevation={0} className="fade-in" sx={{ overflow: 'hidden', border: `1px solid ${dividerColor}` }}>
            {/* ── Summary strip ─────────────────────────────────── */}
            <Box sx={{ px: 2, py: 1.5, borderBottom: `1px solid ${dividerColor}`, bgcolor: isDark ? 'background.paper' : '#fff' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                    <Typography role="status" sx={{ color: summaryColor, fontWeight: 500, fontSize: '1rem' }}>
                        {summary.text}
                    </Typography>
                    {rows.some(isFlagged) && (
                        <Button size="small" onClick={showNext} sx={{ py: 0.25, px: 1.5 }}>
                            Show next
                        </Button>
                    )}
                </Box>
                {summary.detail && <Typography sx={{ fontSize: '0.8rem', color: muted }}>{summary.detail}</Typography>}
                <Box component="dl" sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 3, rowGap: 0.5, mt: 1, mb: 0 }}>
                    {facts(statement).map(([name, value]) => (
                        <Box key={name}>
                            <Box component="dt" sx={{ fontSize: '0.75rem', color: muted }}>{name}</Box>
                            <Box component="dd" sx={{ m: 0, fontSize: '0.875rem', color: text }}>{value}</Box>
                        </Box>
                    ))}
                </Box>
            </Box>

            {/* ── Table ─────────────────────────────────────────── */}
            <TableContainer sx={{ maxHeight: 800 }}>
                <Table stickyHeader size="small">
                    <TableHead>
                        <TableRow>
                            {columns.map((col) => (
                                <TableCell key={col.label} align={col.align} sx={{ ...headCell, width: col.width }}>
                                    {col.label}
                                </TableCell>
                            ))}
                            <TableCell sx={headCell}>Check</TableCell>
                            <TableCell sx={headCell} aria-label="Remove" />
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {visibleRows.map((row, i) => {
                            const index = first + i
                            const replace = (changes: Partial<Transaction>) =>
                                onChange(rows.map((t, k) => (k === index ? { ...t, ...changes } : t)))
                            return (
                                <TableRow
                                    key={index}
                                    ref={index === target ? targetRow : undefined}
                                    data-flagged={isFlagged(row) || undefined}
                                    sx={{
                                        bgcolor: isFlagged(row) ? (isDark ? 'rgba(242,139,130,0.14)' : '#fce8e6') : undefined,
                                        '&:hover': { bgcolor: isFlagged(row) ? undefined : isDark ? '#35363a' : '#f8f9fa' },
                                        transition: 'background 0.1s',
                                        '&:last-child td': { border: 0 },
                                    }}
                                >
                                    {columns.map((col) => (
                                        <TableCell
                                            key={col.label}
                                            align={col.align}
                                            data-kind={col.kind}
                                            sx={{
                                                ...bodyCell,
                                                color: cellColor[col.kind],
                                                fontWeight: col.align ? 500 : 400,
                                                fontVariantNumeric: col.align ? 'tabular-nums' : undefined,
                                                whiteSpace: col.kind === 'text' ? 'normal' : 'nowrap',
                                                // Long references may break anywhere, but only in the wide column.
                                                ...(col.width > 200 && { minWidth: 200, overflowWrap: 'anywhere' }),
                                            }}
                                        >
                                            <EditableCell
                                                label={col.label}
                                                shown={col.show(row)}
                                                text={col.edit(row)}
                                                align={col.align}
                                                onSave={(typed) => {
                                                    const changes = col.parse(row, typed)
                                                    if (changes) replace(changes)
                                                    else if (col.kind === 'date') return 'Type a date such as 1 Apr 2024.'
                                                    else return 'Type an amount such as 1,250.00.'
                                                    return null
                                                }}
                                            />
                                        </TableCell>
                                    ))}
                                    <TableCell data-kind="status" sx={{ ...bodyCell, color: statusColor[row.status], whiteSpace: 'nowrap' }}>
                                        {STATUS_TEXT[row.status]}
                                        {row.note && (
                                            <Box sx={{ fontSize: '0.75rem', whiteSpace: 'normal', minWidth: 160 }}>{row.note}</Box>
                                        )}
                                    </TableCell>
                                    <TableCell sx={{ ...bodyCell, px: 0.5 }}>
                                        <IconButton
                                            size="small"
                                            aria-label={`Remove the row of ${row.date ? formatDate(row.date) : 'unknown date'}, ${row.description}`}
                                            onClick={() => onChange(rows.filter((_, k) => k !== index))}
                                        >
                                            <CloseRoundedIcon sx={{ fontSize: 16 }} />
                                        </IconButton>
                                    </TableCell>
                                </TableRow>
                            )
                        })}
                        {visibleRows.length === 0 && (
                            <TableRow>
                                <TableCell colSpan={columns.length + 2} align="center" sx={{ py: 6 }}>
                                    <Typography sx={{ color: muted, fontSize: '0.875rem' }}>
                                        No rows with a date and an amount were found.
                                    </Typography>
                                </TableCell>
                            </TableRow>
                        )}
                    </TableBody>
                </Table>
            </TableContainer>

            <TablePagination
                component="div"
                count={rows.length}
                page={shownPage}
                onPageChange={handleChangePage}
                rowsPerPage={rowsPerPage}
                onRowsPerPageChange={handleChangeRowsPerPage}
                rowsPerPageOptions={[10, 25, 50, 100]}
                sx={{
                    borderTop: `1px solid ${dividerColor}`,
                    color: muted,
                    fontSize: '0.8rem',
                    '& .MuiTablePagination-select': { color: text },
                }}
            />
        </Paper>
    )
}
