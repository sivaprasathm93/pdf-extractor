/**
 * AppHeader — the name of the app, the open file, and whether that file has left this device.
 */

import { Box, Button, ButtonBase, IconButton, Typography } from '@mui/material'
import DarkModeOutlinedIcon from '@mui/icons-material/DarkModeOutlined'
import LightModeOutlinedIcon from '@mui/icons-material/LightModeOutlined'
import { DISPLAY } from '../theme'

interface AppHeaderProps {
    fileName: string | null
    /** The open file was sent to the server. */
    uploaded: boolean
    isDark: boolean
    onOpenAnother: () => void
    onLeave: () => void
    onToggleTheme: () => void
}

/** A page with ruled lines and a tick. */
const Mark = () => (
    <svg aria-hidden="true" width="28" height="28" viewBox="0 0 28 28" fill="none">
        <rect x="4" y="2" width="20" height="24" rx="2" fill="#1B4F9C" />
        <path d="M8 9h12M8 14h12M8 20l3 2.5L20 18" stroke="#fff" strokeWidth="2" />
    </svg>
)

export default function AppHeader({ fileName, uploaded, isDark, onOpenAnother, onLeave, onToggleTheme }: AppHeaderProps) {
    const name = (
        <>
            <Mark />
            <Box component="span" sx={{ fontFamily: DISPLAY, fontSize: '1.25rem', fontWeight: 600, whiteSpace: 'nowrap' }}>
                PDF Extractor
            </Box>
        </>
    )
    const nameStyle = { display: 'flex', alignItems: 'center', gap: 1.25, minHeight: 44, color: 'text.primary' }

    return (
        <Box
            component="header"
            sx={{
                display: 'flex',
                alignItems: 'center',
                gap: { xs: 1, sm: 3 },
                minHeight: { xs: 60, sm: 64 },
                pl: { xs: 2, sm: 4 },
                pr: { xs: 1, sm: 4 },
                bgcolor: 'background.paper',
                borderBottom: '1px solid',
                borderColor: 'tone.line',
            }}
        >
            {fileName ? (
                <ButtonBase onClick={onLeave} aria-label="PDF Extractor, close this statement" sx={nameStyle}>{name}</ButtonBase>
            ) : (
                <Box sx={nameStyle}>{name}</Box>
            )}

            {fileName && (
                <>
                    <Typography
                        noWrap
                        title={fileName}
                        sx={{ display: { xs: 'none', sm: 'block' }, minWidth: 0, fontSize: '0.9375rem', fontWeight: 500 }}
                    >
                        {fileName}
                    </Typography>
                    <Button onClick={onOpenAnother} sx={{ flexShrink: 0, ml: { xs: 'auto', sm: -2 } }}>Open another</Button>
                </>
            )}

            <Typography
                variant="caption"
                sx={{ display: { xs: 'none', md: 'block' }, ml: 'auto', whiteSpace: 'nowrap', color: 'tone.muted' }}
            >
                {uploaded ? 'You uploaded this PDF to the server' : 'Your PDF stays on this device'}
            </Typography>
            <IconButton
                onClick={onToggleTheme}
                aria-label={isDark ? 'Use the light theme' : 'Use the dark theme'}
                sx={{ width: 44, height: 44, ml: { xs: fileName ? 0 : 'auto', sm: 'auto', md: -1.5 } }}
            >
                {isDark ? <LightModeOutlinedIcon fontSize="small" /> : <DarkModeOutlinedIcon fontSize="small" />}
            </IconButton>
        </Box>
    )
}
