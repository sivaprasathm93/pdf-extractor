/**
 * TransactionTable — the rows that were read, how each fared in the balance check, and a
 * way to correct any value.
 */

import { useEffect, useRef, useState } from 'react'
import {
    Box,
    Button,
    IconButton,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TablePagination,
    TableRow,
    Typography,
} from '@mui/material'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import { parseAmount } from '../engine/amounts'
import { parseDate, resolveDate } from '../engine/dates'
import type { StatementResult, Transaction } from '../engine/types'
import { formatDate, formatDay, formatMoney, isFlagged, type Statement } from '../statement'
import EditableCell from './EditableCell'

const PAGE = 100
const STATUS = { ok: 'Adds up', mismatch: 'Check', unchecked: 'Not checked' }
const STATUS_COLOUR = { ok: 'success.main', mismatch: 'warning.main', unchecked: 'tone.muted' }
const TIME = /[\s,]+(\d{1,2}:\d{2}(?::\d{2})?(?:\s?[ap]\.?m\.?)?)$/i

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
    const years = new Set(result.transactions.map((t) => t.date?.slice(0, 4)))
    const short = years.size === 1 ? formatDay : formatDate
    // The time shares the date's column, which leaves more room for the details.
    const timed = key === 'date' && result.extraLabels.includes('Time')
    const withTime = (date: string, t: Transaction) => (timed ? [date, t.extra.Time].filter(Boolean).join(', ') : date)
    return {
        label,
        width: timed ? 118 : 84,
        kind: 'date',
        show: (t) => withTime(t[key] ? short(t[key]) : '', t),
        edit: (t) => withTime(t[key] ? formatDate(t[key]) : '', t),
        parse: (t, typed) => {
            const time = timed ? (` ${typed}`.match(TIME)?.[1] ?? '') : ''
            const text = timed ? ` ${typed}`.replace(TIME, '').trim() : typed.trim()
            const extra = timed ? { extra: { ...t.extra, Time: time } } : {}
            if (!text) return { [key]: null, ...extra }
            const raw = parseDate(text)
            const iso = raw && resolveDate(raw, result.dateOrder, null)
            return iso ? { [key]: iso, ...extra } : null
        },
    }
}

const moneyColumn = (label: string, key: 'debit' | 'credit' | 'balance'): Column => ({
    label,
    width: 104,
    align: 'right',
    kind: key,
    show: (t) => (t[key] === null ? '' : `${key === 'credit' && t[key] > 0 ? '+' : ''}${formatMoney(t[key])}`),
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
        // Most banks repeat the date here, and then the column only takes room.
        ...(rows.some((t) => t.valueDate && t.valueDate !== t.date) ? [dateColumn('Value date', 'valueDate', result)] : []),
        textColumn('Details', 200, 'description'),
        ...(rows.some((t) => t.reference) ? [textColumn('Reference', 124, 'reference')] : []),
        ...result.extraLabels.filter((label) => label !== 'Time').map((label): Column => ({
            label,
            width: 100,
            kind: 'text',
            show: (t) => t.extra[label] ?? '',
            edit: (t) => t.extra[label] ?? '',
            parse: (t, text) => ({ extra: { ...t.extra, [label]: text.trim() } }),
        })),
        moneyColumn('Money out', 'debit'),
        moneyColumn('Money in', 'credit'),
        ...(rows.some((t) => t.balance !== null) ? [moneyColumn('Balance', 'balance')] : []),
    ]
}

interface TransactionTableProps {
    statement: Statement
    onChange: (rows: Transaction[]) => void
}

export default function TransactionTable({ statement, onChange }: TransactionTableProps) {
    const { result } = statement
    const rows = result.transactions
    const [page, setPage] = useState(0)
    /** Row the "Show next" button last went to. */
    const [target, setTarget] = useState<number | null>(null)
    const targetRow = useRef<HTMLTableRowElement>(null)

    useEffect(() => {
        targetRow.current?.scrollIntoView({ block: 'center' })
    }, [target])

    const showNext = () => {
        const after = rows.findIndex((t, i) => i > (target ?? -1) && isFlagged(t))
        const next = after >= 0 ? after : rows.findIndex(isFlagged)
        setPage(Math.floor(next / PAGE))
        setTarget(next)
    }

    const columns = columnsFor(result)
    // Removing rows can leave the last page empty.
    const shownPage = Math.min(page, Math.max(0, Math.ceil(rows.length / PAGE) - 1))
    const first = shownPage * PAGE
    const visibleRows = rows.slice(first, first + PAGE)

    const headCell = {
        py: 1.25,
        fontSize: '0.875rem',
        fontWeight: 500,
        color: 'tone.muted',
        bgcolor: 'tone.head',
        borderBottomColor: 'tone.control',
        whiteSpace: 'nowrap',
    }

    if (!rows.length) return null
    return (
        <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, minHeight: 48, mb: 1 }}>
                {rows.some(isFlagged) && <Button variant="outlined" onClick={showNext}>Show next</Button>}
                <Typography variant="body2" sx={{ color: 'tone.muted' }}>Click any value to change it</Typography>
            </Box>
            <TableContainer
                tabIndex={0}
                role="region"
                aria-label="Transactions"
                sx={{ maxHeight: 'calc(100dvh - 32px)', bgcolor: 'background.paper', border: '1px solid', borderColor: 'tone.line', borderRadius: 1 }}
            >
                <Table stickyHeader>
                    <TableHead>
                        <TableRow>
                            {columns.map((col) => (
                                <TableCell key={col.label} align={col.align} sx={{ ...headCell, width: col.width }}>{col.label}</TableCell>
                            ))}
                            <TableCell sx={{ ...headCell, width: 84 }}>Check</TableCell>
                            <TableCell sx={{ ...headCell, width: 44 }} aria-label="Remove" />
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
                                    sx={{ bgcolor: isFlagged(row) ? 'tone.checkTint' : undefined, '&:last-child td': { border: 0 } }}
                                >
                                    {columns.map((col) => (
                                        <TableCell
                                            key={col.label}
                                            align={col.align}
                                            data-kind={col.kind}
                                            sx={{
                                                fontSize: '0.9375rem',
                                                color: col.kind === 'credit' ? 'success.main' : undefined,
                                                fontWeight: col.kind === 'credit' ? 600 : 400,
                                                fontVariantNumeric: 'tabular-nums',
                                                whiteSpace: col.kind === 'text' ? 'normal' : 'nowrap',
                                                // Long references may break anywhere, but not down to a letter a line.
                                                ...(col.kind === 'text' && { minWidth: col.width, overflowWrap: 'anywhere' }),
                                            }}
                                        >
                                            <EditableCell
                                                label={col.label}
                                                shown={col.show(row)}
                                                text={col.edit(row)}
                                                align={col.align}
                                                lines={col.kind === 'text' ? 2 : undefined}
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
                                    <TableCell data-kind="status" sx={{ fontSize: '0.9375rem', color: STATUS_COLOUR[row.status] }}>
                                        <Box component="span" sx={{ whiteSpace: 'nowrap', fontWeight: isFlagged(row) ? 600 : 400 }}>
                                            {STATUS[row.status]}
                                        </Box>
                                        {row.note && <Box sx={{ fontSize: '0.8125rem', minWidth: 160 }}>{row.note}</Box>}
                                    </TableCell>
                                    <TableCell sx={{ p: '0 !important' }}>
                                        <IconButton
                                            aria-label={`Remove the row of ${row.date ? formatDate(row.date) : 'unknown date'}, ${row.description}`}
                                            onClick={() => onChange(rows.filter((_, k) => k !== index))}
                                            sx={{ width: 44, height: 44 }}
                                        >
                                            <CloseRoundedIcon sx={{ fontSize: 16 }} />
                                        </IconButton>
                                    </TableCell>
                                </TableRow>
                            )
                        })}
                    </TableBody>
                </Table>
            </TableContainer>
            {rows.length > PAGE && (
                <TablePagination
                    component="div"
                    count={rows.length}
                    page={shownPage}
                    onPageChange={(_, next) => setPage(next)}
                    rowsPerPage={PAGE}
                    rowsPerPageOptions={[PAGE]}
                />
            )}
        </Box>
    )
}
