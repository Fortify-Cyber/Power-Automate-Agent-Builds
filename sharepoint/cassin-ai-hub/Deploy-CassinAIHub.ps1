<#
.SYNOPSIS
    Builds the Cassin AI Hub SharePoint communication site: theme, lists, starter
    content, pages, navigation and permissions.

.DESCRIPTION
    Run by a Cassin SharePoint (or Global) administrator, on their own device, with
    PowerShell 7.4+ and PnP.PowerShell 3.x. Cassin's Conditional Access blocks
    device-code sign-in, so this uses interactive browser sign-in only.

    Safe to re-run. Existing lists and fields are kept, starter content is only added
    to empty lists, and existing pages are left alone unless -RebuildPages is passed.

    Everything the site shows lives in content/*.json. Edit those files, not this
    script, to change prompts, tips, videos, FAQ, news or page text.

.PARAMETER TenantName
    The SharePoint tenant prefix, for example "cassinllp" for cassinllp.sharepoint.com.

.PARAMETER ClientId
    The Entra ID app used to sign in to PnP PowerShell. Create it once with
    Register-PnPEntraIDAppForInteractiveLogin (see README.md, step 2).

.PARAMETER ShareWithEveryone
    Adds "Everyone except external users" to the site's Visitors group. Leave it off
    for a pilot, then re-run with it (or share from the site) when you launch.

.PARAMETER RebuildPages
    Deletes and recreates the hub pages from content/pages.json. Overwrites any edits
    made to those pages in the browser.

.PARAMETER RebuildPage
    Like -RebuildPages, but only for the named pages, for example
    -RebuildPage Hub-Home, Use-AI-Responsibly. Names are the "Name" values in pages.json.

.PARAMETER WorkingGroup
    Email addresses to add to the "AI Working Group" group: read-only access to the AI Program
    status page and its lists, without edit rights on the site. Site owners and members can
    always open it too.

.PARAMETER WorkingGroupAudience
    Optional. The Object ID of an Entra ID group (a security group, or the Microsoft 365 group
    behind the working group's Team) for the AI Working Group. It's added to the "AI Working
    Group" group, so its members get the page, and it's the audience for an "AI Working Group"
    menu that only they see. Manage membership in Entra ID (or Teams) from then on.

.PARAMETER AdminAudience
    Optional. Like -WorkingGroupAudience, for the people who see Copilot adoption: added to
    "AI Hub Admins" and the audience for the menu's Copilot adoption link.

.PARAMETER AdoptionAdmins
    Email addresses to add to the "AI Hub Admins" group, who can open the Copilot adoption
    page as well as the site owners. They also need the Reports Reader role in Entra ID
    (see README). Members can also be added later in Site settings, People and groups.

.EXAMPLE
    ./Deploy-CassinAIHub.ps1 -TenantName cassinllp -ClientId 00000000-0000-0000-0000-000000000000
#>
#Requires -Version 7.4
[CmdletBinding()]
param(
    [Parameter(Mandatory)] [string] $TenantName,
    [Parameter(Mandatory)] [string] $ClientId,
    [string] $SiteAlias = "AIHub",
    [string] $SiteTitle = "Cassin AI Hub",
    [switch] $ShareWithEveryone,
    [switch] $RebuildPages,
    [string[]] $RebuildPage = @(),
    [string[]] $AdoptionAdmins = @(),
    [string[]] $WorkingGroup = @(),
    [string] $WorkingGroupAudience = "",
    [string] $AdminAudience = "",
    [switch] $SkipTheme
)

$ErrorActionPreference = "Stop"
Import-Module PnP.PowerShell -MinimumVersion 3.0.0

$root       = $PSScriptRoot
$contentDir = Join-Path $root "content"
$adminUrl   = "https://$TenantName-admin.sharepoint.com"
$siteUrl    = "https://$TenantName.sharepoint.com/sites/$SiteAlias"
$siteRel    = "/sites/$SiteAlias"
$themeName  = "Cassin"

function Write-Step([string] $Text) { Write-Host "`n== $Text" -ForegroundColor Cyan }
function Read-Content([string] $File) {
    Get-Content (Join-Path $contentDir $File) -Raw -Encoding utf8 | ConvertFrom-Json
}
# Links kept in content/settings.json, such as the AI Acceptable Use Policy. In page HTML the
# URL is HTML-encoded (it contains &); in button and menu links it's used as is.
$settings = Read-Content "settings.json"
function Expand-Tokens([string] $Text, [switch] $Html) {
    $policy = if ($Html) { [System.Net.WebUtility]::HtmlEncode($settings.policyUrl) } else { $settings.policyUrl }
    $Text.Replace("{{siteUrl}}", $siteUrl).Replace("{{policyUrl}}", $policy)
}
# Several PnP "get" cmdlets throw instead of returning nothing when the object is missing.
function Find-Object([scriptblock] $Get) { try { & $Get } catch { $null } }

# ---------------------------------------------------------------------------
# 1. Tenant: theme and site
# ---------------------------------------------------------------------------
Write-Step "Signing in to the SharePoint admin center ($adminUrl)"
Connect-PnPOnline -Url $adminUrl -Interactive -ClientId $ClientId

if (-not $SkipTheme) {
    Write-Step "Adding the '$themeName' theme (Cassin navy #00426C / #021D3C)"
    $palette = Get-Content (Join-Path $root "theme/cassin-theme.json") -Raw | ConvertFrom-Json -AsHashtable
    Add-PnPTenantTheme -Identity $themeName -Palette $palette -IsInverted $false -Overwrite
}

Write-Step "Creating the communication site $siteUrl"
$existing = Find-Object { Get-PnPTenantSite -Identity $siteUrl }
if ($existing) {
    Write-Host "Site already exists, reusing it."
} else {
    New-PnPSite -Type CommunicationSite -Title $SiteTitle -Url $siteUrl -SiteDesign Topic -Lcid 1033 `
        -Description "Prompts, Friday tips, demo videos, AI tools and news for Microsoft 365 Copilot at Cassin & Cassin." -Wait | Out-Null
    Write-Host "Created."
}

Write-Step "Connecting to the new site"
Connect-PnPOnline -Url $siteUrl -Interactive -ClientId $ClientId

# ---------------------------------------------------------------------------
# 2. Look and feel: theme, header, logo, footer
# ---------------------------------------------------------------------------
Write-Step "Applying theme, header and footer"
if (-not $SkipTheme) { Set-PnPWebTheme -Theme $themeName }
Set-PnPWebHeader -HeaderLayout Standard -HeaderEmphasis Strong -LogoAlignment Left
# Navy background so the logo stays readable on white cards (SharePoint Discover, search).
$logo = Join-Path $root "assets/cassin-logo-navy.png"
if (Test-Path $logo) { Set-PnPSite -LogoFilePath $logo }
Set-PnPFooter -Enabled:$true -Layout Simple -BackgroundTheme Strong -Title "Cassin & Cassin LLP $([char]0x00B7) AI Hub"

# ---------------------------------------------------------------------------
# 3. Lists
# ---------------------------------------------------------------------------
function Get-ChoiceXml([string[]] $Choices) {
    ($Choices | ForEach-Object { "<CHOICE>$([System.Security.SecurityElement]::Escape($_))</CHOICE>" }) -join ""
}

# Fields are created with DisplayName = internal name so SharePoint keeps the internal
# name we chose (AddFieldAsXml otherwise derives it from the display name), then renamed.
function Add-HubField {
    param([string] $List, [string] $Name, [string] $Display, [string] $Type,
          [string] $Extra = "", [string] $Inner = "")
    # Get-PnPField also matches on display name, so compare the internal name: a built-in
    # hidden field can share a display name with ours.
    $found = Find-Object { Get-PnPField -List $List -Identity $Name }
    if ($found -and $found.InternalName -eq $Name) { return }
    $xml = "<Field ID=`"{$([guid]::NewGuid())}`" Type=`"$Type`" Name=`"$Name`" StaticName=`"$Name`" DisplayName=`"$Name`" $Extra>$Inner</Field>"
    Add-PnPFieldFromXml -List $List -FieldXml $xml | Out-Null
    Set-PnPField -List $List -Identity $Name -Values @{ Title = $Display } | Out-Null
}
function Add-NoteField([string] $List, [string] $Name, [string] $Display, [string] $Extra = "") {
    Add-HubField $List $Name $Display "Note" "NumLines=`"6`" RichText=`"FALSE`" AppendOnly=`"FALSE`" $Extra"
}
# Entries in prompt-additions.json and faq-additions.json can carry a revision: "Was" holds a
# field's previous text, or a list of every earlier text. The list item is updated only while it
# still has exactly one of them, so anything changed by hand in the list is kept. $Fields maps
# file fields to list columns.
function Update-Revised([string] $List, $Item, $Entry, [hashtable] $Fields, [switch] $Approve) {
    if (-not $Entry.Was) { return }
    $values = @{}
    foreach ($k in $Fields.Keys) {
        $was = $Entry.Was.$k
        if ($null -eq $was) { continue }
        $now = ([string] $Item[$Fields[$k]]).Trim()
        $earlier = @($was | ForEach-Object { ([string] $_).Trim() })
        if ($earlier -contains $now -and $now -ne ([string] $Entry.$k).Trim()) { $values[$Fields[$k]] = $Entry.$k }
    }
    if (-not $values.Count) { return }
    Set-PnPListItem -List $List -Identity $Item.Id -Values $values | Out-Null
    if ($Approve) { try { Set-PnPListItem -List $List -Identity $Item.Id -Values @{ "_ModerationStatus" = 0 } | Out-Null } catch { } }
    Write-Host "  updated '$($Entry.Title)'"
}
# A content entry's list item: by its title, or by an earlier title in Was.Title (an entry
# renamed in the file, such as the agent FAQs that now say "tool"), so it isn't added twice.
function Find-Entry([hashtable] $Existing, $Entry) {
    $titles = @($Entry.Title)
    if ($Entry.Was -and $Entry.Was.Title) { $titles += @($Entry.Was.Title) }
    foreach ($t in $titles) { $k = ([string] $t).ToLower(); if ($Existing.ContainsKey($k)) { return $Existing[$k] } }
    $null
}
# A choice that was renamed (for example "Agents" to "AI tools"): items that still have the old
# value get the new one, without changing Modified or Modified By. Set the column's choices too.
function Move-ChoiceValue([string] $List, [string] $Field, [string] $Old, [string] $New) {
    $q = "<View><Query><Where><Eq><FieldRef Name='$Field'/><Value Type='Text'>$([System.Security.SecurityElement]::Escape($Old))</Value></Eq></Where></Query></View>"
    $items = @(Get-PnPListItem -List $List -Query $q)
    foreach ($i in $items) { Set-PnPListItem -List $List -Identity $i.Id -Values @{ $Field = $New } -UpdateType SystemUpdate | Out-Null }
    if ($items.Count) { Write-Host "  $($items.Count) item(s) moved from '$Old' to '$New'" }
}
function Add-ChoiceField([string] $List, [string] $Name, [string] $Display, [string[]] $Choices,
                         [string] $Default = "", [switch] $Multi, [string] $Extra = "") {
    $type  = if ($Multi) { "MultiChoice" } else { "Choice" }
    $fmt   = if ($Multi) { "" } else { "Format=`"Dropdown`"" }
    $inner = "<CHOICES>$(Get-ChoiceXml $Choices)</CHOICES>"
    if ($Default) { $inner += "<Default>$([System.Security.SecurityElement]::Escape($Default))</Default>" }
    Add-HubField $List $Name $Display $type "$fmt FillInChoice=`"FALSE`" $Extra" $inner
}
function New-HubList([string] $Title, [string] $Url, [string] $TitleLabel, [string] $Description,
                     [string] $Template = "GenericList") {
    if (-not (Find-Object { Get-PnPList -Identity $Url })) {
        New-PnPList -Title $Title -Url $Url -Template $Template | Out-Null
        Write-Host "  created $Title"
    }
    Set-PnPList -Identity $Url -Description $Description | Out-Null
    if ($TitleLabel) { Set-PnPField -List $Url -Identity "Title" -Values @{ Title = $TitleLabel } | Out-Null }
}
# Turns content approval off, so what people add shows straight away (prompts, from 1.13.7).
# Submissions still waiting are approved first. Anything an owner rejected would become visible
# to everyone, so in that case approval stays on and the names are listed. True once it's off.
function Disable-Approval([string] $List) {
    if (-not (Get-PnPList -Identity $List -Includes EnableModeration).EnableModeration) { return $true }
    $items = @(Get-PnPListItem -List $List -PageSize 500)
    $rejected = @($items | Where-Object { [string] $_["_ModerationStatus"] -eq "1" })
    if ($rejected.Count) {
        Write-Host "  Approval is still ON: turning it off would show these rejected items to everyone:" -ForegroundColor Yellow
        $rejected | ForEach-Object { Write-Host "    $($_["Title"])" -ForegroundColor Yellow }
        Write-Host "  Delete them from the list (or approve them), then run this script again." -ForegroundColor Yellow
        return $false
    }
    foreach ($i in @($items | Where-Object { [string] $_["_ModerationStatus"] -in @("2", "3") })) {
        Set-PnPListItem -List $List -Identity $i.Id -Values @{ "_ModerationStatus" = 0 } | Out-Null
        Write-Host "  now visible to everyone: '$($i["Title"])' (was waiting for approval)"
    }
    Set-PnPList -Identity $List -EnableModeration $false | Out-Null
    Write-Host "  approval turned off"
    return $true
}
function Set-HubView([string] $List, [string] $Title, [string[]] $Fields, [string] $Query = "",
                     [int] $RowLimit = 100, [switch] $Default) {
    # Update in place on re-runs: SharePoint won't delete a list's default view.
    if (Find-Object { Get-PnPView -List $List -Identity $Title }) {
        Set-PnPView -List $List -Identity $Title -Fields $Fields `
            -Values @{ ViewQuery = $Query; RowLimit = [uint32] $RowLimit; DefaultView = [bool] $Default } | Out-Null
    } else {
        Add-PnPView -List $List -Title $Title -Fields $Fields -Query $Query -RowLimit $RowLimit -Paged -SetAsDefault:$Default | Out-Null
    }
}
function Set-Formatter([string] $List, [string] $Field, [hashtable] $Json) {
    $Json['$schema'] = "https://developer.microsoft.com/json-schemas/sp/v2/column-formatting.schema.json"
    # [string] unwraps the PSObject that pipeline output carries; Set-PnPField rejects it otherwise.
    $text = [string] ($Json | ConvertTo-Json -Depth 10 -Compress)
    Set-PnPField -List $List -Identity $Field -Values @{ CustomFormatter = $text } | Out-Null
}
function Test-ListEmpty([string] $List) { (Get-PnPList -Identity $List).ItemCount -eq 0 }

$apps      = "Copilot Chat", "Outlook", "Word", "Excel", "PowerPoint", "Teams"
$noNewForm = "ShowInNewForm=`"FALSE`""

# Shared column formats: the prompt box from the Friday Tip email, a Watch button, status pills.
$promptBox = @{ elmType = "div"; txtContent = "@currentField"
    style = @{ "border-left" = "4px solid #00426C"; "background-color" = "#f7f9fc"; padding = "8px 12px"
               "white-space" = "pre-wrap"; "font-style" = "italic"; color = "#021D3C" } }
$watchBtn = @{ elmType = "a"; txtContent = "$([char]0x25B6) Watch"
    attributes = @{ href = "@currentField"; target = "_blank" }
    style = @{ display = "=if(@currentField == '', 'none', 'inline-block')"; "background-color" = "#00426C"
               color = "#ffffff"; padding = "4px 12px"; "text-decoration" = "none"; "font-weight" = "600" } }
function New-Pill([hashtable] $Colors) {
    $expr = "'#eeeeee'"
    foreach ($k in $Colors.Keys) { $expr = "if(@currentField == '$k', '$($Colors[$k])', $expr)" }
    @{ elmType = "span"; txtContent = "@currentField"
       style = @{ "background-color" = "=$expr"; color = "#021D3C"; padding = "2px 10px"
                  "border-radius" = "12px"; "font-weight" = "600"; "font-size" = "12px" } }
}

# ---- Prompt Library -------------------------------------------------------
Write-Step "Prompt Library"
$L = "Lists/PromptLibrary"
New-HubList "Prompt Library" $L "Prompt name" "Copilot prompts that work at Cassin. Anyone can add one, and votes decide which get the most visibility."
Add-NoteField   $L "PromptText" "Prompt" "Required=`"TRUE`""
Add-ChoiceField $L "Category" "Category" @("Getting started", "Email & correspondence", "Document review", "Drafting",
    "Deal management", "Meetings & calls", "Research & summaries", "Excel & data", "Getting organized") -Extra "Required=`"TRUE`""
# "Team" on the site (the Prompt Library's Team filter); the column's internal name stays Practice.
$teams = @("All practices", "Agency team", "Balance sheet & bridge lending", "CMBS",
    "Affordable housing", "Leasing", "Restructuring & workouts", "Private client", "Firm operations")
Add-ChoiceField $L "Practice" "Team" $teams -Default "All practices"
try { Set-PnPField -List $L -Identity "Practice" -Values @{ Title = "Team"; Choices = [string[]] $teams } | Out-Null }
catch { Write-Host "  Couldn't update the Team column's choices: add Agency team in the Prompt Library's column settings." -ForegroundColor Yellow }
Add-ChoiceField $L "WorksIn" "Works in" $apps -Multi
Add-NoteField   $L "HowToUse" "How to use it"
Add-NoteField   $L "WatchOuts" "Check before you rely on it"
Add-HubField    $L "Featured" "Featured" "Boolean" $noNewForm "<Default>0</Default>"
Add-HubField    $L "Contributor" "Source" "Text" $noNewForm
Set-PnPField -List $L -Identity "PromptText" -Values @{ Description = "Use [brackets] for the parts people fill in. Don't include client names, deal details or anything confidential: your prompt is visible to the whole firm as soon as you save it." } | Out-Null

if (Test-ListEmpty $L) {
    foreach ($p in (Read-Content "prompts.json")) {
        Add-PnPListItem -List $L -Values @{
            Title = $p.Title; PromptText = $p.Prompt; Category = $p.Category; Practice = $p.Practice
            WorksIn = [string[]] $p.WorksIn; HowToUse = $p.HowToUse; WatchOuts = $p.WatchOuts
            Featured = [bool] $p.Featured; Contributor = $p.Contributor } | Out-Null
    }
    Write-Host "  added starter prompts"
}
# People can change only their own prompts (owners can change or delete any).
Set-PnPList -Identity $L -WriteSecurity WriteOnlyMyItems | Out-Null
$approvalOn = -not (Disable-Approval $L)

# Prompts added after launch (content/prompt-additions.json, e.g. ones the working group
# shares): each is added once, by name. To take one down later, delete it in
# the list and remove it from the file. To revise one, see Update-Revised.
$existing = @{}
Get-PnPListItem -List $L -PageSize 500 | ForEach-Object { $existing[([string] $_["Title"]).ToLower()] = $_ }
foreach ($p in (Read-Content "prompt-additions.json")) {
    $item = Find-Entry $existing $p
    if ($item) {
        Update-Revised $L $item $p @{ Title = "Title"; Prompt = "PromptText"; HowToUse = "HowToUse"; WatchOuts = "WatchOuts" } -Approve:$approvalOn
        continue
    }
    $item = Add-PnPListItem -List $L -Values @{
        Title = $p.Title; PromptText = $p.Prompt; Category = $p.Category; Practice = $p.Practice
        WorksIn = [string[]] $p.WorksIn; HowToUse = $p.HowToUse; WatchOuts = $p.WatchOuts
        Featured = [bool] $p.Featured; Contributor = $p.Contributor }
    if ($approvalOn) { try { Set-PnPListItem -List $L -Identity $item.Id -Values @{ "_ModerationStatus" = 0 } | Out-Null } catch { } }
    Write-Host "  added '$($p.Title)' from $($p.Contributor)"
}
Set-HubView $L "By category" @("LinkTitle", "PromptText", "WorksIn", "Practice") `
    "<GroupBy Collapse=`"FALSE`"><FieldRef Name=`"Category`" /></GroupBy><OrderBy><FieldRef Name=`"Title`" /></OrderBy>" -Default
Set-HubView $L "Featured" @("LinkTitle", "PromptText", "WorksIn") `
    "<Where><Eq><FieldRef Name=`"Featured`" /><Value Type=`"Boolean`">1</Value></Eq></Where><OrderBy><FieldRef Name=`"Title`" /></OrderBy>" -RowLimit 6
Set-Formatter $L "PromptText" $promptBox

# ---- Friday Tips ----------------------------------------------------------
Write-Step "Friday Tips"
$L = "Lists/FridayTips"
New-HubList "Friday Tips" $L "Tip" "Every Friday Copilot Tip, newest first."
Add-HubField    $L "TipNumber" "Tip #" "Number" "Decimals=`"0`" Min=`"1`""
Add-HubField    $L "TipDate" "Sent on" "DateTime" "Format=`"DateOnly`" Required=`"TRUE`""
Add-HubField    $L "Headline" "Headline" "Text"
Add-HubField    $L "WorksWith" "Works with" "Text"
Add-NoteField   $L "WhyItHelps" "Why it helps"
Add-NoteField   $L "Steps" "Try it"
Add-NoteField   $L "TipPrompt" "Copy and paste this into Copilot"
Add-HubField    $L "VideoLink" "Video" "URL" "Format=`"Hyperlink`""
Add-HubField    $L "ArticleLink" "Read more" "URL" "Format=`"Hyperlink`""

if (Test-ListEmpty $L) {
    foreach ($t in (Read-Content "friday-tips.json")) {
        Add-PnPListItem -List $L -Values @{
            Title = $t.Title; TipNumber = $t.TipNumber; TipDate = [datetime] $t.TipDate; Headline = $t.Headline
            WorksWith = $t.WorksWith; WhyItHelps = $t.WhyItHelps; Steps = $t.Steps; TipPrompt = $t.Prompt
            VideoLink = "$($t.VideoLink), $($t.VideoTitle)"; ArticleLink = "$($t.ArticleLink), $($t.ArticleTitle)" } | Out-Null
    }
    Write-Host "  added the tips sent so far"
}
$newestFirst = "<OrderBy><FieldRef Name=`"TipDate`" Ascending=`"FALSE`" /></OrderBy>"
Set-HubView $L "All tips" @("TipNumber", "LinkTitle", "TipDate", "WhyItHelps", "TipPrompt", "VideoLink") $newestFirst -Default
Set-HubView $L "Latest tip" @("LinkTitle", "WhyItHelps", "TipPrompt", "VideoLink") $newestFirst -RowLimit 1
Set-Formatter $L "TipPrompt" $promptBox
Set-Formatter $L "VideoLink" $watchBtn

# ---- Demo Videos ----------------------------------------------------------
Write-Step "Demo Videos and Recordings library"
New-HubList "Recordings" "Recordings" "" "Videos recorded at Cassin (Teams recordings, Clipchamp, screen recordings). List each one in Demo Videos." "DocumentLibrary"
$L = "Lists/DemoVideos"
New-HubList "Demo Videos" $L "Video" "Short how-to videos for Copilot and the firm's AI tools."
Add-HubField    $L "VideoLink" "Link" "URL" "Format=`"Hyperlink`" Required=`"TRUE`""
Add-ChoiceField $L "App" "App" ($apps + "AI tools") -Extra "Required=`"TRUE`""
# "Agents" became "AI tools" (agents, plugins and apps).
try { Set-PnPField -List $L -Identity "App" -Values @{ Choices = [string[]] ($apps + "AI tools") } | Out-Null; Move-ChoiceValue $L "App" "Agents" "AI tools" }
catch { Write-Host "  Couldn't rename the Agents video category: rename it to AI tools in the App column's settings." -ForegroundColor Yellow }
# Not "Level": every list has a hidden built-in "_Level" field titled Level (a number), and
# Add-PnPListItem resolved the key to it. Remove the column an earlier run created under that name.
$oldLevel = Find-Object { Get-PnPField -List $L -Identity "Level" }
if ($oldLevel -and $oldLevel.InternalName -eq "Level") { Remove-PnPField -List $L -Identity $oldLevel -Force }
Add-ChoiceField $L "SkillLevel" "Level" @("Beginner", "Intermediate", "Advanced") -Default "Beginner"
Add-ChoiceField $L "VideoSource" "From" @("Microsoft", "Fortify", "Cassin") -Default "Cassin"
Add-NoteField   $L "VideoDescription" "What it covers"

if (Test-ListEmpty $L) {
    foreach ($v in (Read-Content "videos.json")) {
        Add-PnPListItem -List $L -Values @{
            Title = $v.Title; VideoLink = "$($v.VideoLink), Watch"; App = $v.App; SkillLevel = $v.Level
            VideoSource = $v.Source; VideoDescription = $v.Description } | Out-Null
    }
    Write-Host "  added starter videos"
}
Set-HubView $L "By app" @("LinkTitle", "VideoLink", "VideoDescription", "SkillLevel", "VideoSource") `
    "<GroupBy Collapse=`"FALSE`"><FieldRef Name=`"App`" /></GroupBy><OrderBy><FieldRef Name=`"Title`" /></OrderBy>" -Default
Set-Formatter $L "VideoLink" $watchBtn

# ---- Training Materials -------------------------------------------------------
# Presentations, worksheets, handouts and recordings from the firm's AI training sessions,
# shown on the Training & Videos page grouped by session. Readable by everyone on the site;
# owners and members add files. Starter files come from content/training.json (added once).
Write-Step "Training Materials library"
$L = "TrainingMaterials"
New-HubList "Training Materials" $L "" "Presentations, worksheets, handouts and recordings from Cassin's AI training sessions. Set the session name on each file; the Training & Videos page groups them by session." "DocumentLibrary"
Add-HubField    $L "Session" "Training session" "Text"
Add-ChoiceField $L "MaterialType" "Type" @("Presentation", "Worksheet", "Handout", "Recording", "Other") -Default "Presentation"
Add-HubField    $L "SessionDate" "Session date" "DateTime" "Format=`"DateOnly`""
Add-HubField    $L "Presenter" "Presented by" "Text"
Add-NoteField   $L "MaterialDescription" "What it covers"
Set-HubView $L "By session" @("DocIcon", "LinkFilename", "MaterialType", "MaterialDescription", "Presenter", "SessionDate") `
    "<GroupBy Collapse=`"FALSE`"><FieldRef Name=`"Session`" /></GroupBy><OrderBy><FieldRef Name=`"SessionDate`" Ascending=`"FALSE`" /></OrderBy>" -Default
foreach ($t in (Read-Content "training.json")) {
    $path = Join-Path $contentDir "training/$($t.File)"
    if (-not (Test-Path $path)) { Write-Host "  $($t.File): not in content/training, skipped" -ForegroundColor Yellow; continue }
    $item = Find-Object { Get-PnPFile -Url "$siteRel/$L/$($t.File)" -AsListItem }
    # Already there: update its title, session and description if the file revised them (Was).
    # The document itself is replaced by hand (README).
    if ($item) { Update-Revised $L $item $t @{ Title = "Title"; Session = "Session"; Description = "MaterialDescription" }; continue }
    $values = @{ Title = $t.Title; Session = $t.Session; MaterialType = $t.MaterialType; Presenter = $t.Presenter; MaterialDescription = $t.Description }
    if ($t.SessionDate) { $values.SessionDate = $t.SessionDate }
    Add-PnPFile -Path $path -Folder $L -Values $values | Out-Null
    Write-Host "  added $($t.File)"
}

# ---- AI Tools ---------------------------------------------------------------
# The firm's AI tools: Copilot agents, plugins and apps. Called "AI Agents" until 1.13; the web
# address (Lists/AIAgents) and column names stay, so links and the web part keep working.
Write-Step "AI Tools"
$L = "Lists/AIAgents"
New-HubList "AI Tools" $L "Tool" "AI tools built for the firm (Copilot agents, plugins and apps), what they do and how to start."
Set-PnPList -Identity $L -Title "AI Tools" | Out-Null
$agentStatuses = @("Live", "Pilot", "Up next", "On hold", "Proposed", "Retired")
Add-ChoiceField $L "AgentStatus" "Status" $agentStatuses -Default "Proposed"
# On hold was added later; AI Tools shows only Live, Pilot and Up next.
try { Set-PnPField -List $L -Identity "AgentStatus" -Values @{ Choices = [string[]] $agentStatuses } | Out-Null } catch { }
Add-NoteField   $L "WhatItDoes" "What it does"
Add-NoteField   $L "HowToStart" "How to start"
Add-HubField    $L "Champion" "Champion" "Text"
# Rough timing shown under "Coming next" on AI Tools, e.g. "Late November".
Add-HubField    $L "Expected" "Expected" "Text"

if (Test-ListEmpty $L) {
    foreach ($a in (Read-Content "agents.json")) {
        Add-PnPListItem -List $L -Values @{
            Title = $a.Title; AgentStatus = $a.AgentStatus; WhatItDoes = $a.WhatItDoes
            HowToStart = $a.HowToStart; Champion = $a.Champion; Expected = $a.Expected } | Out-Null
    }
    Write-Host "  added tools"
}
# AI incentive program (home page): who built a tool, when it was accepted into the hub, and
# its name as Microsoft logs it (if different). Top tool of the quarter is worked out from runs;
# the "Top agent of quarter" column from the first version is no longer used or added.
Add-HubField    $L "Builder" "Built by (Cassin)" "User" "UserSelectionMode=`"PeopleOnly`""
Add-HubField    $L "ListedOn" "Listed on hub" "DateTime" "Format=`"DateOnly`""
Add-HubField    $L "MicrosoftName" "Name in Microsoft 365" "Text"
Set-HubView $L "Incentive program" @("LinkTitle", "AgentStatus", "Builder", "ListedOn", "MicrosoftName") `
    "<OrderBy><FieldRef Name=`"ListedOn`" Ascending=`"FALSE`" /></OrderBy>"
Set-HubView $L "All agents" @("LinkTitle", "AgentStatus", "WhatItDoes", "HowToStart", "Expected", "Champion") `
    "<Where><Neq><FieldRef Name=`"AgentStatus`" /><Value Type=`"Choice`">Retired</Value></Neq></Where><OrderBy><FieldRef Name=`"ID`" /></OrderBy>" -Default
Set-Formatter $L "AgentStatus" (New-Pill ([ordered]@{ "Live" = "#d7f0dd"; "Pilot" = "#d6e9f8"; "Up next" = "#efe7df" }))

# ---- AI incentive program -------------------------------------------------
# Settings (start date, firm holidays) and the standings the home page shows. The standings
# are worked out on the Tool usage page whenever an admin opens it, and saved here as the
# "standings" item's standings.json. Everyone reads; owners and AI Hub Admins write (section 4).
Write-Step "AI Incentive Program"
$L = "Lists/AIIncentiveProgram"
New-HubList "AI Incentive Program" $L "Item" "Settings and standings for the AI incentive program on the hub's home page. Edit the 'settings' item: program start and firm holidays."
Add-HubField  $L "ProgramStart" "Program start" "DateTime" "Format=`"DateOnly`""
Add-NoteField $L "FirmHolidays" "Firm holidays (one per line: YYYY-MM-DD and a name)"
Set-HubView $L "All items" @("LinkTitle", "ProgramStart", "FirmHolidays", "Modified") -Default
$found = Get-PnPListItem -List $L -Query "<View><Query><Where><Eq><FieldRef Name='Title'/><Value Type='Text'>settings</Value></Eq></Where></Query></View>" | Select-Object -First 1
if (-not $found) {
    Add-PnPListItem -List $L -Values @{ Title = "settings"; ProgramStart = "2027-01-01"; FirmHolidays = (Read-Content "incentive-holidays.json") -join "`n" } | Out-Null
    Write-Host "  added the settings item (program start Jan 1, 2027; firm holidays to check)"
} elseif ($found["ProgramStart"]) {
    # The program was announced as effective January 1, 2027; the first version seeded Dec 1,
    # 2026. Move it once, only if nobody has changed it since.
    $start = ([datetime] $found["ProgramStart"]).ToUniversalTime()
    if ($start -ge [datetime]::new(2026, 11, 30, 12, 0, 0, [DateTimeKind]::Utc) -and $start -le [datetime]::new(2026, 12, 1, 12, 0, 0, [DateTimeKind]::Utc)) {
        Set-PnPListItem -List $L -Identity $found.Id -Values @{ ProgramStart = "2027-01-01" } | Out-Null
        Write-Host "  program start moved to Jan 1, 2027 (as announced)"
    }
}

# ---- FAQ ------------------------------------------------------------------
Write-Step "FAQ"
$L = "Lists/AIFAQ"
New-HubList "AI FAQ" $L "Question" "Common questions about Copilot and the AI program."
Add-NoteField   $L "Answer" "Answer"
$faqTopics = @("Getting started", "Getting better results", "Using AI responsibly", "AI tools", "This site")
Add-ChoiceField $L "Topic" "Topic" $faqTopics -Default "Getting started"
# "Agents" became "AI tools".
try { Set-PnPField -List $L -Identity "Topic" -Values @{ Choices = [string[]] $faqTopics } | Out-Null; Move-ChoiceValue $L "Topic" "Agents" "AI tools" }
catch { Write-Host "  Couldn't rename the FAQ's Agents topic: rename it to AI tools in the Topic column's settings." -ForegroundColor Yellow }

if (Test-ListEmpty $L) {
    foreach ($q in (Read-Content "faq.json")) {
        Add-PnPListItem -List $L -Values @{ Title = $q.Title; Answer = $q.Answer; Topic = $q.Topic } | Out-Null
    }
    Write-Host "  added FAQ"
}
# Questions added after launch (content/faq-additions.json): each is added once, by question.
# To take one down later, delete it in the list and remove it from the file.
$existing = @{}
Get-PnPListItem -List $L -PageSize 500 | ForEach-Object { $existing[([string] $_["Title"]).ToLower()] = $_ }
foreach ($q in (Read-Content "faq-additions.json")) {
    $item = Find-Entry $existing $q
    if ($item) { Update-Revised $L $item $q @{ Title = "Title"; Answer = "Answer" }; continue }
    Add-PnPListItem -List $L -Values @{ Title = $q.Title; Answer = $q.Answer; Topic = $q.Topic } | Out-Null
    Write-Host "  added '$($q.Title)'"
}
Set-HubView $L "By topic" @("LinkTitle", "Answer") `
    "<GroupBy Collapse=`"FALSE`"><FieldRef Name=`"Topic`" /></GroupBy><OrderBy><FieldRef Name=`"ID`" /></OrderBy>" -Default

# ---- Feedback -------------------------------------------------------------
Write-Step "Hub Feedback"
$L = "Lists/HubFeedback"
New-HubList "Hub Feedback" $L "Summary" "Ideas, problems and wins. People see only their own submissions; site owners see all."
# "Submit my tool to the AI Hub": builders send their tools to the AI Committee here. Until 1.13
# the types said "agent"; existing feedback is moved to the new names below.
$feedbackTypes = @("Idea for a prompt or tip", "Idea for a tool or workflow", "Submit my tool to the AI Hub",
    "Something isn't working", "A win worth sharing", "Question", "Other")
Add-ChoiceField $L "FeedbackType" "Type" $feedbackTypes -Extra "Required=`"TRUE`""
try {
    Set-PnPField -List $L -Identity "FeedbackType" -Values @{ Choices = [string[]] $feedbackTypes } | Out-Null
    Move-ChoiceValue $L "FeedbackType" "Idea for an agent or workflow" "Idea for a tool or workflow"
    Move-ChoiceValue $L "FeedbackType" "Submit my agent to the AI Hub" "Submit my tool to the AI Hub"
} catch { Write-Host "  Couldn't rename the feedback types: change 'agent' to 'tool' in the Type column's settings." -ForegroundColor Yellow }
Add-ChoiceField $L "About" "About" @("Copilot in general", "Daily Digest", "Email Filing Assistant", "Friday Tips",
    "Prompt Library", "This site", "Other") -Default "Copilot in general"
Add-NoteField   $L "Details" "Details" "Required=`"TRUE`""
Add-HubField    $L "FollowUp" "OK to contact me about this?" "Boolean" "" "<Default>1</Default>"
Add-ChoiceField $L "FeedbackStatus" "Status" @("New", "Reviewing", "Planned", "Done", "Won't do") -Default "New" -Extra $noNewForm
Add-NoteField   $L "Response" "Our response" $noNewForm
$firstRating = -not (Find-Object { Get-PnPField -List $L -Identity "Rating" })
Add-ChoiceField $L "Rating" "How is it working?" @("Working well", "Mixed", "Not working")
Add-HubField    $L "DoneOn" "Done on" "DateTime" "Format=`"DateOnly`" $noNewForm"
if ($firstRating) {
    # Once, when these columns arrive: bring over the feedback collected in Notion.
    foreach ($f in (Read-Content "agent-feedback.json")) {
        $v = @{ Title = $f.Title; FeedbackType = $f.FeedbackType; About = $f.About; Details = $f.Details; FeedbackStatus = $f.FeedbackStatus }
        if ($f.Rating) { $v.Rating = $f.Rating }
        if ($f.Response) { $v.Response = $f.Response }
        if ($f.DoneOn) { $v.DoneOn = [datetime] $f.DoneOn }
        Add-PnPListItem -List $L -Values $v | Out-Null
    }
    Write-Host "  added the feedback from Notion"
}

Set-PnPList -Identity $L -ReadSecurity AllUsersReadAccessOnItemsTheyCreate -WriteSecurity WriteOnlyMyItems | Out-Null
Set-HubView $L "All feedback" @("LinkTitle", "FeedbackType", "About", "Rating", "Details", "FeedbackStatus", "Author", "Created") `
    "<OrderBy><FieldRef Name=`"Created`" Ascending=`"FALSE`" /></OrderBy>" -Default
Set-HubView $L "My feedback" @("LinkTitle", "FeedbackType", "About", "FeedbackStatus", "Response", "Created") `
    "<Where><Eq><FieldRef Name=`"Author`" /><Value Type=`"Integer`"><UserID /></Value></Eq></Where><OrderBy><FieldRef Name=`"Created`" Ascending=`"FALSE`" /></OrderBy>"
Set-Formatter $L "FeedbackStatus" (New-Pill ([ordered]@{ "New" = "#efe7df"; "Reviewing" = "#d6e9f8"; "Planned" = "#e4dcf5"; "Done" = "#d7f0dd" }))

# ---- Hub Votes -------------------------------------------------------------
# The ▲ "Useful" votes on prompts and tools, read by the web part for the home page's Most
# useful board, the Prompt Library's Most useful sort and the contributors leaderboard. One row
# per vote: Title is what was voted for ("prompt:12", "tip:5", "agent:3" for an AI Tools item), and SharePoint keeps
# who and when. Everyone reads all of it (counts need every vote); people can only change or
# delete their own rows (taking a vote back deletes it). Visitors get Contribute in Permissions.
Write-Step "Hub Votes"
$L = "Lists/HubVotes"
New-HubList "Hub Votes" $L "Voted for" "Votes on the AI Hub's prompts and tools. Added by the ▲ buttons on the hub's pages; don't edit by hand."
Set-PnPList -Identity $L -EnableAttachments $false -EnableVersioning $false -ReadSecurity AllUsersReadAccess -WriteSecurity WriteOnlyMyItems | Out-Null
Set-HubView $L "All votes" @("LinkTitle", "Author", "Created") "<OrderBy><FieldRef Name=`"Created`" Ascending=`"FALSE`" /></OrderBy>" -RowLimit 100 -Default

# ---- Client AI opt-outs ---------------------------------------------------
# Readable by everyone on the site; only owners and members can change it (it keeps the
# site's permissions, unlike Prompt Library and Hub Feedback).
Write-Step "Client AI Opt-Outs"
$L = "Lists/ClientAIOptOuts"
New-HubList "Client AI Opt-Outs" $L "Client" "Clients who have asked that AI not be used on their matters, or only with conditions. Check before using AI on a matter."
Add-HubField    $L "ClientNumber" "Client number" "Text"
Add-ChoiceField $L "OptOutScope" "Restriction" @("No AI on any matter", "No AI on client documents", "AI only with partner approval",
    "AI only with client consent", "Other (see notes)") -Extra "Required=`"TRUE`""
Add-HubField    $L "AppliesTo" "Applies to" "Text"
Add-HubField    $L "EffectiveDate" "Effective" "DateTime" "Format=`"DateOnly`""
Add-ChoiceField $L "OptOutSource" "Source" @("Engagement letter", "Outside counsel guidelines", "Client instruction", "Other") -Default "Client instruction"
Add-HubField    $L "ResponsiblePartner" "Responsible partner" "Text"
Add-NoteField   $L "OptOutNotes" "Notes"
Set-HubView $L "All clients" @("LinkTitle", "ClientNumber", "OptOutScope", "AppliesTo", "EffectiveDate", "ResponsiblePartner", "OptOutNotes") `
    "<OrderBy><FieldRef Name=`"Title`" /></OrderBy>" -RowLimit 500 -Default
Set-Formatter $L "OptOutScope" (New-Pill ([ordered]@{ "No AI on any matter" = "#f6d5d5"; "No AI on client documents" = "#f6d5d5";
    "AI only with partner approval" = "#efe7df"; "AI only with client consent" = "#efe7df" }))

# ---- AI News Log ------------------------------------------------------------
# Memory and audit trail for the weekly news flow (news-automation/): one row per Microsoft
# article it has checked, so it never posts the same article twice. Owners and members only.
Write-Step "AI News Log"
$L = "Lists/AINewsLog"
New-HubList "AI News Log" $L "Article" "Every Microsoft article the weekly news flow has checked, and what it decided."
Add-HubField    $L "ArticleUrl" "Article link" "Text" "MaxLength=`"255`" Required=`"TRUE`""
Add-HubField    $L "Score" "Score" "Number" "Decimals=`"0`""
Add-ChoiceField $L "Decision" "Decision" @("Draft", "Published", "Skipped", "Not relevant", "Error")
Add-NoteField   $L "Reason" "Why"
Add-HubField    $L "NewsPage" "News post" "Text" "MaxLength=`"255`""
Add-HubField    $L "ArticleDate" "Published by Microsoft" "DateTime" "Format=`"DateOnly`""
if (Test-ListEmpty $L) {
    # Already posted by hand (news.json: Copilot-for-Legal), so the flow mustn't post it again.
    Add-PnPListItem -List $L -Values @{
        Title = "Introducing Microsoft Copilot for legal"
        ArticleUrl = "https://techcommunity.microsoft.com/t5/microsoft-copilot-blog/introducing-microsoft-copilot-for-legal/ba-p/4564246"
        Decision = "Published"; Reason = "Posted by hand on the hub."
        NewsPage = "$siteUrl/SitePages/Copilot-for-Legal.aspx"; ArticleDate = [datetime] "2026-10-15" } | Out-Null
    Write-Host "  seeded with the Copilot for Legal post"
}
Set-HubView $L "All articles" @("LinkTitle", "Decision", "Score", "Reason", "ArticleDate", "NewsPage", "Created") `
    "<OrderBy><FieldRef Name=`"Created`" Ascending=`"FALSE`" /></OrderBy>" -RowLimit 200 -Default
Set-Formatter $L "Decision" (New-Pill ([ordered]@{ "Published" = "#d7f0dd"; "Draft" = "#d6e9f8"; "Error" = "#f6d5d5" }))

# ---- AI Roadmap and Waiting on Cassin (AI Working Group only) ---------------
# The working group's pipeline, moved from Notion: every agent, skill, flow and prompt in
# progress, and what Fortify needs from Cassin. Shown on the Program status page. The firm
# sees only what's published to AI Tools, the Prompt Library or the tips.
Write-Step "AI Roadmap"
$L = "Lists/AIRoadmap"
New-HubList "AI Roadmap" $L "Item" "Every agent, skill, flow and prompt in the AI program: stage, timing and what's next. AI Working Group only."
$stages = @("Scoping", "Building", "Pilot", "Firm rollout", "Live", "On hold", "Won't do")
Add-ChoiceField $L "RoadmapStage" "Stage" $stages -Default "Scoping"
# Add-ChoiceField leaves an existing column alone, so bring its choices up to date here
# (On hold and Won't do were added after the first deploy).
try { Set-PnPField -List $L -Identity "RoadmapStage" -Values @{ Choices = [string[]] $stages } | Out-Null }
catch { Write-Host "  Couldn't update the Stage choices: add On hold and Won't do in the list's Stage column settings." -ForegroundColor Yellow }
Add-ChoiceField $L "Track" "Track" @("Quick Wins", "Big Bets", "Fill-ins", "Not Now") -Default "Quick Wins"
Add-ChoiceField $L "ItemType" "Type" @("Agent", "Skill", "Flow", "Prompt", "Native (Copilot for Legal)") -Multi
Add-ChoiceField $L "HomeArea" "Home" @("Deal Assistant", "Inbox Assistant", "Agency Guide Q&A", "Copilot for Legal", "Prompt Pack", "Background") -Multi
Add-ChoiceField $L "Confidence" "Confidence" @("On track", "At risk", "Slipped")
Add-HubField    $L "TimeSaved" "Est. time saved" "Text"
Add-HubField    $L "TargetWindow" "Target window" "Text"
Add-HubField    $L "Champion" "Champion" "Text"
Add-NoteField   $L "NextUp" "Next up"
Add-NoteField   $L "RoadmapNotes" "Notes"
Add-HubField    $L "DemoVideo" "Demo video" "URL" "Format=`"Hyperlink`""
Add-HubField    $L "PublishedLink" "Published on hub" "URL" "Format=`"Hyperlink`""
Add-HubField    $L "FeedbackAs" "Name in the feedback form" "Text"
if (Test-ListEmpty $L) {
    foreach ($r in (Read-Content "roadmap.json")) {
        $v = @{ Title = $r.Title; RoadmapStage = $r.Stage; Track = $r.Track; TimeSaved = $r.TimeSaved; TargetWindow = $r.TargetWindow
                Champion = $r.Champion; NextUp = $r.NextUp; RoadmapNotes = $r.Notes; FeedbackAs = $r.FeedbackAs }
        if ($r.Type.Count) { $v.ItemType = [string[]] $r.Type }
        if ($r.Home.Count) { $v.HomeArea = [string[]] $r.Home }
        if ($r.Confidence) { $v.Confidence = $r.Confidence }
        if ($r.DemoVideo) { $v.DemoVideo = "$($r.DemoVideo), Demo video" }
        if ($r.PublishedOn) { $v.PublishedLink = "$siteUrl/$($r.PublishedOn), On the hub" }
        Add-PnPListItem -List $L -Values $v | Out-Null
    }
    Write-Host "  added the roadmap from Notion"
}
Set-HubView $L "All items" @("LinkTitle", "RoadmapStage", "ItemType", "HomeArea", "TargetWindow", "Confidence", "Champion", "NextUp") `
    "<GroupBy Collapse=`"FALSE`"><FieldRef Name=`"Track`" /></GroupBy><OrderBy><FieldRef Name=`"Title`" /></OrderBy>" -RowLimit 300 -Default
Set-HubView $L "By stage" @("LinkTitle", "Track", "ItemType", "TargetWindow", "Confidence", "Champion", "PublishedLink") `
    "<GroupBy Collapse=`"FALSE`"><FieldRef Name=`"RoadmapStage`" /></GroupBy><OrderBy><FieldRef Name=`"Title`" /></OrderBy>" -RowLimit 300
Set-Formatter $L "RoadmapStage" (New-Pill ([ordered]@{ "Live" = "#d7f0dd"; "Firm rollout" = "#bfe3cb"; "Pilot" = "#d6e9f8"; "Building" = "#e4dcf5"; "On hold" = "#fbe7c6" }))
Set-Formatter $L "Confidence" (New-Pill ([ordered]@{ "On track" = "#d7f0dd"; "At risk" = "#fbe7c6"; "Slipped" = "#f6d5d5" }))

Write-Step "Waiting on Cassin"
$L = "Lists/WaitingOnCassin"
New-HubList "Waiting on Cassin" $L "Item" "What Fortify needs from Cassin to keep the roadmap moving. AI Working Group only."
Add-HubField    $L "WaitingOwner" "Owner" "User" "UserSelectionMode=`"PeopleOnly`""
$roadmapList = Get-PnPList -Identity "Lists/AIRoadmap"
Add-HubField    $L "RoadmapItems" "Roadmap items" "LookupMulti" "Mult=`"TRUE`" List=`"{$($roadmapList.Id)}`" ShowField=`"Title`""
Add-HubField    $L "DueDate" "Due" "DateTime" "Format=`"DateOnly`""
Add-ChoiceField $L "WaitingStatus" "Status" @("Open", "In progress", "Done") -Default "Open"
Add-NoteField   $L "WaitingNotes" "Notes"
if (Test-ListEmpty $L) {
    $roadmapIds = @{}
    Get-PnPListItem -List "Lists/AIRoadmap" -PageSize 500 | ForEach-Object { $roadmapIds[[string] $_["Title"]] = $_.Id }
    foreach ($w in (Read-Content "waiting-on-cassin.json")) {
        $v = @{ Title = $w.Title; WaitingStatus = $w.Status; WaitingNotes = $w.Notes }
        $ids = @($w.Agents | Where-Object { $roadmapIds.ContainsKey($_) } | ForEach-Object { $roadmapIds[$_] })
        if ($ids.Count) { $v.RoadmapItems = [object[]] $ids }   # PnP needs object[], not int[]
        if ($w.Due) { $v.DueDate = [datetime] $w.Due }
        Add-PnPListItem -List $L -Values $v | Out-Null
    }
    Write-Host "  added the open items from Notion"
}
Set-HubView $L "Open items" @("LinkTitle", "WaitingOwner", "RoadmapItems", "DueDate", "WaitingStatus", "WaitingNotes") `
    "<Where><Neq><FieldRef Name=`"WaitingStatus`" /><Value Type=`"Choice`">Done</Value></Neq></Where><OrderBy><FieldRef Name=`"DueDate`" /></OrderBy>" -Default
Set-HubView $L "By owner" @("LinkTitle", "RoadmapItems", "DueDate", "WaitingStatus", "WaitingNotes") `
    "<GroupBy Collapse=`"FALSE`"><FieldRef Name=`"WaitingOwner`" /></GroupBy><OrderBy><FieldRef Name=`"DueDate`" /></OrderBy>"
Set-Formatter $L "WaitingStatus" (New-Pill ([ordered]@{ "Open" = "#efe7df"; "In progress" = "#d6e9f8"; "Done" = "#d7f0dd" }))

# ---- Copilot adoption history (admins only) ----------------------------------
# The adoption page reads Microsoft's Copilot usage reports live (web part, Microsoft Graph).
# This list keeps one snapshot a month (active days and prompts per person, no content) so the
# page can show habits over time. Only owners and AI Hub Admins can see it (section 4).
Write-Step "Copilot Adoption History"
$L = "Lists/CopilotAdoptionHistory"
New-HubList "Copilot Adoption History" $L "Month" "One snapshot a month of Copilot use per person, saved by the Copilot adoption page. Admins only."
Add-HubField  $L "RefreshDate" "Microsoft data up to" "Text" "MaxLength=`"10`""
Add-NoteField $L "Snapshot" "Snapshot (JSON)"
Set-HubView $L "All months" @("LinkTitle", "RefreshDate", "Modified") `
    "<OrderBy><FieldRef Name=`"Title`" Ascending=`"FALSE`" /></OrderBy>" -RowLimit 60 -Default

# ---- Tool time savings (admins only) ------------------------------------------
# For the Tool usage page: who built each Copilot tool (agent, plugin or app) and the minutes one
# run saves. Starting estimates come from content/agent-time-savings.json; admins change them in
# the list. The page adds tools it sees for the first time, for admins to fill in. Called "Agent
# Time Savings" until 1.13; the web address stays.
Write-Step "Tool Time Savings"
$L = "Lists/AgentTimeSavings"
New-HubList "Tool Time Savings" $L "Tool" "Who built each Copilot tool (agent, plugin or app) and the minutes one run saves, used by the Tool usage page. Estimates: change them here. Admins only."
Set-PnPList -Identity $L -Title "Tool Time Savings" | Out-Null
Add-HubField  $L "BuiltBy" "Built by" "Text"
Add-HubField  $L "MinutesPerRun" "Minutes saved per run" "Number" "Min=`"0`" Decimals=`"0`""
Add-NoteField $L "SavingsNotes" "How the estimate was made"
Add-HubField  $L "AgentId" "Microsoft ID (agent or app)" "Text"
try { Set-PnPField -List $L -Identity "AgentId" -Values @{ Title = "Microsoft ID (agent or app)" } | Out-Null } catch { }
Set-HubView $L "All agents" @("LinkTitle", "BuiltBy", "MinutesPerRun", "SavingsNotes", "AgentId") `
    "<OrderBy><FieldRef Name=`"Title`" /></OrderBy>" -Default
# Added once, by name: changes made in the list are kept on later runs.
foreach ($a in (Read-Content "agent-time-savings.json")) {
    $t = [System.Security.SecurityElement]::Escape($a.Title)
    $found = Get-PnPListItem -List $L -Query "<View><Query><Where><Eq><FieldRef Name='Title'/><Value Type='Text'>$t</Value></Eq></Where></Query></View>" | Select-Object -First 1
    if ($found) { continue }
    Add-PnPListItem -List $L -Values @{ Title = $a.Title; BuiltBy = $a.BuiltBy; MinutesPerRun = $a.MinutesPerRun; SavingsNotes = $a.SavingsNotes } | Out-Null
    Write-Host "  added $($a.Title): $($a.MinutesPerRun) min per run"
}

# ---------------------------------------------------------------------------
# 4. Permissions: Visitors read the site and can submit prompts and feedback
# ---------------------------------------------------------------------------
Write-Step "Permissions"
$visitors = Get-PnPGroup -AssociatedVisitorGroup
$owners   = Get-PnPGroup -AssociatedOwnerGroup
$members  = Get-PnPGroup -AssociatedMemberGroup
foreach ($list in "Lists/PromptLibrary", "Lists/HubFeedback", "Lists/HubVotes") {
    Set-PnPList -Identity $list -BreakRoleInheritance -CopyRoleAssignments | Out-Null
    Set-PnPListPermission -Identity $list -Group $visitors.Title -AddRole "Contribute" | Out-Null
}
Write-Host "  '$($visitors.Title)' can add to Prompt Library and Hub Feedback, and vote (Hub Votes)"
Set-PnPList -Identity "Lists/AINewsLog" -BreakRoleInheritance -CopyRoleAssignments | Out-Null
# Already gone on a re-run, which SharePoint reports as an error ("Can not find the principal").
try { Set-PnPListPermission -Identity "Lists/AINewsLog" -Group $visitors.Title -RemoveRole "Read" | Out-Null } catch { }
Write-Host "  AI News Log: owners and members only"

# The working group's lists: owners and members (the AI Working Group) only. Start from no
# access rather than a copy of the site's, so visitors can't end up with it.
foreach ($L in "Lists/AIRoadmap", "Lists/WaitingOnCassin") {
    Set-PnPList -Identity $L -BreakRoleInheritance | Out-Null
    Set-PnPListPermission -Identity $L -Group $owners.Title -AddRole "Full Control" | Out-Null
    Set-PnPListPermission -Identity $L -Group $members.Title -AddRole "Contribute" | Out-Null
    foreach ($role in "Read", "Contribute", "Edit", "Full Control") {
        try { Set-PnPListPermission -Identity $L -Group $visitors.Title -RemoveRole $role | Out-Null } catch { }
    }
}
Write-Host "  AI Roadmap and Waiting on Cassin: owners and members (the AI Working Group) only"

# AI Hub Admins: who, besides the site owners, can open the Copilot adoption page.
$adminGroup = "AI Hub Admins"
if (-not (Find-Object { Get-PnPGroup -Identity $adminGroup })) {
    New-PnPGroup -Title $adminGroup -Description "Can open the Copilot adoption and Tool usage pages on the AI Hub." | Out-Null
    Write-Host "  created the '$adminGroup' group"
}
# A mistyped or unknown address is reported and skipped, not a reason to stop the run.
function Add-PersonTo([string] $SpGroup, [string] $Email) {
    try {
        Add-PnPGroupMember -Group $SpGroup -LoginName "i:0#.f|membership|$Email" | Out-Null
        Write-Host "  added $Email to '$SpGroup'"
    } catch {
        Write-Host "  couldn't add $Email to '$SpGroup': no Cassin account with that address. Check the spelling, or add them in Site permissions." -ForegroundColor Yellow
    }
}
foreach ($email in $AdoptionAdmins) { Add-PersonTo $adminGroup $email }
# AI Working Group: read-only access to AI Program status and its lists, with no rights on the
# rest of the site beyond what everyone has. (Owners and members can always open it.)
$wgGroup = "AI Working Group"
if (-not (Find-Object { Get-PnPGroup -Identity $wgGroup })) {
    New-PnPGroup -Title $wgGroup -Description "Can view the AI Program status page (read only)." | Out-Null
    Write-Host "  created the '$wgGroup' group"
}
foreach ($email in $WorkingGroup) { Add-PersonTo $wgGroup $email }
# An Entra ID group can stand in for a list of people: add it to the SharePoint group once, and
# membership is managed in Entra ID (or the Team) from then on. Security groups and Microsoft 365
# groups use different sign-in names, so try both.
function Add-EntraGroupTo([string] $SpGroup, [string] $ObjectId) {
    if (-not $ObjectId) { return }
    if ($ObjectId -notmatch '^[0-9a-fA-F-]{36}$') { throw "'$ObjectId' isn't an Entra ID group Object ID (a GUID). Copy it from the group's Overview page in the Entra admin center." }
    foreach ($claim in "c:0t.c|tenant|$ObjectId", "c:0o.c|federateddirectoryclaimprovider|$ObjectId") {
        try { Add-PnPGroupMember -Group $SpGroup -LoginName $claim | Out-Null; Write-Host "  Entra ID group $ObjectId is in '$SpGroup'"; return } catch { }
    }
    throw "Couldn't add Entra ID group $ObjectId to '$SpGroup'. Check the Object ID, or add the group in Site permissions instead."
}
Add-EntraGroupTo $wgGroup $WorkingGroupAudience
Add-EntraGroupTo $adminGroup $AdminAudience
foreach ($L in "Lists/CopilotAdoptionHistory", "Lists/AgentTimeSavings") {
    # Start from no access (not a copy of the site's), then grant only owners and AI Hub Admins,
    # so it doesn't matter what level visitors or members have on the site.
    Set-PnPList -Identity $L -BreakRoleInheritance | Out-Null
    Set-PnPListPermission -Identity $L -Group $owners.Title -AddRole "Full Control" | Out-Null
    Set-PnPListPermission -Identity $L -Group $adminGroup -AddRole "Contribute" | Out-Null
    # On a re-run the list already has its own permissions: take visitors and members off it if
    # someone added them by hand (it's fine if they were never there).
    foreach ($g in $visitors.Title, $members.Title) {
        foreach ($role in "Read", "Contribute", "Edit", "Full Control") {
            try { Set-PnPListPermission -Identity $L -Group $g -RemoveRole $role | Out-Null } catch { }
        }
    }
}
Write-Host "  Copilot Adoption History and Tool Time Savings: owners and '$adminGroup' only"
# AI Incentive Program: everyone reads the standings; only owners and AI Hub Admins change them
# (members included, so the working group can't edit the leaderboard by mistake).
$L = "Lists/AIIncentiveProgram"
Set-PnPList -Identity $L -BreakRoleInheritance | Out-Null
Set-PnPListPermission -Identity $L -Group $owners.Title -AddRole "Full Control" | Out-Null
Set-PnPListPermission -Identity $L -Group $adminGroup -AddRole "Contribute" | Out-Null
foreach ($g in $visitors.Title, $members.Title) {
    foreach ($role in "Contribute", "Edit", "Full Control") {
        try { Set-PnPListPermission -Identity $L -Group $g -RemoveRole $role | Out-Null } catch { }
    }
    Set-PnPListPermission -Identity $L -Group $g -AddRole "Read" | Out-Null
}
Write-Host "  AI Incentive Program: everyone reads; owners and '$adminGroup' edit"
foreach ($L in "Lists/AIRoadmap", "Lists/WaitingOnCassin") {
    Set-PnPListPermission -Identity $L -Group $wgGroup -AddRole "Read" | Out-Null
}
Write-Host "  '$wgGroup' can read AI Roadmap and Waiting on Cassin"
if ($ShareWithEveryone) {
    $tenantId = Get-PnPTenantId
    Add-PnPGroupMember -Group $visitors.Title -LoginName "c:0-.f|rolemanager|spo-grid-all-users/$tenantId" | Out-Null
    Write-Host "  shared with Everyone except external users"
}

# ---------------------------------------------------------------------------
# 5. Pages and news
# ---------------------------------------------------------------------------
Write-Step "Pages"
$listUrls = @{ "Prompt Library" = "Lists/PromptLibrary"; "Friday Tips" = "Lists/FridayTips"; "Demo Videos" = "Lists/DemoVideos"; "Training Materials" = "TrainingMaterials"
               "AI Tools" = "Lists/AIAgents"; "AI Agents" = "Lists/AIAgents"; "AI FAQ" = "Lists/AIFAQ"; "Hub Feedback" = "Lists/HubFeedback"
               "Client AI Opt-Outs" = "Lists/ClientAIOptOuts" }

# The Cassin AI Hub web part (webpart/, shipped as package/cassin-ai-hub-webpart.sppkg) draws
# each list section in the hub design. Without it in the app catalog, "Hub" parts fall back
# to SharePoint's standard list web part showing the same list.
$hubWebPartId = "49691dea-d53b-4628-9298-1e11ab7a38cd"
$script:hubComponent = $null
$script:hubChecked = $false

# Returns the web part's component object, or $null when it isn't installed. Pass this object
# to Add-PnPPageWebPart, not the id: PnP matches a bare id against component ids that
# SharePoint wraps in braces, finds nothing, and silently adds a web part with an empty id,
# which breaks the whole page ("Component id is not a valid Guid").
function Get-HubComponent([string] $Page) {
    if (-not $script:hubChecked) {
        $script:hubChecked = $true
        $script:hubComponent = Get-PnPPageComponent -Page $Page -ListAvailable |
            Where-Object { $_.Id.Trim("{}") -eq $hubWebPartId } | Select-Object -First 1
        if ($script:hubComponent) { Write-Host "  using the Cassin AI Hub web part" }
        else {
            Write-Host "  Cassin AI Hub web part not found in the app catalog, so the pages use standard list web parts." -ForegroundColor Yellow
            Write-Host "  Upload package/cassin-ai-hub-webpart.sppkg (README step 3). If you just did, wait 5 minutes and re-run with -RebuildPages." -ForegroundColor Yellow
        }
    }
    $script:hubComponent
}

function Add-ListPart([string] $Page, [int] $Section, [int] $Column, [int] $Order, $Part) {
    $url  = $listUrls[$Part.List]
    $list = Get-PnPList -Identity $url
    $view = Get-PnPView -List $url -Identity $Part.View
    Add-PnPPageWebPart -Page $Page -Section $Section -Column $Column -Order $Order -DefaultWebPartType List -WebPartProperties @{
        isDocumentLibrary = [bool] $Part.Library; selectedListId = $list.Id.ToString(); listTitle = $list.Title
        selectedListUrl = "$siteRel/$url"; webRelativeListUrl = "/$url"; selectedViewId = $view.Id.ToString()
        hideCommandBar = $false; webpartHeightKey = 4 } | Out-Null
}

function Add-HubPart([string] $Page, [int] $Section, [int] $Column, [int] $Order, $Part) {
    if ($Part.Type -eq "Hub" -and -not $Part.List -and -not (Get-HubComponent $Page)) {
        # "Optional" parts (the restricted-pages bar on Home) are simply left out.
        if ($Part.Optional) { return }
        # A section with no list behind it (the adoption page) needs the web part itself.
        Add-PnPPageTextPart -Page $Page -Section $Section -Column $Column -Order $Order `
            -Text "<p>This page needs the Cassin AI Hub web part. Upload package/cassin-ai-hub-webpart.sppkg (README step 3), then run the deploy script again with -RebuildPage $Page.</p>" | Out-Null
        return
    }
    switch ($Part.Type) {
        "Text" {
            Add-PnPPageTextPart -Page $Page -Section $Section -Column $Column -Order $Order -Text (Expand-Tokens $Part.Html -Html) | Out-Null
        }
        "Hub" {
            $component = Get-HubComponent $Page
            if ($component) {
                $wp = Add-PnPPageWebPart -Page $Page -Section $Section -Column $Column -Order $Order -Component $component `
                    -WebPartProperties @{ section = [string] $Part.Section; maxItems = 6 }
                if (-not $wp.WebPartId) { throw "The Cassin AI Hub web part was added to $Page without its id. Stopping before the page is published." }
            } else {
                Add-ListPart $Page $Section $Column $Order $Part
            }
        }
        "List" { Add-ListPart $Page $Section $Column $Order $Part }
        "News" {
            Add-PnPPageWebPart -Page $Page -Section $Section -Column $Column -Order $Order -DefaultWebPartType News | Out-Null
        }
        "Button" {
            $url = [string] (Expand-Tokens $Part.Url)
            try {
                Add-PnPPageWebPart -Page $Page -Section $Section -Column $Column -Order $Order -DefaultWebPartType Button `
                    -WebPartProperties @{ label = $Part.Label; linkUrl = $url; alignment = "Left" } | Out-Null
            } catch {
                Add-PnPPageTextPart -Page $Page -Section $Section -Column $Column -Order $Order `
                    -Text "<p><a href=`"$url`"><strong>$($Part.Label) $([char]0x2192)</strong></a></p>" | Out-Null
            }
        }
    }
}

# A page someone has open in Edit mode is checked out or locked, and can't be deleted.
# Undo a checkout and retry; if it's still locked, skip that page rather than stop.
function Remove-HubPage([string] $Name) {
    try { Remove-PnPPage -Identity "$Name.aspx" -Force; return $true } catch { }
    try { Undo-PnPFileCheckedOut -Url "$siteRel/SitePages/$Name.aspx" } catch { }
    try { Remove-PnPPage -Identity "$Name.aspx" -Force; return $true } catch {
        Write-Host "  $Name`: skipped, the page is open for editing in a browser. Close that tab (Discard changes)," -ForegroundColor Yellow
        Write-Host "  wait about 10 minutes for the lock to clear, then run this again with -RebuildPages." -ForegroundColor Yellow
        return $false
    }
}

function Test-PageExists([string] $Name) {
    try { Get-PnPPage -Identity "$Name.aspx" | Out-Null; $true } catch { $false }
}

# Restricted pages ("Access" in pages.json): "admins" is site owners and AI Hub Admins (the
# adoption page); "workinggroup" is site owners, members and the read-only AI Working Group
# (Program status). Applied on every run, so a page that was rebuilt or shared by mistake is
# locked down again.
function Set-PageAccess([string] $Name, [string] $Access) {
    $groups = switch ($Access) { "admins" { @($adminGroup) } "workinggroup" { @($members.Title, $wgGroup) } default { throw "Unknown Access '$Access' for $Name in pages.json." } }
    $query = "<View><Query><Where><Eq><FieldRef Name='FileLeafRef'/><Value Type='Text'>$Name.aspx</Value></Eq></Where></Query></View>"
    $item = Get-PnPListItem -List "SitePages" -Query $query | Select-Object -First 1
    if (-not $item) { throw "Couldn't find $Name.aspx in Site Pages to restrict it." }
    Set-PnPListItemPermission -List "SitePages" -Identity $item.Id -Group $owners.Title -AddRole "Full Control" -ClearExisting | Out-Null
    foreach ($group in $groups) {
        Set-PnPListItemPermission -List "SitePages" -Identity $item.Id -Group $group -AddRole "Read" | Out-Null
    }
    Write-Host "    restricted to '$($owners.Title)', '$($groups -join "', '")'"
}

# The page title as a plain, short heading instead of the tall banner image with a color box
# (the hub pages used the banner until December 2026). An existing page is changed in place, so
# its content stays as it is. A page with unpublished edits is left alone, since saving it here
# would publish them.
function Set-SmallHeader([string] $Name) {
    try {
        if ([string] (Get-PnPPage -Identity "$Name.aspx").PageHeader.LayoutType -eq "NoImage") { Write-Host "    header is already the small one"; return }
        $query = "<View Scope='RecursiveAll'><Query><Where><Eq><FieldRef Name='FileLeafRef'/><Value Type='File'>$Name.aspx</Value></Eq></Where></Query></View>"
        $item = Get-PnPListItem -List "SitePages" -Query $query | Select-Object -First 1
        if (-not ([string] $item["_UIVersionString"]).EndsWith(".0")) {
            Write-Host "    header not changed: $Name has unpublished edits. Publish or discard them, then run this again." -ForegroundColor Yellow
            return
        }
        Set-PnPPage -Identity $Name -HeaderLayoutType NoImage -Publish | Out-Null
        $now = [string] (Get-PnPPage -Identity "$Name.aspx").PageHeader.LayoutType
        if ($now -eq "NoImage") { Write-Host "    smaller header set" -ForegroundColor Green }
        else { Write-Host "    header not changed on $Name`: SharePoint kept the layout '$now'. Send this line to Fortify." -ForegroundColor Yellow }
    } catch {
        Write-Host "    header not changed on $Name`: $($_.Exception.Message)" -ForegroundColor Yellow
        Write-Host "    If someone has the page open for editing, close it and run this again." -ForegroundColor Yellow
    }
}

# SharePoint won't delete the site's home page, so point home at the default page while
# the hub pages are rebuilt. The hub home page is set again below.
if ($RebuildPages -or $RebuildPage -contains "Hub-Home") { try { Set-PnPHomePage -RootFolderRelativeUrl "SitePages/Home.aspx" } catch { } }

foreach ($pg in (Read-Content "pages.json")) {
    if (Test-PageExists $pg.Name) {
        if (-not ($RebuildPages -or $RebuildPage -contains $pg.Name)) {
            Write-Host "  $($pg.Title): exists, skipped (use -RebuildPage $($pg.Name) to recreate)"
            if ($pg.Layout -ne "Home") { Set-SmallHeader $pg.Name }
            if ($pg.Access) { Set-PageAccess $pg.Name $pg.Access }
            continue
        }
        if (-not (Remove-HubPage $pg.Name)) { continue }
    }
    # Built with the banner, and switched to the small header in the last save (below): PnP can
    # lose a plain header when it opens and saves the page again to add each part.
    $header = if ($pg.Layout -eq "Home") { @{} } else { @{ HeaderLayoutType = "ColorBlock" } }
    Add-PnPPage -Name $pg.Name -Title $pg.Title -LayoutType $pg.Layout -CommentsEnabled:$false @header | Out-Null
    $s = 0
    foreach ($section in $pg.Sections) {
        $s++
        Add-PnPPageSection -Page $pg.Name -SectionTemplate $section.Template -Order $s -ZoneEmphasis $section.Emphasis | Out-Null
        $c = 0
        foreach ($column in $section.Columns) {
            $c++; $o = 0
            foreach ($part in $column) { $o++; Add-HubPart $pg.Name $s $c $o $part }
        }
    }
    $small = if ($pg.Layout -eq "Home") { @{} } else { @{ HeaderLayoutType = "NoImage" } }
    Set-PnPPage -Identity $pg.Name -Publish @small | Out-Null
    # Lock a restricted page down only once it's built: changing its permissions counts as an
    # edit to the page file, and SharePoint then refuses further saves from this session ("has
    # been modified by"). The page holds no data itself: its web part reads lists that are
    # already restricted, and the adoption reports need a reports role.
    if ($pg.Access) { Set-PageAccess $pg.Name $pg.Access }
    if ($pg.IsHomePage) { Set-PnPHomePage -RootFolderRelativeUrl "SitePages/$($pg.Name).aspx" }
    Write-Host "  $($pg.Title)"
}

Write-Step "News posts"
foreach ($n in (Read-Content "news.json")) {
    # "Remove": true takes a post off the site (to the recycle bin, restorable for 93 days).
    if ($n.Remove) {
        if (Test-PageExists $n.Name) {
            Remove-PnPPage -Identity "$($n.Name).aspx" -Recycle -Force
            Write-Host "  $($n.Title): removed (it's in the site recycle bin)"
        }
        continue
    }
    if (Test-PageExists $n.Name) { Write-Host "  $($n.Title): exists, skipped"; continue }
    Add-PnPPage -Name $n.Name -Title $n.Title -LayoutType Article -PromoteAs NewsArticle -HeaderLayoutType ColorBlock | Out-Null
    Add-PnPPageSection -Page $n.Name -SectionTemplate OneColumn -Order 1 | Out-Null
    Add-PnPPageTextPart -Page $n.Name -Section 1 -Column 1 -Text (Expand-Tokens $n.Html -Html) | Out-Null
    Set-PnPPage -Identity $n.Name -Publish | Out-Null
    Write-Host "  $($n.Title)"
}

# ---------------------------------------------------------------------------
# 6. Navigation
# ---------------------------------------------------------------------------
Write-Step "Navigation"
# A communication site's menu bar shows either the top navigation or the quick launch,
# depending on the site's settings, so write the same menu to both.
function Add-Nav([string] $Location, [string] $Title, [string] $Path, $Parent = $null) {
    $external = $Path -match "^https?://"   # e.g. the policy in OneDrive: outside this site
    $url = if ($external) { $Path } else { "$siteRel/$Path" }
    $nav = @{ Location = $Location; Title = $Title; Url = $url; External = $external }
    if ($Parent) { $nav.Parent = $Parent }
    Add-PnPNavigationNode @nav
}
if ($WorkingGroupAudience -or $AdminAudience) {
    Set-PnPWeb -NavAudienceTargetingEnabled:$true | Out-Null
    Write-Host "  menu audience targeting is on"
}
foreach ($loc in "TopNavigationBar", "QuickLaunch") {
    Get-PnPNavigationNode -Location $loc | ForEach-Object { Remove-PnPNavigationNode -Identity $_ -Force }
    Add-Nav $loc "Home" "SitePages/Hub-Home.aspx" | Out-Null
    $start = Add-Nav $loc "Get Started" "SitePages/Get-Started.aspx"
    Add-Nav $loc "Get started with Copilot" "SitePages/Get-Started.aspx" $start | Out-Null
    Add-Nav $loc "FAQ" "SitePages/FAQ.aspx" $start | Out-Null
    $policy = Add-Nav $loc "AI Policy" "SitePages/Use-AI-Responsibly.aspx"
    Add-Nav $loc $settings.policyTitle $settings.policyUrl $policy | Out-Null
    Add-Nav $loc "Client AI opt-outs" "SitePages/Client-AI-Opt-Outs.aspx" $policy | Out-Null
    Add-Nav $loc "Use AI responsibly" "SitePages/Use-AI-Responsibly.aspx" $policy | Out-Null
    Add-Nav $loc "Prompt Library" "SitePages/Prompt-Library.aspx" | Out-Null
    Add-Nav $loc "Friday Tips" "SitePages/Friday-Tips.aspx" | Out-Null
    Add-Nav $loc "Training & Videos" "SitePages/Demo-Videos.aspx" | Out-Null
    Add-Nav $loc "AI Tools" "SitePages/Agents-and-Tools.aspx" | Out-Null
    Add-Nav $loc "News" "_layouts/15/news.aspx" | Out-Null
    Add-Nav $loc "Feedback" "SitePages/Feedback.aspx" | Out-Null
    # "AI Working Group" menu. Everyone sees it; the pages themselves are restricted, so anyone
    # else who opens one gets SharePoint's "You need access" page (with a request-access button
    # that goes to the site owners). With -WorkingGroupAudience / -AdminAudience (Entra ID
    # groups), the links are shown only to those groups instead.
    $aud = { param([string[]] $Ids) $ids = @($Ids | Where-Object { $_ }); if ($ids.Count) { @{ AudienceIds = [guid[]] $ids } } else { @{} } }
    $wgAud = & $aud @($WorkingGroupAudience, $AdminAudience)
    $wg = Add-PnPNavigationNode -Location $loc -Title "AI Working Group" -Url "$siteRel/SitePages/Program-Status.aspx" @wgAud
    $statusAud = & $aud @($WorkingGroupAudience)
    $adoptAud  = & $aud @($AdminAudience)
    Add-PnPNavigationNode -Location $loc -Title "AI Program status" -Url "$siteRel/SitePages/Program-Status.aspx" -Parent $wg @statusAud | Out-Null
    Add-PnPNavigationNode -Location $loc -Title "Copilot adoption (admins)" -Url "$siteRel/SitePages/Copilot-Adoption.aspx" -Parent $wg @adoptAud | Out-Null
    Add-PnPNavigationNode -Location $loc -Title "Tool usage (admins)" -Url "$siteRel/SitePages/Agent-Usage.aspx" -Parent $wg @adoptAud | Out-Null
    $titles = (Get-PnPNavigationNode -Location $loc | ForEach-Object Title) -join " | "
    Write-Host "  $loc`: $titles"
}

# A new site has no footer menu until someone edits the footer once in the browser, and
# PnP can't create it ("Unable to define Navigation Node collection"). The links are
# optional, so carry on and say how to add them.
try {
    Get-PnPNavigationNode -Location Footer | ForEach-Object { Remove-PnPNavigationNode -Identity $_ -Force }
    Add-PnPNavigationNode -Location Footer -Title "Copilot Chat" -Url "https://m365.cloud.microsoft/chat" | Out-Null
    Add-PnPNavigationNode -Location Footer -Title "Use AI responsibly" -Url "$siteRel/SitePages/Use-AI-Responsibly.aspx" | Out-Null
    Add-PnPNavigationNode -Location Footer -Title "Feedback" -Url "$siteRel/SitePages/Feedback.aspx" | Out-Null
} catch {
    Write-Host "  Footer links skipped: SharePoint hasn't created the footer menu yet. Add them in the browser" -ForegroundColor Yellow
    Write-Host "  (scroll to the footer, select Edit) or re-run this script after editing the footer once." -ForegroundColor Yellow
}

Write-Step "Done"
Write-Host "Open $siteUrl" -ForegroundColor Green
Write-Host "Program status (owners and members only): $siteUrl/SitePages/Program-Status.aspx"
Write-Host "Copilot adoption (owners and '$adminGroup' only): $siteUrl/SitePages/Copilot-Adoption.aspx"
Write-Host "Tool usage (owners and '$adminGroup' only): $siteUrl/SitePages/Agent-Usage.aspx"
if (-not $ShareWithEveryone) {
    Write-Host "The site is not shared with the firm yet. Add pilot users to '$($visitors.Title)', or re-run with -ShareWithEveryone at launch."
}
