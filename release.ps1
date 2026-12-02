# 鹊巢 / 鹊楼 一键打包、跨平台 Rust 处理与推送 npm 发版入口（Windows PowerShell）
# 用法:
#   .\release.ps1                              # 推荐：推 Git + 标签触发 CI 编 4 平台 Rust + 下载完整包 + 登录发 npm
#   .\release.ps1 -Mode local                  # 本机极速发 npm（仅含本机 Windows Rust 二进制）
#   .\release.ps1 -Mode pack                   # 只检验与打包到 dist\，不推 Git、不发 npm
#   .\release.ps1 -Mode ci -SkipGit            # 直接拉取已有 Release 产物发 npm
#   .\release.ps1 -DryRun                      # 全流程演练
param(
    [ValidateSet("ci", "local", "pack")]
    [string]$Mode = "ci",
    [ValidateSet("all", "hud", "nest")]
    [string]$Target = "all",
    [string]$Version = "",
    [switch]$DryRun,
    [switch]$SkipRust,
    [switch]$SkipTests,
    [switch]$SkipGit,
    [switch]$AllowDirty,
    [string]$Otp = "",
    [string]$Registry = "https://registry.npmjs.org/"
)

$ErrorActionPreference = "Stop"
$argsList = @("scripts/release.mjs", "--mode", $Mode, "--target", $Target, "--registry", $Registry)
if ($Version)    { $argsList += @("--version", $Version) }
if ($DryRun)     { $argsList += "--dry-run" }
if ($SkipRust)   { $argsList += "--skip-rust" }
if ($SkipTests)  { $argsList += "--skip-tests" }
if ($SkipGit)    { $argsList += "--skip-git" }
if ($AllowDirty) { $argsList += "--allow-dirty" }
if ($Otp)        { $argsList += @("--otp", $Otp) }

Push-Location $PSScriptRoot
try {
    & node @argsList
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
