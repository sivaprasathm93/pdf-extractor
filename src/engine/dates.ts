import type { DateOrder } from './types'

/** A date as written. `a` and `b` hold day and month in an order still to be decided. */
export interface RawDate {
    day?: number
    month?: number
    year?: number
    a?: number
    b?: number
}

const MONTHS: Record<string, number> = {}
const MONTH_NAMES: [number, string][] = [
    [1, 'jan january enero ene janvier janv januar januari janeiro gennaio gen'],
    [2, 'feb february febrero fevrier fevr februar februari fevereiro fev febbraio'],
    [3, 'mar march marzo mars marz maerz maart mrt marco'],
    [4, 'apr april abril abr avril avr aprile'],
    [5, 'may mayo mai mei maio maggio mag'],
    [6, 'jun june junio juin juni junho giugno giu'],
    [7, 'jul july julio juillet juil juli julho luglio lug'],
    [8, 'aug august agosto ago aout augustus'],
    [9, 'sep sept september septiembre septembre setembro set settembre'],
    [10, 'oct october octubre octobre oktober okt outubro out ottobre ott'],
    [11, 'nov november noviembre novembre novembro'],
    [12, 'dec december diciembre dic decembre dezember dez desember dezembro dicembre'],
]
for (const [n, names] of MONTH_NAMES) for (const name of names.split(' ')) MONTHS[name] = n

const monthOf = (s: string) =>
    MONTHS[
        s
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
    ]

const fullYear = (s: string | undefined) => (s === undefined ? undefined : s.length === 2 ? 2000 + Number(s) : Number(s))

const inRange = (n: number, max: number) => n >= 1 && n <= max

export function parseDate(text: string): RawDate | null {
    const s = text
        .trim()
        .replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*[.,]?\s+/i, '')
        .replace(/[T\s]\d{1,2}:\d{2}(:\d{2})?(\s?[ap]m)?$/i, '')
    if (s.length < 4 || s.length > 24) return null
    let m: RegExpMatchArray | null

    if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) {
        const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])]
        return year >= 1970 && year < 2100 && inRange(month, 12) && inRange(day, 31) ? { day, month, year } : null
    }

    if (
        (m = s.match(/^(\d{1,2})\s?[-/.]\s?(\d{1,2})\s?[-/.]\s?(\d{4}|\d{2})$/)) ||
        (m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-]?$/)) ||
        (m = s.match(/^(\d{2})\.(\d{2})\.$/))
    ) {
        const [a, b] = [Number(m[1]), Number(m[2])]
        const plausible = (inRange(a, 31) && inRange(b, 12)) || (inRange(a, 12) && inRange(b, 31))
        const year = fullYear(m[3])
        return plausible && (year === undefined || (year >= 1970 && year < 2100)) ? { a, b, year } : null
    }

    if ((m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[-/ .,]*(\p{L}{3,10})\.?[-/ ,.']*(\d{4}|\d{2})?$/iu))) {
        const month = monthOf(m[2])
        const day = Number(m[1])
        return month && inRange(day, 31) ? { day, month, year: fullYear(m[3]) } : null
    }

    if ((m = s.match(/^(\p{L}{3,10})\.?[- ]*(\d{1,2})(?:st|nd|rd|th)?,?(?:[-, ]+(\d{4}))?$/iu))) {
        const month = monthOf(m[1])
        const day = Number(m[2])
        return month && inRange(day, 31) ? { day, month, year: fullYear(m[3]) } : null
    }
    return null
}

const DAY_MS = 86_400_000

function serial(year: number, month: number, day: number): number | null {
    const t = Date.UTC(year, month - 1, day)
    const d = new Date(t)
    return d.getUTCMonth() === month - 1 && d.getUTCDate() === day ? t / DAY_MS : null
}

/** Chooses day-first or month-first once for the whole statement. */
export function detectDateOrder(dates: RawDate[]): { order: DateOrder; ambiguous: boolean } {
    const numeric = dates.filter((d) => d.a !== undefined)
    let dmy = 0
    let mdy = 0
    for (const d of numeric) {
        if (d.a! > 12) dmy++
        if (d.b! > 12) mdy++
    }
    if (dmy !== mdy) return { order: dmy > mdy ? 'DMY' : 'MDY', ambiguous: false }
    if (numeric.length === 0) return { order: 'DMY', ambiguous: false }

    // No day above 12: a statement covers a short span in order, so prefer that reading.
    const cost = (order: DateOrder) => {
        const days = numeric
            .map((d) => {
                const [day, month] = order === 'DMY' ? [d.a!, d.b!] : [d.b!, d.a!]
                return serial(d.year ?? 2024, month, day)
            })
            .filter((v) => v !== null)
        let travel = 0
        for (let i = 1; i < days.length; i++) travel += Math.abs(days[i] - days[i - 1])
        return travel
    }
    const [costDmy, costMdy] = [cost('DMY'), cost('MDY')]
    if (costDmy === costMdy) return { order: 'DMY', ambiguous: numeric.some((d) => d.a !== d.b) }
    const [low, high] = [Math.min(costDmy, costMdy), Math.max(costDmy, costMdy)]
    return { order: costDmy < costMdy ? 'DMY' : 'MDY', ambiguous: low * 3 > high }
}

/**
 * Turns a date as written into ISO form. `period` is the range of fully dated text in
 * the document and supplies the year for dates printed without one.
 */
export function resolveDate(raw: RawDate, order: DateOrder, period: { from: number; to: number } | null): string | null {
    let { day, month } = raw
    if (raw.a !== undefined) {
        ;[day, month] = order === 'DMY' ? [raw.a, raw.b] : [raw.b, raw.a]
        // A single row that only makes sense the other way round is still readable.
        if (month! > 12) [day, month] = [month, day]
    }
    if (!day || !month) return null

    let year = raw.year
    if (year === undefined) {
        if (!period) return null
        const last = new Date(period.to * DAY_MS).getUTCFullYear()
        // A period ending in January holds December rows from the year before.
        const distance = (y: number) => {
            const s = serial(y, month!, day!)
            return s === null ? Infinity : Math.max(0, period.from - s, s - period.to)
        }
        year = [last, last - 1, last + 1].reduce((best, y) => (distance(y) < distance(best) ? y : best))
    }
    if (serial(year, month, day) === null) return null
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export const isoToSerial = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY_MS
