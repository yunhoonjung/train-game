# 사용법: powershell -ExecutionPolicy Bypass -File android\build-apk.ps1
$ErrorActionPreference = 'Stop'
$tc   = 'C:\Temp\android-toolchain'
$here = $PSScriptRoot
$env:JAVA_HOME        = "$tc\jdk\jdk-17.0.21.1+2"
$env:ANDROID_HOME     = "$tc\sdk"
$env:ANDROID_SDK_ROOT = "$tc\sdk"
$env:PATH = "$env:JAVA_HOME\bin;$env:PATH"

# 키 정보 (저장소 밖)
$info = @{}
Get-Content 'C:\Users\yunho\.trainpgame-keys\keystore-info.txt' | ForEach-Object { $k,$v = $_ -split '=',2; $info[$k] = $v }
$env:TRAIN_KS_FILE  = $info['store']
$env:TRAIN_KS_PASS  = $info['password']
$env:TRAIN_KS_ALIAS = $info['alias']

& "$here\sync-assets.ps1"

Push-Location $here
try {
    $gw = Join-Path $here 'gradlew.bat'
    if (-not (Test-Path $gw)) { & "$tc\gradle-8.7\bin\gradle.bat" wrapper --gradle-version 8.7 --no-daemon }
    & $gw assembleRelease --no-daemon
    if ($LASTEXITCODE -ne 0) { throw 'gradle 실패' }
} finally { Pop-Location }

$apk = Get-ChildItem "$here\app\build\outputs\apk\release\*.apk" | Select-Object -First 1
New-Item -ItemType Directory -Force "$here\out" | Out-Null
$out = "$here\out\기찻길공작소.apk"
Copy-Item $apk.FullName $out -Force
$bt = Get-ChildItem "$tc\sdk\build-tools" | Select-Object -First 1
& "$($bt.FullName)\apksigner.bat" verify --verbose $out
Write-Host ("APK: {0} ({1:N2} MB)" -f $out, ((Get-Item $out).Length/1MB))
