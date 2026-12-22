// Copies everything pdf.js and Tesseract load at run time into public/vendor.
// By default both can fetch these files from a CDN. Serving them from this site means a
// statement can be read without contacting anyone else. vite.config.ts calls this, so it
// also runs when a host starts Vite directly, as Vercel does.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const modules = join(root, 'node_modules')
const out = join(root, 'public/vendor')
const version = (name) => JSON.parse(readFileSync(join(modules, name, 'package.json'), 'utf8')).version

export function copyAssets() {
    const packages = ['pdfjs-dist', 'tesseract.js', 'tesseract.js-core', '@tesseract.js-data/eng']
    const stamp = packages.map((name) => `${name}@${version(name)}`).join('\n')
    const stampFile = join(out, 'versions.txt')
    if (existsSync(stampFile) && readFileSync(stampFile, 'utf8') === stamp) return

    rmSync(out, { recursive: true, force: true })
    mkdirSync(join(out, 'tesseract'), { recursive: true })
    for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
        cpSync(join(modules, 'pdfjs-dist', dir), join(out, 'pdfjs', dir), { recursive: true })
    }
    cpSync(join(modules, 'tesseract.js/dist/worker.min.js'), join(out, 'tesseract/worker.min.js'))
    for (const variant of ['', '-simd', '-relaxedsimd']) {
        const file = `tesseract-core${variant}-lstm.wasm.js`
        cpSync(join(modules, 'tesseract.js-core', file), join(out, 'tesseract', file))
    }
    cpSync(join(modules, '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'), join(out, 'tesseract/eng.traineddata.gz'))
    writeFileSync(stampFile, stamp)
}
