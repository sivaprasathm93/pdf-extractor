/**
 * TransactionTable — the rows that were read, how each fared in the balance check, and a
 * way to correct any value.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
    Box,
    IconButton,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TablePagination,
    TableRow,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from '@mui/material'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import { parseAmount } from '../engine/amounts'
import { parseDate, resolveDate } from '../engine/dates'
import type { StatementResult, Transaction } from '../engine/types'
import { formatDate, formatDay, formatMoney, isFlagged, type Statement } from '../statement'
import EditableCell from './EditableCell'

const PAGE = 100
const TIME = /[\s,]+(\d{1,2}:\d{2}(?::\d{2})?(?:\s?[ap]\.?m\.?)?)$/i

/** What the last column says about a row. */
function standing(t: Transaction): [text: string, colour: string] {
    if (t.kept) return ['Kept as read', 'warning.main']
    if (isFlagged(t)) return ['Check', 'warning.main']
    if (t.changed) return ['Changed', 'primary.main']
    return t.status === 'ok' ? ['Adds up', 'success.main'] : ['Not checked', 'tone.muted']
}

interface Column {
    label: string
    width: number
    align?: 'left' | 'right'
    kind: 'date' | 'text' | 'debit' | 'credit' | 'balance'
    show: (t: Transaction) => string
    edit: (t: Transaction) => string
    /** The changes to make to the row, or null when the text cannot be used. */
    parse: (t: Transaction, text: string) => Partial<Transaction> | null
    /** A second value in the same cell, below the first and quieter. */
    under?: Column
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
        // Some banks fill an empty reference with a dash.
        { ...textColumn('Details', 200, 'description'), ...(rows.some((t) => /\w/.test(t.reference)) && { under: textColumn('Reference', 200, 'reference') }) },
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
    /** Row the user is looking at. */
    selected: number | null
    /** Row the open question is about. */
    asked: number | null
    onSelect: (row: number) => void
    /** Sits at the end of the line above the table. */
    aside?: ReactNode
    /** `done` says what was changed, for the notice with Undo. */
    onChange: (rows: Transaction[], done: string, row: number | null) => void
}

export default function TransactionTable({ statement, selected, asked, aside, onSelect, onChange }: TransactionTableProps) {
    const { result } = statement
    const rows = result.transactions
    const [page, setPage] = useState(0)
    const [onlyDoubt, setOnlyDoubt] = useState(false)
    const region = useRef<HTMLDivElement>(null)

    const doubtful = rows.flatMap((t, i) => (isFlagged(t) ? [i] : []))
    const filtered = onlyDoubt && doubtful.length > 0
    const listed = filtered ? doubtful : rows.map((_, i) => i)
    const position = asked === null ? -1 : listed.indexOf(asked)

    // Brings the row in question into the table's own view. The page itself stays still.
    useEffect(() => {
        if (position < 0) return
        setPage(Math.floor(position / PAGE))
        const frame = requestAnimationFrame(() => {
            const box = region.current
            const row = box?.querySelector<HTMLElement>(`[data-row="${asked}"]`)
            if (!box || !row || box.scrollHeight <= box.clientHeight) return
            const [top, bottom] = [row.offsetTop - box.scrollTop, row.offsetTop + row.offsetHeight - box.scrollTop]
            if (top < 48 || bottom > box.clientHeight) box.scrollTop = row.offsetTop - box.clientHeight / 3
        })
        return () => cancelAnimationFrame(frame)
    }, [asked, position])

    const columns = columnsFor(result)
    // Rows that are proved as a whole need no verdict each.
    const showStatus = rows.some((t) => t.balance !== null) || doubtful.length > 0
    // Removing rows can leave the last page empty.
    const shownPage = Math.min(page, Math.max(0, Math.ceil(listed.length / PAGE) - 1))
    const visible = listed.slice(shownPage * PAGE, (shownPage + 1) * PAGE)
    const nameOf = (t: Transaction) => [t.description, t.date && formatDate(t.date)].filter(Boolean).join(', ') || 'a row'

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
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 16px', minHeight: 48, mb: 1 }}>
                {doubtful.length > 0 && (
                    <ToggleButtonGroup
                        exclusive
                        aria-label="Rows to show"
                        value={filtered}
                        onChange={(_, value: boolean | null) => {
                            if (value === null) return
                            setOnlyDoubt(value)
                            setPage(0)
                        }}
                    >
                        <ToggleButton value={false}>All {rows.length}</ToggleButton>
                        <ToggleButton value={true}>In doubt {doubtful.length}</ToggleButton>
                    </ToggleButtonGroup>
                )}
                <Typography variant="body2" sx={{ color: 'tone.muted' }}>Click any value to change it</Typography>
                {aside}
            </Box>
            <TableContainer
                ref={region}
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
                            {showStatus && <TableCell sx={{ ...headCell, width: 92 }}>Check</TableCell>}
                            <TableCell sx={{ ...headCell, width: 44 }} aria-label="Remove" />
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {visible.map((index) => {
                            const row = rows[index]
                            const flagged = isFlagged(row)
                            const [standingText, standingColour] = standing(row)
                            const replace = (changes: Partial<Transaction>, done: string) =>
                                onChange(
                                    rows.map((t, k) =>
                                        k === index ? { ...t, ...changes, changed: true, kept: undefined, unsure: undefined } : t,
                                    ),
                                    done,
                                    index,
                                )
                            const cell = (col: Column) => (
                                <EditableCell
                                    label={col.label}
                                    shown={col.show(row)}
                                    text={col.edit(row)}
                                    align={col.align}
                                    lines={col.kind === 'text' ? 2 : undefined}
                                    onSave={(typed) => {
                                        const changes = col.parse(row, typed)
                                        if (!changes) {
                                            return col.kind === 'date' ? 'Type a date such as 1 Apr 2024.' : 'Type an amount such as 1,250.00.'
                                        }
                                        const now = col.show({ ...row, ...changes })
                                        const what = `${col.label.toLowerCase()} of ${nameOf(row)}`
                                        replace(changes, now ? `You changed the ${what} to ${now}.` : `You cleared the ${what}.`)
                                        return null
                                    }}
                                />
                            )
                            return (
                                <TableRow
                                    key={index}
                                    data-row={index}
                                    data-flagged={flagged || undefined}
                                    // Covers a click, a tap and the Tab key alike.
                                    onFocus={() => onSelect(index)}
                                    onClick={() => onSelect(index)}
                                    sx={{
                                        bgcolor: flagged ? 'tone.checkTint' : index === selected ? 'tone.selected' : undefined,
                                        boxShadow: (t) => (index === asked ? `inset 4px 0 0 ${t.palette.warning.main}` : 'none'),
                                        '&:last-child td': { border: 0 },
                                    }}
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
                                            {cell(col)}
                                            {col.under?.show(row) && (
                                                <Box sx={{ mt: 0.25, fontSize: '0.8125rem', color: 'tone.muted' }}>{cell(col.under)}</Box>
                                            )}
                                        </TableCell>
                                    ))}
                                    {showStatus && (
                                        <TableCell
                                            data-kind="status"
                                            sx={{ fontSize: '0.9375rem', whiteSpace: 'nowrap', color: standingColour, fontWeight: flagged ? 600 : 400 }}
                                        >
                                            {standingText}
                                        </TableCell>
                                    )}
                                    <TableCell sx={{ p: '0 !important' }}>
                                        <IconButton
                                            aria-label={`Remove the row of ${row.date ? formatDate(row.date) : 'unknown date'}, ${row.description}`}
                                            onClick={(e) => {
                                                e.stopPropagation()
                                                onChange(rows.filter((_, k) => k !== index), `You removed ${nameOf(row)}.`, null)
                                            }}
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
            {listed.length > PAGE && (
                <TablePagination
                    component="div"
                    count={listed.length}
                    page={shownPage}
                    onPageChange={(_, next) => setPage(next)}
                    rowsPerPage={PAGE}
                    rowsPerPageOptions={[PAGE]}
                />
            )}
        </Box>
    )
}
