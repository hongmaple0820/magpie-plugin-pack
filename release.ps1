# 鹊巢 / 鹊楼 双轨解耦与纯 GitHub 离线发版脚本（Windows PowerShell）
# 用法:
#   .\release.ps1                              # 默认（split）：浏览器授权直发 npm + 推标签交 GitHub 云端编发 Rust 与 4 平台离线包
#   .\release.ps1 -Mode github                 # 纯 GitHub 离线分发（不发 npm）：推标签交 GitHub 产出 4 平台离线包 + .tgz + 二进制
#   .\release.ps1 -Mode npm-only               # 仅本地打包并在浏览器授权直发 npm，不推 Git 标签
#   .\release.ps1 -Mode pack                   # 仅全量检验并打包到 dist\，不推 Git、不发 npm
#   .\release.ps1 -DryRun                      # 全流程演练
param(
    [ValidateSet("split", "github", "github-only", "rust-only", "npm-only", "pack", "ci", "local")]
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
    [switch]$KeepDist,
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
if ($KeepDist)   { $argsList += "--keep-dist" }
if ($Otp)        { $argsList += @("--otp", $Otp) }

Push-Location $PSScriptRoot
try {
    & node @argsList
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
