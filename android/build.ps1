# Builds the release APK (not debuggable) into releases\v<version>\Bullion-Forex-v<version>.apk.
# Author: Aniruddha DuttaChowdhury · ADChowdhury
# Per-machine settings are git-ignored and never written here:
#   local.properties             sdk.dir=<Android SDK>, jdk.dir=<JDK>   (falls back to ANDROID_HOME / JAVA_HOME)
#   signing\signing.properties   storeFile=signing\<key>.keystore, keyAlias=..., storePassword=..., keyPassword=...
# Keep the original signing key: a different key cannot upgrade existing installations.
$ErrorActionPreference = 'Stop'
function Props([string]$path) {
    $h = @{}
    if (Test-Path -LiteralPath $path) { foreach ($line in Get-Content -LiteralPath $path) { if ($line -match '^\s*([^#=]+?)\s*=\s*(.*)$') { $h[$matches[1]] = $matches[2].Trim() } } }
    return $h
}
function Check([string]$step) { if ($LASTEXITCODE -ne 0) { throw "$step failed ($LASTEXITCODE)" } }
Push-Location $PSScriptRoot
try {
    $manifest = [xml](Get-Content -Raw -LiteralPath AndroidManifest.xml)
    $version = $manifest.manifest.GetAttribute('versionName', 'http://schemas.android.com/apk/res/android')
    $local = Props 'local.properties'
    $sign = Props 'signing\signing.properties'
    $sdk = @($local['sdk.dir'], $env:ANDROID_HOME, (Join-Path $env:LOCALAPPDATA 'Android\Sdk')) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
    if (-not $sdk) { throw 'Android SDK not found: set sdk.dir in local.properties or ANDROID_HOME' }
    $jdk = @($local['jdk.dir'], $env:JAVA_HOME) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
    if (-not $jdk) { throw 'JDK not found: set jdk.dir in local.properties or JAVA_HOME' }
    foreach ($key in 'storeFile', 'keyAlias', 'storePassword', 'keyPassword') { if (-not $sign[$key]) { throw "Missing $key in signing\signing.properties" } }

    $env:JAVA_HOME = $jdk
    $env:SKIP_JDK_VERSION_CHECK = '1'
    $env:JAVA_OPTS = '--enable-native-access=ALL-UNNAMED'
    $env:BF_STORE_PASS = $sign['storePassword']; $env:BF_KEY_PASS = $sign['keyPassword']
    $tools = Join-Path $sdk 'build-tools\36.0.0'
    $platform = Join-Path $sdk 'platforms\android-36\android.jar'
    $out = "releases\v$version\Bullion-Forex-v$version.apk"

    if (Test-Path work) { Remove-Item -Recurse -Force work }
    New-Item -ItemType Directory -Force -Path work\gen, work\classes, work\dex, "releases\v$version" | Out-Null
    & "$tools\aapt.exe" package -f -m -M AndroidManifest.xml -I $platform -S res -J work\gen
    Check 'Resource generation'
    & "$jdk\bin\javac.exe" --release 8 -classpath $platform -d work\classes ((Get-ChildItem -Recurse -Filter '*.java' src, work\gen).FullName)
    Check 'Java compilation'
    & "$tools\d8.bat" --lib $platform --min-api 26 --output work\dex ((Get-ChildItem -Recurse -Filter '*.class' work\classes).FullName)
    Check 'DEX compilation'
    & "$tools\aapt.exe" package -f -M AndroidManifest.xml -I $platform -S res -A assets -F work\unsigned.apk
    Check 'APK packaging'
    Push-Location work\dex
    try { & "$tools\aapt.exe" add -f '..\unsigned.apk' classes.dex; Check 'DEX packaging' } finally { Pop-Location }
    & "$tools\zipalign.exe" -f -p 4 work\unsigned.apk work\aligned.apk
    Check 'APK alignment'
    & "$tools\apksigner.bat" sign --ks $sign['storeFile'] --ks-key-alias $sign['keyAlias'] --ks-pass env:BF_STORE_PASS --key-pass env:BF_KEY_PASS --out $out work\aligned.apk
    Check 'APK signing'
    & "$tools\apksigner.bat" verify --verbose $out
    Check 'Signature verification'
    Remove-Item -Force "$out.idsig" -ErrorAction SilentlyContinue
    Write-Output "Built android\$out (version $version)"
} finally {
    Remove-Item Env:BF_STORE_PASS, Env:BF_KEY_PASS -ErrorAction SilentlyContinue
    Pop-Location
}
