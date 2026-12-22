import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { createWorker, OEM, PSM } from 'tesseract.js'
import { ocrToWords } from '../engine/ocr-words'
import type { Word } from '../engine/types'

const DPI = 300
const MAX_SIDE = 4200

/** Starts Tesseract from this site's own files. The model is never fetched from a CDN. */
export async function startOcr(base: string) {
    const worker = await createWorker('eng', OEM.LSTM_ONLY, {
        workerPath: `${base}/worker.min.js`,
        corePath: base,
        langPath: base,
        // As for pdf.js: a blob worker inherits the page's security policy.
        workerBlobURL: true,
        cacheMethod: 'none',
    })
    // Treats the page as one block, so that table columns stay on shared lines.
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: '1' })
    let stopped = false

    return {
        async read(page: PDFPageProxy): Promise<{ words: Word[]; width: number; height: number }> {
            const size = page.getViewport({ scale: 1 })
            const scale = Math.min(DPI / 72, MAX_SIDE / Math.max(size.width, size.height))
            const viewport = page.getViewport({ scale })
            const canvas = document.createElement('canvas')
            canvas.width = Math.ceil(viewport.width)
            canvas.height = Math.ceil(viewport.height)
            await page.render({ canvas, viewport }).promise
            // Given a canvas, Tesseract would convert it itself, and stopping it meanwhile makes
            // it fail outside any promise. Given bytes, it starts at once.
            const picture = await new Promise<Blob | null>((done) => canvas.toBlob(done))
            canvas.width = canvas.height = 0
            if (!picture) throw new Error('the page is too large to read as a picture')
            const bytes = new Uint8Array(await picture.arrayBuffer())
            if (stopped) throw new Error('stopped')
            const { data } = await worker.recognize(bytes as unknown as Blob, {}, { blocks: true, text: false })
            const lines = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines))
            return { words: ocrToWords(lines, scale), width: size.width, height: size.height }
        },
        stop() {
            stopped = true
            return worker.terminate()
        },
    }
}
