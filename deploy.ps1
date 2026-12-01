<#
通用部署推送工具 deploy.ps1
--------------------------------------------------
脚本不含任何项目信息，全部从 JSON 配置读。

配置查找与合并（后者覆盖前者）:
  1. 本地凭据:  dev\deploy.local.json   服务器地址、私钥路径，只在你这台机器上，不入库
  2. 项目结构:  脚本同目录\deploy.json（或 -Config 指定）  目录、文件清单、重启命令
  3. targets 里该目标自己的字段                            这一个目标的差异

两个文件都放在项目内，不放用户目录。凭据文件已被 .gitignore 忽略。

用法:
  .\deploy.ps1              推送到默认目标
  .\deploy.ps1 blog         指定目标
  .\deploy.ps1 -List        列出所有目标，显示登录地址来源
  .\deploy.ps1 -Diff        只连服务器比对差异，不上传、不重启
  .\deploy.ps1 -DryRun      只显示要传什么，不连服务器
  .\deploy.ps1 -All         跳过哈希比对，全部重传
  .\deploy.ps1 -Config x.json
#>

param(
  [Parameter(Position = 0)]
  [string]$Target = "",
  [string]$Config = "",
  [string]$GlobalConfig = "",
  [switch]$List,
  [switch]$Diff,
  [switch]$DryRun,
  [switch]$All
)

$ErrorActionPreference = "Stop"
$here = $PSScriptRoot

function Read-Json($path) {
  if (-not $path -or -not (Test-Path -LiteralPath $path)) { return $null }
  try {
    return Get-Content -LiteralPath $path -Raw -Encoding UTF8 | ConvertFrom-Json
  } catch {
    throw "配置文件格式有误: $path`n$($_.Exception.Message)"
  }
}

function Get-Sha256($path) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try {
    $fs = [System.IO.File]::OpenRead($path)
    try {
      return ([BitConverter]::ToString($sha.ComputeHash($fs)) -replace "-", "").ToLower()
    } finally { $fs.Dispose() }
  } finally { $sha.Dispose() }
}

function Expand-Home($p) {  if (-not $p) { return $p }
  $s = [string]$p
  if ($s.StartsWith("~/") -or $s.StartsWith("~\")) {
    return (Join-Path $env:USERPROFILE $s.Substring(2))
  }
  if ($s -eq "~") { return $env:USERPROFILE }
  return $s
}

$projectPath = if ($Config) { $Config } else { Join-Path $here "deploy.json" }
$localhostPath = Join-Path $here "dev\deploy.local.json"
$globalPath = if ($GlobalConfig) { $GlobalConfig } else { $localhostPath }

$gcfg = Read-Json $globalPath
$pcfg = Read-Json $projectPath
if (-not $gcfg -and -not $pcfg) {
  throw "没找到任何配置。请在 $projectPath 或 $globalPath 建一份"
}

# ---------- 合并 defaults ----------
$defaults = [ordered]@{}
foreach ($cfg in @($gcfg, $pcfg)) {
  if ($cfg -and $cfg.defaults) {
    foreach ($pp in $cfg.defaults.PSObject.Properties) { $defaults[$pp.Name] = $pp.Value }
  }
}

# ---------- 合并 targets ----------
$targets = [ordered]@{}
foreach ($cfg in @($gcfg, $pcfg)) {
  if ($cfg -and $cfg.targets) {
    foreach ($tp in $cfg.targets.PSObject.Properties) { $targets[$tp.Name] = $tp.Value }
  }
}

# ---------- 默认目标 ----------
$defName = ""
foreach ($cfg in @($gcfg, $pcfg)) {
  if ($cfg -and $cfg.default) { $defName = [string]$cfg.default }
}

$names = @($targets.Keys)
if ($names.Count -eq 0) { throw "配置里没有任何 target" }

if ($List) {
  Write-Host "本地凭据: $globalPath"
  Write-Host "项目结构: $projectPath"
  Write-Host ""
  foreach ($n in $names) {
    $raw = $targets[$n]
    $srv = if ($raw.server) { $raw.server } elseif ($defaults.Contains("server")) { "$($defaults['server'])  (继承)" } else { "(缺 server)" }
    $dir = if ($raw.remote_dir) { $raw.remote_dir } else { "" }
    $mark = if ($n -eq $defName) { " *默认" } else { "" }
    Write-Host ("  {0,-14} {1}:{2}{3}" -f $n, $srv, $dir, $mark)
  }
  exit 0
}

$tname = if ($Target) { $Target } else { $defName }
if (-not $tname) { throw "没有指定目标，配置里也没有 default" }
if ($names -notcontains $tname) { throw "没有名为 '$tname' 的目标，可选: $($names -join ', ')" }

# ---------- 合并单个目标 ----------
$opt = [ordered]@{}
foreach ($k in $defaults.Keys) { $opt[$k] = $defaults[$k] }
foreach ($pp in $targets[$tname].PSObject.Properties) { $opt[$pp.Name] = $pp.Value }

if (-not $opt["server"]) { throw "目标 $tname 缺少 server（项目和全局都没配）" }
if (-not $opt["remote_dir"]) { throw "目标 $tname 缺少 remote_dir" }

$server = [string]$opt["server"]
$remote = [string]$opt["remote_dir"]
if (-not $remote.StartsWith("/")) { throw "remote_dir 必须是绝对路径，当前: $remote" }

# ---------- SSH 参数 ----------
$sshOpts = @()
$scpOpts = @()
if ($opt["ssh_key"]) {
  $key = Expand-Home $opt["ssh_key"]
  if (-not [System.IO.Path]::IsPathRooted($key)) { $key = Join-Path $here $key }
  if (-not $DryRun -and -not (Test-Path -LiteralPath $key)) { throw "找不到私钥: $key" }
  $sshOpts += @("-i", $key)
  $scpOpts += @("-i", $key)
}
if ($opt["ssh_options"]) {
  foreach ($o in @($opt["ssh_options"])) {
    if ($o) { $sshOpts += [string]$o; $scpOpts += [string]$o }
  }
}
$port = $opt["port"]
if ($port) {
  $sshOpts += @("-p", [string]$port)
  $scpOpts += @("-P", [string]$port)
}

Write-Host "==> 目标 [$tname] ${server}:${remote}" -ForegroundColor Cyan
if ($sshOpts.Count -gt 0) { Write-Host "    ssh 参数: $($sshOpts -join ' ')" }

# ---------- 解析文件 ----------
$patterns = @($opt["include"])
if ($patterns.Count -eq 0) { throw "目标 $tname 缺少 include" }
$excludes = @($opt["exclude"])

$found = @()
foreach ($p in $patterns) {
  $found += @(Get-ChildItem -Path (Join-Path $here $p) -File -ErrorAction SilentlyContinue)
}
if ($found.Count -eq 0) { throw "include 没匹配到文件: $($patterns -join ', ')" }

$files = @()
foreach ($f in ($found | Sort-Object FullName -Unique)) {
  $bad = $false
  foreach ($ex in $excludes) {
    if ($f.Name -like $ex) { $bad = $true; break }
    foreach ($seg in ($ex -split "/")) {
      if ($seg -and ($f.FullName -like "*\$seg\*")) { $bad = $true; break }
    }
    if ($bad) { break }
  }
  if (-not $bad) { $files += $f }
}

Write-Host "    候选文件 $($files.Count) 个"

# ---------- 比对 ----------
$local = @{}
foreach ($f in $files) {
  $local[$f.Name] = @{
    path = $f.FullName
    hash = Get-Sha256 $f.FullName
  }
}

$toSend = @()
$same = 0

if ($All -or $DryRun) {
  $toSend = @($files | ForEach-Object { $_.Name })
} else {
  Write-Host "==> 比对服务器上的文件" -ForegroundColor Cyan
  $flist = ($files | ForEach-Object { $_.Name }) -join " "
  $raw = & ssh @sshOpts $server "cd '$remote' 2>/dev/null && sha256sum $flist 2>/dev/null" 2>$null
  $remoteHash = @{}
  foreach ($line in ($raw -split "`n")) {
    $line = $line.Trim()
    if ($line -match "^([0-9a-f]{64})\s+(.+)$") { $remoteHash[$Matches[2]] = $Matches[1] }
  }
  foreach ($f in $files) {
    if ($remoteHash[$f.Name] -and $remoteHash[$f.Name] -eq $local[$f.Name].hash) { $same++ }
    else { $toSend += $f.Name }
  }
}

Write-Host "    未变化 $same 个，需上传 $($toSend.Count) 个"

foreach ($n in $toSend) {
  $why = if ($All -or $DryRun) { "(全部)" } else { "(有改动)" }
  Write-Host "    $n $why"
}

if ($Diff) {
  Write-Host ""
  Write-Host "Diff 结束，未上传、未重启。" -ForegroundColor Yellow
  exit 0
}

if ($DryRun) {
  Write-Host ""
  Write-Host "DryRun 结束，没有连接服务器。" -ForegroundColor Yellow
  exit 0
}

# ---------- 上传 ----------
if ($toSend.Count -gt 0) {
  Write-Host "==> 上传" -ForegroundColor Cyan
  $paths = @($toSend | ForEach-Object { $local[$_].path })
  & scp @scpOpts @paths "$($server):$remote/"
  if ($LASTEXITCODE -ne 0) { throw "scp 失败，退出码 $LASTEXITCODE" }
  Write-Host "    上传完成"
} else {
  Write-Host "服务器已是最新，跳过上传。" -ForegroundColor Green
}

# ---------- 收尾 ----------
if ($opt["post_command"]) {
  Write-Host "==> 执行: $($opt['post_command'])" -ForegroundColor Cyan
  & ssh @sshOpts $server "cd '$remote' && $($opt['post_command'])"
  if ($LASTEXITCODE -ne 0) { throw "收尾命令失败，退出码 $LASTEXITCODE" }
}

if ($opt["check_command"]) {
  Write-Host "==> 检查: $($opt['check_command'])" -ForegroundColor Cyan
  & ssh @sshOpts $server "cd '$remote' && $($opt['check_command'])"
}

Write-Host ""
Write-Host "完成。配置和数据都没有被动过。" -ForegroundColor Green
