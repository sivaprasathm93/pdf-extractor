import { readFile } from 'node:fs/promises'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { itemsToWords, type TextItem } from '../src/engine/pdf-items'
import type { PageWords } from '../src/engine/types'

/** Reads a fixture in Node through the same conversion the browser uses. */
export async function readPdf(name: string, password?: string): Promise<PageWords[]> {
    const data = new Uint8Array(await readFile(new URL(`./fixtures/${name}.pdf`, import.meta.url)))
    const task = getDocument({
        data,
        password,
        verbosity: 0,
        standardFontDataUrl: new URL('../node_modules/pdfjs-dist/standard_fonts/', import.meta.url).href.replace('file:///', ''),
    })
    const doc = await task.promise
    const pages: PageWords[] = []
    for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n)
        const content = await page.getTextContent()
        const { styles } = content as { styles: Record<string, { fontFamily: string }> }
        pages.push({
            page: n,
            ...itemsToWords(
                content.items as TextItem[],
                page.getViewport({ scale: 1 }),
                (f) => styles[f]?.fontFamily === 'monospace',
            ),
        })
    }
    await task.destroy()
    return pages
}
