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
import type { PageWords, Place } from '../engine/types'

const ZOOMS = [1, 1.5, 2, 3]

/** A line to point at. Orange asks for a look, blue only follows the chosen row. */
export interface Mark {
    place: Place
    tone: 'check' | 'chosen'
}

const MARKS = { check: '#FFD3A3', chosen: '#CFE0F8' }

interface StatementPageProps {
    doc: PDFDocumentProxy
    number: number
    zoom: number
    /** Size and tilt of the page, known from reading it. */
    page?: PageWords
    marks: Mark[]
}

/** One page. It is drawn only while it is near the visible area, to save memory. */
function StatementPage({ doc, number, zoom, page: read, marks }: StatementPageProps) {
    const holder = useRef<HTMLDivElement>(null)
    const picture = useRef<HTMLDivElement>(null)
    const [near, setNear] = useState(false)
    const [ratio, setRatio] = useState(read && !read.turned ? read.width / read.height : 210 / 297)

    useEffect(() => {
        const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: '600px' })
        observer.observe(holder.current!)
        return () => observer.disconnect()
    }, [])

    useEffect(() => {
        if (!near) return
        const box = picture.current!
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
            data-page={number}
            sx={{ position: 'relative', overflow: 'hidden', width: `${zoom * 100}%`, aspectRatio: ratio, bgcolor: '#fff', color: '#16202A', mb: 1.5 }}
        >
            <Box ref={picture} sx={{ position: 'absolute', inset: 0 }} />
            {read && !read.turned && (
                <Box
                    sx={{
                        position: 'absolute',
                        inset: 0,
                        // Words of a tilted scan were set straight, so the marks are tilted back.
                        transformOrigin: '0 0',
                        transform: `rotate(${read.tilt ?? 0}rad)`,
                        // The print stays readable under the colour.
                        mixBlendMode: 'multiply',
                        pointerEvents: 'none',
                    }}
                >
                    {marks.map(({ place, tone }) => (
                        <Box
                            key={tone}
                            data-mark={tone}
                            sx={{
                                position: 'absolute',
                                left: `${(100 * (place.x0 - 4)) / read.width}%`,
                                width: `${(100 * (place.x1 - place.x0 + 8)) / read.width}%`,
                                top: `${(100 * (place.top - 2)) / read.height}%`,
                                height: `${(100 * (place.bottom - place.top + 4)) / read.height}%`,
                                bgcolor: MARKS[tone],
                            }}
                        />
                    ))}
                </Box>
            )}
        </Box>
    )
}

interface StatementPaneProps {
    doc: PDFDocumentProxy
    pages: PageWords[]
    marks: Mark[]
    /** The place to bring into view. */
    show?: Place
}

export default function StatementPane({ doc, pages, marks, show }: StatementPaneProps) {
    const [zoom, setZoom] = useState(0)
    const region = useRef<HTMLDivElement>(null)

    useEffect(() => {
        const box = region.current
        const page = box?.querySelector<HTMLElement>(`[data-page="${show?.page}"]`)
        const read = show && pages[show.page - 1]
        if (!box || !page || !read || read.turned) return
        const scale = page.offsetHeight / read.height
        // offsetTop counts from the same parent for both.
        const middle = page.offsetTop - box.offsetTop + ((show.top + show.bottom) / 2) * scale
        const [from, to] = [box.scrollTop, box.scrollTop + box.clientHeight]
        // A line that is already in view should not jump.
        if (middle < from + 60 || middle > to - 60) box.scrollTop = middle - box.clientHeight / 2
        if (zoom) box.scrollLeft = ((show.x0 + show.x1) / 2) * scale - box.clientWidth / 2
    }, [show, pages, zoom])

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
            <Box ref={region} tabIndex={0} role="region" aria-label="PDF pages" sx={{ flexGrow: 1, minHeight: 0, overflow: 'auto', px: 2, pb: 0.5 }}>
                {Array.from({ length: doc.numPages }, (_, i) => (
                    <StatementPage
                        key={i}
                        doc={doc}
                        number={i + 1}
                        zoom={ZOOMS[zoom]}
                        page={pages[i]}
                        marks={marks.filter((m) => m.place.page === i + 1)}
                    />
                ))}
            </Box>
        </Box>
    )
}
