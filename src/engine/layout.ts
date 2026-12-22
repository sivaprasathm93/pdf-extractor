import type { Line, Token } from './tokens'
import type { Column, Role } from './types'

/** A set of columns shared by every page that prints the same heading. */
export interface Layout {
    columns: Column[]
    /** Boundaries between neighbouring columns. */
    separators: number[]
    lines: Line[]
}

const CELL = 0.5

/**
 * Places the boundary between two columns in the emptiest strip between their centres.
 * This uses the printed rows as well as the heading, because a centred or left-set
 * heading says little about where right-aligned figures start.
 */
export function computeSeparators(columns: Column[], lines: Line[]): number[] {
    const right = Math.max(...columns.map((c) => c.x1), ...lines.flatMap((l) => l.tokens.map((t) => t.x1)), 1)
    const coverage = new Uint32Array(Math.ceil(right / CELL) + 2)
    const cover = (x0: number, x1: number) => {
        for (let i = Math.max(0, Math.floor(x0 / CELL)); i <= Math.floor(x1 / CELL) && i < coverage.length; i++) coverage[i]++
    }
    for (const c of columns) cover(c.x0, c.x1)
    for (const line of lines) {
        let prev: Token | null = null
        for (const t of line.tokens) {
            cover(t.x0, t.x1)
            const plain = prev && !prev.date && !prev.money && !t.date && !t.money
            if (prev && plain && t.x0 - prev.x1 < t.h * 0.6) cover(prev.x1 + CELL, t.x0 - CELL)
            prev = t
        }
    }

    return columns.slice(0, -1).map((a, i) => {
        const b = columns[i + 1]
        const from = Math.floor((a.x0 + a.x1) / 2 / CELL)
        const to = Math.max(from + 1, Math.floor((b.x0 + b.x1) / 2 / CELL))
        let min = Infinity
        for (let x = from; x <= to; x++) min = Math.min(min, coverage[x] ?? 0)
        let best = { start: from, length: 0 }
        for (let x = from; x <= to; x++) {
            if ((coverage[x] ?? 0) !== min) continue
            const start = x
            while (x <= to && (coverage[x] ?? 0) === min) x++
            if (x - start > best.length) best = { start, length: x - start }
        }
        return (best.start + best.length / 2) * CELL
    })
}

/** Index of the column a token overlaps most. */
export function columnOf(token: Token, separators: number[]): number {
    let best = 0
    let bestOverlap = -Infinity
    for (let i = 0; i <= separators.length; i++) {
        const from = i === 0 ? -Infinity : separators[i - 1]
        const to = i === separators.length ? Infinity : separators[i]
        const overlap = Math.min(to, token.x1) - Math.max(from, token.x0)
        if (overlap > bestOverlap) {
            bestOverlap = overlap
            best = i
        }
    }
    return best
}

/** Finds columns from the figures alone, for statements that print no usable heading. */
export function inferColumns(lines: Line[]): Column[] | null {
    const rows = lines.filter((l) => {
        const at = l.tokens.findIndex((t) => t.date)
        return at >= 0 && at <= 2 && l.tokens.slice(at + 1).some((t) => t.money)
    })
    if (!rows.length) return null

    const dates = rows.map((l) => l.tokens.find((t) => t.date)!)
    const figures = rows.flatMap((l) => l.tokens.filter((t) => t.money)).sort((a, b) => a.x1 - b.x1)
    const clusters: Token[][] = []
    for (const t of figures) {
        const last = clusters.at(-1)?.at(-1)
        if (last && t.x1 - last.x1 < t.h * 1.2) clusters.at(-1)!.push(t)
        else clusters.push([t])
    }
    const wanted = clusters.filter((c) => c.length >= Math.max(1, rows.length * 0.08)).slice(-3)
    if (!wanted.length) return null

    const has = (line: Line, c: Token[]) => line.tokens.some((t) => c.includes(t))
    let roles: Role[]
    if (wanted.length === 3) roles = ['debit', 'credit', 'balance']
    else if (wanted.length === 1) roles = ['amount']
    else {
        const both = rows.filter((l) => has(l, wanted[0]) && has(l, wanted[1])).length
        roles = both > rows.length * 0.3 ? ['amount', 'balance'] : ['debit', 'credit']
    }

    const date: Column = {
        role: 'date',
        label: 'Date',
        x0: Math.min(...dates.map((t) => t.x0)),
        x1: Math.max(...dates.map((t) => t.x1)),
    }
    const money = wanted.map((c, i): Column => ({
        role: roles[i],
        label: roles[i][0].toUpperCase() + roles[i].slice(1),
        x0: Math.min(...c.map((t) => t.x0)),
        x1: Math.max(...c.map((t) => t.x1)),
    }))
    if (money[0].x0 <= date.x1) return null
    const middle = date.x1 + (money[0].x0 - date.x1) * 0.3
    return [date, { role: 'description', label: 'Description', x0: date.x1 + 4, x1: Math.max(date.x1 + 5, middle) }, ...money]
}
