/**
 * AppFooter — live usage counters.
 */

import { Box } from '@mui/material'
import type { AnalyticsStats } from '../types'

/** `stats` is null until the server has answered. Without them there is nothing to show. */
export default function AppFooter({ stats }: { stats: AnalyticsStats | null }) {
    if (!stats) return null
    return (
        <Box
            component="footer"
            sx={{
                px: { xs: 2, sm: 4 },
                py: 2.5,
                fontSize: '0.875rem',
                color: 'tone.muted',
                borderTop: '1px solid',
                borderColor: 'tone.line',
            }}
        >
            {stats.page_visit} visits, {stats.extract_click} extracts, {stats.export_click} exports
        </Box>
    )
}
