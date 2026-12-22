/**
 * StatementPane — draws the pages with pdf.js, straight from memory.
 *
 * The document is already unlocked, so a protected PDF does not ask for its password a
 * second time, and it works on phones, whose browsers cannot show a PDF inside a page.
 */

import { useEffect, useRef, useState } from 'react'
import { Box, IconButton, Typography } from '@mui/material'
import ZoomInRoundedIcon from '@mui/icons-material/ZoomInRounded'
import ZoomOutRoundedIcon from '@mui/icons-material/ZoomOutRounded'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs'

const ZOOMS = [1, 1.5, 2, 3]

interface StatementPageProps {
    doc: PDFDocumentProxy
    number: number
    zoom: number
}

/** One page. It is drawn only while it is near the visible area, to save memory. */
function StatementPage({ doc, number, zoom }: StatementPageProps) {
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
            sx={{ width: `${zoom * 100}%`, aspectRatio: ratio, bgcolor: '#fff', color: '#16202A', mb: 1.5 }}
        />
    )
}

export default function StatementPane({ doc }: { doc: PDFDocumentProxy }) {
    const [zoom, setZoom] = useState(0)

    return (
        <Box
            component="section"
            aria-label="Your statement"
            sx={{
                display: 'flex',
                flexDirection: 'column',
                minWidth: 0,
                bgcolor: 'tone.desk',
                borderRadius: 1,
                // Stays beside the rows while they scroll.
                position: { lg: 'sticky' },
                top: 16,
                height: { xs: '70dvh', lg: 'calc(100dvh - 32px)' },
            }}
        >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, pl: 2, pr: 1, py: 0.5 }}>
                <Typography variant="body2" component="h2" sx={{ flexGrow: 1, fontFamily: 'inherit', fontWeight: 600 }}>Your statement</Typography>
                <Typography variant="body2" sx={{ color: 'tone.muted' }}>
                    {doc.numPages} {doc.numPages === 1 ? 'page' : 'pages'}
                </Typography>
                <IconButton aria-label="Zoom out" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)} sx={{ width: 44, height: 44 }}>
                    <ZoomOutRoundedIcon fontSize="small" />
                </IconButton>
                <IconButton aria-label="Zoom in" disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom(zoom + 1)} sx={{ width: 44, height: 44 }}>
                    <ZoomInRoundedIcon fontSize="small" />
                </IconButton>
            </Box>
            <Box tabIndex={0} role="region" aria-label="PDF pages" sx={{ flexGrow: 1, minHeight: 0, overflow: 'auto', px: 2, pb: 0.5 }}>
                {Array.from({ length: doc.numPages }, (_, i) => (
                    <StatementPage key={i} doc={doc} number={i + 1} zoom={ZOOMS[zoom]} />
                ))}
            </Box>
        </Box>
    )
}
