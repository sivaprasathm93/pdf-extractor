import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { copyAssets } from './scripts/copy-assets.mjs'

/**
 * The built page may only talk to its own address and the counters API, and the browser
 * enforces it. 'wasm-unsafe-eval' lets WebAssembly run without allowing JavaScript eval;
 * MUI injects its styles into the page, which needs 'unsafe-inline' for styles only.
 */
const securityPolicy = (apiUrl: string): Plugin => ({
    name: 'security-policy',
    apply: 'build',
    transformIndexHtml: () => {
        const api = /^https?:/.test(apiUrl) ? ` ${new URL(apiUrl).origin}` : ''
        const content = [
            "default-src 'none'",
            "script-src 'self' 'wasm-unsafe-eval'",
            "worker-src 'self' blob:",
            `connect-src 'self'${api}`,
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
            "font-src 'self' data: blob: https://fonts.gstatic.com",
            "img-src 'self' data: blob:",
            "base-uri 'none'",
            "form-action 'none'",
        ].join('; ')
        return [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content }, injectTo: 'head-prepend' }]
    },
})

const readerAssets = (): Plugin => ({ name: 'reader-assets', config: () => copyAssets() })

export default defineConfig(({ mode }) => ({
    plugins: [
        react(),
        // The unit tests read these from node_modules, and may run during a build.
        mode !== 'test' && readerAssets(),
        securityPolicy(loadEnv(mode, process.cwd(), 'VITE_').VITE_API_URL ?? 'http://localhost:5000/api'),
    ],
    build: { target: 'es2022', modulePreload: { polyfill: false }, chunkSizeWarningLimit: 1200 },
}))
