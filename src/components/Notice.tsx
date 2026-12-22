/**
 * Notice — one sentence above the table, with at most one thing to do about it.
 */

import { Box, Button } from '@mui/material'
import type { Ref } from 'react'

interface NoticeProps {
    text: string
    action?: string
    onAction?: () => void
    ref?: Ref<HTMLDivElement>
}

export default function Notice({ text, action, onAction, ref }: NoticeProps) {
    return (
        <Box
            ref={ref}
            tabIndex={-1}
            sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 2,
                minHeight: 60,
                px: { xs: 2, sm: 3 },
                py: 1,
                bgcolor: 'background.paper',
                border: '1px solid',
                borderColor: 'tone.line',
                borderRadius: 1,
            }}
        >
            <Box component="span" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>{text}</Box>
            {action && <Button onClick={onAction} sx={{ flexShrink: 0 }}>{action}</Button>}
        </Box>
    )
}
