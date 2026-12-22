import type { Line, Token } from './tokens'
import type { Column, Role } from './types'

/** Headings as banks print them. The first match wins, so order matters. */
const HEADINGS: [Role, RegExp][] = [
    ['ignore', /^(s|sr|sl|serial|srl) ?(no|number|n)?$|^#$|^pi$/],
    // Dates about the statement itself, printed in summary boxes.
    ['other', /^(payment )?due (date|dt)$|^(statement|billing|bill|invoice|generation) (date|dt)$/],
    [
        'valueDate',
        /^(val|value|effective|eff|interest|clearing) ?(date|dt)$|^(fecha valor|valuta|wertstellung|wert|date (de )?valeur|data valuta|data valor|valutadatum)$/,
    ],
    [
        'date',
        /^((txn|tran|trans|transaction|trn|trx|posting|posted|post|booking|book|entry|processed|processing|process) ?)?(date|dt)( of transaction| time| and time| \/ time| posted)?$|^(day|date posted|date processed|fecha( (de )?operacion)?|buchungstag|buchungsdatum|datum|boekdatum|data( (operazione|contabile|mov|movimento|lancamento))?|date (d )?operation)$/,
    ],
    [
        'reference',
        /^(transaction|txn|tran|trans) (id|no|num|number|ref|reference)( no| number)?$|^(chq|cheque|check|ref|reference|instrument|instr|inst|utr|document|doc|voucher|receipt)( ?(\/|and|or)? ?(chq|cheque|check|ref|reference|instrument|instr|inst|utr|document|doc|no|nos|num|number|id|code))*$|^(referencia|referenz|numero)$/,
    ],
    ['type', /^(dr ?\/ ?cr|cr ?\/ ?dr|d ?\/ ?c|c ?\/ ?d|(transaction |txn |tran )?type|sign|indicator|dr cr|cr dr)$/],
    [
        'amount',
        /^(withdrawals?|debits?|deposits?|credits?)( (dr|cr|amt|amount))? ?\/ ?(withdrawals?|debits?|deposits?|credits?)( (dr|cr|amt|amount))?$|^(transaction |txn |tran |billing |local )?(amount|amt)s?( dr ?\/ ?cr)?$|^(importe|betrag|montant|valor|bedrag|importo|umsatz|quantia)$/,
    ],
    [
        'debit',
        /^(amount |amt )?(withdrawals?|withdrawn|debits?|debited|dr|paid out|money out|payments?( out)?|charges|purchases|out|outgoings?|spent)( ?\/ ?(payments?|purchases|charges|withdrawals?))?( and (charges|debits|fees|other debits))?( dr)?( amount| amt| value)?( dr)?$|^(cargos?|debe|debito|debitos|soll|lastschrift|af|uscite|dare|retiros?|debit euros?)$/,
    ],
    [
        'credit',
        /^(amount |amt )?(deposits?|deposited|credits?|credited|cr|paid in|money in|payments? in|receipts?|received|in|incomings?|lodgements?|additions)( ?\/ ?(deposits?|receipts?|refunds?))?( and (credits|additions|other credits))?( cr)?( amount| amt| value)?( cr)?$|^(abonos?|haber|credito|creditos|haben|gutschrift|bij|entrate|avere|depositos?)$/,
    ],
    [
        'balance',
        /^((running|closing|available|avail|ledger|account|acct|current|daily|end|ending|book|outstanding|cumulative) ?)*(balance|bal)( ?(amount|amt|dr|cr|dr ?\/ ?cr|after transaction))?$|^(saldo|solde|kontostand|saldo contable)$/,
    ],
    [
        'description',
        /^((transaction|txn|tran|trans|payment|merchant) )?(descriptions?|particulars?|narration|narrative|details?|remarks?|memo|payee|merchant( name)?|activity|transactions?|name)( ?(and|\/|of) ?(details?|remarks?|narration|particulars|transactions?|merchant|description|reference|location|city))*$|^(payment type and details|details of transactions?|description of transactions?|concepto|descripcion|detalle|movimiento|libelle( de l operation)?|operation|verwendungszweck|buchungstext|vorgang|omschrijving|naam omschrijving|descricao|historico|lancamento|descrizione|causale)$/,
    ],
]

export function headingRole(text: string): Role | null {
    const s = text
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[₹$€£¥]/g, ' ')
        .replace(/&/g, ' and ')
        .replace(/[^a-z0-9/# ]+/g, ' ')
        .replace(/\b(in )?(inr|rs|usd|eur|gbp|aed|sgd|aud|cad|rupees)\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    if (!s) return null
    for (const [role, pattern] of HEADINGS) if (pattern.test(s)) return role
    return null
}

interface Cell extends Column {
    known: boolean
    /** A heading that only contains a known one, such as "Merchant Category". */
    hint?: Role
}

const PHRASE_GAP = 0.75

function phrases(line: Line): Token[][] {
    const out: Token[][] = []
    for (const t of line.tokens) {
        const prev = out.at(-1)?.at(-1)
        if (prev && t.x0 - prev.x1 < t.h * PHRASE_GAP) out.at(-1)!.push(t)
        else out.push([t])
    }
    return out
}

const cell = (words: Token[], role: Role | null): Cell => ({
    role: role ?? 'other',
    known: role !== null,
    label: words.map((w) => w.text).join(' '),
    x0: Math.min(...words.map((w) => w.x0)),
    x1: Math.max(...words.map((w) => w.x1)),
})

/** Splits tightly set headings such as "Debit Credit Balance" into their own cells. */
function splitPhrase(words: Token[]): Cell[] {
    const cells: Cell[] = []
    let unknown: Token[] = []
    const flush = () => {
        if (unknown.length) cells.push(cell(unknown, null))
        unknown = []
    }
    let i = 0
    while (i < words.length) {
        let used = 0
        for (let n = Math.min(6, words.length - i); n > 0; n--) {
            const slice = words.slice(i, i + n)
            const role = headingRole(slice.map((w) => w.text).join(' '))
            if (role) {
                flush()
                cells.push(cell(slice, role))
                used = n
                break
            }
        }
        if (!used) unknown.push(words[i])
        i += used || 1
    }
    flush()
    return joinQualified(cells, words[0].h)
}

/** Keeps "Merchant Category" or "Net Amount" as one heading instead of two columns. */
function joinQualified(cells: Cell[], h: number): Cell[] {
    const out: Cell[] = []
    for (const c of cells) {
        const prev = out.at(-1)
        if (prev && prev.known !== c.known && c.x0 - prev.x1 < h * 0.4) {
            const role = prev.known ? prev.role : c.role
            const vague = role === 'description' || role === 'reference'
            out[out.length - 1] = {
                role: vague ? 'other' : role,
                known: !vague,
                hint: vague ? role : undefined,
                label: `${prev.label} ${c.label}`,
                x0: prev.x0,
                x1: c.x1,
            }
        } else out.push(c)
    }
    return out
}

/** Stacks the phrases of a heading that wraps over several lines. */
function stackCells(lines: Line[]): Cell[] {
    const groups: { x0: number; x1: number; words: Token[] }[] = []
    for (const line of lines) {
        for (const words of phrases(line)) {
            const box = { x0: words[0].x0, x1: words.at(-1)!.x1, words: [...words] }
            for (let i = groups.length - 1; i >= 0; i--) {
                const g = groups[i]
                if (g.x0 < box.x1 && box.x0 < g.x1) {
                    box.x0 = Math.min(box.x0, g.x0)
                    box.x1 = Math.max(box.x1, g.x1)
                    box.words = [...g.words, ...box.words]
                    groups.splice(i, 1)
                }
            }
            groups.push(box)
        }
    }
    return groups
        .sort((a, b) => a.x0 - b.x0)
        .flatMap((g) => {
            const role = headingRole(g.words.map((w) => w.text).join(' '))
            if (role) return [cell(g.words, role)]
            // Stacked text that is no heading as a whole is probably a first entry, not a heading.
            const oneLine = g.words.every((w) => w.y === g.words[0].y)
            return oneLine ? splitPhrase(g.words) : [cell(g.words, null)]
        })
}

const MONEY_ROLES: Role[] = ['debit', 'credit', 'amount', 'balance']

/** Date and description are there, so the money headings may be set a little lower. */
function lacksMoney(group: Line[]): boolean {
    const roles = new Set(group.flatMap((l) => phrases(l).flatMap(splitPhrase)).map((c) => c.role))
    return roles.has('date') && roles.has('description') && !MONEY_ROLES.some((r) => roles.has(r))
}

function score(cells: Cell[], lineCount: number): number {
    const known = new Set(cells.filter((c) => c.known).map((c) => c.role))
    const hasDate = known.has('date') || known.has('valueDate')
    const money = MONEY_ROLES.filter((r) => known.has(r)).length
    if (!hasDate || !money || (known.size < 3 && !known.has('amount'))) return 0
    // One figure and a date without any text column is a summary box, not a table.
    const hasText = known.has('description') || known.has('reference') || cells.some((c) => c.hint)
    if (!hasText && money < 2) return 0
    const unknown = cells.filter((c) => !c.known).length
    const longest = Math.max(...cells.filter((c) => !c.known).map((c) => c.label.length), 0)
    if (unknown > known.size || longest > 40) return 0
    return known.size + cells.length * 0.01 - unknown * 0.6 - (lineCount - 1) * 0.1
}

export interface Header {
    columns: Column[]
    /** Index of the first line and the number of lines the heading takes up. */
    start: number
    count: number
}

export function findHeaders(lines: Line[]): Header[] {
    const isLabelLine = (l: Line) =>
        l.tokens.length <= 30 && !l.tokens.some((t) => t.date || /\d{3}/.test(t.text) || (t.money && /\d[.,]\d{2}/.test(t.text)))
    const headers: Header[] = []
    for (let i = 0; i < lines.length; i++) {
        let best: (Header & { score: number }) | null = null
        for (let start = i; start < Math.min(i + 3, lines.length); start++) {
            const group: Line[] = []
            for (let k = start; k < Math.min(start + 4, lines.length); k++) {
                const line = lines[k]
                const prev = group.at(-1)
                if (
                    !isLabelLine(line) ||
                    (prev && (line.page !== prev.page || line.y - prev.y > prev.h * (lacksMoney(group) ? 5 : 2.4)))
                )
                    break
                group.push(line)
                const cells = group.length === 1 ? phrases(line).flatMap(splitPhrase) : stackCells(group)
                const s = score(cells, group.length)
                if (s > 0 && (!best || s > best.score)) {
                    best = { columns: tidyRoles(cells), start, count: group.length, score: s }
                }
            }
        }
        if (best) {
            absorbLabelTail(best, lines, isLabelLine)
            headers.push({ columns: best.columns, start: best.start, count: best.count })
            i = best.start + best.count - 1
        }
    }
    return headers
}

/** Adds the last line of a wrapped heading, such as "Points" set tightly under "Reward". */
function absorbLabelTail(header: Header, lines: Line[], isLabelLine: (l: Line) => boolean) {
    const last = lines[header.start + header.count - 1]
    const next = lines[header.start + header.count]
    if (!next || next.page !== last.page || next.y - last.y > last.h * 1.3 || !isLabelLine(next)) return
    const homes = phrases(next).map((words) => ({
        words,
        column: header.columns.find((c) => c.x0 < words.at(-1)!.x1 && words[0].x0 < c.x1),
    }))
    if (homes.some((home) => !home.column)) return
    for (const { words, column } of homes) column!.label += ` ${words.map((w) => w.text).join(' ')}`
    header.count++
}

/** Each role may be used once. Repeats become a value date or a plain extra column. */
function tidyRoles(cells: Cell[]): Column[] {
    const used = new Set<Role>()
    const columns = cells.map(({ role, label, x0, x1 }): Column => {
        let r = role
        if (r === 'date' && used.has('date')) r = 'valueDate'
        if (r !== 'other' && r !== 'ignore' && used.has(r)) r = 'other'
        used.add(r)
        return { role: r, label: label.trim(), x0, x1 }
    })
    if (!used.has('date')) {
        const value = columns.find((c) => c.role === 'valueDate')
        if (value) value.role = 'date'
    }
    if (!used.has('description')) {
        // Without a named description, the closest text column does the job.
        const fallback =
            columns.find((_, i) => cells[i].hint === 'description') ??
            columns.find((c) => c.role === 'reference') ??
            columns.find((c) => c.role === 'other')
        if (fallback) fallback.role = 'description'
    }
    return columns
}
