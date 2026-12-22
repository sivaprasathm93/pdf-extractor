/**
 * StartScreen — says what the app does and offers the one thing to do.
 */

import { Alert, Box, Button, Typography } from '@mui/material'
import { formatMoney } from '../statement'

const EXAMPLE: [string, string, number, number][] = [
    ['1 Nov', 'Electricity bill', -1842, 60638],
    ['2 Nov', 'Groceries', -1265.5, 59372.5],
    ['3 Nov', 'Salary', 84500, 143872.5],
    ['4 Nov', 'Home rent', -22000, 121872.5],
]

function ExampleResult() {
    return (
        <Box
            sx={{
                display: { xs: 'none', md: 'block' },
                width: '100%',
                maxWidth: 548,
                p: 3.5,
                pt: 3,
                bgcolor: 'background.paper',
                border: '1px solid',
                borderColor: 'tone.line',
                borderRadius: 1,
                fontSize: '0.9375rem',
                fontVariantNumeric: 'tabular-nums',
                '& table': { width: '100%', borderCollapse: 'collapse' },
                '& caption': { textAlign: 'left', fontSize: '0.875rem', color: 'tone.muted', pb: 1 },
                '& td': { py: 1.4, px: 0, borderBottom: '1px solid', borderColor: 'tone.line' },
            }}
        >
            <table>
                <caption>Example result</caption>
                <tbody>
                    {EXAMPLE.map(([date, details, amount, balance]) => (
                        <tr key={date}>
                            <Box component="td" sx={{ width: 76, color: 'tone.muted' }}>{date}</Box>
                            <td>{details}</td>
                            <Box component="td" align="right" sx={amount > 0 ? { color: 'success.main', fontWeight: 600 } : undefined}>
                                {amount > 0 && '+'}{formatMoney(Math.abs(amount))}
                            </Box>
                            <Box component="td" align="right" sx={{ color: 'tone.muted' }}>{formatMoney(balance)}</Box>
                        </tr>
                    ))}
                </tbody>
            </table>
            <Typography variant="h2" component="p" sx={{ mt: 2.5, color: 'success.main' }}>All 4 rows add up</Typography>
            <Typography variant="body2" sx={{ mt: 0.5, color: 'tone.soft' }}>
                {formatMoney(62480)} + {formatMoney(84500)} − {formatMoney(25107.5)} = {formatMoney(121872.5)}
            </Typography>
        </Box>
    )
}

interface StartScreenProps {
    error: string
    onChoose: () => void
}

export default function StartScreen({ error, onChoose }: StartScreenProps) {
    return (
        <Box
            sx={{
                flexGrow: 1,
                display: 'grid',
                gridTemplateColumns: { md: 'minmax(0, 1fr) minmax(0, 1fr)' },
                alignItems: 'center',
                justifyItems: { md: 'end' },
                gap: 8,
                width: '100%',
                maxWidth: 1260,
                mx: 'auto',
                px: { md: 4 },
            }}
        >
            <Box sx={{ display: 'flex', flexDirection: 'column', width: '100%', height: { xs: '100%', md: 'auto' } }}>
                <Box sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', px: { xs: 2.5, sm: 4, md: 0 }, py: { xs: 5, md: 0 } }}>
                    <Typography variant="h1" sx={{ fontSize: { xs: '2.75rem', md: '4rem' }, lineHeight: 1.12, letterSpacing: '-0.01em', maxWidth: { xs: '7.5em', md: '6.8em' } }}>
                        Turn a bank statement into Excel
                    </Typography>
                    <Typography sx={{ mt: 2.5, maxWidth: 500, fontSize: { xs: '1.0625rem', md: '1.1875rem' }, color: 'tone.soft' }}>
                        Rows are checked against the balance or the printed totals, so you can see what to trust. Locked and
                        scanned PDFs work too.
                    </Typography>
                </Box>
                <Box
                    sx={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: '12px 20px',
                        // On a phone the button stays within reach of the thumb.
                        position: { xs: 'sticky', md: 'static' },
                        bottom: 0,
                        px: { xs: 2.5, sm: 4, md: 0 },
                        py: { xs: 2.5, md: 0 },
                        mt: { md: 3 },
                        bgcolor: { xs: 'background.paper', md: 'transparent' },
                        borderTop: { xs: '1px solid', md: 0 },
                        borderColor: { xs: 'tone.line', md: 'transparent' },
                    }}
                >
                    {error && <Alert severity="error" sx={{ width: '100%' }}>{error}</Alert>}
                    <Button
                        variant="contained"
                        onClick={onChoose}
                        sx={{ minHeight: 56, px: 4, fontSize: '1.125rem', width: { xs: '100%', md: 'auto' } }}
                    >
                        Choose PDF
                    </Button>
                    <Typography sx={{ display: { xs: 'none', md: 'block' }, color: 'tone.muted' }}>
                        or drop it anywhere on this page
                    </Typography>
                    <Typography variant="body2" sx={{ width: '100%', mt: { md: 1 }, textAlign: { xs: 'center', md: 'left' }, color: 'tone.muted' }}>
                        The PDF is read on this device and is not uploaded.
                    </Typography>
                </Box>
            </Box>
            <ExampleResult />
        </Box>
    )
}
