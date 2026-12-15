# 发版：构建 APK → 在 GitHub 建 Release → 上传 apk 资产。
# App 里「检查更新」读的就是这个 latest release：tag 与 versionCode 对应（v12 ↔ 1.12）。
#
# 首次使用：
#   1. GitHub → Settings → Developer settings → Personal access tokens (classic)
#   2. 勾选 repo 权限，生成后把 token 写进 dev/github.token（已在 .gitignore 里）
#   3. pwsh -File .\release.ps1
#
# 参数：
#   -Token   临时指定 token（默认读 dev/github.token）
#   -Draft   发成草稿，先不公开
#   -Push    顺带把当前分支和 tag 推到 origin

param(
  [string]$Token = '',
  [switch]$Draft,
  [switch]$Push
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$repoRoot = Split-Path $root -Parent
$owner = 'xf94666'
$repoName = 'daybook'

if (-not $Token) {
  $f = Join-Path $repoRoot 'dev\github.token'
  if (Test-Path $f) { $Token = (Get-Content -LiteralPath $f -Raw).Trim() }
}
if (-not $Token) { throw '缺少 GitHub token：写到 dev\github.token，或用 -Token 传入' }

# 版本号只认 version.txt：原来是按提交数算 1.<count>，和 build.ps1 的 versionCode 对不上，
# 发出去的 tag 永远比不上 App 里的版本，检查更新会一直说「已是最新」
$versionName = (Get-Content -LiteralPath (Join-Path $root 'version.txt') -Raw).Trim()
$tag = "v$versionName"
# tag 必须显式指到当前提交，避免打到默认分支的最新提交上
$sha = (git -C $repoRoot rev-parse HEAD).Trim()
$apk = Join-Path $root 'dist\daily-plan.apk'

Write-Host "> 构建 $versionName（tag $tag）"
& pwsh -NoProfile -File (Join-Path $root 'build.ps1') | Out-Host
if (-not (Test-Path $apk)) { throw "没找到产物 $apk" }

$headers = @{
  Authorization = "Bearer $Token"
  Accept        = 'application/vnd.github+json'
  'User-Agent'  = 'daybook-release'
}

Write-Host "> 创建 Release $tag"
$body = @{
  tag_name         = $tag
  target_commitish = $sha
  name       = "每日计划 $versionName"
  body       = "版本 $versionName`n`n- 新增多用户账号与云同步服务器（server/，零依赖 Node）`n- 同一账号多台设备同步：按 id 合并，设备列表显示最近在线与同步时间`n- 新增端到端加密：手机加密后才上传，服务器只存密文，换设备用恢复码`n- 账号名称直接复用「我的」账户名，服务器地址支持纯 IP:端口`n- Android 壳允许 http 明文请求，便于局域网/内网访问`n`n由 release.ps1 自动发布。"
  draft      = [bool]$Draft
  prerelease = $false
} | ConvertTo-Json -Compress

$rel = Invoke-RestMethod -Method Post -Uri "https://api.github.com/repos/$owner/$repoName/releases" `
  -Headers $headers -ContentType 'application/json' -Body $body

Write-Host "> 上传资产 daybook-$tag.apk"
$assetName = "daybook-$tag.apk"
$upload = "https://uploads.github.com/repos/$owner/$repoName/releases/$($rel.id)/assets?name=$assetName"
Invoke-RestMethod -Method Post -Uri $upload -Headers $headers `
  -ContentType 'application/vnd.android.package-archive' -InFile $apk | Out-Null

if ($Push) {
  Write-Host '> 推送分支与 tag'
  git -C $repoRoot tag -f $tag | Out-Null
  git -C $repoRoot push origin HEAD --tags
}

Write-Host "完成：$($rel.html_url)"
Write-Host "App 里点「检查更新」即可拿到 $versionName"
