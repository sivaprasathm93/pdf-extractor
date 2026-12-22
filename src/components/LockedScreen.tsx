/**
 * LockedScreen — asks for the password, and only when the PDF needs one.
 */

import { Box, Button, InputBase, Typography } from '@mui/material'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import MessageCard from './MessageCard'

interface LockedScreenProps {
    /** The last password was not the right one. */
    wrong: boolean
    busy: boolean
    onUnlock: (password: string) => void
    onChooseAnother: () => void
}

export default function LockedScreen({ wrong, busy, onUnlock, onChooseAnother }: LockedScreenProps) {
    const [password, setPassword] = useState('')
    const [visible, setVisible] = useState(false)
    const [missing, setMissing] = useState(false)
    /** Typing hides the message about the previous try. */
    const [changed, setChanged] = useState(false)
    const field = useRef<HTMLInputElement>(null)
    const message = missing
        ? 'Enter the password first.'
        : wrong && !changed && !busy
          ? 'That password did not open the PDF. Check capital letters and try again.'
          : ''

    useEffect(() => {
        if (!busy) field.current?.focus()
    }, [busy])

    const submit = (e: FormEvent) => {
        e.preventDefault()
        if (busy) return
        setMissing(!password)
        setChanged(false)
        if (password) onUnlock(password)
        else field.current?.focus()
    }

    return (
        <MessageCard>
            <form onSubmit={submit} noValidate>
                <Typography variant="h1">This statement is locked</Typography>
                <Typography sx={{ mt: 1, mb: 2.5, color: 'tone.soft' }}>
                    Enter its password to read it. The email from your bank usually explains what it is.
                </Typography>
                <Box component="label" htmlFor="pdf-password" sx={{ display: 'block', mb: 0.75, fontWeight: 500 }}>
                    PDF password
                </Box>
                <Box sx={{ display: 'flex', gap: 1 }}>
                    <InputBase
                        id="pdf-password"
                        inputRef={field}
                        type={visible ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => {
                            setPassword(e.target.value)
                            setMissing(false)
                            setChanged(true)
                        }}
                        inputProps={{
                            // It opens one file, so a password manager has no use for it.
                            autoComplete: 'off',
                            autoCapitalize: 'none',
                            spellCheck: false,
                            'aria-invalid': !!message,
                            'aria-describedby': message ? 'pdf-password-problem' : undefined,
                        }}
                        sx={{
                            flexGrow: 1,
                            minWidth: 0,
                            minHeight: 48,
                            px: 1.75,
                            border: '1px solid',
                            borderColor: message ? 'warning.main' : 'tone.control',
                            borderRadius: 1,
                            '&.Mui-focused': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -1 },
                        }}
                    />
                    <Button
                        variant="outlined"
                        aria-label={visible ? 'Hide the password' : 'Show the password'}
                        onClick={() => setVisible(!visible)}
                    >
                        {visible ? 'Hide' : 'Show'}
                    </Button>
                </Box>
                <Box id="pdf-password-problem" role="alert" sx={{ color: 'warning.main', fontWeight: 500, fontSize: '0.9375rem', '&:not(:empty)': { mt: 1 } }}>
                    {message}
                </Box>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, mt: 2.5 }}>
                    <Button type="submit" variant="contained" aria-disabled={busy}>{busy ? 'Unlocking' : 'Unlock and read'}</Button>
                    <Button variant="outlined" onClick={onChooseAnother}>Choose another PDF</Button>
                </Box>
                <Typography variant="body2" sx={{ mt: 2.5, color: 'tone.muted' }}>
                    The password is used on this device and is not saved.
                </Typography>
            </form>
        </MessageCard>
    )
}
