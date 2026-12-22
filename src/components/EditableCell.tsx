/**
 * EditableCell — a table value that turns into a text field when clicked.
 * Enter or leaving the field saves, Escape cancels.
 */

import { useRef, useState } from 'react'
import { Box, ButtonBase, InputBase } from '@mui/material'

interface EditableCellProps {
    label: string
    /** What the table shows. */
    shown: string
    /** What editing starts from. */
    text: string
    align?: 'left' | 'right'
    /** Asks for a value that every row should have. */
    missing?: string
    /** Shows only this many lines until the field is opened. */
    lines?: number
    /** Returns a message when the typed text cannot be used. */
    onSave: (text: string) => string | null
}

export default function EditableCell({ label, shown, text, align = 'left', missing, lines, onSave }: EditableCellProps) {
    const [draft, setDraft] = useState<string | null>(null)
    const [problem, setProblem] = useState<string | null>(null)
    // Closing the field also blurs it, which must not save a second time.
    const open = useRef(false)

    const start = () => {
        open.current = true
        setProblem(null)
        setDraft(text)
    }
    const close = () => {
        open.current = false
        setDraft(null)
    }
    const save = (leaving: boolean) => {
        if (!open.current || draft === null) return
        const message = draft === text ? null : onSave(draft)
        if (message && !leaving) setProblem(message)
        else close()
    }

    if (draft === null) {
        return (
            <ButtonBase
                onClick={start}
                aria-label={shown || missing ? undefined : `${label}, empty`}
                sx={{
                    display: 'block',
                    width: '100%',
                    minHeight: '1.5em',
                    verticalAlign: 'top',
                    font: 'inherit',
                    color: 'inherit',
                    textAlign: align,
                    borderRadius: '4px',
                    '&:hover, &.Mui-focusVisible': { outline: '1px solid', outlineColor: 'primary.main', outlineOffset: 3 },
                }}
            >
                {lines ? (
                    <Box
                        component="span"
                        title={shown}
                        sx={{ display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: lines, overflow: 'hidden' }}
                    >
                        {shown}
                    </Box>
                ) : (
                    shown || <Box component="span" sx={{ color: 'warning.main', textDecoration: 'underline' }}>{missing}</Box>
                )}
            </ButtonBase>
        )
    }
    return (
        <>
            <InputBase
                autoFocus
                fullWidth
                value={draft}
                error={!!problem}
                onChange={(e) => {
                    setDraft(e.target.value)
                    setProblem(null)
                }}
                onFocus={(e) => e.target.select()}
                onBlur={() => save(true)}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') save(false)
                    if (e.key === 'Escape') close()
                }}
                inputProps={{ 'aria-label': label, 'aria-invalid': !!problem, style: { textAlign: align, padding: 0 } }}
                sx={{ font: 'inherit', color: 'inherit', outline: '2px solid', outlineColor: problem ? 'error.main' : 'primary.main', outlineOffset: 3, borderRadius: '4px' }}
            />
            {problem && <Box role="alert" sx={{ mt: 0.75, fontSize: '0.75rem', color: 'error.main' }}>{problem}</Box>}
        </>
    )
}
