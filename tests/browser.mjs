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

const stats = { page_visit: 1250, extract_click: 1, export_click: 0, preview_click: 1 }

/** Opens the page, records its requests and stands in for the API so nothing real is counted. */
async function open(options = {}) {
    const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1360, height: 900 }, ...options })
    const sent = []
    const problems = []
    const page = await context.newPage()
    let answer = { error: 'not expected' }
    let status = 200
    await context.route(`${API}**`, (route) => {
        const request = route.request()
        if (request.method() !== 'OPTIONS') sent.push({ url: request.url(), body: request.postData() ?? '', key: request.headers().authorization })
        const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type' }
        return route.fulfill({ headers, ...(request.url().endsWith('/track') ? { json: { success: true, stats } } : { status, json: answer }) })
    })
    const outside = []
    context.on('request', (r) => {
        const local = [base, API, 'blob:', 'data:', 'edge:', 'chrome:'].some((start) => r.url().startsWith(start))
        if (!local) outside.push(r.url())
    })
    page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(m.text()))
    page.on('pageerror', (e) => problems.push(String(e)))
    await page.goto(base)
    return {
        page,
        sent,
        problems,
        answerWith: (value, code = 200) => ([answer, status] = [value, code]),
        /** Names of the events counted so far. */
        events: () => sent.filter((r) => r.url === `${API}track`).map((r) => JSON.parse(r.body).event),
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
const headline = (page, text) => page.getByRole('heading', { level: 1, name: text, exact: true })
const rowsOf = (page) =>
    page.locator('tbody tr').evaluateAll((list) => list.map((tr) => Object.fromEntries([...tr.children].map((c) => [c.dataset.kind, c.innerText.trim()]))))
const number = (s) => (s ? Number(s.replaceAll(/[,+]/g, '')) : null)

/** Money as this browser writes it: 1,32,680.87 in India, 132,680.87 in the United States. */
const money = (page, n) => page.evaluate((v) => new Intl.NumberFormat(undefined, { minimumFractionDigits: 2 }).format(v), n)

/** Choosing the file is all it takes: the reading starts by itself. */
async function choose(page, name) {
    await page.setInputFiles('input[type=file]', fixture(name))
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

/** A one-page PDF with lines of texts, each text with its distance from the left. */
function pdfOf(lines) {
    const text = lines.flatMap((line, i) => line.map(([x, t]) => `BT /F1 11 Tf ${x} ${720 - i * 18} Td (${t}) Tj ET`)).join('\n')
    const objects = [
        '<</Type/Catalog/Pages 2 0 R>>',
        '<</Type/Pages/Kids[3 0 R]/Count 1>>',
        '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
        `<</Length ${text.length}>>stream\n${text}\nendstream`,
        '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
    ]
    let file = '%PDF-1.4\n'
    const starts = objects.map((o, i) => {
        const at = file.length
        file += `${i + 1} 0 obj${o}endobj\n`
        return at
    })
    const xref = file.length
    file += `xref\n0 6\n0000000000 65535 f \n${starts.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`
    return Buffer.from(`${file}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`)
}

const scenarios = {
    async 'a card statement is read, previewed and exported without leaving the page'() {
        const { page, check } = await open({ timezoneId: 'Asia/Kolkata' })
        await page.getByText('1,250 visits, 1 statement read, 0 files saved').waitFor()
        assert.equal(await page.getByRole('link', { name: 'sivaprasathm93 on GitHub' }).getAttribute('href'), 'https://github.com/sivaprasathm93')
        assert.equal(await page.getByRole('link', { name: 'Source code' }).getAttribute('href'), 'https://github.com/sivaprasathm93/pdf-extractor')
        await page.screenshot({ path: `${OUT}/start.png` })
        await choose(page, 'hdfc-card')
        await verdict(page).waitFor()
        assert.equal(await verdict(page).innerText(), 'All 44 rows match the printed totals')
        sameFigures(await rowsOf(page), expected('hdfc-card').rows)
        await page.screenshot({ path: `${OUT}/hdfc-card.png` })
        assert.equal(await saveAs(page, 'Download Excel', 'hdfc-card.xlsx'), 'hdfc-card.xlsx')
        assert.equal(await saveAs(page, 'CSV', 'hdfc-card.csv'), 'hdfc-card.csv')
        await button(page, 'Columns are wrong?').click()
        await saveAs(page, 'Save report', 'layout-report.txt')
        await page.screenshot({ path: `${OUT}/columns-card.png`, fullPage: true })
        await button(page, 'Back to the table').click()
        await page.locator('[aria-label="Page 1"] canvas').waitFor()
        await button(page, 'Zoom in').click()
        await page.locator('[aria-label="Page 1"] canvas').waitFor()
        await page.screenshot({ path: `${OUT}/preview.png`, fullPage: true })
        check()
    },

    async 'a bank statement in the dark theme'() {
        const { page, check } = await open({ timezoneId: 'America/Los_Angeles', colorScheme: 'dark' })
        await choose(page, 'hdfc-account')
        await verdict(page).waitFor()
        assert.equal(await verdict(page).innerText(), '45 of 46 rows add up')
        sameFigures(await rowsOf(page), expected('hdfc-account').rows)
        await page.screenshot({ path: `${OUT}/dark.png` })
        await saveAs(page, 'Download Excel', 'hdfc-account.xlsx')
        // Reading a second statement and going back must not mix them up.
        await choose(page, 'kotak-account')
        await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 40)
        sameFigures(await rowsOf(page), expected('kotak-account').rows)
        check()
    },

    async 'a protected file asks once and then stays unlocked'() {
        const { page, check } = await open()
        await choose(page, 'password')
        const field = page.getByLabel('PDF password', { exact: true })
        await field.waitFor()
        assert.equal(await field.evaluate((el) => el === document.activeElement), true, 'ready to type')
        await page.screenshot({ path: `${OUT}/locked.png` })
        await button(page, 'Unlock and read').click()
        await page.getByText('Enter the password first.').waitFor()
        await field.fill('wrong')
        await field.press('Enter')
        await page.getByText(/That password did not open the PDF/).waitFor()
        assert.equal(await field.inputValue(), 'wrong', 'a typing mistake can be corrected')
        await field.fill('test1234')
        await field.press('Enter')
        await verdict(page).waitFor()
        assert.equal(await verdict(page).innerText(), '11 of 12 rows add up')
        await page.locator('[aria-label="Page 1"] canvas').waitFor()
        assert.equal(await field.count(), 0)
        // Closing the file forgets its password; the reader must still work afterwards.
        await button(page, 'PDF Extractor, close this statement').click()
        await button(page, 'Choose PDF').waitFor()
        await choose(page, 'password')
        await field.waitFor()
        assert.equal(await field.inputValue(), '')
        await choose(page, 'tampered')
        await verdict(page).waitFor()
        check()
    },

    async 'corrections rerun the balance check'() {
        const { page, check } = await open()
        await choose(page, 'tampered')
        await verdict(page).waitFor()
        assert.equal(await verdict(page).innerText(), '2 of 20 rows need checking')
        const [right, read] = [await money(page, 132680.87), await money(page, 132681.87)]
        // The question names the row, shows the sum and marks the printed line.
        await page.getByRole('heading', { name: 'The balance of 11 Nov does not add up' }).waitFor()
        const mark = page.locator('[aria-label="Page 1"] [data-mark=check]')
        await mark.waitFor()
        await page.locator('[aria-label="Page 1"] canvas').waitFor()
        await page.screenshot({ path: `${OUT}/flagged.png` })
        await button(page, 'In doubt 2').click()
        assert.equal((await rowsOf(page)).length, 2)
        await button(page, 'All 20').click()
        await button(page, `Use ${right}`).click()
        await headline(page, 'All 20 rows add up').waitFor()
        await page.getByText(`You changed the balance of 11 Nov from ${read} to ${right}.`).waitFor()
        await page.screenshot({ path: `${OUT}/settled.png` })
        await button(page, 'Undo').click()
        await headline(page, '2 of 20 rows need checking').waitFor()
        await button(page, `Keep ${read}`).click()
        await headline(page, '18 of 20 rows add up').waitFor()
        assert.equal((await rowsOf(page)).filter((r) => r.status === 'Kept as read').length, 2)
        await button(page, 'Undo').click()

        // The same correction typed into the table.
        const balance = page.locator('tr[data-flagged]').first().locator('[data-kind=balance]')
        await balance.getByRole('button').click()
        await page.keyboard.type('abc')
        await page.keyboard.press('Enter')
        await page.getByText('Type an amount such as 1,250.00.').waitFor()
        await page.keyboard.press('Control+A')
        await page.keyboard.type('132680.87')
        await page.keyboard.press('Enter')
        await headline(page, 'All 20 rows add up').waitFor()
        await page.getByRole('button', { name: /^Remove the row/ }).nth(4).click()
        await headline(page, '1 of 19 rows needs checking').waitFor()
        await page.getByText(/^You removed /).waitFor()
        await button(page, 'Undo').click()
        await headline(page, 'All 20 rows add up').waitFor()
        // Change a column's meaning, which reads the statement again.
        await button(page, 'Columns are wrong?').click()
        await page.getByRole('heading', { name: 'What is in each column?' }).waitFor()
        assert.equal(await button(page, 'Undo changes').count(), 0)
        assert.equal(await page.getByLabel('Description', { exact: true }).inputValue(), 'description')
        await page.getByText('NEFT CR-ACME PAYROLL LTD-SALARY').or(page.getByText('Coffee & Co')).first().waitFor()
        await page.getByLabel('Description', { exact: true }).selectOption('ignore')
        await page.screenshot({ path: `${OUT}/columns.png`, fullPage: true })
        await button(page, 'Back to the table').click()
        await page.getByText('You left out the column Description. Undo brings your corrections back.').waitFor()
        assert.equal((await rowsOf(page)).every((r) => !r.text), true)
        await button(page, 'Columns are wrong?').click()
        // A swap: the balance is said to be the money in.
        await page.getByLabel('Balance', { exact: true }).selectOption('credit')
        assert.equal(await page.getByLabel('Credit', { exact: true }).inputValue(), 'balance')
        // A row corrected after the columns were changed must survive "Undo changes" too.
        await button(page, 'Back to the table').click()
        await page.getByRole('button', { name: /^Remove the row/ }).nth(4).click()
        await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 19)
        await button(page, 'Columns are wrong?').click()
        await button(page, 'Undo changes').click()
        assert.equal(await button(page, 'Undo changes').count(), 0)
        await button(page, 'Back to the table').click()
        await headline(page, 'All 20 rows add up').waitFor()
        await button(page, 'Undo').click()
        assert.equal((await rowsOf(page)).length, 19)
        await button(page, 'Columns are wrong?').click()
        await button(page, 'Undo changes').click()
        assert.equal(await page.getByLabel('Description', { exact: true }).inputValue(), 'description')
        await button(page, 'Back to the table').click()
        // The correction typed before the columns were touched is back as well.
        await headline(page, 'All 20 rows add up').waitFor()
        assert.equal((await rowsOf(page)).every((r) => r.text), true)
        check()
    },

    async 'a card line without an amount is found and added'() {
        const { page, check } = await open()
        await choose(page, 'hdfc-card-no-amount')
        const missing = await money(page, 106736.93)
        await headline(page, `Spending is ${missing} short`).waitFor()
        await page.locator('[data-mark=check]').waitFor()
        await page.locator('[aria-label="Page 1"] canvas').waitFor()
        await page.screenshot({ path: `${OUT}/card-gap.png` })
        await button(page, 'Leave it out').click()
        await headline(page, `Spending is ${missing} short`).waitFor()
        await button(page, 'Undo').click()
        await button(page, `Add it as ${missing}`).click()
        await headline(page, 'All 44 rows match the printed totals').waitFor()
        sameFigures(await rowsOf(page), expected('hdfc-card-no-amount').rows)
        await page.screenshot({ path: `${OUT}/card-added.png` })
        check()
    },

    async 'the marks follow a page that is turned'() {
        const { page, check } = await open()
        await choose(page, 'landscape-rotated')
        await verdict(page).waitFor()
        await page.locator('tbody tr').nth(6).locator('[data-kind=text]').first().click()
        await page.locator('[data-mark=chosen]').waitFor()
        await page.locator('[aria-label="Page 1"] canvas').waitFor()
        await page.screenshot({ path: `${OUT}/marks-turned.png` })
        check()
    },

    async 'a tilted and noisy scan is read with OCR'() {
        const { page, check } = await open()
        await choose(page, 'scanned-tilted')
        await verdict(page).waitFor({ timeout: 80_000 })
        sameFigures(await rowsOf(page), expected('scanned-tilted').rows)
        await page.locator('tbody tr').nth(12).locator('[data-kind=debit]').click()
        await page.locator('[data-mark=chosen]').waitFor()
        await page.locator('[aria-label="Page 1"] canvas').waitFor()
        await button(page, 'Zoom in').click()
        await page.locator('[aria-label="Page 1"] canvas').waitFor()
        await page.screenshot({ path: `${OUT}/marks-tilted.png` })
        check()
    },

    async 'reading a scan can be stopped'() {
        const { page, check } = await open()
        await choose(page, 'scanned-tilted')
        await page.getByText('These pages are read as pictures.').waitFor()
        await page.getByRole('heading', { name: /^Reading page/ }).waitFor({ timeout: 60_000 })
        await page.screenshot({ path: `${OUT}/reading.png` })
        const helpers = page.workers().length
        await button(page, 'Stop').click()
        await button(page, 'Choose PDF').waitFor()
        // Only the PDF reader stays; the text recognition really ends.
        while (page.workers().length >= helpers) await page.waitForTimeout(50)
        await choose(page, 'tampered')
        await verdict(page).waitFor()
        await page.waitForTimeout(3000)
        assert.equal(await verdict(page).innerText(), '2 of 20 rows need checking')
        check()
    },

    async 'the owner sees the numbers with a key, and nobody without it'() {
        const { page, sent, problems, events, answerWith } = await open()
        await page.evaluate(() => (location.hash = 'stats'))
        await page.getByLabel('Key').waitFor()
        answerWith({ error: 'Unauthorized' }, 403)
        await page.getByLabel('Key').fill('wrong')
        await button(page, 'Show the numbers').click()
        await page.getByText('That key was not accepted.').waitFor()
        const names = ['page_visit', 'extract_click', 'export_click', 'preview_click', 'read_ok', 'read_doubt', 'read_unchecked', 'read_none', 'read_failed', 'scan', 'locked', 'columns_open', 'upload_click']
        const counts = Object.fromEntries(names.map((name, i) => [name, 1040 - i * 80]))
        const day = { day: '2026-12-21', visitors: 9, ...counts, page_visit: 31 }
        answerWith({ permanent: false, since: '2026-12-01', visitors: 412, totals: counts, days: [day, { ...day, day: '2026-12-20' }] })
        await page.getByLabel('Key').fill('right')
        await button(page, 'Show the numbers').click()
        await headline(page, 'How the app is used').waitFor()
        await page.getByText('These numbers are lost whenever the server restarts.').waitFor()
        await page.getByRole('row', { name: '21 Dec 9 31 960 880' }).waitFor()
        await page.screenshot({ path: `${OUT}/stats.png`, fullPage: true })
        await button(page, '7 days').click()
        await page.waitForFunction(() => document.querySelector('[aria-pressed=true]').textContent === '7 days')
        await page.setViewportSize({ width: 375, height: 812 })
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits a phone')
        assert(await page.locator('table').evaluate((t) => t.scrollWidth <= t.parentElement.clientWidth), 'the days fit too')
        await page.screenshot({ path: `${OUT}/phone-stats.png`, fullPage: true })
        const asked = sent.filter((r) => r.url.includes('/summary'))
        assert.deepEqual(asked.map((r) => [new URL(r.url).search, r.key]), [['?days=30', 'Bearer wrong'], ['?days=30', 'Bearer right'], ['?days=7', 'Bearer right']])
        assert.deepEqual(events(), ['page_visit'], 'looking at the numbers is not a visit')
        await page.getByRole('link', { name: 'Go to the app' }).click()
        await button(page, 'Choose PDF').waitFor()
        assert.deepEqual(problems.filter((p) => !p.includes('403')), [])
    },

    async 'the server reader is used only when asked'() {
        const { page, sent, events, answerWith } = await open()
        answerWith({
            success: true,
            data: [
                { date: '01/01/2026', details: 'UPI-ONE', cheque: '', debit: '100.00', credit: '', balance: '900.00' },
                { date: '15/01/2026', details: 'UPI-TWO', cheque: '', debit: '', credit: '50.00', balance: '950.00' },
            ],
        })
        await choose(page, 'tampered')
        await verdict(page).waitFor()
        assert.equal(sent.filter((r) => r.url.endsWith('/upload')).length, 0)
        await page.getByText('Your PDF stays on this device').waitFor()
        await button(page, 'Columns are wrong?').click()
        await button(page, 'Upload PDF').click()
        await headline(page, '1 of 2 rows add up').waitFor()
        assert.equal(sent.filter((r) => r.url.endsWith('/upload')).length, 1)
        await button(page, 'Read again on this device').click()
        await headline(page, '2 of 20 rows need checking').waitFor()
        // Reading it here again does not take the upload back.
        await page.getByText('You uploaded this PDF to the server').waitFor()
        await page.screenshot({ path: `${OUT}/uploaded.png` })
        await button(page, 'Undo').click()
        await headline(page, '1 of 2 rows add up').waitFor()
        assert.equal(sent.filter((r) => r.url.endsWith('/upload')).length, 1)
        assert.deepEqual(events(), ['page_visit', 'extract_click', 'read_doubt', 'columns_open', 'upload_click', 'extract_click', 'read_doubt'])
        // Another file starts afresh.
        await choose(page, 'hdfc-card')
        await page.getByText('Your PDF stays on this device').waitFor()
        await verdict(page).waitFor()
        assert.equal(sent.filter((r) => r.url.endsWith('/upload')).length, 1)
    },

    async 'a file can be dropped, and bad files are explained on a phone'() {
        const { page, problems } = await open({ viewport: { width: 375, height: 812 } })
        await page.setInputFiles('input[type=file]', { name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') })
        await page.getByText(/not a readable PDF/).waitFor()
        await button(page, 'Choose PDF').waitFor()
        await page.screenshot({ path: `${OUT}/phone-start.png` })
        const bytes = readFileSync(fixture('tampered')).toString('base64')
        const dataTransfer = await page.evaluateHandle((b64) => {
            const t = new DataTransfer()
            t.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'dropped.pdf', { type: 'application/pdf' }))
            return t
        }, bytes)
        await page.dispatchEvent('[data-drop-zone]', 'dragover', { dataTransfer })
        await page.dispatchEvent('[data-drop-zone]', 'drop', { dataTransfer })
        await verdict(page).waitFor()
        await page.getByRole('img', { name: 'The printed line' }).waitFor()
        await page.waitForTimeout(500)
        await page.screenshot({ path: `${OUT}/phone.png` })
        await page.screenshot({ path: `${OUT}/phone-full.png`, fullPage: true })
        // Every row is an entry with all its values, inside the width of the screen.
        const wide = await page.locator('tbody td').evaluateAll((all) => all.filter((td) => td.getBoundingClientRect().right > innerWidth).length)
        assert.equal(wide, 0)
        await page.locator('[data-row="3"] [data-kind=debit] button').click()
        await page.locator('[data-row="3"] [data-kind=credit]').waitFor()
        await page.screenshot({ path: `${OUT}/phone-edit.png` })
        await page.keyboard.press('Escape')
        await button(page, 'Download Excel').waitFor()
        await button(page, `Use ${await money(page, 132680.87)}`).click()
        await headline(page, 'All 20 rows add up').waitFor()
        await button(page, 'Columns are wrong?').click()
        await page.screenshot({ path: `${OUT}/phone-columns.png`, fullPage: true })
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no sideways page scroll')
        assert.deepEqual(problems, [])
    },

    async 'a PDF without a table says what to try'() {
        const { page, check } = await open()
        await page.setInputFiles('input[type=file]', { name: 'letter.pdf', mimeType: 'application/pdf', buffer: pdfOf(Array(12).fill([[72, 'Dear customer, thank you for your letter about our opening hours.']])) })
        await headline(page, 'No transactions found').waitFor()
        await page.getByRole('heading', { name: 'What you can try' }).waitFor()
        assert.equal(await button(page, 'Download Excel').isDisabled(), true)
        await page.screenshot({ path: `${OUT}/nothing.png` })
        await button(page, 'Read as pictures').click()
        await page.getByText('You had the pages read as pictures.').waitFor({ timeout: 60_000 })
        assert.equal(await button(page, 'Read as pictures').count(), 0, 'not offered twice')
        check()
    },

    async 'an unclear date order is asked about'() {
        const { page, check } = await open()
        const row = (...texts) => texts.map((t, i) => [[60, 150, 320, 400, 480][i], t]).filter(([, t]) => t)
        const buffer = pdfOf([
            row('Date', 'Description', 'Debit', 'Credit', 'Balance'),
            row('03/04/2025', 'Opening shop', '100.00', '', '900.00'),
            row('03/04/2025', 'Tea', '50.00', '', '850.00'),
            row('04/05/2025', 'Refund', '', '25.00', '875.00'),
            row('05/06/2025', 'Books', '75.00', '', '800.00'),
        ])
        await page.setInputFiles('input[type=file]', { name: 'unclear.pdf', mimeType: 'application/pdf', buffer })
        await verdict(page).waitFor()
        await page.getByText(/was read as .* It could also be/).waitFor()
        await button(page, 'Change').click()
        const before = await page.getByRole('radio', { checked: true }).inputValue()
        await page.getByRole('radio', { checked: false }).check()
        await page.screenshot({ path: `${OUT}/dates.png`, fullPage: true })
        await button(page, 'Back to the table').click()
        await page.getByText(`You set the dates to ${before === 'DMY' ? 'month' : 'day'} first.`).waitFor()
        assert.equal(await page.getByText(/It could also be/).count(), 0)
        check()
    },

    async 'the page and its workers cannot reach other sites'() {
        const { page } = await open()
        await choose(page, 'tampered')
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

// A word on the command line runs only the scenarios that contain it.
for (const name of Object.keys(scenarios)) if (process.argv[2] && !name.includes(process.argv[2])) delete scenarios[name]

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
