/**
 * ChangeNotice — says what the last change did and takes it back.
 */

import { useEffect, useRef } from 'react'
import { Box, Button } from '@mui/material'

interface ChangeNoticeProps {
    text: string
    onUndo: () => void
}

export default function ChangeNotice({ text, onUndo }: ChangeNoticeProps) {
    const box = useRef<HTMLDivElement>(null)

    // The pressed button is often gone after its work. The keyboard then goes on from here.
    useEffect(() => {
        if (document.activeElement === document.body) box.current?.focus({ preventScroll: true })
    }, [text])

    return (
        <Box
            ref={box}
            tabIndex={-1}
            sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 2,
                px: { xs: 2, sm: 3 },
                py: 1,
                bgcolor: 'background.paper',
                border: '1px solid',
                borderColor: 'tone.line',
                borderRadius: 1,
            }}
        >
            <span>{text}</span>
            <Button onClick={onUndo}>Undo</Button>
        </Box>
    )
}
