<#
.SYNOPSIS
    Fetches your official Warframe profile from Digital Extremes (using your PC's residential IP)
    and uploads it to your Tenno Hub Cloudflare Worker KV snapshot so GitHub Pages can import it
    24/7 from any device with zero CORS issues.

.EXAMPLE
    # First run (saves your Account ID into %APPDATA%\TennoHub\proxy-sync.json and syncs once):
    .\sync-profile.ps1 -PlayerId "507f1f77bcf86cd799439011" -Platform pc

.EXAMPLE
    # Install a silent Windows Scheduled Task that syncs every 30 minutes while your PC is on:
    .\sync-profile.ps1 -InstallTask -IntervalMinutes 30

.EXAMPLE
    # Remove the Scheduled Task:
    .\sync-profile.ps1 -UninstallTask
#>
[CmdletBinding()]
param(
    [string]$PlayerId,
    [ValidateSet("pc", "ps", "xb", "swi", "mob", "and")]
    [string]$Platform,
    [string]$WorkerUrl,
    [string]$IngestToken,
    [string]$ConfigPath = (Join-Path $env:APPDATA "TennoHub\proxy-sync.json"),
    [switch]$InstallTask,
    [switch]$UninstallTask,
    [ValidateRange(5, 1440)]
    [int]$IntervalMinutes = 30
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$TaskName = "TennoHub-ProfileSync"

if ($UninstallTask) {
    if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
        Write-Host "Removed scheduled task '$TaskName'."
    } else {
        Write-Host "Scheduled task '$TaskName' does not exist."
    }
    return
}

$config = [ordered]@{
    workerUrl   = ""
    platform    = "pc"
    playerId    = ""
    ingestToken = ""
}

if (Test-Path -LiteralPath $ConfigPath) {
    $loaded = Get-Content -LiteralPath $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($loaded.workerUrl)   { $config.workerUrl   = [string]$loaded.workerUrl }
    if ($loaded.platform)    { $config.platform    = [string]$loaded.platform }
    if ($loaded.playerId)    { $config.playerId    = [string]$loaded.playerId }
    if ($loaded.ingestToken) { $config.ingestToken = [string]$loaded.ingestToken }
}

$changed = $false
if ($PSBoundParameters.ContainsKey("WorkerUrl")   -and $WorkerUrl.Trim())   { $config.workerUrl   = $WorkerUrl.Trim().TrimEnd("/"); $changed = $true }
if ($PSBoundParameters.ContainsKey("Platform")    -and $Platform.Trim())    { $config.platform    = $Platform.Trim().ToLowerInvariant(); $changed = $true }
if ($PSBoundParameters.ContainsKey("PlayerId")    -and $PlayerId.Trim())    { $config.playerId    = $PlayerId.Trim(); $changed = $true }
if ($PSBoundParameters.ContainsKey("IngestToken") -and $IngestToken.Trim()) { $config.ingestToken = $IngestToken.Trim(); $changed = $true }

if ($changed) {
    $dir = Split-Path -Parent $ConfigPath
    if ($dir -and -not (Test-Path -LiteralPath $dir)) {
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
    }
    ($config | ConvertTo-Json -Depth 4) | Set-Content -LiteralPath $ConfigPath -Encoding UTF8
    Write-Host "Saved sync settings to $ConfigPath"
}

if ($InstallTask) {
    if (-not $config.playerId) {
        throw "Set -PlayerId first (e.g. .\sync-profile.ps1 -PlayerId '<your-id>' -InstallTask)."
    }
    $scriptPath = $MyInvocation.MyCommand.Path
    $action = New-ScheduledTaskAction `
        -Execute "powershell.exe" `
        -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$scriptPath`""
    $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
        -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes) `
        -RepetitionDuration ([TimeSpan]::MaxValue)
    $settings = New-ScheduledTaskSettingsSet `
        -AllowStartIfOnBatteries `
        -DontStopIfGoingOnBatteries `
        -StartWhenAvailable `
        -RunOnlyIfNetworkAvailable `
        -ExecutionTimeLimit (New-TimeSpan -Minutes 2)
    Register-ScheduledTask `
        -TaskName $TaskName `
        -Action $action `
        -Trigger $trigger `
        -Settings $settings `
        -Description "Syncs official Warframe profile JSON to Tenno Hub Cloudflare Worker KV every $IntervalMinutes minutes." `
        -Force | Out-Null
    Write-Host "Installed scheduled task '$TaskName' (every $IntervalMinutes minutes, runs silently when network is available)."
}

if (-not $config.workerUrl)   { throw "workerUrl is missing in $ConfigPath. Pass -WorkerUrl." }
if (-not $config.ingestToken) { throw "ingestToken is missing in $ConfigPath. Pass -IngestToken." }
if (-not $config.playerId)    { throw "playerId is missing in $ConfigPath. Pass -PlayerId '<your-warframe-account-id>'." }

$officialHosts = @{
    pc  = "mobile.warframe.com"
    ps  = "mobile-ps4.warframe.com"
    xb  = "mobile-xb1.warframe.com"
    swi = "mobile-swi.warframe.com"
    mob = "mobile-mob.warframe.com"
    and = "mobile-and.warframe.com"
}

$hostName = $officialHosts[$config.platform]
if (-not $hostName) {
    throw "Unsupported platform '$($config.platform)'."
}

$encodedId = [System.Uri]::EscapeDataString($config.playerId)
$officialUrl = "https://$hostName/cdn/getProfileViewingData.php?playerId=$encodedId"

$response = Invoke-WebRequest -Uri $officialUrl -UseBasicParsing -TimeoutSec 20
$rawJson = [string]$response.Content
$parsed = $rawJson | ConvertFrom-Json
if (-not $parsed.Results -or $parsed.Results.Count -eq 0) {
    throw "Official Warframe response did not contain a valid Results array."
}

$uploadUrl = "$($config.workerUrl.TrimEnd('/'))/profile?platform=$($config.platform)&playerId=$encodedId"
$uploadResult = Invoke-RestMethod `
    -Method Put `
    -Uri $uploadUrl `
    -Headers @{ Authorization = "Bearer $($config.ingestToken)" } `
    -ContentType "application/json; charset=utf-8" `
    -Body ([System.Text.Encoding]::UTF8.GetBytes($rawJson)) `
    -TimeoutSec 20

$player = $parsed.Results[0]
Write-Host "Synced $($player.DisplayName) (MR $($player.PlayerLevel)) to Workers KV at $($uploadResult.updatedAt) ($($uploadResult.bytes) bytes)."
