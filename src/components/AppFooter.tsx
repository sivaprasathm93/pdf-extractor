/**
 * AppFooter — credit line, the services it runs on, and live usage counters.
 */

import { Box, Link } from '@mui/material'
import { Fragment } from 'react'
import type { AnalyticsStats } from '../types'

const POWERED_BY = [
    ['GitHub', 'https://github.com'],
    ['Vercel', 'https://vercel.com'],
    ['Render', 'https://render.com'],
    ['UptimeRobot', 'https://uptimerobot.com'],
    ['Antigravity', 'https://antigravity.google'],
    ['Claude', 'https://claude.ai'],
]

/** `stats` is null until the server has answered. */
export default function AppFooter({ stats }: { stats: AnalyticsStats | null }) {
    return (
        <Box
            component="footer"
            sx={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                gap: '8px 32px',
                px: { xs: 2, sm: 4 },
                py: 2.5,
                fontSize: '0.875rem',
                color: 'tone.muted',
                borderTop: '1px solid',
                borderColor: 'tone.line',
            }}
        >
            <span>Crafted by SK</span>
            <span>
                Powered by{' '}
                {POWERED_BY.map(([name, url], i) => (
                    <Fragment key={name}>
                        {i > 0 && ', '}
                        <Link href={url} target="_blank" rel="noopener noreferrer" color="inherit" underline="hover">{name}</Link>
                    </Fragment>
                ))}
            </span>
            {stats && (
                <span>
                    {stats.page_visit} visits, {stats.extract_click} extracts, {stats.export_click} exports
                </span>
            )}
        </Box>
    )
}
