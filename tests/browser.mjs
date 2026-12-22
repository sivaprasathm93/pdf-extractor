// Drives the production build in an installed browser (Edge or Chrome). The Flask API is
// replaced by a stand-in, so no counter moves. Run `npm run build` first.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const OUT = 'tests/output'
mkdirSync(OUT, { recursive: true })
const fixture = (name) => `tests/fixtures/${name}.pdf`
const expected = (name) => JSON.parse(readFileSync(`tests/fixtures/${name}.json`, 'utf8'))

const PORT = 4318
const API = 'http://localhost:5000/api/'
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'error' })
const base = `http://localhost:${PORT}/`
let browser
for (const channel of ['msedge', 'chrome']) {
    try {
        browser = await chromium.launch({ channel })
        break
    } catch {
        /* try the next one */
    }
}
assert(browser, 'Edge or Chrome is needed for this test')

const stats = { page_visit: 1, extract_click: 1, export_click: 1, preview_click: 1 }

/** Opens the page, records its requests and stands in for the API so nothing real is counted. */
async function open(options = {}) {
    const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1360, height: 900 }, ...options })
    const sent = []
    const problems = []
    const page = await context.newPage()
    let answer = { error: 'not expected' }
    await context.route(`${API}**`, (route) => {
        const request = route.request()
        if (request.method() !== 'OPTIONS') sent.push({ url: request.url(), body: request.postData() ?? '' })
        const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
        return route.fulfill({ headers, json: request.url().endsWith('/track') ? { success: true, stats } : answer })
    })
    await context.route('https://fonts.googleapis.com/**', (route) => route.fulfill({ contentType: 'text/css', body: '' }))
    const outside = []
    context.on('request', (r) => {
        const local = [base, API, 'blob:', 'data:', 'https://fonts.googleapis.com/', 'edge:', 'chrome:'].some((start) => r.url().startsWith(start))
        if (!local) outside.push(r.url())
    })
    page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(m.text()))
    page.on('pageerror', (e) => problems.push(String(e)))
    await page.goto(base)
    return {
        page,
        sent,
        problems,
        answerWith: (value) => (answer = value),
        /** The counters are the only thing that may leave the page. */
        check() {
            for (const { url, body } of sent) {
                assert.equal(url, `${API}track`)
                assert.match(body, /^\{"event":"[a-z_]+"\}$/)
            }
            assert.deepEqual(outside, [], 'no other site is contacted')
            assert.deepEqual(problems, [], 'no console problems')
        },
    }
}

const button = (page, name) => page.getByRole('button', { name, exact: true })
const verdict = (page) => page.getByRole('status').filter({ hasText: /rows|No transactions/ })
const rowsOf = (page) =>
    page.locator('tbody tr').evaluateAll((list) => list.map((tr) => Object.fromEntries([...tr.children].map((c) => [c.dataset.kind, c.innerText.trim()]))))
const number = (s) => (s ? Number(s.replaceAll(',', '')) : null)

async function choose(page, name) {
    await page.setInputFiles('input[type=file]', fixture(name))
}
async function extract(page, name) {
    await choose(page, name)
    await button(page, 'Extract Data').click()
}
async function saveAs(page, name, file) {
    const [download] = await Promise.all([page.waitForEvent('download'), button(page, name).click()])
    await download.saveAs(`${OUT}/${file}`)
    return download.suggestedFilename()
}
function sameFigures(rows, want) {
    assert.equal(rows.length, want.length)
    rows.forEach((row, i) => assert.deepEqual([number(row.debit), number(row.credit), number(row.balance)], [want[i].debit, want[i].credit, want[i].balance], `row ${i}`))
}

const scenarios = {
    async 'a card statement is read, previewed and exported without leaving the page'() {
        const { page, check } = await open({ timezoneId: 'Asia/Kolkata' })
        await page.screenshot({ path: `${OUT}/start.png` })
        await extract(page, 'hdfc-card')
        await verdict(page).waitFor()
        assert.equal(await verdict(page).innerText(), 'All 44 rows add up')
        sameFigures(await rowsOf(page), expected('hdfc-card').rows)
        await page.screenshot({ path: `${OUT}/hdfc-card.png` })
        assert.equal(await saveAs(page, 'Export Excel', 'hdfc-card.xlsx'), 'hdfc-card.xlsx')
        assert.equal(await saveAs(page, 'CSV', 'hdfc-card.csv'), 'hdfc-card.csv')
        await page.getByText('Something read wrongly?').click()
        await saveAs(page, 'Save a layout report', 'layout-report.txt')
        await button(page, 'Preview PDF').click()
        await page.locator('[aria-label="Page 1"] canvas').waitFor()
        await button(page, 'Zoom in').click()
        await page.locator('[aria-label="Page 1"] canvas').waitFor()
        await page.screenshot({ path: `${OUT}/preview.png`, fullPage: true })
        check()
    },

    async 'a bank statement in the dark theme'() {
        const { page, check } = await open({ timezoneId: 'America/Los_Angeles', colorScheme: 'dark' })
        await extract(page, 'hdfc-account')
        await verdict(page).waitFor()
        assert.equal(await verdict(page).innerText(), '45 of 46 rows add up')
        sameFigures(await rowsOf(page), expected('hdfc-account').rows)
        await page.screenshot({ path: `${OUT}/dark.png` })
        await saveAs(page, 'Export Excel', 'hdfc-account.xlsx')
        // Reading a second statement and going back must not mix them up.
        await extract(page, 'kotak-account')
        await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 40)
        sameFigures(await rowsOf(page), expected('kotak-account').rows)
        check()
    },

    async 'a protected file asks once and then stays unlocked'() {
        const { page, check } = await open()
        await extract(page, 'password')
        const field = page.getByRole('dialog').getByLabel('PDF Password')
        await field.fill('wrong')
        await field.press('Enter')
        await page.getByText('Incorrect password. Please try again.').waitFor()
        await field.fill('test1234')
        await field.press('Enter')
        await verdict(page).waitFor()
        await page.getByRole('dialog').waitFor({ state: 'detached' })
        assert.equal(await verdict(page).innerText(), '11 of 12 rows add up')
        await button(page, 'Preview PDF').click()
        await page.locator('[aria-label="Page 1"] canvas').waitFor()
        assert.equal(await page.getByRole('dialog').count(), 0)
        // Removing the file closes the preview; the reader must still work afterwards.
        await button(page, 'Remove file').click()
        await page.getByText('No file selected').waitFor()
        await extract(page, 'password')
        await page.getByRole('dialog').waitFor()
        await button(page, 'Cancel').click()
        await extract(page, 'tampered')
        await verdict(page).waitFor()
        check()
    },

    async 'corrections rerun the balance check'() {
        const { page, check } = await open()
        await extract(page, 'tampered')
        await verdict(page).waitFor()
        assert.equal(await verdict(page).innerText(), '2 of 20 rows need checking')
        await button(page, 'Show next').click()
        await page.screenshot({ path: `${OUT}/flagged.png` })
        const row = page.locator('tr[data-flagged]').first()
        const should = (await row.innerText()).match(/should be ([\d.]+)/)[1]
        const balance = row.locator('[data-kind=balance]')
        await balance.getByRole('button').click()
        await page.keyboard.type('abc')
        await page.keyboard.press('Enter')
        await page.getByText('Type an amount such as 1,250.00.').waitFor()
        await page.keyboard.press('Control+A')
        await page.keyboard.type(should)
        await page.keyboard.press('Enter')
        await page.getByText('All 20 rows add up').waitFor()
        await page.getByRole('button', { name: /^Remove the row/ }).nth(4).click()
        await page.getByText('1 of 19 rows needs checking').waitFor()
        // Change a column's meaning, which reads the statement again.
        page.on('dialog', (d) => d.accept())
        await page.getByText('Something read wrongly?').click()
        await page.locator('select').nth(1).selectOption('ignore')
        await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 20)
        assert.equal((await rowsOf(page)).every((r) => !r.text), true)
        await button(page, 'Undo all my changes').click()
        await page.getByText('2 of 20 rows need checking').waitFor()
        assert.equal((await rowsOf(page)).every((r) => r.text), true)
        check()
    },

    async 'a tilted and noisy scan is read with OCR'() {
        const { page, check } = await open()
        await extract(page, 'scanned-tilted')
        await verdict(page).waitFor({ timeout: 80_000 })
        sameFigures(await rowsOf(page), expected('scanned-tilted').rows)
        check()
    },

    async 'the server reader is used only when asked'() {
        const { page, sent, answerWith } = await open()
        answerWith({
            success: true,
            data: [
                { date: '01/01/2026', details: 'UPI-ONE', cheque: '', debit: '100.00', credit: '', balance: '900.00' },
                { date: '15/01/2026', details: 'UPI-TWO', cheque: '', debit: '', credit: '50.00', balance: '950.00' },
            ],
        })
        await extract(page, 'tampered')
        await verdict(page).waitFor()
        assert.equal(sent.filter((r) => r.url.endsWith('/upload')).length, 0)
        await page.getByText('Something read wrongly?').click()
        await button(page, 'Upload it to the server reader').click()
        await page.getByText('1 of 2 rows add up').waitFor()
        assert.equal(sent.filter((r) => r.url.endsWith('/upload')).length, 1)
    },

    async 'a file can be dropped, and bad files are explained on a phone'() {
        const { page, problems } = await open({ viewport: { width: 375, height: 812 } })
        await page.setInputFiles('input[type=file]', { name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') })
        await button(page, 'Extract Data').click()
        await page.getByText(/not a readable PDF/).waitFor()
        const bytes = readFileSync(fixture('tampered')).toString('base64')
        const dataTransfer = await page.evaluateHandle((b64) => {
            const t = new DataTransfer()
            t.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'dropped.pdf', { type: 'application/pdf' }))
            return t
        }, bytes)
        await page.dispatchEvent('main, .MuiContainer-root', 'dragover', { dataTransfer })
        await page.dispatchEvent('main, .MuiContainer-root', 'drop', { dataTransfer })
        await page.getByText('dropped.pdf').first().waitFor()
        await button(page, 'Extract Data').click()
        await verdict(page).waitFor()
        await page.screenshot({ path: `${OUT}/phone.png`, fullPage: true })
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no sideways page scroll')
        assert.deepEqual(problems, [])
    },

    async 'the page and its workers cannot reach other sites'() {
        const { page } = await open()
        await extract(page, 'tampered')
        await verdict(page).waitFor()
        const attempt = async (url) => {
            try {
                await fetch(url, { method: 'POST', body: 'x', mode: 'no-cors' })
                return 'sent'
            } catch {
                return 'blocked'
            }
        }
        assert.equal(await page.evaluate(attempt, 'https://example.com/leak'), 'blocked')
        assert.equal(page.workers().length > 0, true)
        for (const worker of page.workers()) assert.equal(await worker.evaluate(attempt, 'https://example.com/leak'), 'blocked')
    },
}

const results = await Promise.allSettled(Object.values(scenarios).map((run) => run()))
let failed = 0
Object.keys(scenarios).forEach((name, i) => {
    const r = results[i]
    if (r.status === 'rejected') failed++
    console.log(`${r.status === 'fulfilled' ? 'ok  ' : 'FAIL'} ${name}${r.status === 'rejected' ? `\n     ${r.reason.stack}` : ''}`)
})
await browser.close()
await server.close()
process.exit(failed ? 1 : 0)
