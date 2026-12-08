# Bullion Forex 1.0.6

Install Bullion-Forex-v1.0.6.apk over your current app. Same package and signing key.

## Rates API (Supabase edge function `bullion-forex`)
The app and widget call one endpoint: `GET /functions/v1/bullion-forex` (no key). `GET ?days=N` (1–366) returns the daily trend.

| Rate | Unit | Source |
|---|---|---|
| Gold 999 | INR per 10 g | IBJA official page (ibjarates.com): today's AM/PM, previous dates, ~80-day chart |
| Silver 999 | INR per 100 g | IBJA official page (per kg ÷ 10) |
| Platinum 999 | INR per 10 g | IBJA official page; if missing, international spot (gold-api.com) × USD/INR for today only, marked `INTL` and shown as ≈₹ |
| USD, EUR, GBP | INR per unit | Frankfurter (ECB reference rates) |

Caching: metals re-checked hourly, forex every 6 hours. `bullion_forex_rates` has one row per rate date (trend source); each IBJA check also stores the page's history, and forex backfills one year on first run.
Errors: `bullion_forex_errors` keeps one row per distinct (source, code); repeats only refresh message and time.

### Error codes (shown in the app's date band and in place of missing values)
| Code | Meaning |
|---|---|
| E1xx / E2xx / E4xx | Gold / silver / forex source |
| E3xx / E31xx | Platinum IBJA / international fallback |
| xx = 01 / 02 / 03 | Unreachable or timeout / HTTP error / invalid data |
| E501 / E502 | Database read / write |
| E901 / E902 | App could not reach the API / invalid API response |

## App changes
- Single API instead of four providers; the widget now refreshes itself every 30 minutes.
- Bottom section (status, dates, Check rates button, sources) removed. Pull down to refresh; tap the date to see quote dates; "Last updated …" line at the bottom.
- Dashboard fills the screen, centered, on a teal damask background with gold ribbons and flourishes (assets/page-bg.webp from tools/make-bg.py). System bars stay plain black.
- Smoke over the whole app while loading (at least 1.2 s).
- Tap any rate (golden glow on its figure + haptic tick) to open Trends: Daily (last 15 days), Weekly / Monthly / Yearly (closing rate of each of the last 6 weeks / months / years), item picker, change since the first point, high and low over every daily rate in the span. Back closes it.
- Loading: rates reload only when the last load is over 10 minutes old (app icon, widget or returning to the app). Trend history is saved on the phone and refetched after 24 hours; today's point comes from the dashboard rate.
- Widget frame centered on its visible edges (was 1 px off).
- Removed unused rates.js and rate-cache.js; build script finds the SDK via ANDROID_HOME.

Sources: Indian Bullion and Jewellers Association (IBJA, ibjarates.com), Gold API (gold-api.com), Frankfurter (frankfurter.dev).
