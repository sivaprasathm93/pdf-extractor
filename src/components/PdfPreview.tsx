/**
 * PdfPreview — draws the pages with pdf.js, straight from memory.
 *
 * The document is already unlocked, so a protected PDF does not ask for its password a
 * second time, and it works on phones, whose browsers cannot show a PDF inside a page.
 */

import { useEffect, useRef, useState } from 'react'
import { Paper, Box, IconButton, Tooltip, Typography } from '@mui/material'
import PictureAsPdfOutlinedIcon from '@mui/icons-material/PictureAsPdfOutlined'
import ZoomInRoundedIcon from '@mui/icons-material/ZoomInRounded'
import ZoomOutRoundedIcon from '@mui/icons-material/ZoomOutRounded'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs'

const ZOOMS = [1, 1.5, 2, 3]

interface PreviewPageProps {
    doc: PDFDocumentProxy
    number: number
    zoom: number
}

/** One page. It is drawn only while it is near the visible area, to save memory. */
function PreviewPage({ doc, number, zoom }: PreviewPageProps) {
    const holder = useRef<HTMLDivElement>(null)
    const [near, setNear] = useState(false)
    const [ratio, setRatio] = useState(210 / 297)

    useEffect(() => {
        const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: '600px' })
        observer.observe(holder.current!)
        return () => observer.disconnect()
    }, [])

    useEffect(() => {
        if (!near) return
        const box = holder.current!
        let task: RenderTask | undefined
        let stopped = false

        const draw = async () => {
            const page = await doc.getPage(number)
            if (stopped) return
            const size = page.getViewport({ scale: 1 })
            setRatio(size.width / size.height)
            const viewport = page.getViewport({ scale: (box.clientWidth * window.devicePixelRatio) / size.width })
            // A new canvas each time: pdf.js refuses to draw twice on one that is still in use.
            const canvas = document.createElement('canvas')
            canvas.width = Math.ceil(viewport.width)
            canvas.height = Math.ceil(viewport.height)
            canvas.style.cssText = 'display: block; width: 100%; height: 100%'
            task = page.render({ canvas, viewport })
            await task.promise
            if (!stopped) box.replaceChildren(canvas)
        }
        draw().catch((error) => {
            if (!stopped) box.textContent = `Page ${number} could not be shown (${error.message}).`
        })

        return () => {
            stopped = true
            task?.cancel()
            box.replaceChildren()
        }
    }, [doc, number, zoom, near])

    return (
        <Box
            ref={holder}
            role="img"
            aria-label={`Page ${number}`}
            sx={{ width: `${zoom * 100}%`, aspectRatio: ratio, bgcolor: '#fff', color: '#202124', mb: 1.5 }}
        />
    )
}

interface PdfPreviewProps {
    doc: PDFDocumentProxy
    isDark?: boolean
}

export default function PdfPreview({ doc, isDark = false }: PdfPreviewProps) {
    const [zoom, setZoom] = useState(0)
    const dividerColor = isDark ? '#3c4043' : '#e8eaed'

    return (
        <Paper
            elevation={0}
            className="fade-in"
            sx={{ mb: 2, overflow: 'hidden', border: `1px solid ${dividerColor}` }}
        >
            <Box
                sx={{
                    px: 2,
                    py: 0.75,
                    borderBottom: `1px solid ${dividerColor}`,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1,
                    bgcolor: isDark ? 'background.paper' : '#fff',
                }}
            >
                <PictureAsPdfOutlinedIcon sx={{ fontSize: 18, color: isDark ? '#9aa0a6' : '#5f6368' }} />
                <Typography
                    variant="subtitle2"
                    sx={{ flexGrow: 1, color: isDark ? '#e8eaed' : '#202124', fontWeight: 500 }}
                >
                    PDF Preview
                </Typography>
                <Tooltip title="Zoom out">
                    <span>
                        <IconButton size="small" aria-label="Zoom out" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}>
                            <ZoomOutRoundedIcon fontSize="small" />
                        </IconButton>
                    </span>
                </Tooltip>
                <Tooltip title="Zoom in">
                    <span>
                        <IconButton
                            size="small"
                            aria-label="Zoom in"
                            disabled={zoom === ZOOMS.length - 1}
                            onClick={() => setZoom(zoom + 1)}
                        >
                            <ZoomInRoundedIcon fontSize="small" />
                        </IconButton>
                    </span>
                </Tooltip>
            </Box>
            <Box
                tabIndex={0}
                role="region"
                aria-label="PDF pages"
                sx={{ height: 700, overflow: 'auto', p: 1.5, bgcolor: isDark ? '#202124' : '#f1f3f4' }}
            >
                {Array.from({ length: doc.numPages }, (_, i) => (
                    <PreviewPage key={i} doc={doc} number={i + 1} zoom={ZOOMS[zoom]} />
                ))}
            </Box>
        </Paper>
    )
}
