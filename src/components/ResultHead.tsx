/**
 * ResultHead — how far the table can be trusted, the sum behind that, and the downloads.
 */

import { Box, Typography } from '@mui/material'
import { useEffect, useRef } from 'react'
import { formatMoney, period, terms, verdict, type Statement } from '../statement'
import Downloads, { type DownloadsProps } from './Downloads'

interface ResultHeadProps extends DownloadsProps {
    statement: Statement
}

const TONES = { good: 'success.main', bad: 'warning.main', neutral: 'text.primary' }

export default function ResultHead({ statement, ...downloads }: ResultHeadProps) {
    const { text, detail, tone } = verdict(statement)
    const heading = useRef<HTMLHeadingElement>(null)
    const sum = terms(statement)
    const last = sum.at(-1)?.sign === '=' ? sum.at(-1)! : null

    // The reading screen has gone, and the keyboard focus with it.
    useEffect(() => heading.current?.focus(), [])

    return (
        <Box
            sx={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 2,
                px: { xs: 2.5, sm: 4 },
                py: { xs: 2, sm: 3 },
                bgcolor: 'background.paper',
                borderBottom: '1px solid',
                borderColor: 'tone.line',
            }}
        >
            <Box sx={{ minWidth: 0 }}>
                <Typography ref={heading} variant="h1" tabIndex={-1} sx={{ color: TONES[tone], fontSize: { xs: '1.75rem', sm: '2.5rem' } }}>
                    {text}
                </Typography>
                <Typography variant="body2" sx={{ mt: 0.25, color: 'tone.muted' }}>
                    {period(statement)}
                    {/* A phone has no room for the whole sum, so it shows how it ends. */}
                    {last && <Box component="span" sx={{ display: { sm: 'none' } }}>, {last.label === 'Closing' ? 'closing balance' : last.label.toLowerCase()} {formatMoney(last.value)}</Box>}
                    {detail && (sum.length ? `. ${detail}` : detail)}
                </Typography>
                <Box component="dl" sx={{ display: { xs: 'none', sm: 'flex' }, flexWrap: 'wrap', gap: '8px 14px', m: 0, mt: 1, fontVariantNumeric: 'tabular-nums' }}>
                    {sum.map(({ sign, label, value }) => (
                        <Box key={label} sx={{ display: 'flex', alignItems: 'flex-end', gap: 1.75 }}>
                            {sign && <Box aria-hidden="true" sx={{ fontSize: '1.125rem', color: 'tone.muted' }}>{sign}</Box>}
                            <div>
                                <Box component="dt" sx={{ fontSize: '0.875rem', color: 'tone.muted' }}>{label}</Box>
                                <Box component="dd" sx={{ m: 0, fontSize: '1.125rem', fontWeight: 500 }}>{formatMoney(value)}</Box>
                            </div>
                        </Box>
                    ))}
                </Box>
            </Box>
            {/* On a phone they stay at the bottom of the screen instead. */}
            <Box sx={{ display: { xs: 'none', sm: 'block' } }}><Downloads {...downloads} /></Box>
        </Box>
    )
}
