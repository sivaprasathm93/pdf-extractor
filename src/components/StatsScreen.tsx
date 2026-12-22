/**
 * StatsScreen — how the app is used, for its owner. Opened by adding #stats to the address.
 */

import { Alert, Box, Button, InputBase, Link, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import axios from 'axios'
import { useEffect, useState, type FormEvent } from 'react'
import { formatDate, formatDay } from '../statement'
import type { TrackedEvent, UsageSummary } from '../types'
import MessageCard from './MessageCard'

const RANGES = [7, 30, 90]
/** Kept until the tab is closed, so a reload does not ask for the key again. */
const KEY = 'statsKey'

const OUTCOMES: [TrackedEvent, string][] = [
    ['read_ok', 'The rows added up'],
    ['read_doubt', 'Some rows needed checking'],
    ['read_unchecked', 'Nothing printed to check against'],
    ['read_none', 'No table was found'],
    ['read_failed', 'The file could not be read'],
]
const ALONG_THE_WAY: [TrackedEvent, string][] = [
    ['locked', 'Asked for a password'],
    ['scan', 'Had scanned pages'],
    ['columns_open', 'Opened the columns screen'],
    ['upload_click', 'Uploaded to the server reader'],
]

function explain(error: unknown): string {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined
    if (status === 403) return 'That key was not accepted. It has to match ANALYTICS_TOKEN on the server.'
    if (status) return `The server had a problem (${status}). Check its logs, and DATABASE_URL if you set it.`
    return 'The server did not answer. Check that it is running and has the latest version.'
}

function Counts({ title, rows, totals }: { title: string; rows: [TrackedEvent, string][]; totals: UsageSummary['totals'] }) {
    return (
        <Box component="section" sx={{ minWidth: 0 }}>
            <Typography variant="h2" sx={{ mb: 1 }}>{title}</Typography>
            <Box component="dl" sx={{ m: 0 }}>
                {rows.map(([event, text]) => (
                    <Box key={event} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 1.25, borderTop: '1px solid', borderColor: 'tone.line' }}>
                        <dt>{text}</dt>
                        <Box component="dd" sx={{ m: 0, fontWeight: 600 }}>{totals[event].toLocaleString()}</Box>
                    </Box>
                ))}
            </Box>
        </Box>
    )
}

function Summary({ summary }: { summary: UsageSummary }) {
    const { totals, days, visitors, permanent, since } = summary
    const figures: [string, number][] = [
        ['Visitors', visitors],
        ['Visits', totals.page_visit],
        ['Statements read', totals.extract_click],
        ['Files saved', totals.export_click],
    ]
    return (
        <>
            {!permanent && (
                <Alert severity="warning">
                    These numbers are lost whenever the server restarts. Set DATABASE_URL on the server to keep them.
                </Alert>
            )}
            <Box component="dl" sx={{ display: 'flex', flexWrap: 'wrap', gap: '16px 56px', m: 0 }}>
                {figures.map(([label, value]) => (
                    <div key={label}>
                        <Box component="dt" sx={{ color: 'tone.muted' }}>{label}</Box>
                        <Typography component="dd" variant="h1" sx={{ m: 0 }}>{value.toLocaleString()}</Typography>
                    </div>
                ))}
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: { md: 'minmax(0, 1fr) minmax(0, 1fr)' }, gap: 5 }}>
                <Counts title="How readings ended" rows={OUTCOMES} totals={totals} />
                <Counts title="Along the way" rows={ALONG_THE_WAY} totals={totals} />
            </Box>
            <Box component="section">
                <Typography variant="h2" sx={{ mb: 1 }}>Day by day</Typography>
                {days.length ? (
                    <Box sx={{ overflowX: 'auto' }}>
                        <Box
                            component="table"
                            sx={{
                                width: '100%',
                                borderCollapse: 'collapse',
                                '& th, & td': { py: 1.25, pl: { xs: 1, sm: 2 }, textAlign: 'right', borderTop: '1px solid', borderColor: 'tone.line' },
                                '& th:first-of-type': { pl: 0, textAlign: 'left', whiteSpace: 'nowrap' },
                                '& th': { fontWeight: 500 },
                                '& thead th': { color: 'tone.muted', fontSize: '0.875rem', verticalAlign: 'bottom' },
                            }}
                        >
                            <thead>
                                <tr>
                                    <th scope="col">Day</th>
                                    {figures.map(([label]) => <th key={label} scope="col">{label}</th>)}
                                </tr>
                            </thead>
                            <tbody>
                                {days.map((d) => (
                                    <tr key={d.day}>
                                        <th scope="row">{formatDay(d.day)}</th>
                                        {[d.visitors, d.page_visit, d.extract_click, d.export_click].map((n, i) => (
                                            <td key={i}>{n.toLocaleString()}</td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </Box>
                    </Box>
                ) : (
                    <Typography>Nobody used the app in this time.</Typography>
                )}
                <Typography variant="body2" sx={{ mt: 2, color: 'tone.muted' }}>
                    {since && `Counting since ${formatDate(since)}. `}Days begin at midnight UTC. People who share an internet
                    connection count as one visitor, and some visits come from automatic checks rather than people.
                </Typography>
            </Box>
        </>
    )
}

export default function StatsScreen({ apiUrl }: { apiUrl: string }) {
    const [key, setKey] = useState(() => sessionStorage.getItem(KEY) ?? '')
    const [typed, setTyped] = useState('')
    const [days, setDays] = useState(30)
    const [summary, setSummary] = useState<UsageSummary | null>(null)
    const [error, setError] = useState('')

    useEffect(() => {
        if (!key) return
        const request = new AbortController()
        axios
            .get<UsageSummary>(`${apiUrl}/analytics/summary`, { params: { days }, headers: { Authorization: `Bearer ${key}` }, signal: request.signal })
            .then(({ data }) => {
                sessionStorage.setItem(KEY, key)
                setSummary(data)
            })
            .catch((err) => {
                if (request.signal.aborted) return
                sessionStorage.removeItem(KEY)
                setKey('')
                setSummary(null)
                setError(explain(err))
            })
        return () => request.abort()
    }, [apiUrl, key, days])

    const submit = (e: FormEvent) => {
        e.preventDefault()
        setError('')
        setKey(typed.trim())
    }

    if (!summary)
        return (
            <MessageCard>
                <form onSubmit={submit}>
                    <Typography variant="h1">How the app is used</Typography>
                    <Typography sx={{ mt: 1, mb: 2.5, color: 'tone.soft' }}>
                        Only the owner can see this. The key is the ANALYTICS_TOKEN you set on the server.
                    </Typography>
                    <Box component="label" htmlFor="stats-key" sx={{ display: 'block', mb: 0.75, fontWeight: 500 }}>Key</Box>
                    <InputBase
                        id="stats-key"
                        type="password"
                        fullWidth
                        required
                        value={typed}
                        onChange={(e) => setTyped(e.target.value)}
                        inputProps={{ autoComplete: 'current-password', 'aria-describedby': 'stats-problem' }}
                        sx={{
                            minHeight: 48,
                            px: 1.75,
                            border: '1px solid',
                            borderColor: error ? 'warning.main' : 'tone.control',
                            borderRadius: 1,
                            '&.Mui-focused': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -1 },
                        }}
                    />
                    <Box id="stats-problem" role="alert" sx={{ color: 'warning.main', fontWeight: 500, fontSize: '0.9375rem', '&:not(:empty)': { mt: 1 } }}>
                        {error}
                    </Box>
                    <Button type="submit" variant="contained" aria-disabled={!!key} sx={{ mt: 2.5 }}>{key ? 'Loading' : 'Show the numbers'}</Button>
                    {key && (
                        <Typography variant="body2" role="status" sx={{ mt: 2, color: 'tone.muted' }}>
                            A free server can take a minute to wake up.
                        </Typography>
                    )}
                </form>
            </MessageCard>
        )

    return (
        <Box sx={{ width: '100%', maxWidth: 1000, mx: 'auto', px: { xs: 2.5, sm: 4 }, py: 5, display: 'flex', flexDirection: 'column', gap: 4, fontVariantNumeric: 'tabular-nums' }}>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
                <div>
                    <Typography variant="h1">How the app is used</Typography>
                    <Link href="./">Go to the app</Link>
                </div>
                <ToggleButtonGroup exclusive value={days} onChange={(_, next: number | null) => next && setDays(next)} aria-label="Time shown">
                    {RANGES.map((n) => <ToggleButton key={n} value={n}>{n} days</ToggleButton>)}
                </ToggleButtonGroup>
            </Box>
            <Summary summary={summary} />
        </Box>
    )
}
