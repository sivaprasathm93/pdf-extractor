/**
 * CheckCard — one doubt at a time: the sum behind it and the correction that would settle it.
 */

import { Box, Button, Typography } from '@mui/material'
import type { ReactNode } from 'react'
import type { Check, Choice } from '../checks'
import { formatMoney } from '../statement'

interface CheckCardProps {
    check: Check
    /** The line as printed, for screens without room for the whole statement. */
    line?: ReactNode
    onChoose: (choice: Choice) => void
}

export default function CheckCard({ check, line, onChoose }: CheckCardProps) {
    const { title, text, sum, use, or, keep } = check
    return (
        <Box
            component="section"
            aria-labelledby="check-title"
            sx={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '16px 32px',
                p: { xs: 2, sm: 3 },
                bgcolor: 'tone.checkTint',
                border: '1px solid',
                borderColor: 'tone.checkLine',
                borderRadius: 1,
            }}
        >
            <Box sx={{ flex: '1 1 360px', minWidth: 0 }}>
                <Typography variant="h2" id="check-title">{title}</Typography>
                <Typography sx={{ mt: 0.75, color: 'tone.soft' }}>{text}</Typography>
                {line}
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, mt: 2, '& > button': { flexGrow: { xs: 1, sm: 0 } } }}>
                    {use && <Button variant={or ? 'outlined' : 'contained'} onClick={() => onChoose(use)}>{use.label}</Button>}
                    {or && <Button variant="outlined" onClick={() => onChoose(or)}>{or.label}</Button>}
                    {keep && <Button variant="outlined" onClick={() => onChoose(keep)}>{keep.label}</Button>}
                </Box>
            </Box>
            {sum.length > 0 && (
                <Box component="dl" sx={{ flex: { xs: '1 1 100%', sm: '0 1 252px' }, m: 0, display: 'flex', flexDirection: 'column', gap: 0.5, fontVariantNumeric: 'tabular-nums' }}>
                    {sum.map(({ label, value, sign, kind }) => (
                        <Box
                            key={label}
                            sx={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                gap: 2,
                                ...(kind === 'result' && { borderTop: '1px solid', borderColor: 'text.primary', pt: 0.5, fontWeight: 600 }),
                            }}
                        >
                            <Box component="dt" sx={{ color: 'tone.soft' }}>{label}</Box>
                            <Box component="dd" sx={{ m: 0, whiteSpace: 'nowrap', fontWeight: 500, color: kind === 'doubt' ? 'warning.main' : undefined }}>
                                {sign && `${sign} `}{formatMoney(value)}
                            </Box>
                        </Box>
                    ))}
                </Box>
            )}
        </Box>
    )
}
