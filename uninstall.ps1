# 安全卸载脚本（薄封装转发至 install.ps1 -Action uninstall）
# 用法:
#   .\uninstall.ps1
#   .\uninstall.ps1 -Plugin hud -Yes -PurgeData
param(
    [ValidateSet("all", "hud", "nest")]
    [string]$Plugin = "all",
    [string]$Magpie = "",
    [switch]$Yes,
    [switch]$PurgeData
)

& (Join-Path $PSScriptRoot "install.ps1") -Action uninstall -Plugin $Plugin -Magpie $Magpie -Yes:$Yes -PurgeData:$PurgeData
exit $LASTEXITCODE
