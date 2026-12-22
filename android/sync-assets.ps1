# 게임 파일을 android/app/src/main/assets 로 복사한다 (문서·테스트·기록 제외)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dst  = Join-Path $PSScriptRoot 'app\src\main\assets'
if (Test-Path $dst) { Remove-Item $dst -Recurse -Force }
New-Item -ItemType Directory -Force $dst | Out-Null
foreach ($f in 'index.html','manifest.json','sw.js') { Copy-Item (Join-Path $root $f) $dst }
foreach ($d in 'css','js','assets','icons') { Copy-Item (Join-Path $root $d) (Join-Path $dst $d) -Recurse }
Get-ChildItem $dst -Recurse -Filter *.md | Remove-Item -Force
# 런처 아이콘
$res = Join-Path $PSScriptRoot 'app\src\main\res\mipmap-xxxhdpi'
New-Item -ItemType Directory -Force $res | Out-Null
Copy-Item (Join-Path $root 'icons\icon-192.png') (Join-Path $res 'ic_launcher.png') -Force
$n = (Get-ChildItem $dst -Recurse -File).Count
Write-Host "assets 복사 완료: 파일 $n 개 -> $dst"
