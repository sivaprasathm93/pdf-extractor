/**
 * The look of the app: a cool grey desk, white paper and one blue for actions.
 * Orange means "check this" and nothing else, so doubt is easy to spot.
 */

import { createTheme } from '@mui/material'

/** Colours beyond MUI's own. Use them in sx as 'tone.muted' and so on. */
interface Tone {
    /** Text one step quieter than the main text. */
    soft: string
    muted: string
    line: string
    rowLine: string
    head: string
    /** Border of buttons and fields. */
    control: string
    /** Behind the pages of the statement. */
    desk: string
    selected: string
    checkTint: string
    checkLine: string
}

declare module '@mui/material/styles' {
    interface Palette { tone: Tone }
    interface PaletteOptions { tone: Tone }
}

export const DISPLAY = "'Anek Latin Variable', 'Segoe UI', sans-serif"
const TEXT = "'IBM Plex Sans Variable', 'Segoe UI', sans-serif"

const LIGHT = {
    primary: { main: '#1B4F9C', dark: '#123A75', contrastText: '#FFFFFF' },
    warning: { main: '#9A3D00' },
    error: { main: '#9A3D00' },
    success: { main: '#0B6347' },
    background: { default: '#EEF2F5', paper: '#FFFFFF' },
    text: { primary: '#16202A', secondary: '#384653' },
    divider: '#D5DDE4',
    tone: {
        soft: '#384653',
        muted: '#52606D',
        line: '#D5DDE4',
        rowLine: '#E1E7EC',
        head: '#F6F8FA',
        control: '#7C8B99',
        desk: '#D9E0E6',
        selected: '#E4ECF8',
        checkTint: '#FFF0E0',
        checkLine: '#E0A56B',
    },
}

const DARK: typeof LIGHT = {
    primary: { main: '#9CC2F5', dark: '#BDD7FA', contrastText: '#0F1A27' },
    warning: { main: '#FFB580' },
    error: { main: '#FFB580' },
    success: { main: '#74D3A8' },
    background: { default: '#111921', paper: '#1A242E' },
    text: { primary: '#E9EEF3', secondary: '#C3CED8' },
    divider: '#30404E',
    tone: {
        soft: '#C3CED8',
        muted: '#A1AFBC',
        line: '#30404E',
        rowLine: '#283541',
        head: '#212D38',
        control: '#708294',
        desk: '#0B1117',
        selected: '#263A54',
        checkTint: '#3A2A1B',
        checkLine: '#92623A',
    },
}

export const getTheme = (mode: 'light' | 'dark') => {
    const colours = mode === 'light' ? LIGHT : DARK
    const heading = { fontFamily: DISPLAY, fontWeight: 600, lineHeight: 1.15 }
    return createTheme({
        palette: { mode, ...colours },
        shape: { borderRadius: 6 },
        typography: {
            fontFamily: TEXT,
            h1: { ...heading, fontSize: '2.25rem' },
            h2: { ...heading, fontSize: '1.5rem' },
            body1: { fontSize: '1rem', lineHeight: 1.5 },
            body2: { fontSize: '0.9375rem', lineHeight: 1.5 },
            caption: { fontSize: '0.875rem', lineHeight: 1.4 },
            button: { textTransform: 'none', fontSize: '1rem', fontWeight: 500 },
        },
        components: {
            MuiButton: {
                defaultProps: { disableElevation: true },
                styleOverrides: {
                    root: { minHeight: 48, padding: '0 20px', lineHeight: 1.3 },
                    contained: { fontWeight: 600, padding: '0 24px' },
                    outlined: {
                        borderColor: colours.tone.control,
                        color: colours.text.primary,
                        backgroundColor: colours.background.paper,
                        '&:hover': { borderColor: colours.text.primary, backgroundColor: colours.tone.head },
                    },
                    // A quiet action reads as a link.
                    text: {
                        minHeight: 44,
                        padding: '0 8px',
                        fontSize: '0.9375rem',
                        textDecoration: 'underline',
                        textUnderlineOffset: 3,
                        '&:hover': { textDecoration: 'underline', textDecorationThickness: 2, backgroundColor: 'transparent' },
                    },
                },
            },
            MuiButtonBase: {
                defaultProps: { disableRipple: true },
                styleOverrides: {
                    root: { '&.Mui-focusVisible': { outline: `3px solid ${colours.primary.main}`, outlineOffset: 2 } },
                },
            },
            MuiToggleButton: {
                styleOverrides: {
                    root: {
                        minHeight: 44,
                        padding: '0 18px',
                        fontSize: '0.9375rem',
                        lineHeight: 1.2,
                        color: colours.text.primary,
                        borderColor: colours.tone.control,
                        backgroundColor: colours.background.paper,
                        '&:hover': { backgroundColor: colours.tone.head },
                        '&.Mui-selected, &.Mui-selected:hover': {
                            fontWeight: 600,
                            color: colours.background.paper,
                            backgroundColor: colours.text.primary,
                        },
                    },
                },
            },
            MuiIconButton: { styleOverrides: { root: { color: colours.tone.muted, borderRadius: 6 } } },
            MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
            MuiTableCell: { styleOverrides: { root: { borderColor: colours.tone.rowLine, padding: '9px 10px' } } },
        },
    })
}
