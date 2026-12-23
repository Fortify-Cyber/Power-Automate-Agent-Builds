<#
.SYNOPSIS
    Checks whether Power Platform's API gives Copilot credits per person and tool, so the Tool
    usage page's cost section could update itself instead of using uploaded reports.

.DESCRIPTION
    Read only: it changes nothing in the tenant and adds no permissions. Sign in as a Global,
    Power Platform or Dynamics 365 administrator. It asks for the last 7 complete days and saves
    Microsoft's reply to live-tool-costs.json (people's ids and tool names; no prompts).

.EXAMPLE
    ./updates/Test-LiveToolCosts.ps1 -Tenant contoso.com
#>
param([Parameter(Mandatory)] [string] $Tenant, [string] $OutFile = "live-tool-costs.json")
$ErrorActionPreference = "Stop"
if (-not (Get-Module Az.Accounts -ListAvailable)) { Install-Module Az.Accounts -Scope CurrentUser -Force }
Import-Module Az.Accounts
Connect-AzAccount -Tenant $Tenant -SkipContextPopulation -Scope Process | Out-Null
$token = (Get-AzAccessToken -ResourceUrl "https://api.powerplatform.com" -AsSecureString).Token

$to = [datetime]::UtcNow.Date.AddDays(-1)
$from = $to.AddDays(-6)
$base = "https://api.powerplatform.com/licensing/entitlements/MCSMessages"
$dates = "fromDate=$($from.ToString('yyyy-MM-dd'))&toDate=$($to.ToString('yyyy-MM-dd'))"
$urls = [ordered]@{
    balance   = $base + "?api-version=2024-10-01"
    resources = $base + "/resources?" + $dates + "&includeFields=users%2Ctags%2CasOfDate&pageSize=100&api-version=2024-10-01"
}
$result = [ordered]@{}
foreach ($name in $urls.Keys) {
    try {
        $result[$name] = Invoke-RestMethod -Uri $urls[$name] -Authentication Bearer -Token $token
        Write-Host "${name}: Microsoft answered" -ForegroundColor Green
    } catch {
        $result[$name] = "FAILED: $($_.Exception.Message) $($_.ErrorDetails.Message)"
        Write-Host "${name}: $($result[$name])" -ForegroundColor Yellow
    }
}
$result | ConvertTo-Json -Depth 20 | Set-Content $OutFile
Disconnect-AzAccount -Scope Process | Out-Null
Write-Host "Saved $((Resolve-Path $OutFile).Path). Send that file to Fortify."
