/**
 * ColumnsScreen — says what each printed column holds, with the first rows as evidence.
 */

import { Box, Button, FormControl, FormControlLabel, FormLabel, NativeSelect, Radio, RadioGroup, Typography } from '@mui/material'
import { useEffect, useRef } from 'react'
import type { DateOrder, Role } from '../engine/types'
import { formatDayInFull, unclearDate, verdict, type Statement } from '../statement'
import OtherWays, { type OtherWaysProps } from './OtherWays'

export const ROLE_NAMES: Record<Role, string> = {
    date: 'Date',
    valueDate: 'Value date',
    description: 'Details',
    reference: 'Reference',
    debit: 'Money out',
    credit: 'Money in',
    amount: 'Amount, in or out',
    type: 'Marks in or out',
    balance: 'Balance',
    other: 'Something else',
    ignore: 'Leave out',
}
/** HDFC's font stores the rupee sign as a C, which would only puzzle the reader. */
const RUPEE = /^([+-] ?)?[C`] ?(?=\d)/
const MONEY: Role[] = ['debit', 'credit', 'amount', 'balance']

interface ColumnsScreenProps extends Omit<OtherWaysProps, 'onSetColumns'> {
    onSetRole: (column: number, role: Role) => void
    onSetDateOrder: (order: DateOrder) => void
    /** Missing while the columns are as they were first read. */
    onUndo?: () => void
    onBack: () => void
}

export default function ColumnsScreen({ onSetRole, onSetDateOrder, onUndo, onBack, ...ways }: ColumnsScreenProps) {
    const { result } = ways.statement
    const { columns, samples } = result
    const { text, tone } = verdict(ways.statement)
    const unclear = unclearDate(ways.statement)
    const heading = useRef<HTMLHeadingElement>(null)

    useEffect(() => heading.current?.focus(), [])

    return (
        <Box sx={{ width: '100%', maxWidth: 1196, mx: 'auto', px: { xs: 2, sm: 4 }, py: { xs: 3, sm: 4.5 }, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 2 }}>
                <Box sx={{ minWidth: 0 }}>
                    <Typography ref={heading} variant="h1" tabIndex={-1} sx={{ fontSize: { xs: '1.75rem', sm: '2.5rem' } }}>What is in each column?</Typography>
                    <Typography sx={{ mt: 0.5, color: 'tone.soft' }}>
                        The first rows of your statement are shown under each choice. Changing one reads the table again.
                    </Typography>
                </Box>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, '& > button': { flexGrow: { xs: 1, sm: 0 } } }}>
                    {onUndo && <Button variant="outlined" onClick={onUndo}>Undo changes</Button>}
                    <Button variant="contained" onClick={onBack}>Back to the table</Button>
                </Box>
            </Box>

            <div>
                <Box
                    tabIndex={0}
                    role="region"
                    aria-label="Columns"
                    sx={{ overflowX: 'auto', bgcolor: 'background.paper', border: '1px solid', borderColor: 'tone.line', borderRadius: 1 }}
                >
                    <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', '& th, & td': { px: 1.25, verticalAlign: 'top' }, '& th': { textAlign: 'left' } }}>
                        <thead>
                            <Box component="tr" sx={{ bgcolor: 'tone.head' }}>
                                {columns.map((column, i) => (
                                    <Box component="th" scope="col" key={i} sx={{ py: 1.75, minWidth: column.role === 'description' ? 220 : 148, borderBottom: '1px solid', borderColor: 'tone.control' }}>
                                        <Box component="label" htmlFor={`column-${i}`} sx={{ display: 'block', mb: 0.75, fontSize: '0.875rem', fontWeight: 400, color: 'tone.muted' }}>
                                            {column.label || `Column ${i + 1}`}
                                        </Box>
                                        <NativeSelect
                                            id={`column-${i}`}
                                            disableUnderline
                                            fullWidth
                                            value={column.role}
                                            onChange={(e) => onSetRole(i, e.target.value as Role)}
                                            sx={{
                                                height: 44,
                                                fontWeight: 500,
                                                bgcolor: 'background.paper',
                                                border: '1px solid',
                                                borderColor: 'tone.control',
                                                borderRadius: 1,
                                                '&.Mui-focused': { outline: '3px solid', outlineColor: 'primary.main', outlineOffset: 2 },
                                                '& select': { pl: 1.5, height: '100%', boxSizing: 'border-box', '&:focus': { bgcolor: 'transparent' } },
                                                // The open list takes its colours from here.
                                                '& option': { bgcolor: 'background.paper', color: 'text.primary' },
                                            }}
                                        >
                                            {Object.entries(ROLE_NAMES).map(([role, name]) => <option key={role} value={role}>{name}</option>)}
                                        </NativeSelect>
                                    </Box>
                                ))}
                            </Box>
                        </thead>
                        <tbody>
                            {samples.map((cells, r) => (
                                <Box component="tr" key={r} sx={{ '&:not(:last-child) td': { borderBottom: '1px solid', borderColor: 'tone.rowLine' } }}>
                                    {columns.map(({ role }, i) => (
                                        <Box
                                            component="td"
                                            key={i}
                                            sx={{
                                                py: 1.5,
                                                fontSize: '0.9375rem',
                                                fontVariantNumeric: 'tabular-nums',
                                                color: role === 'ignore' ? 'tone.muted' : undefined,
                                                ...(MONEY.includes(role) && { textAlign: 'right', whiteSpace: 'nowrap' }),
                                            }}
                                        >
                                            <Box sx={{ display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden', overflowWrap: 'anywhere' }}>
                                                {MONEY.includes(role) ? cells[i].replace(RUPEE, '$1') : cells[i]}
                                            </Box>
                                        </Box>
                                    ))}
                                </Box>
                            ))}
                        </tbody>
                    </Box>
                </Box>
                <Typography sx={{ mt: 1.5 }}>
                    <Box component="span" sx={{ color: 'tone.soft' }}>With these columns: </Box>
                    <Box component="strong" sx={{ fontWeight: 600, color: { good: 'success.main', bad: 'warning.main', neutral: 'text.primary' }[tone] }}>{text}</Box>
                </Typography>
            </div>

            {unclear && (
                <FormControl>
                    <FormLabel id="date-order" sx={{ fontWeight: 600, color: 'text.primary', '&.Mui-focused': { color: 'text.primary' } }}>
                        What does {unclear.printed} mean?
                    </FormLabel>
                    <Typography sx={{ color: 'tone.soft' }}>No date in the statement settles it.</Typography>
                    <RadioGroup row aria-labelledby="date-order" value={result.dateOrder} onChange={(e) => onSetDateOrder(e.target.value as DateOrder)}>
                        <FormControlLabel value="DMY" control={<Radio />} label={formatDayInFull(unclear.DMY)} />
                        <FormControlLabel value="MDY" control={<Radio />} label={formatDayInFull(unclear.MDY)} />
                    </RadioGroup>
                </FormControl>
            )}

            <OtherWays {...ways} />
        </Box>
    )
}
