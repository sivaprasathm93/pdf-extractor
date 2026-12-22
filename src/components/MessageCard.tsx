/**
 * MessageCard — one card in the middle of the screen, for the steps before the result.
 */

import { Box } from '@mui/material'
import type { ReactNode } from 'react'

export default function MessageCard({ children }: { children: ReactNode }) {
    return (
        <Box sx={{ flexGrow: 1, display: 'grid', placeItems: { xs: 'start stretch', sm: 'center' }, p: { xs: 0, sm: 4 } }}>
            <Box
                sx={{
                    width: '100%',
                    maxWidth: { sm: 520 },
                    p: { xs: 2.5, sm: 5 },
                    bgcolor: 'background.paper',
                    border: '1px solid',
                    borderColor: 'tone.line',
                    borderWidth: { xs: '0 0 1px', sm: 1 },
                    borderRadius: { sm: 1 },
                }}
            >
                {children}
            </Box>
        </Box>
    )
}
