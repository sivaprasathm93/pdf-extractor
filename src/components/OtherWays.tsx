/**
 * OtherWays — what is left to try when a statement was read wrongly or not at all.
 */

import { Box, Button, Typography } from '@mui/material'
import type { Statement } from '../statement'

export interface OtherWaysProps {
    statement: Statement
    onReadAsPictures: () => void
    onSaveReport: () => void
    onUseServer: () => void
    /** Offered where the columns are not on screen yet. */
    onSetColumns?: () => void
}

export default function OtherWays({ statement, onReadAsPictures, onSaveReport, onUseServer, onSetColumns }: OtherWaysProps) {
    const { pages, result } = statement
    const nothingRead = !result.transactions.length
    const ways = [
        ...(pages.some((p) => !p.ocr)
            ? [{
                  title: 'Read the pages as pictures',
                  text: 'Helps when the text inside the PDF is jumbled. It is slower, and still happens on this device.',
                  action: 'Read as pictures',
                  run: onReadAsPictures,
              }]
            : []),
        ...(onSetColumns && result.columns.length
            ? [{
                  title: 'Say what is in each column',
                  text: 'Helps when a table was found but its columns were taken for something else.',
                  action: 'Set the columns',
                  run: onSetColumns,
              }]
            : []),
        {
            title: 'Save a layout report',
            text: 'Lists where text sits on each page, with names and numbers hidden, so the reader can be improved. It is saved here and sent nowhere.',
            action: 'Save report',
            run: onSaveReport,
        },
        {
            title: 'Upload it to the server reader',
            text: 'Sends the PDF and its password to the server. The file stays there for at least 30 minutes, until the next upload by anyone clears it.',
            action: 'Upload PDF',
            run: onUseServer,
        },
    ]
    return (
        <Box component="section" aria-labelledby="other-ways">
            <Typography variant="h2" id="other-ways" sx={{ mb: 1.5 }}>{nothingRead ? 'What you can try' : 'Still wrong?'}</Typography>
            {ways.map(({ title, text, action, run }) => (
                <Box
                    key={title}
                    sx={{
                        display: 'flex',
                        flexDirection: { xs: 'column', sm: 'row' },
                        alignItems: { xs: 'stretch', sm: 'center' },
                        justifyContent: 'space-between',
                        gap: { xs: 1.5, sm: 4 },
                        py: 2.25,
                        borderTop: '1px solid',
                        borderColor: 'tone.line',
                    }}
                >
                    <Box sx={{ maxWidth: 660 }}>
                        <Typography component="h3" sx={{ fontWeight: 600 }}>{title}</Typography>
                        <Typography sx={{ color: 'tone.soft' }}>{text}</Typography>
                    </Box>
                    {/* The likeliest help stands out only when there is no table at all. */}
                    <Button variant={nothingRead && run === onReadAsPictures ? 'contained' : 'outlined'} onClick={run} sx={{ flexShrink: 0 }}>{action}</Button>
                </Box>
            ))}
        </Box>
    )
}
