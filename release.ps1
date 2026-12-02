# 鹊巢 / 鹊楼 双轨解耦发版脚本（Windows PowerShell）
# 用法:
#   .\release.ps1                              # 默认（split）：本地验证打包推 npm + 推标签交由 GitHub 云端编发 4 平台 Rust
#   .\release.ps1 -Mode npm-only               # 仅本地打包发布 npm，不推 Git 标签
#   .\release.ps1 -Mode rust-only              # 仅推 main 与 hud-v<ver> 标签交由 GitHub 云端编发 Rust
#   .\release.ps1 -Mode pack                   # 仅全量检验并打包到 dist\，不推 Git、不发 npm
#   .\release.ps1 -DryRun                      # 全流程演练
param(
    [ValidateSet("split", "npm-only", "rust-only", "pack", "ci", "local")]
    [string]$Mode = "split",
    [ValidateSet("all", "hud", "nest")]
    [string]$Target = "all",
    [string]$Version = "",
    [switch]$DryRun,
    [switch]$BuildRust,
    [switch]$SkipRust,
    [switch]$SkipTests,
    [switch]$SkipGit,
    [switch]$WaitCi,
    [switch]$AllowDirty,
    [string]$Otp = "",
    [string]$Registry = "https://registry.npmjs.org/"
)

$ErrorActionPreference = "Stop"
$argsList = @("scripts/release.mjs", "--mode", $Mode, "--target", $Target, "--registry", $Registry)
if ($Version)    { $argsList += @("--version", $Version) }
if ($DryRun)     { $argsList += "--dry-run" }
if ($BuildRust)  { $argsList += "--build-rust" }
if ($SkipRust)   { $argsList += "--skip-rust" }
if ($SkipTests)  { $argsList += "--skip-tests" }
if ($SkipGit)    { $argsList += "--skip-git" }
if ($WaitCi)     { $argsList += "--wait-ci" }
if ($AllowDirty) { $argsList += "--allow-dirty" }
if ($Otp)        { $argsList += @("--otp", $Otp) }

Push-Location $PSScriptRoot
try {
    & node @argsList
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
