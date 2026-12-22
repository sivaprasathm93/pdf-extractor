/**
 * StatementLine — the printed line of one entry, cut out of its page.
 *
 * A whole line is too wide to read on a phone, so there it is cut in two at the widest gap
 * between words and shown as two lines.
 */

import { useEffect, useMemo, useRef } from 'react'
import { Box, useMediaQuery, useTheme } from '@mui/material'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PageWords, Place } from '../engine/types'

interface StatementLineProps {
    doc: PDFDocumentProxy
    page: PageWords
    place: Place
}

/** Middle of the widest gap in the central part of the line, or null when there is none. */
function middleGap(page: PageWords, { x0, x1, top, bottom }: Place): number | null {
    const words = page.words.filter((w) => w.y > top && w.y < bottom).sort((a, b) => a.x0 - b.x0)
    let best = { size: 6, at: null as number | null }
    let edge = x0
    for (const w of words) {
        const at = (edge + w.x0) / 2
        const central = at > x0 + (x1 - x0) * 0.3 && at < x0 + (x1 - x0) * 0.75
        if (central && w.x0 - edge > best.size) best = { size: w.x0 - edge, at }
        edge = Math.max(edge, w.x1)
    }
    return best.at
}

interface Area {
    x: number
    y: number
    width: number
    height: number
}

function Strip({ doc, page, area, share }: { doc: PDFDocumentProxy; page: number; area: Area; share: number }) {
    const canvas = useRef<HTMLCanvasElement>(null)

    useEffect(() => {
        let task: RenderTask | undefined
        let stopped = false
        const draw = async () => {
            const source = await doc.getPage(page)
            if (stopped || !canvas.current) return
            const scale = 1200 / area.width
            const viewport = source.getViewport({ scale, offsetX: -area.x * scale, offsetY: -area.y * scale })
            canvas.current.width = 1200
            canvas.current.height = Math.ceil(area.height * scale)
            task = source.render({ canvas: canvas.current, viewport })
            await task.promise
        }
        // The rest of the card says the same in words, so a failure needs no message.
        draw().catch(() => {})
        return () => {
            stopped = true
            task?.cancel()
        }
    }, [doc, page, area])

    return <Box component="canvas" ref={canvas} sx={{ display: 'block', width: `${share * 100}%`, ml: 'auto' }} />
}

export default function StatementLine({ doc, page, place }: StatementLineProps) {
    const small = useMediaQuery(useTheme().breakpoints.down('sm'))
    const areas = useMemo((): Area[] => {
        // The band starts a little outside the text. A tilted scan needs more room around it.
        const margin = 5 + Math.abs(page.tilt ?? 0) * page.width
        const y = Math.max(0, place.top - margin)
        const height = Math.min(place.bottom - place.top, 60) + 2 * margin
        const gap = small ? middleGap(page, place) : null
        const ends = [place.x0 - margin, ...(gap === null ? [] : [gap]), place.x1 + margin]
        return ends.slice(1).map((x, i) => ({ x: ends[i], y, width: x - ends[i], height }))
    }, [page, place, small])

    const widest = Math.max(...areas.map((a) => a.width))
    return (
        <Box sx={{ mt: 1.5 }}>
            <Box sx={{ mb: 0.5, fontSize: '0.875rem', color: 'tone.muted' }}>On your statement</Box>
            <Box role="img" aria-label="The printed line" sx={{ bgcolor: '#fff', borderRadius: 0.5, overflow: 'hidden' }}>
                {/* The narrower half stays narrower, so the print has one size. */}
                {/* A new canvas for each strip: pdf.js refuses to draw twice on one that is in use. */}
                {areas.map((area) => <Strip key={`${place.page} ${area.x} ${area.y} ${area.width}`} doc={doc} page={place.page} area={area} share={area.width / widest} />)}
            </Box>
        </Box>
    )
}
