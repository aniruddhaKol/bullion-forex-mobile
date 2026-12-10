# Bullion Forex Mobile

Android Indian bullion and forex rates with a home-screen widget by **Aniruddha DuttaChowdhury** · **ADChowdhury**.

**Latest source version:** 1.0.9 · **Application ID:** `com.bullionforex.app`

[Latest published APK](https://github.com/aniruddhaKol/bullion-forex-mobile/releases/latest) · [v1.0.9 release notes](docs/releases/v1.0.9.md)

Bullion Forex shows India's benchmark gold, silver and platinum rates from IBJA and the rupee rates of the US dollar, euro and pound on one ornate dashboard and a resizable home-screen widget. Tap any rate to see its daily, weekly, monthly or yearly trend.

## Screenshots

Actual screens captured on the Android emulator with **live rates** of 8–10 December 2026 (dashboard and Trends from v1.0.9; widget, refreshing, item picker and tap from v1.0.6–v1.0.8, unchanged since). The pinch-zoom view is rendered from the same app page in Microsoft Edge with a simulated pinch. Select an image to see it at full resolution.

| Dashboard | Home-screen widget |
| --- | --- |
| <img src="previews/latest/dashboard.png" alt="Dashboard with gold, silver, platinum and USD, EUR, GBP rates and the last-updated line" width="300"> | <img src="previews/latest/widget.png" alt="Home-screen widget showing the same rates in the ornate frame" width="300"> |

| Trends · Daily | Trends · Monthly |
| --- | --- |
| <img src="previews/latest/trends-daily.png" alt="Gold daily trend with change, high and low" width="300"> | <img src="previews/latest/trends-monthly.png" alt="Gold monthly trend with change since August, high and low" width="300"> |

| Trends · tap a point | Trends · pinch zoom |
| --- | --- |
| <img src="previews/latest/trends-tap.png" alt="Daily gold trend with a tapped point showing its value and date" width="300"> | <img src="previews/latest/trends-zoom.png" alt="Zoomed-in gold trend with the Reset button and a selected point" width="300"> |

| Trends · item picker | Refreshing |
| --- | --- |
| <img src="previews/latest/trends-picker.png" alt="Trends item picker listing gold, silver, platinum and the three currencies" width="300"> | <img src="previews/latest/refreshing.png" alt="Loading smoke over the dashboard while rates refresh" width="300"> |

## Features

### 💰 Rates
- 🥇 Gold 24K (999) per 10 g, 🥈 silver 999 per 100 g and 💎 platinum 999 per 10 g from IBJA's published AM and PM rates, in Indian rupees.
- 💱 1 US dollar, euro and pound sterling in rupees from ECB reference rates.
- 🇮🇳 Indian rates only; platinum falls back to an international estimate, marked ≈₹, only when IBJA has no rate.
- ⚠️ When a source is unavailable, a short error code (for example `E101`) appears in the date band and in place of a missing value.

### 📈 Trends
- 👆 Tap any rate for its trend; the tapped figure glows gold with a light haptic tick.
- 📅 **Daily** (last 15 days), **Weekly**, **Monthly** and **Yearly** (closing rate of each of the last 6 periods).
- 🔀 Switch between all six rates from the item picker.
- 📊 Change since the first point, and high and low over every daily rate in the span.
- 🎯 Tap a point to see its value and date; tap again or on empty space for the latest value.
- 🔍 Pinch to zoom up to 6x and drag to pan; **Reset** returns to the full chart, and pulling down clears zoom and selection and reloads.

### 🏠 Home-screen widget
- 🖼️ Resizable widget with the full ornate frame at every size, centred and transparent outside the frame.
- 🔄 Refreshes itself once a day (every 30 minutes up to 1.0.6); tap it to open the app.

### ⚡ Refresh
- ⬇️ Pull down anywhere to refresh; smoke covers the app while rates load.
- 🕘 Rates reload automatically only when the last load is over 24 hours old (10 minutes up to 1.0.6); pull down to reload any time.
- 📦 Each trend view is downloaded ready-made (at most 15 points) and kept on the phone for 24 hours, so switching ranges and items is instant.
- 📴 Saved rates stay visible offline, with a "Last updated" time at the bottom.

### 🎨 Look and feel
- 👑 Ornate gold dashboard on a teal damask background with gold ribbons and flourishes.
- 📱 Android 8 and later, portrait only; the phone's status and navigation bars stay untouched.

## Source and build

- `android/`: Java WebView shell and widget (`src/`), the dashboard and trends UI (`assets/`), Android resources (`res/`) and `build.ps1`. The current signed APK is in `android/releases/`; every version is a [release](https://github.com/aniruddhaKol/bullion-forex-mobile/releases) and a git tag.
- `supabase/`: the `bullion-forex` Edge Function (`functions/`), the current schema (`schema.sql`) and the dated `migrations/` that produced it. See the [backend notes](docs/backend.md).
- `tools/`: generators for the page background and the trends icon; `tests/`: logic tests (`node tests/test-logic.cjs`); `docs/releases/`: release notes; `previews/latest/`: the screenshots above.
- Build with `./android/build.ps1` (Android SDK platform 36/build-tools 36.0.0 and a compatible JDK). Machine settings live in git-ignored files: `android/local.properties` (`sdk.dir`, `jdk.dir`; otherwise `ANDROID_HOME` / `JAVA_HOME`) and `android/signing/signing.properties` (`storeFile`, `keyAlias`, `storePassword`, `keyPassword`). Keep the original signing key for compatible updates; signing keys and service keys are not committed.

## Attribution

Rates are from the [India Bullion and Jewellers Association](https://www.ibjarates.com/) (gold, silver, platinum), ECB reference rates via [Frankfurter](https://www.frankfurter.dev/) (forex) and, as a platinum fallback only, [Gold API](https://api.gold-api.com/). Provider names identify the data sources; they belong to their respective owners and do not imply endorsement. See [third-party notices](THIRD-PARTY-NOTICES.md) for provenance and remaining permissions.

## License

Copyright © 2026 Aniruddha DuttaChowdhury.

Original project material is licensed under the **PolyForm Noncommercial License 1.0.0**. Personal, academic, research, educational and other qualifying noncommercial uses, modifications and redistribution are permitted in accordance with its terms. Commercial uses outside those permissions require separate authorization from the copyright holder.

Anyone redistributing covered software, including within another application, must pass along the license terms or their URL and all applicable Required Notices identifying the original author, project and source repository. This license does not require publication of the modified application's source code.

For complete terms, see [LICENSE.md](LICENSE.md). Third-party software, libraries, fonts, data and artwork remain subject to their respective licenses; see [third-party notices and unresolved permissions](THIRD-PARTY-NOTICES.md).

### Redistribution attribution example

For an application derived from `bullion-forex-mobile`, accompany the distributed software with the license terms or their URL and these notices, for example in licensing documents or an attribution file:

```text
Based on: bullion-forex-mobile
Required Notice: Copyright © 2026 Aniruddha DuttaChowdhury.
Required Notice: Original Author: Aniruddha DuttaChowdhury.
Required Notice: Original Project: bullion-forex-mobile.
Required Notice: Original Source: https://github.com/aniruddhaKol/bullion-forex-mobile
License: PolyForm Noncommercial License 1.0.0
License terms: https://polyformproject.org/licenses/noncommercial/1.0.0
```

An About screen acknowledgment is encouraged. The standard license does not impose separate app-store attribution or UI-branding requirements, or require public disclosure of modified source code.
