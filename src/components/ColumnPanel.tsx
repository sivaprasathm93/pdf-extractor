/**
 * ColumnPanel — for a statement that was read wrongly: change what each column means,
 * read the pages as pictures, save a report without private details, or use the server.
 */

import { Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, TextField, Typography } from '@mui/material'
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded'
import { useState } from 'react'
import type { DateOrder, ParseOptions, Role } from '../engine/types'
import type { Statement } from '../statement'

const ROLE_NAMES: [Role, string][] = [
    ['date', 'Date'],
    ['valueDate', 'Value date'],
    ['description', 'Description'],
    ['reference', 'Reference'],
    ['debit', 'Debit (money out)'],
    ['credit', 'Credit (money in)'],
    ['amount', 'Amount (in or out)'],
    ['type', 'Debit or credit marker'],
    ['balance', 'Balance'],
    ['other', 'Keep as its own column'],
    ['ignore', 'Leave out'],
]

interface ColumnPanelProps {
    statement: Statement
    busy: boolean
    isDark: boolean
    onInterpret: (options: ParseOptions) => void
    onReadAsPictures: () => void
    onSaveReport: () => void
    onUseServer: () => void
}

export default function ColumnPanel({
    statement,
    busy,
    isDark,
    onInterpret,
    onReadAsPictures,
    onSaveReport,
    onUseServer,
}: ColumnPanelProps) {
    const { pages, options, result } = statement
    const { columns, transactions } = result
    const troubled = transactions.filter((t) => t.status === 'mismatch').length > transactions.length * 0.3
    // Opens by itself when something looks wrong, until the user decides.
    const [chosen, setChosen] = useState<boolean | null>(null)
    const open = chosen ?? (!transactions.length || troubled || result.dateOrderAmbiguous)
    const readHere = pages.length > 0

    const changeRole = (index: number, role: Role) => {
        const roles = columns.map((c) => c.role)
        // A role belongs to one column, so the previous holder gives it up.
        const holder = roles.indexOf(role)
        if (holder >= 0 && role !== 'other' && role !== 'ignore') roles[holder] = roles[index]
        roles[index] = role
        onInterpret({ ...options, roles })
    }

    const select = { size: 'small', select: true, slotProps: { select: { native: true } }, sx: { minWidth: 190 } } as const

    return (
        <>
            {[
                ...result.warnings,
                ...(result.dateOrderAmbiguous
                    ? [`The dates could be day first or month first. They were read as ${result.dateOrder === 'DMY' ? 'day' : 'month'} first.`]
                    : []),
            ].map((warning) => (
                <Alert key={warning} severity="warning" sx={{ mb: 1.5 }}>{warning}</Alert>
            ))}
            <Accordion
                elevation={0}
                disableGutters
                expanded={open}
                onChange={(_, expanded) => setChosen(expanded)}
                sx={{ mb: 2, borderRadius: '8px', border: `1px solid ${isDark ? '#3c4043' : '#e8eaed'}`, '&::before': { display: 'none' } }}
            >
                <AccordionSummary expandIcon={<ExpandMoreRoundedIcon />}>
                    <Typography variant="subtitle2">Something read wrongly?</Typography>
                </AccordionSummary>
                <AccordionDetails sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    {readHere && (
                        <>
                            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5 }}>
                                {columns.map((column, i) => (
                                    <TextField
                                        key={i}
                                        {...select}
                                        label={column.label || `Column ${i + 1}`}
                                        value={column.role}
                                        onChange={(e) => changeRole(i, e.target.value as Role)}
                                    >
                                        {ROLE_NAMES.map(([role, name]) => <option key={role} value={role}>{name}</option>)}
                                    </TextField>
                                ))}
                                <TextField
                                    {...select}
                                    label="Date order"
                                    value={result.dateOrder}
                                    onChange={(e) => onInterpret({ ...options, dateOrder: e.target.value as DateOrder })}
                                >
                                    <option value="DMY">Day first (31/12)</option>
                                    <option value="MDY">Month first (12/31)</option>
                                </TextField>
                            </Box>
                            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                                <Button variant="outlined" size="small" disabled={busy} onClick={() => onInterpret({})}>
                                    Undo all my changes
                                </Button>
                                {pages.some((p) => !p.ocr) && (
                                    <Button variant="outlined" size="small" disabled={busy} onClick={onReadAsPictures}>
                                        Read the pages as pictures
                                    </Button>
                                )}
                                <Button variant="outlined" size="small" onClick={onSaveReport}>Save a layout report</Button>
                            </Box>
                            <Typography variant="body2" color="text.secondary">
                                A layout report helps to fix the reader. It lists where text sits on each page, with names and
                                numbers hidden. It is saved on this device and sent nowhere.
                            </Typography>
                            <Box>
                                <Button variant="outlined" size="small" color="inherit" disabled={busy} onClick={onUseServer}>
                                    Upload it to the server reader
                                </Button>
                                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                                    This sends the PDF and its password to the server. The file stays there for at least 30 minutes, until
                                    the next upload by anyone clears it.
                                </Typography>
                            </Box>
                        </>
                    )}
                    {!readHere && (
                        <Typography variant="body2" color="text.secondary">
                            These rows came from the server. Press Extract Data to read the file on this device again.
                        </Typography>
                    )}
                </AccordionDetails>
            </Accordion>
        </>
    )
}
