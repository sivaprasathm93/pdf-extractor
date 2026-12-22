/**
 * ReadingScreen — how far the reading is, and a way to stop it.
 */

import { Box, Button, Typography } from '@mui/material'
import type { Progress } from '../types'
import MessageCard from './MessageCard'

interface ReadingScreenProps {
    progress: Progress
    onStop: () => void
}

export default function ReadingScreen({ progress, onStop }: ReadingScreenProps) {
    return (
        // Most files take a moment. Waiting before anything shows avoids a flash.
        <Box sx={{ flexGrow: 1, display: 'flex', '@keyframes appear': { from: { opacity: 0 } }, animation: 'appear 0.2s 0.3s both', '& > *': { minWidth: 0 } }}>
            <MessageCard>
                <Typography variant="h1" id="reading">{progress.message}</Typography>
                <Box sx={{ mt: 2.5, display: 'flex', '--track': (t) => t.palette.tone.line, '--fill': (t) => t.palette.primary.main }}>
                    <progress aria-labelledby="reading" value={progress.done ?? undefined} />
                </Box>
                {progress.scan && (
                    <Typography sx={{ mt: 2.5, color: 'tone.soft' }}>
                        These pages are read as pictures. That takes longer than a normal PDF.
                    </Typography>
                )}
                <Button variant="outlined" onClick={onStop} sx={{ mt: 2.5 }}>Stop</Button>
            </MessageCard>
        </Box>
    )
}
