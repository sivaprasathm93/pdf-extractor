/**
 * AppFooter — credit line, the stack it runs on, and live usage counters.
 */

import { Box, Typography } from '@mui/material'
import { VisibilityOutlined, AutoAwesomeOutlined, FileDownloadOutlined } from '@mui/icons-material'
import type { ReactNode } from 'react'
import type { AnalyticsStats } from '../types'

interface AppFooterProps {
    stats: AnalyticsStats
    isDark: boolean
}

/** Minimal inline marks — one <path> each, so no icon dependency is needed. */
const POWERED_BY: { name: string; url: string; paths: ReactNode }[] = [
    {
        name: 'GitHub',
        url: 'https://github.com',
        paths: <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z" />,
    },
    {
        name: 'Vercel',
        url: 'https://vercel.com',
        paths: <path d="M12 3L22 21H2L12 3z" />,
    },
    {
        name: 'Render',
        url: 'https://render.com',
        paths: <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" strokeWidth="2" stroke="currentColor" fill="none" strokeLinecap="round" strokeLinejoin="round" />,
    },
    {
        name: 'UptimeRobot',
        url: 'https://uptimerobot.com',
        paths: (
            <>
                <circle cx="12" cy="12" r="10" strokeWidth="2" stroke="currentColor" fill="none" />
                <path d="M12 6v6l4 2" strokeWidth="2" stroke="currentColor" fill="none" strokeLinecap="round" />
            </>
        ),
    },
    {
        name: 'Antigravity',
        url: 'https://antigravity.google',
        paths: <path d="M12 3L4 21h4l1.5-4h5L16 21h4L12 3zm0 6.5L14.5 15h-5L12 9.5z" />,
    },
    {
        name: 'Claude',
        url: 'https://claude.ai',
        paths: (
            <>
                <circle cx="12" cy="12" r="3" />
                {[[12, 4], [12, 20], [4, 12], [20, 12], [6.34, 6.34], [17.66, 17.66], [6.34, 17.66], [17.66, 6.34]].map(
                    ([cx, cy]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.5" />
                )}
            </>
        ),
    },
]

export default function AppFooter({ stats, isDark }: AppFooterProps) {
    const muted = isDark ? '#9aa0a6' : '#80868b'
    const accent = isDark ? '#8ab4f8' : '#1a73e8'

    const counters = [
        { label: 'Visits', value: stats.page_visit, icon: <VisibilityOutlined sx={{ fontSize: 18 }} /> },
        { label: 'Extracts', value: stats.extract_click, icon: <AutoAwesomeOutlined sx={{ fontSize: 18 }} /> },
        { label: 'Exports', value: stats.export_click, icon: <FileDownloadOutlined sx={{ fontSize: 18 }} /> },
    ]

    return (
        <Box
            component="footer"
            sx={{
                mt: 'auto',
                py: 3,
                px: 4,
                borderTop: `1px solid ${isDark ? '#3c4043' : '#e8eaed'}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 2,
            }}
        >
            <Typography sx={{ color: muted, fontSize: '0.95rem', letterSpacing: '0.2px' }}>
                Crafted by{' '}
                <Box component="span" sx={{ color: accent, fontWeight: 600 }}>SK</Box>
            </Typography>

            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <Typography sx={{ fontSize: '0.85rem', color: muted, mr: 0.5, fontWeight: 500 }}>
                    Powered by
                </Typography>
                {POWERED_BY.map(({ name, url, paths }) => (
                    <Box
                        key={name}
                        component="a"
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={name}
                        aria-label={name}
                        sx={{
                            display: 'flex',
                            alignItems: 'center',
                            color: muted,
                            opacity: 0.6,
                            transition: 'opacity 0.2s, transform 0.2s',
                            '&:hover': { opacity: 1, transform: 'scale(1.2)' },
                        }}
                    >
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">{paths}</svg>
                    </Box>
                ))}
            </Box>

            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2.5 }}>
                {counters.map(({ label, value, icon }) => (
                    <Box key={label} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                        <Box sx={{ color: accent, display: 'flex', alignItems: 'center' }}>{icon}</Box>
                        <Typography sx={{ fontSize: '0.9rem', color: isDark ? '#e8eaed' : '#3c4043', fontWeight: 600 }}>
                            {value}
                        </Typography>
                        <Typography sx={{ fontSize: '0.8rem', color: muted }}>{label}</Typography>
                    </Box>
                ))}
            </Box>
        </Box>
    )
}
