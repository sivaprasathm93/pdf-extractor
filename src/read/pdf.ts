import {
    getDocument,
    PasswordException,
    PasswordResponses,
    PDFWorker,
    type PDFDocumentProxy,
    type PDFPageProxy,
} from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { itemsToWords, needsOcr, type TextItem } from '../engine/pdf-items'
import type { PageWords } from '../engine/types'
import type { Progress } from '../types'

const vendor = new URL(`${import.meta.env.BASE_URL}vendor/`, location.href).href

export interface ReadOptions {
    onProgress: (progress: Progress) => void
    /** Stops the reading. The promise then rejects with the signal's reason. */
    signal: AbortSignal
    /** Reads every page as a picture, even if it has its own text. */
    forceOcr?: boolean
}

/** The file is locked. `wrong` tells a rejected password from a missing one. */
export class PasswordNeeded extends Error {
    name = 'PasswordNeeded'
    constructor(readonly wrong: boolean) {
        super(wrong ? 'The password is wrong.' : 'The PDF is locked.')
    }
}

let shared: PDFWorker | null = null

/**
 * One worker serves the reader and the preview, so closing one document must not stop it.
 *
 * A worker started from a normal URL follows its own response headers, not this page's
 * security policy. Starting it from a blob makes it inherit the policy, so the ban on
 * outside connections holds in the worker too.
 */
function sharedWorker(): PDFWorker {
    if (!shared) {
        const source = `import ${JSON.stringify(new URL(workerUrl, location.href).href)};`
        const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
        // The published types say `null` where pdf.js takes a Worker.
        shared = new PDFWorker({ port: new Worker(url, { type: 'module' }) as unknown as null, verbosity: 0 })
    }
    return shared
}

/** Opens a PDF in memory. The caller closes it with `closePdf`. */
export async function openPdf(data: ArrayBuffer, password = ''): Promise<PDFDocumentProxy> {
    const task = getDocument({
        // pdf.js hands the buffer to its worker, so it gets a copy.
        data: new Uint8Array(data.slice(0)),
        password: password || undefined,
        worker: sharedWorker(),
        verbosity: 0,
        cMapUrl: `${vendor}pdfjs/cmaps/`,
        cMapPacked: true,
        standardFontDataUrl: `${vendor}pdfjs/standard_fonts/`,
        wasmUrl: `${vendor}pdfjs/wasm/`,
        iccUrl: `${vendor}pdfjs/iccs/`,
        disableWorkerRendering: true,
    })
    try {
        return await task.promise
    } catch (error) {
        await task.destroy()
        if (error instanceof PasswordException) throw new PasswordNeeded(error.code === PasswordResponses.INCORRECT_PASSWORD)
        throw error
    }
}

export const closePdf = (doc: PDFDocumentProxy) => doc.loadingTask.destroy()

/** Reads the words of every page. Pages without usable text are read as pictures. */
export async function readPages(doc: PDFDocumentProxy, { onProgress, signal, forceOcr }: ReadOptions): Promise<PageWords[]> {
    const pages: PageWords[] = []
    const pictures: number[] = []
    for (let n = 1; n <= doc.numPages; n++) {
        signal.throwIfAborted()
        onProgress({ message: `Reading page ${n} of ${doc.numPages}`, done: (n - 1) / doc.numPages })
        const page = await doc.getPage(n)
        const content = await page.getTextContent()
        const styles = content.styles as unknown as Record<string, { fontFamily: string }>
        const read = itemsToWords(
            content.items as TextItem[],
            page.getViewport({ scale: 1 }),
            (f) => styles[f]?.fontFamily === 'monospace',
        )
        pages.push({ page: n, ...read })
        if (forceOcr || (needsOcr(read.words) && (await hasContent(page)))) pictures.push(n)
        page.cleanup()
    }
    signal.throwIfAborted()
    if (pictures.length) await readPictures(doc, pages, pictures, onProgress, signal)
    return pages
}

async function readPictures(
    doc: PDFDocumentProxy,
    pages: PageWords[],
    pictures: number[],
    onProgress: ReadOptions['onProgress'],
    signal: AbortSignal,
) {
    onProgress({ message: 'Getting ready to read the scan', done: null, scan: true })
    // A stopped Tesseract worker never answers, so waiting for it alone would hang for good.
    const stopped = new Promise<never>((_, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
    )
    stopped.catch(() => {})
    const { startOcr } = await import('./ocr')
    const starting = startOcr(`${vendor}tesseract`)
    try {
        const ocr = await Promise.race([starting, stopped])
        for (const [i, n] of pictures.entries()) {
            signal.throwIfAborted()
            onProgress({ message: `Reading page ${n} of ${doc.numPages}`, done: i ? i / pictures.length : null, scan: true })
            const page = await doc.getPage(n)
            pages[n - 1] = { page: n, ...(await Promise.race([ocr.read(page), stopped])), ocr: true }
            page.cleanup()
        }
    } finally {
        void starting.then((ocr) => ocr.stop(), () => {})
    }
}

/** Skips OCR on pages that are simply blank. */
async function hasContent(page: PDFPageProxy): Promise<boolean> {
    return (await page.getOperatorList()).fnArray.length > 4
}
