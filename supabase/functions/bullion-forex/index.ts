// Bullion Forex rates API — v3: normalised tables (items, sources, rates per date per item, errors).
// GET                          -> latest rates (gold, silver, platinum, usd, eur, gbp); response format v1, unchanged.
// GET ?item=gold&range=weekly  -> one trend view: daily (last 15 days) or the closing rate of each of the last
//                                 6 weeks / months / years, plus high and low over every daily rate in the span.
// GET ?days=N                  -> legacy trend (app 1.0.6–1.0.8): one row per date with all six values (1..2200 days).
//
// Error codes shown to users: E<rate><kind>; rate 1 gold, 2 silver, 3 platinum IBJA, 31 platinum international,
// 4 forex, 5 database; kind 01 unreachable/timeout, 02 HTTP status, 03 invalid data.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4'

const TABLE = {
    items: 'bullion_forex_items',
    sources: 'bullion_forex_sources',
    rates: 'bullion_forex_rates',
    latest: 'bullion_forex_latest',
}
const LOG_ERROR = 'bullion_forex_log_error'
const OUNCE_GRAMS = 31.1034768
const TIMEOUT = 12000
const IBJA_AM_PUBLISHED = 11 * 60 + 30 // IST minutes; before this, the page still shows the previous day's rates
const LEGACY_UNIT: Record<string, string> = {
    gold: 'INR/10g',
    silver: 'INR/100g',
    platinum: 'INR/10g',
    usd: 'INR',
    eur: 'INR',
    gbp: 'INR',
}

const secret = (() => {
    try {
        return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default
    } catch {
        return undefined
    }
})() ??
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const db = createClient(Deno.env.get('SUPABASE_URL')!, secret, { auth: { persistSession: false } })

type Rate = { date: string; item: string; value: number; session: string | null }
type Source = { source_id: number; code: string; url: string; ttl_minutes: number; last_checked_at: string | null }
type Shown = { rate: string; code: string }
class UpstreamError extends Error {
    constructor(public kind: string, message: string, public status: number | null = null, public body = '') {
        super(message)
    }
}

// ---------- dates ----------
const istNow = () => new Date(Date.now() + 19800000)
const istDay = (t = Date.now()) => new Date(t + 19800000).toISOString().slice(0, 10)
const addDays = (d: string, n: number) =>
    new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)
const weekday = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay()
const prevWeekday = (d: string) => {
    let x = addDays(d, -1)
    while ([0, 6].includes(weekday(x))) x = addDays(x, -1)
    return x
}
const lastWeekdayUpTo = (d: string) => {
    let x = d
    while ([0, 6].includes(weekday(x))) x = addDays(x, -1)
    return x
}
const weekStart = (d: string) => addDays(d, -((weekday(d) + 6) % 7))
const dmy = (s: string) => {
    const m = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(s)
    return m ? `${m[3]}-${m[2]}-${m[1]}` : null
}
const num = (v: unknown) => {
    const n = typeof v === 'string' ? Number(v.replace(/,/g, '')) : v
    return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null
}
const round = (n: number, dp: number) => Math.round(n * 10 ** dp) / 10 ** dp

async function get(url: string, json: boolean) {
    let res: Response
    try {
        res = await fetch(url, {
            headers: {
                accept: json ? 'application/json' : 'text/html',
                'user-agent': 'Mozilla/5.0 (compatible; BullionForexApi/3.0)',
            },
            signal: AbortSignal.timeout(TIMEOUT),
        })
    } catch (e) {
        throw new UpstreamError('01', `${url}: ${e instanceof Error ? e.message : e}`)
    }
    const body = await res.text().catch(() => '')
    if (!res.ok) throw new UpstreamError('02', `${url}: HTTP ${res.status}`, res.status, body)
    if (!json) return body
    try {
        return JSON.parse(body)
    } catch {
        throw new UpstreamError('03', `${url}: not JSON`, res.status, body)
    }
}

// ---------- sources: each returns rate rows ----------
// IBJA page units: gold INR/10 g, silver INR/kg, platinum INR/10 g. Stored: gold /10 g, silver /100 g, platinum /10 g.
const METALS = {
    gold: { label: 'Gold999', factor: 1, min: 10000, max: 10000000 },
    silver: { label: 'Silver999', factor: 0.1, min: 1000, max: 1000000 },
    platinum: { label: 'Platinum999', factor: 1, min: 5000, max: 10000000 },
} as const
type Metal = keyof typeof METALS

export function parseIbja(html: string, now = istNow()) {
    const days: Record<Metal, Map<string, { value: number; session: string }>> = {
        gold: new Map(),
        silver: new Map(),
        platinum: new Map(),
    }
    const put = (metal: Metal, day: string | null, raw: unknown, session: string) => {
        const n = num(raw), m = METALS[metal]
        if (!day || n === null) return
        const value = round(n * m.factor, 2)
        if (value < m.min || value > m.max) return
        const old = days[metal].get(day)
        if (!old || session === 'PM' || old.session !== 'PM') days[metal].set(day, { value, session })
    }
    // ~80-day charts (closing rates)
    for (const [metal, id, key] of [['gold', 'HdnGold', 'purity999'], ['silver', 'HdnSilver', 'silverRate']] as const) {
        const value = /value="([^"]*)"/.exec(new RegExp(`<input[^>]*id="${id}"[^>]*>`).exec(html)?.[0] ?? '')?.[1]
        if (!value) continue
        try {
            const data = JSON.parse(value.replace(/&quot;/g, '"').replace(/&amp;/g, '&'))
            data.labels?.forEach((d: string, i: number) => put(metal, dmy(d), data[key]?.[i], 'PM'))
        } catch { /* optional */ }
    }
    // Previous dates (AM and PM tables)
    let latestPrev = '', latestPrevAm: number | null = null
    for (const session of ['AM', 'PM']) {
        const start = html.indexOf(`id="tab-${session.toLowerCase()}"`)
        if (start < 0) continue
        for (const row of html.slice(start, html.indexOf('</table>', start)).split('<tr').slice(1)) {
            const day = dmy(/<strong>\s*([\d/]+)\s*<\/strong>/.exec(row)?.[1] ?? '')
            for (const metal of ['gold', 'silver', 'platinum'] as const) {
                const cell = new RegExp(
                    `data-label="${metal[0].toUpperCase() + metal.slice(1)} 999"[^>]*>\\s*([\\d,.]+)`,
                ).exec(row)?.[1]
                put(metal, day, cell, session)
                if (session === 'AM' && metal === 'gold' && day && day > latestPrev) {
                    latestPrev = day
                    latestPrevAm = num(cell)
                }
            }
        }
    }
    // Current rates carry no date. Before ~11:30 IST (or on weekends) they are the previous trading day's;
    // if their AM equals the newest "previous date" row, they are that day's.
    const today = now.toISOString().slice(0, 10), minutes = now.getUTCHours() * 60 + now.getUTCMinutes()
    let current = lastWeekdayUpTo(today)
    if (current === today && minutes < IBJA_AM_PUBLISHED) current = prevWeekday(today)
    const currentAm = num(/id="lblGold999_AM"[^>]*>\s*([\d,.]*)/.exec(html)?.[1])
    if (latestPrev && (current <= latestPrev || (currentAm !== null && currentAm === latestPrevAm))) {
        current = latestPrev
    }
    const currentFound: Metal[] = []
    for (const metal of ['gold', 'silver', 'platinum'] as const) {
        for (const session of ['PM', 'AM']) {
            const raw = new RegExp(`id="lbl${METALS[metal].label}_${session}"[^>]*>\\s*([\\d,.]*)`).exec(html)?.[1]
            if (num(raw) === null) continue
            put(metal, current, raw, session)
            if (days[metal].has(current)) currentFound.push(metal)
            break
        }
    }
    const rows: Rate[] = []
    for (const metal of ['gold', 'silver', 'platinum'] as const) {
        for (const [date, q] of days[metal]) rows.push({ date, item: metal, value: q.value, session: q.session })
    }
    // No current rates is normal before the day's AM rate, at weekends and on holidays: IBJA then shows a message
    // ("Rates will be uploaded soon" on weekdays, other wording otherwise) instead of the current-rate fields.
    // It is only an error when IBJA is also behind: its newest published date is older than the last weekday before today.
    const newestPublished = [...days.gold.keys()].sort().pop() ?? ''
    const upToDate = newestPublished >= prevWeekday(today)
    const pending = currentFound.length === 0 && (upToDate || /Rates will be uploaded soon/i.test(html))
    return { rows, current, currentFound, pending, newestPublished }
}

async function fetchIbja(src: Source) {
    return parseIbja(await get(src.url, false))
}

const fxRow = (date: string, r: Record<string, unknown>): Rate[] => {
    const inr = num(r?.INR), eur = num(r?.EUR), gbp = num(r?.GBP)
    if (!inr || !eur || !gbp) return []
    return [{ date, item: 'usd', value: round(inr, 4), session: null }, {
        date,
        item: 'eur',
        value: round(inr / eur, 4),
        session: null,
    }, { date, item: 'gbp', value: round(inr / gbp, 4), session: null }]
}
async function fetchForex(src: Source, oldestUsd: string | null) {
    const body = await get(`${src.url}latest?base=USD&symbols=INR,EUR,GBP`, true)
    const rows = typeof body?.date === 'string' ? fxRow(body.date, body.rates) : []
    if (!rows.length) {
        throw new UpstreamError('03', 'frankfurter: invalid rates', 200, JSON.stringify(body).slice(0, 2048))
    }
    const yearAgo = istDay(Date.now() - 365 * 86400000)
    if (!oldestUsd || oldestUsd > yearAgo) { // one-year backfill when history is short
        try {
            const h = await get(`${src.url}${yearAgo}..${body.date}?base=USD&symbols=INR,EUR,GBP`, true)
            for (const [d, r] of Object.entries(h?.rates ?? {})) rows.push(...fxRow(d, r as Record<string, unknown>))
        } catch { /* optional */ }
    }
    return rows
}
async function fetchSpotPlatinum(src: Source, usdInr: number, date: string): Promise<Rate[]> {
    const body = await get(src.url, true), usd = num(body?.price)
    if (body?.symbol !== 'XPT' || body?.currency !== 'USD' || !usd) {
        throw new UpstreamError('03', 'gold-api: invalid platinum', 200, JSON.stringify(body).slice(0, 2048))
    }
    return [{ date, item: 'platinum', value: round(usd * usdInr * 10 / OUNCE_GRAMS, 2), session: null }]
}

// ---------- database ----------
async function lookups() {
    const [items, sources] = await Promise.all([
        db.from(TABLE.items).select('item_id,code,sort_order').order('sort_order'),
        db.from(TABLE.sources).select('source_id,code,url,ttl_minutes,last_checked_at'),
    ])
    if (items.error || sources.error) throw new Error((items.error ?? sources.error)!.message)
    return {
        itemId: new Map(items.data!.map((r) => [r.code as string, r.item_id as number])),
        itemCode: new Map(items.data!.map((r) => [r.item_id as number, r.code as string])),
        order: items.data!.map((r) => r.code as string),
        sources: new Map(sources.data!.map((r) => [r.code as string, r as Source])),
    }
}
async function saveRates(rows: Rate[], itemId: Map<string, number>, sourceId: number) {
    if (!rows.length) return null
    const now = new Date().toISOString()
    const unique = new Map(
        rows.map(
            (r) => [`${r.date}|${r.item}`, {
                rate_date: r.date,
                item_id: itemId.get(r.item)!,
                inr_value: r.value,
                session: r.session,
                source_id: sourceId,
                fetched_at: now,
            }],
        ),
    )
    const { error } = await db.from(TABLE.rates).upsert([...unique.values()], { onConflict: 'rate_date,item_id' })
    return error
}
async function logError(sourceId: number, code: string, e: unknown, request: string) {
    const u = e instanceof UpstreamError ? e : null
    await db.rpc(LOG_ERROR, {
        p_source_id: sourceId,
        p_error_code: code,
        p_http_status: u?.status ?? null,
        p_request: request,
        p_response: (u?.body || (e instanceof Error ? e.message : String(e))).slice(0, 2048),
    })
}
const due = (s: Source) => !s.last_checked_at || Date.now() - Date.parse(s.last_checked_at) >= s.ttl_minutes * 60000
const markChecked = (s: Source) =>
    db.from(TABLE.sources).update({ last_checked_at: new Date().toISOString() }).eq('source_id', s.source_id)
const kindOf = (e: unknown) => e instanceof UpstreamError ? e.kind : '03'

// ---------- latest ----------
async function latest() {
    const L = await lookups(), shown: Shown[] = []
    const ibja = L.sources.get('ibja')!, fx = L.sources.get('frankfurter')!, spot = L.sources.get('gold-api')!

    if (due(fx)) {
        try {
            const oldest = await db.from(TABLE.rates).select('rate_date').eq('item_id', L.itemId.get('usd')!).order(
                'rate_date',
            ).limit(1)
            const err = await saveRates(
                await fetchForex(fx, oldest.data?.[0]?.rate_date ?? null),
                L.itemId,
                fx.source_id,
            )
            if (err) {
                shown.push({ rate: 'all', code: 'E502' })
                await logError(fx.source_id, 'E502', err, 'upsert rates')
            } else await markChecked(fx)
        } catch (e) {
            const code = `E4${kindOf(e)}`
            shown.push({ rate: 'forex', code })
            await logError(fx.source_id, code, e, `${fx.url}latest`)
        }
    }

    let platinumFromIbja = true, metalsDate = istDay()
    if (due(ibja)) {
        try {
            const page = await fetchIbja(ibja)
            metalsDate = page.current
            const err = await saveRates(page.rows, L.itemId, ibja.source_id)
            if (err) {
                shown.push({ rate: 'all', code: 'E502' })
                await logError(ibja.source_id, 'E502', err, 'upsert rates')
            } else await markChecked(ibja)
            // "Rates will be uploaded soon" (before the AM rate): not an error, the latest published rates stay.
            if (!page.pending) {
                for (const [metal, p] of [['gold', '1'], ['silver', '2']] as const) {
                    if (!page.currentFound.includes(metal)) {
                        const code = `E${p}03`
                        shown.push({ rate: metal, code })
                        await logError(
                            ibja.source_id,
                            code,
                            new UpstreamError('03', `ibja: no current ${metal} rate`),
                            ibja.url,
                        )
                    }
                }
                if (!page.currentFound.includes('platinum')) {
                    platinumFromIbja = false
                    await logError(
                        ibja.source_id,
                        'E303',
                        new UpstreamError('03', 'ibja: no current platinum rate'),
                        ibja.url,
                    )
                }
            }
        } catch (e) {
            const k = kindOf(e)
            for (const [metal, p] of [['gold', '1'], ['silver', '2']]) {
                shown.push({ rate: metal, code: `E${p}${k}` })
                await logError(ibja.source_id, `E${p}${k}`, e, ibja.url)
            }
            platinumFromIbja = false
        }
    }
    // International estimate only when IBJA has published no platinum for over 7 days (never just because today's rate is late).
    if (!platinumFromIbja) {
        const pt = await db.from(TABLE.latest).select('rate_date,source_id').eq('item_id', L.itemId.get('platinum')!)
            .maybeSingle()
        if (pt.data && pt.data.source_id === ibja.source_id && pt.data.rate_date >= addDays(istDay(), -7)) {
            platinumFromIbja = true
        }
    }
    if (!platinumFromIbja) { // international estimate for the metals date only
        try {
            const usd = await db.from(TABLE.latest).select('inr_value').eq('item_id', L.itemId.get('usd')!)
                .maybeSingle()
            const usdInr = num(Number(usd.data?.inr_value))
            if (!usdInr) throw new UpstreamError('03', 'no USD/INR for platinum conversion')
            const err = await saveRates(await fetchSpotPlatinum(spot, usdInr, metalsDate), L.itemId, spot.source_id)
            if (!err) await markChecked(spot)
        } catch (e) {
            shown.push({ rate: 'platinum', code: `E31${kindOf(e)}` })
            await logError(spot.source_id, `E31${kindOf(e)}`, e, spot.url)
        }
    }

    const { data, error } = await db.from(TABLE.latest).select('rate_date,item_id,inr_value,session,source_id')
    if (error) return json({ v: 1, status: 'error', rates: null, errors: [{ rate: 'all', code: 'E501' }] }, 503)
    const fresh = await lookups() // last_checked_at after this call's checks
    const checkedAt = (code: string) => fresh.sources.get(code)?.last_checked_at ?? null
    const byCode = new Map((data ?? []).map((r) => [L.itemCode.get(r.item_id)!, r]))
    const rates: Record<string, unknown> = {}
    for (const code of L.order) {
        const r = byCode.get(code), metal = code in METALS
        rates[code] = !r ? null : {
            value: Number(r.inr_value),
            unit: LEGACY_UNIT[code],
            date: r.rate_date,
            ...(metal ? { session: r.session, source: r.source_id === spot.source_id ? 'INTL' : 'IBJA' } : {}),
            fetchedAt: checkedAt(metal ? 'ibja' : 'frankfurter'),
        }
    }
    const missing = Object.values(rates).some((r) => r === null)
    return json({
        v: 1,
        status: shown.length === 0 && !missing
            ? 'ok'
            : Object.values(rates).every((r) => r === null)
            ? 'error'
            : 'partial',
        day: istDay(),
        rates,
        errors: shown,
    })
}

// ---------- trends ----------
const RANGE_START: Record<string, (today: string) => string> = {
    daily: (t) => addDays(t, -14),
    weekly: (t) => addDays(weekStart(t), -35),
    monthly: (t) => {
        const d = new Date(t + 'T00:00:00Z')
        return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 5, 1)).toISOString().slice(0, 10)
    },
    yearly: (t) => `${Number(t.slice(0, 4)) - 5}-01-01`,
}
const BUCKET: Record<string, (d: string) => string> = {
    daily: (d) => d,
    weekly: weekStart,
    monthly: (d) => d.slice(0, 7),
    yearly: (d) => d.slice(0, 4),
}

// One view: the closing rate of each bucket, plus high and low over every daily rate in the span (at most 15 points).
async function trendView(code: string, range: string) {
    const L = await lookups(), id = L.itemId.get(code)
    if (!id || !RANGE_START[range]) return json({ v: 1, errors: [{ rate: 'all', code: 'E400' }] }, 400)
    const from = RANGE_START[range](istDay())
    const { data, error } = await db.from(TABLE.rates).select('rate_date,inr_value').eq('item_id', id).gte(
        'rate_date',
        from,
    ).order('rate_date')
    if (error) return json({ v: 1, errors: [{ rate: 'all', code: 'E501' }] }, 503)
    const buckets = new Map<string, { key: string; date: string; value: number }>()
    let high: number | null = null, low: number | null = null
    for (const r of data ?? []) {
        const value = Number(r.inr_value)
        high = high === null ? value : Math.max(high, value)
        low = low === null ? value : Math.min(low, value)
        const key = BUCKET[range](r.rate_date)
        buckets.set(key, { key, date: r.rate_date, value })
    }
    return json({ v: 1, item: code, range, unit: LEGACY_UNIT[code], from, points: [...buckets.values()], high, low })
}

// Legacy (app 1.0.6–1.0.8): one row per date with all six values.
async function trendDays(days: number) {
    const L = await lookups(), from = istDay(Date.now() - (days - 1) * 86400000)
    const all: { rate_date: string; item_id: number; inr_value: number; source_id: number }[] = []
    for (let page = 0;; page++) { // PostgREST returns at most 1000 rows per request
        const { data, error } = await db.from(TABLE.rates).select('rate_date,item_id,inr_value,source_id').gte(
            'rate_date',
            from,
        ).order('rate_date').order('item_id').range(page * 1000, page * 1000 + 999)
        if (error) return json({ v: 1, errors: [{ rate: 'all', code: 'E501' }] }, 503)
        all.push(...(data ?? []))
        if (!data || data.length < 1000) break
    }
    const spot = L.sources.get('gold-api')!.source_id, byDay = new Map<string, Record<string, unknown>>()
    for (const r of all) {
        const row = byDay.get(r.rate_date) ??
            {
                day: r.rate_date,
                gold: null,
                silver: null,
                platinum: null,
                platinum_source: null,
                usd: null,
                eur: null,
                gbp: null,
            }
        const code = L.itemCode.get(r.item_id)!
        row[code] = Number(r.inr_value)
        if (code === 'platinum') row.platinum_source = r.source_id === spot ? 'INTL' : 'IBJA'
        byDay.set(r.rate_date, row)
    }
    return json({
        v: 1,
        unit: { gold: 'INR/10g', silver: 'INR/100g', platinum: 'INR/10g', fx: 'INR' },
        trend: [...byDay.values()],
    })
}

// ---------- HTTP ----------
function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
            'access-control-allow-origin': '*',
        },
    })
}

Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') {
        return new Response(null, {
            headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' },
        })
    }
    if (req.method !== 'GET') return json({ v: 1, errors: [{ rate: 'all', code: 'E405' }] }, 405)
    const q = new URL(req.url).searchParams
    try {
        if (q.has('item')) return await trendView(q.get('item')!, q.get('range') ?? 'daily')
        if (q.has('days')) {
            const n = Number(q.get('days'))
            if (!Number.isInteger(n) || n < 1 || n > 2200) {
                return json({ v: 1, errors: [{ rate: 'all', code: 'E400' }] }, 400)
            }
            return await trendDays(n)
        }
        return await latest()
    } catch (e) {
        console.error(e)
        return json({ v: 1, status: 'error', rates: null, errors: [{ rate: 'all', code: 'E500' }] }, 500)
    }
})
