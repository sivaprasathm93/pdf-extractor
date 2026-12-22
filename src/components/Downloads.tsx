/**
 * Downloads — the two files. Beside the verdict on wide screens, at the thumb on a phone.
 */

import { Box, Button } from '@mui/material'

export interface DownloadsProps {
    disabled: boolean
    onExport: (kind: 'xlsx' | 'csv') => void
}

export default function Downloads({ disabled, onExport }: DownloadsProps) {
    return (
        <Box sx={{ display: 'flex', gap: 1.5 }}>
            <Button variant="contained" disabled={disabled} onClick={() => onExport('xlsx')} sx={{ flexGrow: 1 }}>Download Excel</Button>
            <Button variant="outlined" disabled={disabled} onClick={() => onExport('csv')}>CSV</Button>
        </Box>
    )
}
