/**
 * AppFooter — who made the app, its source code, and live usage counters.
 */

import { Box, Link } from '@mui/material'
import GitHubIcon from '@mui/icons-material/GitHub'
import type { AnalyticsStats } from '../types'

const PROFILE = 'https://github.com/sivaprasathm93'
const SOURCE = `${PROFILE}/pdf-extractor`

const count = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`

/** `stats` is null until the server has answered, and stays so without a server. */
export default function AppFooter({ stats }: { stats: AnalyticsStats | null }) {
    const link = {
        target: '_blank',
        rel: 'noopener noreferrer',
        sx: { display: 'inline-flex', alignItems: 'center', gap: 1, minHeight: 32, color: 'text.primary', textDecorationColor: 'inherit', textUnderlineOffset: 3 },
    }
    return (
        <Box
            component="footer"
            sx={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '4px 32px',
                px: { xs: 2, sm: 4 },
                py: 2,
                fontSize: '0.875rem',
                color: 'tone.muted',
                borderTop: '1px solid',
                borderColor: 'tone.line',
            }}
        >
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 3 }}>
                <Link href={PROFILE} {...link}>
                    <GitHubIcon aria-hidden="true" sx={{ fontSize: 20 }} />
                    sivaprasathm93 on GitHub
                </Link>
                <Link href={SOURCE} {...link}>Source code</Link>
            </Box>
            {stats && (
                <Box component="span" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                    {[
                        count(stats.page_visit, 'visit', 'visits'),
                        count(stats.extract_click, 'statement read', 'statements read'),
                        count(stats.export_click, 'file saved', 'files saved'),
                    ].join(', ')}
                </Box>
            )}
        </Box>
    )
}
