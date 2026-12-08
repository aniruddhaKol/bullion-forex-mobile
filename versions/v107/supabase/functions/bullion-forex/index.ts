// Bullion Forex rates API (v1 response format).
// GET            -> latest Indian rates (gold, silver, platinum, usd, eur, gbp) with per-rate dates and error codes.
// GET ?days=N    -> trend: one row per rate date for the last N days (1..2200); values are null where nothing was published.
//
// Sources: IBJA official page (gold 999, silver 999, platinum 999: today's AM/PM, previous dates, ~80-day charts),
//          Frankfurter (ECB reference forex, with one-year backfill), gold-api.com (international platinum, fallback only).
// Error codes (shown to end users): E<rate><kind>
//   rate: 1 gold, 2 silver, 3 platinum IBJA, 31 platinum international, 4 forex, 5 database
//   kind: 01 unreachable/timeout, 02 HTTP status, 03 invalid data
import { createClient } from 'npm:@supabase/supabase-js@2.49.4'

const IBJA = 'https://www.ibjarates.com/'
const FOREX = 'https://api.frankfurter.dev/v1/'
const SPOT_PT = 'https://api.gold-api.com/price/XPT'
const OUNCE_GRAMS = 31.1034768
const METALS_TTL = 60 * 60 * 1000       // IBJA publishes AM and PM; re-check hourly
const FOREX_TTL = 6 * 60 * 60 * 1000    // ECB reference rates are daily
const TIMEOUT = 12000
const TABLE = 'bullion_forex_rates'

const secret = (() => {
  try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default } catch { return undefined }
})() ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const db = createClient(Deno.env.get('SUPABASE_URL')!, secret, { auth: { persistSession: false } })

type Row = Record<string, unknown>
type Err = { rate: string; source: string; code: string; message: string }
type Quote = { value: number; session: string }
class UpstreamError extends Error { constructor(public kind: string, message: string) { super(message) } }

const istDay = (t = Date.now()) => new Date(t + 19800000).toISOString().slice(0, 10)
const num = (v: unknown) => { const n = typeof v === 'string' ? Number(v.replace(/,/g, '')) : v; return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null }
const age = (stamp: unknown) => typeof stamp === 'string' ? Date.now() - Date.parse(stamp) : Infinity
const dmy = (s: string) => { const m = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(s); return m ? `${m[3]}-${m[2]}-${m[1]}` : null }
const round2 = (n: number) => Math.round(n * 100) / 100

async function get(url: string, json: boolean) {
  let res: Response
  try { res = await fetch(url, { headers: { accept: json ? 'application/json' : 'text/html', 'user-agent': 'Mozilla/5.0 (compatible; BullionForexApi/1.0)' }, signal: AbortSignal.timeout(TIMEOUT) }) }
  catch (e) { throw new UpstreamError('01', `${url}: ${e instanceof Error ? e.message : e}`) }
  if (!res.ok) { await res.body?.cancel(); throw new UpstreamError('02', `${url}: HTTP ${res.status}`) }
  try { return json ? await res.json() : await res.text() } catch { throw new UpstreamError('03', `${url}: unreadable body`) }
}

// ---------- IBJA ----------
// Units on the page: gold INR/10 g, silver INR/kg, platinum INR/10 g. Stored: gold /10 g, silver /100 g, platinum /10 g.
const FACTOR = { gold: 1, silver: 0.1, platinum: 1 } as const
const RANGE = { gold: [10000, 10000000], silver: [1000, 1000000], platinum: [5000, 10000000] } as const
type Metal = keyof typeof FACTOR
type MetalDays = Record<Metal, Map<string, Quote>>

function sane(metal: Metal, raw: number | null) {
  if (raw === null) return null
  const v = round2(raw * FACTOR[metal])
  return v >= RANGE[metal][0] && v <= RANGE[metal][1] ? v : null
}

function parseIbja(html: string, today = istDay()) {
  const label = { gold: 'Gold999', silver: 'Silver999', platinum: 'Platinum999' } as const
  const days: MetalDays = { gold: new Map(), silver: new Map(), platinum: new Map() }
  const put = (metal: Metal, day: string | null, raw: unknown, session: string) => {
    const v = sane(metal, num(raw)); if (!day || v === null) return
    const old = days[metal].get(day); if (!old || session === 'PM' || old.session !== 'PM') days[metal].set(day, { value: v, session })
  }
  // ~80-day charts (closing rates): hidden inputs HdnGold / HdnSilver with HTML-escaped JSON.
  for (const [metal, id, key] of [['gold', 'HdnGold', 'purity999'], ['silver', 'HdnSilver', 'silverRate']] as const) {
    const tag = new RegExp(`<input[^>]*id="${id}"[^>]*>`).exec(html)?.[0]
    const value = tag && /value="([^"]*)"/.exec(tag)?.[1]
    if (!value) continue
    try {
      const data = JSON.parse(value.replace(/&quot;/g, '"').replace(/&amp;/g, '&'))
      data.labels?.forEach((d: string, i: number) => put(metal, dmy(d), data[key]?.[i], 'PM'))
    } catch { /* chart is optional */ }
  }
  // Previous dates: tab-am / tab-pm tables.
  for (const session of ['AM', 'PM']) {
    const start = html.indexOf(`id="tab-${session.toLowerCase()}"`); if (start < 0) continue
    const end = html.indexOf('</table>', start)
    for (const row of html.slice(start, end).split('<tr').slice(1)) {
      const day = dmy(/<strong>\s*([\d/]+)\s*<\/strong>/.exec(row)?.[1] ?? '')
      for (const metal of ['gold', 'silver', 'platinum'] as const) {
        const cell = new RegExp(`data-label="${metal[0].toUpperCase() + metal.slice(1)} 999"[^>]*>\\s*([\\d,.]+)`).exec(row)?.[1]
        put(metal, day, cell, session)
      }
    }
  }
  // Current rates; their date is not printed. Same AM as the newest previous date => that date, else the latest weekday up to today.
  const latestPrev = [...days.gold.keys()].sort().pop() ?? ''
  const currentAm = num(/id="lblGold999_AM"[^>]*>\s*([\d,.]*)/.exec(html)?.[1])
  const prevAmTag = html.indexOf('id="tab-am"') >= 0 ? new RegExp(`<strong>\\s*${latestPrev.split('-').reverse().join('/')}\\s*</strong>[\\s\\S]*?data-label="Gold 999"[^>]*>\\s*([\\d,.]+)`).exec(html.slice(html.indexOf('id="tab-am"')))?.[1] : null
  let current = today
  while ([0, 6].includes(new Date(current + 'T00:00:00Z').getUTCDay())) current = new Date(Date.parse(current + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10)
  if (latestPrev && (current <= latestPrev || (currentAm !== null && currentAm === num(prevAmTag)))) current = latestPrev
  const currentDay: Partial<Record<Metal, Quote>> = {}
  for (const metal of ['gold', 'silver', 'platinum'] as const) {
    for (const session of ['PM', 'AM']) {
      const v = sane(metal, num(new RegExp(`id="lbl${label[metal]}_${session}"[^>]*>\\s*([\\d,.]*)`).exec(html)?.[1]))
      if (v !== null) { currentDay[metal] = { value: v, session }; days[metal].set(current, { value: v, session }); break }
    }
  }
  return { current, currentDay, days }
}

async function spotPlatinum(usdInr: number) {
  const body = await get(SPOT_PT, true)
  const usd = num(body?.price)
  if (body?.symbol !== 'XPT' || body?.currency !== 'USD' || !usd || !Number.isFinite(Date.parse(body?.updatedAt))) throw new UpstreamError('03', 'gold-api: invalid platinum')
  return round2(usd * usdInr * 10 / OUNCE_GRAMS)
}

// ---------- Forex ----------
const fxRow = (day: string, r: Record<string, unknown>) => {
  const inr = num(r?.INR), eur = num(r?.EUR), gbp = num(r?.GBP)
  if (!inr || !eur || !gbp) return null
  const r4 = (n: number) => Math.round(n * 10000) / 10000
  return { day, usd: r4(inr), eur: r4(inr / eur), gbp: r4(inr / gbp) }
}
async function forexLatest() {
  const body = await get(`${FOREX}latest?base=USD&symbols=INR,EUR,GBP`, true)
  const row = typeof body?.date === 'string' ? fxRow(body.date, body.rates) : null
  if (!row) throw new UpstreamError('03', 'frankfurter: invalid rates')
  return row
}
async function forexHistory(from: string, to: string) {
  const body = await get(`${FOREX}${from}..${to}?base=USD&symbols=INR,EUR,GBP`, true)
  return Object.entries(body?.rates ?? {}).map(([d, r]) => fxRow(d, r as Record<string, unknown>)).filter(Boolean) as Row[]
}

// ---------- HTTP ----------
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*' },
})

async function trend(days: number) {
  const from = istDay(Date.now() - (days - 1) * 86400000)
  const { data, error } = await db.from(TABLE)
    .select('day,gold,silver,platinum,platinum_source,usd,eur,gbp').gte('day', from).order('day')
  if (error) return json({ v: 1, errors: [{ rate: 'all', code: 'E501' }] }, 503)
  const rows = (data ?? []).filter(r => ['gold', 'silver', 'platinum', 'usd', 'eur', 'gbp'].some(k => r[k] !== null))
    .map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, k === 'day' || k === 'platinum_source' || v === null ? v : Number(v)])))
  return json({ v: 1, unit: { gold: 'INR/10g', silver: 'INR/100g', platinum: 'INR/10g', fx: 'INR' }, trend: rows })
}

async function upsert(rows: Row[], errors: Err[]) {
  if (rows.length === 0) return
  const { error } = await db.from(TABLE).upsert(rows.map(r => ({ ...r, updated_at: new Date().toISOString() })), { onConflict: 'day' })
  if (error) errors.push({ rate: 'all', source: 'database', code: 'E502', message: error.message })
}

async function latest() {
  const errors: Err[] = []
  const quiet: Err[] = []                        // logged only (fallback worked)
  const fail = (list: Err[], rate: string, source: string, prefix: string, e: unknown) => list.push({
    rate, source, code: `E${prefix}${e instanceof UpstreamError ? e.kind : '03'}`, message: e instanceof Error ? e.message : String(e),
  })
  const now = new Date().toISOString(), today = istDay()

  const checks = await db.from(TABLE).select('metals_checked_at,forex_checked_at').eq('day', today).maybeSingle()
  if (checks.error) errors.push({ rate: 'all', source: 'database', code: 'E501', message: checks.error.message })
  const checked = checks.data ?? {}

  // Forex first (platinum fallback needs USD/INR).
  if (age(checked.forex_checked_at) >= FOREX_TTL) {
    try {
      const row = await forexLatest()
      await upsert([row], errors)
      const oldest = await db.from(TABLE).select('day').not('usd', 'is', null).order('day').limit(1)
      const yearAgo = istDay(Date.now() - 365 * 86400000)
      if (!oldest.error && (!oldest.data?.[0] || oldest.data[0].day > yearAgo)) {
        try { await upsert(await forexHistory(yearAgo, String(row.day)), errors) } catch (e) { fail(quiet, 'forex', 'frankfurter-history', '4', e) }
      }
      await upsert([{ day: today, forex_checked_at: now }], errors)
    } catch (e) { fail(errors, 'forex', 'frankfurter', '4', e) }
  }

  if (age(checked.metals_checked_at) >= METALS_TTL) {
    let page: ReturnType<typeof parseIbja> | null = null
    try { page = parseIbja(await get(IBJA, false), today) }
    catch (e) { for (const [m, p] of [['gold', '1'], ['silver', '2'], ['platinum', '3']]) fail(m === 'platinum' ? quiet : errors, m, 'ibja', p, e) }
    if (page) {
      for (const metal of ['gold', 'silver', 'platinum'] as const) {
        const rows = [...page.days[metal]].map(([day, q]) => ({ day, [metal]: q.value, [`${metal}_session`]: q.session, ...(metal === 'platinum' ? { platinum_source: 'IBJA' } : {}) }))
        await upsert(rows, errors)
        if (!page.currentDay[metal]) fail(metal === 'platinum' ? quiet : errors, metal, 'ibja', { gold: '1', silver: '2', platinum: '3' }[metal], new UpstreamError('03', `ibja: no current ${metal} rate`))
      }
    }
    if (!page?.currentDay.platinum) {             // international estimate for today only
      try {
        const usd = await db.from(TABLE).select('usd').not('usd', 'is', null).order('day', { ascending: false }).limit(1)
        const usdInr = num(Number(usd.data?.[0]?.usd))
        if (!usdInr) throw new UpstreamError('03', 'no USD/INR for platinum conversion')
        await upsert([{ day: today, platinum: await spotPlatinum(usdInr), platinum_session: null, platinum_source: 'INTL' }], errors)
      } catch (e) { errors.push(...quiet.filter(q => q.rate === 'platinum')); fail(errors, 'platinum', 'gold-api-platinum', '31', e) }
    }
    await upsert([{ day: today, metals_checked_at: now }], errors)
  }
  await logErrors([...errors, ...quiet])

  // Latest non-null value per rate.
  const pick = async (cols: string, notNull: string) => (await db.from(TABLE).select(cols).not(notNull, 'is', null).order('day', { ascending: false }).limit(1)).data?.[0] as Row | undefined
  const [g, s, p, f, cr] = await Promise.all([
    pick('day,gold,gold_session', 'gold'), pick('day,silver,silver_session', 'silver'),
    pick('day,platinum,platinum_session,platinum_source', 'platinum'), pick('day,usd,eur,gbp', 'usd'),
    db.from(TABLE).select('metals_checked_at,forex_checked_at').eq('day', today).maybeSingle(),
  ])
  const c: Row = (await Promise.resolve(cr)).data ?? {}
  const rate = (value: unknown, extra: Row) => num(Number(value)) === null ? null : { value: Number(value), ...extra }
  const rates = {
    gold: rate(g?.gold, { unit: 'INR/10g', date: g?.day, session: g?.gold_session, source: 'IBJA', fetchedAt: c.metals_checked_at }),
    silver: rate(s?.silver, { unit: 'INR/100g', date: s?.day, session: s?.silver_session, source: 'IBJA', fetchedAt: c.metals_checked_at }),
    platinum: rate(p?.platinum, { unit: 'INR/10g', date: p?.day, session: p?.platinum_session, source: p?.platinum_source, fetchedAt: c.metals_checked_at }),
    usd: rate(f?.usd, { unit: 'INR', date: f?.day, fetchedAt: c.forex_checked_at }),
    eur: rate(f?.eur, { unit: 'INR', date: f?.day, fetchedAt: c.forex_checked_at }),
    gbp: rate(f?.gbp, { unit: 'INR', date: f?.day, fetchedAt: c.forex_checked_at }),
  }
  const shown = errors.map(({ rate, code }) => ({ rate, code }))
  const missing = Object.values(rates).some(r => r === null)
  return json({ v: 1, status: shown.length === 0 && !missing ? 'ok' : Object.values(rates).every(r => r === null) ? 'error' : 'partial', day: today, rates, errors: shown })
}

// Unique errors: one row per (source, code); a repeat only refreshes the message and time.
async function logErrors(list: Err[]) {
  if (list.length === 0) return
  const rows = [...new Map(list.map(e => [`${e.source}|${e.code}`, { source: e.source, code: e.code, message: e.message.slice(0, 500), last_seen_at: new Date().toISOString() }])).values()]
  await db.from('bullion_forex_errors').upsert(rows, { onConflict: 'source,code' })
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' } })
  if (req.method !== 'GET') return json({ v: 1, errors: [{ rate: 'all', code: 'E405' }] }, 405)
  const days = new URL(req.url).searchParams.get('days')
  if (days !== null) {
    const n = Number(days)
    if (!Number.isInteger(n) || n < 1 || n > 2200) return json({ v: 1, errors: [{ rate: 'all', code: 'E400' }] }, 400)
    return trend(n)
  }
  try { return await latest() }
  catch (e) { console.error(e); return json({ v: 1, status: 'error', rates: null, errors: [{ rate: 'all', code: 'E500' }] }, 500) }
})
