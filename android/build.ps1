# 把 mobile/ 的前端打进一个极简 WebView 壳，产出可直接安装的 APK。
# 依赖：JDK 17（javac / keytool 在 PATH），以及 .build/tools 下的 aapt2、d8、zipalign、apksigner、android.jar
# 首次使用见 README.md 里的"准备工具链"。

param(
  [switch]$Install,          # 打完直接 adb install
  [string]$Serial = ''       # 指定设备序列号（多台设备时）
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$build = Join-Path $root '.build'
$gen = Join-Path $build 'gen'
$out = Join-Path $root 'dist'
$mobile = Join-Path (Split-Path $root -Parent) 'mobile'

function Resolve-Sdk {
  $cands = @()
  if ($env:ANDROID_HOME) { $cands += $env:ANDROID_HOME }
  if ($env:ANDROID_SDK_ROOT) { $cands += $env:ANDROID_SDK_ROOT }
  $cands += 'D:\Code\Develop\AndroidSdk'                              # 本机现成的 SDK
  $cands += (Join-Path $env:LOCALAPPDATA 'Android\Sdk')
  $cands += (Join-Path $build 'tools')                               # 项目内自带的工具链（可选）
  foreach ($c in $cands) {
    if ($c -and (Test-Path $c) -and (Get-ChildItem $c -Recurse -Filter 'aapt2.exe' -ErrorAction SilentlyContinue | Select-Object -First 1)) { return $c }
  }
  throw '找不到 Android SDK（aapt2）。请设置 ANDROID_HOME，或把 build-tools 放到 D:\Code\Develop\AndroidSdk'
}

$sdk = Resolve-Sdk
$aapt2 = (Get-ChildItem $sdk -Recurse -Filter 'aapt2.exe' | Sort-Object FullName -Descending | Select-Object -First 1).FullName
$btDir = Split-Path $aapt2 -Parent
$d8 = Join-Path $btDir 'd8.bat'
$zipalign = Join-Path $btDir 'zipalign.exe'
$apksigner = Join-Path $btDir 'apksigner.bat'
$androidJar = (Get-ChildItem $sdk -Recurse -Filter 'android.jar' -ErrorAction SilentlyContinue |
  Sort-Object FullName -Descending | Select-Object -First 1).FullName
if (-not $androidJar) { throw '找不到 platforms 下的 android.jar' }

Write-Host "> SDK: $sdk"

Write-Host '> 准备资源'
if (Test-Path $gen) { Remove-Item $gen -Recurse -Force }
New-Item -ItemType Directory -Force -Path $gen, (Join-Path $gen 'assets'), (Join-Path $gen 'classes'), (Join-Path $gen 'dex'), $out | Out-Null

Copy-Item (Join-Path $mobile 'index.html') $gen\assets -Force
Copy-Item (Join-Path $mobile 'style.css') $gen\assets -Force
Copy-Item (Join-Path $mobile 'skin-card.css') $gen\assets -Force
Copy-Item (Join-Path $mobile 'model.js') $gen\assets -Force
Copy-Item (Join-Path $mobile 'store.js') $gen\assets -Force
Copy-Item (Join-Path $mobile 'platform.js') $gen\assets -Force
Copy-Item (Join-Path $mobile 'app.js') $gen\assets -Force
Copy-Item (Join-Path $mobile 'manifest.webmanifest') $gen\assets -Force
Copy-Item (Join-Path $mobile 'icon-192.png'), (Join-Path $mobile 'icon-512.png') $gen\assets -Force

Write-Host '> aapt2 compile'
& $aapt2 compile --dir (Join-Path $root 'res') -o (Join-Path $gen 'res.zip')
if ($LASTEXITCODE -ne 0) { throw 'aapt2 compile 失败' }

# 版本号：只看 version.txt，只有发版时手动 +1（不再跟 commit 数绑定，免得随便改点东西版本就跳）
$vf = Join-Path $root 'version.txt'
if (-not (Test-Path $vf)) { Set-Content -LiteralPath $vf -Value '1.1' -Encoding UTF8 -NoNewline }
$versionName = (Get-Content -LiteralPath $vf -Raw).Trim()
# 三段式版本号（1.31.2）：versionCode = 主*10000 + 次*100 + 修订，末段只在小改动时 +1，版本号就不会一路往上窜
$parts = @($versionName.Split('.'))
$maj = if ($parts.Length -ge 1) { [int]$parts[0] } else { 1 }
$min = if ($parts.Length -ge 2) { [int]$parts[1] } else { 0 }
$pat = if ($parts.Length -ge 3) { [int]$parts[2] } else { 0 }
$verCode = $maj * 10000 + $min * 100 + $pat
if ($verCode -le 0) { $verCode = 1 }
$rev = $verCode
Write-Host "> 版本: $versionName (versionCode $verCode)"

$mfSrc = Join-Path $root 'AndroidManifest.xml'
$mfGen = Join-Path $gen 'AndroidManifest.xml'
$mf = Get-Content -LiteralPath $mfSrc -Raw
$mf = $mf -replace 'android:versionCode="\d+"', "android:versionCode=`"$rev`""
$mf = $mf -replace 'android:versionName="[^"]*"', "android:versionName=`"$versionName`""
[System.IO.File]::WriteAllText($mfGen, $mf, (New-Object System.Text.UTF8Encoding($false)))

Write-Host '> aapt2 link'
& $aapt2 link -o (Join-Path $gen 'unsigned.apk') `
  -I $androidJar `
  --manifest $mfGen `
  -R (Join-Path $gen 'res.zip') `
  -A (Join-Path $gen 'assets') `
  --auto-add-overlay
if ($LASTEXITCODE -ne 0) { throw 'aapt2 link 失败' }

Write-Host '> javac'
$sources = Get-ChildItem (Join-Path $root 'src') -Recurse -Filter *.java | Select-Object -ExpandProperty FullName
& javac -source 8 -target 8 -encoding UTF-8 -classpath $androidJar -d (Join-Path $gen 'classes') $sources
if ($LASTEXITCODE -ne 0) { throw 'javac 失败' }

Write-Host '> d8'
& jar cf (Join-Path $gen 'classes.jar') -C (Join-Path $gen 'classes') .
& cmd /c "`"$d8`" --release --min-api 24 --lib `"$androidJar`" --output `"$gen\dex`" `"$gen\classes.jar`""
if ($LASTEXITCODE -ne 0) { throw 'd8 失败' }

Write-Host '> 把 classes.dex 塞进 APK'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$apkPath = Join-Path $gen 'unsigned.apk'
$zip = [System.IO.Compression.ZipFile]::Open($apkPath, 'Update')
$existing = $zip.GetEntry('classes.dex')
if ($existing) { $existing.Delete() }
$entry = $zip.CreateEntry('classes.dex', [System.IO.Compression.CompressionLevel]::Optimal)
$dexBytes = [System.IO.File]::ReadAllBytes((Join-Path $gen 'dex\classes.dex'))
$stream = $entry.Open()
$stream.Write($dexBytes, 0, $dexBytes.Length)
$stream.Dispose()
$zip.Dispose()

Write-Host '> zipalign'
& $zipalign -f 4 $apkPath (Join-Path $gen 'aligned.apk')
if ($LASTEXITCODE -ne 0) { throw 'zipalign 失败' }

Write-Host '> 签名'
$ks = Join-Path $build 'planbook.keystore'
if (-not (Test-Path $ks)) {
  & keytool -genkeypair -keystore $ks -alias planbook -keyalg RSA -keysize 2048 -validity 10950 `
    -storepass planbook -keypass planbook -dname "CN=Daily Plan, O=Local, C=CN"
  if ($LASTEXITCODE -ne 0) { throw 'keystore 生成失败' }
}
$apk = Join-Path $out 'daily-plan.apk'
& cmd /c "`"$apksigner`" sign --ks `"$ks`" --ks-key-alias planbook --ks-pass pass:planbook --key-pass pass:planbook --out `"$apk`" `"$(Join-Path $gen 'aligned.apk')`""
if ($LASTEXITCODE -ne 0) { throw 'apksigner 失败' }

$size = [math]::Round((Get-Item $apk).Length / 1KB)
Write-Host "完成：$apk（$size KB，版本 $versionName / $rev）"

if ($Install) {
  $adb = Join-Path $sdk 'platform-tools\adb.exe'
  if (-not (Test-Path $adb)) { throw "找不到 adb：$adb" }
  if ($Serial) { & $adb -s $Serial install -r $apk } else { & $adb install -r $apk }
}
