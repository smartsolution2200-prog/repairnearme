# RepairNearMe: prepare this Windows PC to run as the server. Run once in PowerShell as Administrator:
#   powershell -ExecutionPolicy Bypass -File C:\RepairNearMe\repo\selfhost\windows\setup-windows.ps1
# What it does:
#   - Never sleep or hibernate while on mains power (a sleeping PC takes the site offline)
#   - Start Docker Desktop when Windows signs in
#   - Task "RepairNearMe start": starts the site at sign-in
#   - Task "RepairNearMe backup": database + pictures backup every night at 03:00 (kept 14 days)
param(
  [string]$RnmHome = "C:\RepairNearMe",
  [string]$Bash = "C:\Program Files\Git\bin\bash.exe"
)
$ErrorActionPreference = "Stop"
$repo = Join-Path $RnmHome "repo"
if (-not (Test-Path $Bash)) { throw "Git Bash not found at $Bash" }
if (-not (Test-Path "$repo\selfhost\scripts\start.sh")) { throw "RepairNearMe code not found in $repo" }

Write-Host "Power: never sleep on mains power"
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0

Write-Host "Docker Desktop: start at sign-in"
$settings = Join-Path $env:APPDATA "Docker\settings-store.json"
if (Test-Path $settings) {
  $json = Get-Content $settings -Raw | ConvertFrom-Json
  $json | Add-Member -NotePropertyName AutoStart -NotePropertyValue $true -Force
  $json | ConvertTo-Json -Depth 20 | Set-Content $settings -Encoding UTF8
}

$unixRepo = "/" + $repo.Substring(0,1).ToLower() + $repo.Substring(2).Replace("\", "/")
$user = "$env:USERDOMAIN\$env:USERNAME"

Write-Host "Task: RepairNearMe start (at sign-in)"
$a = New-ScheduledTaskAction -Execute $Bash -Argument "-lc `"$unixRepo/selfhost/scripts/start.sh`""
$t = New-ScheduledTaskTrigger -AtLogOn -User $user
Register-ScheduledTask -TaskName "RepairNearMe start" -Action $a -Trigger $t -User $user -RunLevel Limited -Force | Out-Null

Write-Host "Task: RepairNearMe backup (03:00 every night)"
$a = New-ScheduledTaskAction -Execute $Bash -Argument "-lc `"$unixRepo/selfhost/scripts/backup.sh`""
$t = New-ScheduledTaskTrigger -Daily -At 3am
$s = New-ScheduledTaskSettingsSet -StartWhenAvailable -WakeToRun
Register-ScheduledTask -TaskName "RepairNearMe backup" -Action $a -Trigger $t -Settings $s -User $user -RunLevel Limited -Force | Out-Null

Write-Host "Done. Backups go to $RnmHome\backups"
