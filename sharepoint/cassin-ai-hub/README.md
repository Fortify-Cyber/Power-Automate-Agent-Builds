# Cassin AI Hub: SharePoint site

A SharePoint communication site for Cassin & Cassin's Microsoft 365 Copilot program. It holds the firm's prompt library, every Friday tip, demo videos, AI tools, news, guidance and a feedback form. It uses Cassin's brand: navy `#021D3C` and `#00426C`, warm sand panels, and the Cassin logo.

**See it first:** open [`preview/index.html`](preview/index.html) in a browser. It's a clickable mock built from the same content files the deploy script loads. Nothing in the preview is saved.

## What's on the site

| Page | What it is | Backed by |
|---|---|---|
| **Home** | Welcome band, the incentive program, **Most useful right now** (the prompts and tools people voted most useful, and the contributors leaderboard), links to every section, news, this week's tip | `Hub Votes` list |
| **Get Started** | First five minutes, where Copilot lives, how to write a prompt. Menu also has *Use AI responsibly* and *FAQ* | page text |
| **Prompt Library** | Starter prompts written for commercial real estate lending work plus prompts shared by the team (for example Eric Kaden's agency prompts), grouped by category, with search, category and **Team** filters (Agency team first). Every Friday tip's prompt is included. Anyone can **submit** a prompt; it shows straight away, and upvotes give it more visibility | `Prompt Library` list |
| **Friday Tips** | Every tip sent so far (Oct 2–23), newest first, with steps, prompt and video | `Friday Tips` list |
| **Training & Videos** | Materials from the firm's AI training sessions (presentations, worksheets, handouts, recordings), grouped by session with Open and Download, then Microsoft how-to videos and anything recorded at Cassin | `Training Materials` library + `Demo Videos` list + `Recordings` library |
| **AI Tools** (page address `Agents-and-Tools.aspx`) | **Copilot Chat or a tool?** and **Build and share your own** (two short panels linking to the guides), then **Use these now** (live tools: Copilot agents, plugins and apps, with how to start) and a short **Coming next** (in pilot or up next, with rough timing). Proposed tools aren't shown | `AI Tools` list (address `Lists/AIAgents`) |
| **News** | SharePoint news for the whole firm: new AI tools, firm AI announcements and major Microsoft updates relevant to legal work. Pilot and AI Working Group updates belong in the Working Group's own channel | site news (pages in Site Pages) |
| **AI Policy** menu | Link to the firm's **AI Acceptable Use Policy** (a Word document, address in `content/settings.json`), the client opt-out list, and *Use AI Responsibly* | |
| **Use AI Responsibly** | The policy link, six habits: what Copilot can see, checking its work, attorney review, client opt-outs | page text |
| **Client AI Opt-Outs** | Clients who have asked that AI not be used on their matters, or only with conditions. Everyone can read it; only owners and members can edit | `Client AI Opt-Outs` list |
| **FAQ** | Common questions, including when to use an AI tool and how to build, share and list one | `AI FAQ` list |
| **Feedback** | A form for ideas, problems and wins, and where people submit a tool they built (type *Submit my tool to the AI Hub*). People see only their own submissions; owners see all, and set Status and a response | `Hub Feedback` list |
| **AI Program status** (working group only) | The full pipeline moved from Notion: every agent, skill, flow and prompt by stage and by track, what Fortify is waiting on from Cassin, and feedback to triage. Only site owners and members can open it. See step 9 | `AI Roadmap` and `Waiting on Cassin` lists, plus `Hub Feedback` |
| **Copilot adoption** (admins only) | Who is using Copilot, how often and in which apps: active people and prompts over time, habit stages, roles, each person's history and a suggested next step. Only site owners and **AI Hub Admins** can open it. See step 8 | Microsoft's Copilot usage reports and Entra ID (Microsoft Graph), plus the `Copilot Adoption History` list |

All content lives in `content/*.json`. To change what the site says, edit those files rather than the script.

## Porting it to Cassin (about 20 minutes)

Cassin's Conditional Access blocks device-code sign-in (error 53003), so **a Cassin administrator runs this on their own work device**, the same way as the Daily Digest import.

**You need:**
- the **SharePoint Administrator** or **Global Administrator** role at Cassin
- **PowerShell 7.4 or later**: `winget install Microsoft.PowerShell` on Windows, `brew install --cask powershell` (or `powershell@preview`) on a Mac, then start it with `pwsh`
- the **PnP.PowerShell** module (3.x): `Install-Module PnP.PowerShell -Scope CurrentUser`
- this folder (`sharepoint/cassin-ai-hub`) copied to that device

### 1. Confirm the site address (1 min)
The script creates `https://<tenant>.sharepoint.com/sites/AIHub`. Check the tenant prefix by opening SharePoint at Cassin: it's the part before `.sharepoint.com` (for example `cassinllp`). To use a different URL or name, pass `-SiteAlias` and `-SiteTitle`.

### 2. Register a sign-in app for PnP PowerShell (5 min, once)
PnP no longer ships a shared app, so each tenant registers its own:
```powershell
Register-PnPEntraIDAppForInteractiveLogin -ApplicationName "PnP PowerShell (Cassin)" `
    -Tenant <tenant>.onmicrosoft.com -SharePointDelegatePermissions AllSites.FullControl
```
Sign in when the browser opens and **accept the consent prompt**. Copy the **Client ID** it prints. The app only has *delegated* permissions, so it can do no more than the signed-in admin.

### 3. Install the Cassin web part (5 min, once)
The pages use a custom web part that draws the prompts, tips, videos, AI tools, FAQ and feedback as Cassin-styled cards with Copy buttons and search. Without it, the script falls back to SharePoint's standard list tables.
1. Go to **SharePoint admin center → More features → Apps → Open**, then **Manage apps**. If asked, let it create the app catalog.
2. Select **Upload** and choose `package/cassin-ai-hub-webpart.sppkg`.
3. In the panel that opens, choose **Enable this app and add it to all sites**, then **Enable**.

It reads the hub's lists as the signed-in person, with no extra permissions and nothing sent outside Microsoft 365. Cassin's brand fonts are bundled inside it, so no outside requests are made.

To update it later, upload the new `.sppkg` the same way and choose **Replace**. Pages pick up the new version automatically.

### 4. Run the build (5–10 min)
From the `cassin-ai-hub` folder:
```powershell
./Deploy-CassinAIHub.ps1 -TenantName <tenant> -ClientId <client-id-from-step-2>
```
You'll sign in once for the admin center and once for the new site. The script:
1. adds a **Cassin** theme to the tenant's theme list and creates the site
2. applies the theme, a navy header with the Cassin logo, and a footer
3. creates the six lists and the Recordings library, then loads the starter content
4. sets permissions: site **Visitors** can read everything and can **add** to Prompt Library and Hub Feedback
5. builds the pages (with the Cassin web part) and news posts, sets the home page, and builds the menu

It's safe to run again. Lists and content aren't duplicated, and pages that already exist are skipped unless you add `-RebuildPages` (all pages) or `-RebuildPage <name>, <name>` (just those), which **overwrite edits made to those pages in the browser**. If you installed the web part after a first run, re-run with `-RebuildPages` to switch the pages over.

If the footer menu doesn't exist yet, the script skips the footer links and says so. Add them in the browser (scroll to the footer, select **Edit**).

### 5. Check it (5 min)
Open the site and check:
- [ ] Home shows the news posts, this week's tip and **Most useful right now**. Click ▲ on a prompt: the count goes up; click again to take it back.
- [ ] **Prompt Library**: the Submit a prompt button opens the form. Submit a test prompt, check that it appears on the page, then delete it.
- [ ] **Feedback**: submit a test item and confirm it appears under *Your feedback*.
- [ ] The menu shows the eight items, with Get Started opening a three-item dropdown.

If a section says it couldn't load, or you see a plain list table instead of cards, check step 3 and re-run with `-RebuildPages`. To change what a Cassin web part shows, edit the page, select it, and pick a **Section** in its settings.

### 6. Optional polish (10 min, in the browser)
- **Page headers.** Pages other than Home use a plain title instead of a banner image. Running the deploy script switches older pages over in place, without a rebuild; a page with unpublished edits is skipped and named.
- **Brand fonts for the rest of the page.** The Cassin web part already uses Cassin's fonts. For page text and the header, add Roboto Serif and IBM Plex Sans (both free) in **SharePoint admin center → Brand center → Fonts** and apply them under **Settings → Change the look**.
- **Home page tiles.** For icon tiles instead of text links, replace the two link rows on Home with a **Quick links** web part (Tiles or Filmstrip layout).
- **News images.** Add a banner image to each news post. Posts without one get a generic thumbnail.
- **Anonymous feedback.** The feedback list records who submitted. If people want to stay anonymous, create a Microsoft Form with anonymous responses and add it to the Feedback page with the **Microsoft Forms** web part.

### 7. Launch
1. Add the AI Working Group as **site owners** (Settings → Site permissions). Owners can edit or remove any prompt and answer feedback.
2. Pilot: add a few people to the **Visitors** group.
3. Firm-wide: run the script again with `-ShareWithEveryone`, or share the site with *Everyone except external users* as **Read**.
4. Optional: in the SharePoint admin center, make it a **home site** or add it to the **Viva Connections** app bar so it appears in Teams.

### 8. Turn on the Copilot adoption page (15 min, once)
The page reads Microsoft's own Copilot usage reports and Entra ID (names and job titles) through Microsoft Graph, in the admin's browser, as that admin. Nothing leaves Cassin's Microsoft 365, and it never reads what anyone asks Copilot. Once a month it saves a snapshot (active days and prompt count per person) to the admin-only **Copilot Adoption History** list, so the month-by-month views grow from launch. "Who moved" works from day one, from Microsoft's 180-day report.

1. **Update the web part.** In the app catalog (step 3), **Upload** `package/cassin-ai-hub-webpart.sppkg` (version 1.2 or later) and replace the old one. Select **Enable app**. It notes that the app requests API access; that's expected.
2. **Approve the API access.** **SharePoint admin center → Advanced → API access.** Approve both pending requests from *Cassin AI Hub web part*: **Microsoft Graph, Reports.Read.All** and **Microsoft Graph, User.Read.All**. Approval applies to SharePoint's shared app for custom web parts, so any web part in Cassin's app catalog could use these two permissions (only Fortify's is installed).
3. **Run the script** with the people who should see the page (besides site owners):
   ```powershell
   ./Deploy-CassinAIHub.ps1 -TenantName cassinllp -ClientId <client-id> -AdoptionAdmins person1@cassinllp.com, person2@cassinllp.com
   ```
   It creates the **AI Hub Admins** group, the **Copilot Adoption History** list (owners and AI Hub Admins only) and the **Copilot adoption** page (owners and AI Hub Admins only). Existing pages aren't touched.
4. **No Entra changes for viewers.** Microsoft only answers the usage-reports call for accounts with a reports role, so one account that already has one (the AI Admin account) refreshes the figures: whenever it opens the page, the page saves Microsoft's latest figures to the admin-only Copilot Adoption History list (a *latest* item with a `latest.json` attachment). Everyone else in the site's Owners or AI Hub Admins groups sees that saved copy, with the date it's from. Open the page with AI Admin at least weekly (for example with the Friday update) to keep it current.
5. **Show names in the reports.** By default Microsoft 365 hides names in usage reports. **Microsoft 365 admin center → Settings → Org settings → Services → Reports**, clear **Display concealed user, group, and site names in all reports**, then **Save**. This affects every Microsoft 365 usage report, for people who can already see them. While names are hidden, the page says so and doesn't save history.
6. **Open it:** `https://cassinllp.sharepoint.com/sites/AIHub/SitePages/Copilot-Adoption.aspx`, or from the **For the AI Working Group and admins** bar at the top of Home.

**The "AI Working Group" menu.** Every run adds an **AI Working Group** dropdown to the site menu with *AI Program status* and *Copilot adoption (admins)*. Everyone sees the menu; the pages are restricted, so anyone else who opens one gets SharePoint's "You need access" page, whose *Request access* button goes to the site owners. Once the menu is there, the bar at the top of Home hides itself.

Optional, if Cassin's IT can provide Entra ID groups (security groups, or the group behind a Team): `-WorkingGroupAudience <object-id> -AdminAudience <object-id>` shows those menu links only to those groups, and adds the groups to AI Working Group and AI Hub Admins so membership is managed in Entra ID. Not needed otherwise.

**Why a menu everyone sees.** SharePoint can only hide menu links from Entra ID groups, not from the site's own groups (Owners, Members, AI Working Group, AI Hub Admins). Without Entra groups, the choice is a menu link everyone sees or no link, and the page permissions do the gating either way. The web part also shows a bar at the top of Program status and Copilot adoption to move between the two (and at the top of Home, only if the menu isn't there).

Microsoft's data runs 2 to 3 days behind. **Check on first use:** Microsoft hasn't published the exact field names for active days and prompts per person in its updated report, so the page finds them by name. If the Habits tab says active days aren't included yet, the rest of the page still works; open the page with `?adoptionDebug=1` at the end of the address and send Fortify the field list it writes to the browser console (F12 → Console).

**Cowork & credits tab (Copilot credits).** The adoption page also shows Copilot credits used by Cowork and the other pay-as-you-go Copilot services: credits per day by service for the last 8 weeks, credits per person for the last 28 days, and the remaining prepaid balance. It comes from Microsoft's Copilot Cost Management API (a Microsoft preview, in credits, not dollars), read when AI Admin opens the page and saved with the other figures. Microsoft only gives one day per call, so this takes dozens of calls: the rest of the page shows first, and the tab fills in when Microsoft has answered (it shows the last saved credits meanwhile). Every call has a time limit, so a slow answer from Microsoft can't stop the page loading. The AI Admin account needs a billing read role in Entra ID (Global Reader, or Billing Administrator) for Microsoft to answer. Cowork isn't counted in Microsoft's Copilot prompt figures, so on the People tab it counts towards each person's stage on its own: every day with Copilot credits counts as an active day, and the top quarter of the firm's credit users (by credits, once at least 4 people use credits) count as Power. People raised this way are tagged *via Cowork*, and the table has a Cowork credits column. **Cost** is shown next to credits (People table, person detail, Cowork & credits tab, and the Copilot Cowork row on Agent usage) as credits × $0.01, the pay-as-you-go price per Copilot credit: an estimate, since Microsoft's reports give credits only and prepaid packs can cost less. The price is `CREDIT_PRICE` in `webpart/src/webparts/cassinAiHub/creditsModel.ts`. Microsoft's credit reports split credits by service and person, not by agent, so on Agent usage only agents that are themselves a billed service (Copilot Cowork) have credits; Copilot Studio agents are billed separately and aren't in these reports.
- The web part (1.7 or later) asks for one more Graph permission: approve **Microsoft Graph, CopilotCostManagement.Read.All** in SharePoint admin center → Advanced → API access.
- The account that refreshes the page (AI Admin) needs billing read access in Microsoft 365; Microsoft's examples name Billing Administrator and Global Reader. If it can't read the reports, only this tab says so.
- To check what Microsoft returns, open the page with `?adoptionDebug=1` and look in the browser console (F12) for *Cassin AI Hub credits*.

**Stages.** Each person's stage comes from active days in the last 28 days (about 20 working days): **Power** 18+ (about every working day), **Habitual** 12–17 (most working days), **Developing** 6–11 (two or three days a week), **Beginner** 1–5, **Inactive** 0. Days using Cowork count too. The bands are `stageOf` and `STAGES` in `webpart/src/webparts/cassinAiHub/adoptionModel.ts`.

**Date ranges.** Tool usage and the Cowork & credits tab have a date picker: last 7 or 28 days, this month, last month, last 90 days (credits) or since counting began (tools), or custom dates. Both keep day-by-day figures (tools since counting began; credits for the last 90 days, filled in gradually so Microsoft doesn't throttle the page). The People tab has a period picker instead (last 7, 28, 90 or 180 days), because Microsoft gives per-person totals only for those windows; Stage and Change stay on the last 28 days, the window they're defined on.

### 8b. Turn on the Tool usage page (10 min, once)
An admin-only page (**AI Working Group → Tool usage (admins)**, called Agent usage before 1.13) showing which Copilot tools people use, how often, who built each one, and a running total of the time they save. It covers every agent and plugin: Fortify's (Daily Digest), agents people build themselves, and Microsoft's own (Researcher, Analyst). Apps built in Copilot Studio count too: Microsoft can log them without a name (only an id), so they first appear as *Copilot Studio app (…id)*; rename that row in the Tool Time Savings list to give it its name. Apps built in Microsoft Frontier (App Builder) count from 1.13: see *How it counts*. Only use in Teams or Microsoft 365 Copilot is logged; Copilot Studio's test pane and demo website aren't.

1. **Update the web part** to 1.8 or later (app catalog, as in step 8.1) and **run the deploy script**. It adds the **Tool Time Savings** list (owners and AI Hub Admins only), the **Tool usage** page (same access as Copilot adoption) and the menu link.
2. **Approve the API access:** SharePoint admin center → Advanced → API access → approve **Microsoft Graph, AuditLogsQuery.Read.All** for *Cassin AI Hub web part*.
3. **Let the AI Admin account search the audit log.** The counts come from Microsoft Purview's audit log (the record Microsoft keeps of each Copilot interaction: who, which tool, when; the page reads no prompt text). The account that refreshes the page needs audit search rights in Purview, such as the **Audit Reader** role group (Microsoft Purview portal → Settings → Roles and scopes → Role groups → Audit Reader → add the account). Nobody else needs anything: other admins see the counts AI Admin last saved.
4. **Open the page as AI Admin.** The first visit starts a search of the last 30 days. Microsoft usually takes 5 to 15 minutes; keep the page open and it waits up to 20 minutes, showing the dates it's searching. If it isn't done by then, or the page is closed, the results appear on the next visit. After that, each AI Admin visit adds the days since the last count, up to 90 days in one search (Microsoft's log runs a day or two behind, so the newest two days are left for the next visit). The custom date range on this page works from 1.13.2.

How it counts:
- **A run** is one conversation with an agent or plugin: several messages in the same conversation count once. For an **app** built in Frontier, a run is one time someone opens it: Microsoft logs each open as *LaunchedCopilotManagedRuntimeApp*, often two or three records within a second, and opens of the same app by the same person within a minute count once. What they do inside the app isn't counted separately (Microsoft logs the app's own Copilot calls without its name). Apps are listed as **"<name> (app)"**, for example *Deal Checklist (app)*, so an app is counted apart from an agent with the same name (in the incentive program, a hub title such as *Deal Checklist* counts both). This record comes from a Microsoft preview, so it could change; the page runs a second audit search for it, and if Microsoft won't run that search it counts agents and plugins without apps. Uploading 1.13 (and again 1.13.1, 1.13.3, 1.13.4 and 1.13.5) recounts everything once (a finished search for the same days is reused, so a recount on the same day doesn't wait for Microsoft again), from the first day counted. From 1.13.3 the page shows an app and an agent of the same name as one tool (the *Deal Checklist* row includes the app's opens, marked "app"), and says under the table how many app-open records Microsoft's search found, or warns when Microsoft wouldn't run that search. **Microsoft's own tools** (Copilot Cowork, Researcher, Analyst, Outlook's draft steering and similar) are listed in a collapsed "Built into Microsoft 365" section and left out of the totals: a tool goes there when its *Built by* in the Tool Time Savings list starts with "Microsoft", or, with *Built by* blank, when it's one of the Microsoft tools the page knows by name. To move a tool back up, put who built it in *Built by*. From 1.13.4 app-open records are read in whatever layout Microsoft Graph sends them (it differs from Purview's export), an open Microsoft logs without the app's name is still counted as an unnamed app, and if any record can't be read fully a warning at the top of the page gives the count, the reason and the record's layout (field names only, no values) to send to Fortify. **Microsoft Graph v1.0 returns app opens with their details empty** (who and when, but not which app), so from 1.13.5 the page reads the same search again through Graph's beta version and uses that when it names the apps. When it doesn't, every app's opens are counted together in the row *Copilot apps (not named by Microsoft)*: with one app in the firm, rename that row in the Tool Time Savings list to the app's name and its opens join that tool; with several apps they can't be told apart that way. **Counting each app on its own (1.13.6):** open the app, copy its address from the browser (`https://play.managedapps.cloud.microsoft/apps/<id>…`) and paste it into *Microsoft ID* on the app's row in the Tool Time Savings list (add a row with the app's name if there isn't one). On the next AI Admin visit the page asks Microsoft's audit search which opens mention that app's id (the search runs on Microsoft's full record, which has the id Graph leaves out), names those opens after the row, and counts everything again. Opens of apps that aren't identified stay in *Copilot apps (not named by Microsoft)*. Up to 7 apps can be identified. A control search for an id no app has guards against Microsoft ignoring the keyword; the page says so if it does. Agents are combined by name: Microsoft can list one agent under several ids (and logs some conversations once per id), so a conversation Microsoft logs twice counts once. It counts once the agent has answered; Microsoft doesn't record whether an agent's task was finished.
- **Time saved** is runs × the tool's **Minutes saved per run** in the Tool Time Savings list, labelled as an estimate. Fortify's starting estimates (`content/agent-time-savings.json`): Daily Digest 15, Email Filing Assistant 5, Closing Checklist Builder 60, Deal Intake and Issues List Builder 30, Researcher 30, Analyst 20, Writing Coach 5, Prompt Coach 3. Change a figure in the list and the page uses it for every run counted, past and future.
- **Built by** comes from the same list. Microsoft's log says which tool was used, not who made it, so tools the page sees for the first time are added to the list with *Built by* and *Minutes* blank for you to fill in (the page shows them as *Not set* and *Add minutes* until then). If Microsoft names a tool differently from the list (for example "Daily Digest Agent"), the page adds a new row; copy the minutes to it and delete the old one.

### 8c. AI incentive program on the home page
The home page shows the AI incentive program (effective January 1, 2027, as Michael Hurley announced it on December 16, 2026) to everyone: each person's own standing (their progress this month, their awards with amounts, their tools), a **leaderboard of awards** for the firm (no dollar amounts), the top tool race for the current quarter, tools still collecting colleagues, and the rules. From 1.13 the program says **tool** (an agent, plugin or app) where it said agent, and apps count: a run of an app is one open.

**Copilot leaderboard (where everyone is today).** At the top of the section, each person sees their own Copilot use over the last 28 days (stage, rank, active days, prompts, and how many more days reach the next stage) next to a leaderboard of everyone with some use: the same Microsoft usage report as the Copilot adoption page. It's saved to the AI Incentive Program list (as `usage.json`) whenever an admin opens **Copilot adoption** (right away, and again once the Cowork credits are in), so it's current from that visit on. People with no Copilot use in the last 28 days aren't listed.

How each award is worked out:
- **Power user ($10 a month):** Copilot used at least once on every working day of the month (Monday to Friday, firm holidays excepted), from Microsoft Purview's audit log of Copilot use, any app, agent or plugin, by New York date. Approved time off isn't tracked.
- **Hub listing ($25, up to two per person per quarter):** tools in the **AI Tools** list with **Built by (Cassin)** and **Listed on hub** filled in.
- **Colleague adoption ($100 once per tool):** five colleagues (not the builder) each use the hub tool at least twice, counted from the program start with no time limit, from the Tool usage counts. Paid no earlier than the listing date. If Microsoft names the tool differently from its hub title, put Microsoft's name in **Name in Microsoft 365** (Tool usage shows it).
- **Top tool of the quarter ($250):** the hub tool (with **Built by** and **Listed on hub** set by the quarter's end) with the most runs in the quarter, not counting its builder's own runs. Awarded once the quarter's data is complete; a tie pays each tied builder. The home page shows the race for the current quarter. The **Top agent of quarter** column from the first version is no longer used.

What admins do:
1. Upload the web part (1.11 or later) and run the deploy script with `-RebuildPage Hub-Home` to add the section to Home. It adds the AI Tools columns (view **Incentive program**) and the **AI Incentive Program** list (everyone reads; owners and AI Hub Admins edit).
2. Check the **firm holidays** on the AI Incentive Program list's **settings** item (one per line, `YYYY-MM-DD` and a name; a starting list for Dec 2026 to Dec 2027 is filled in) and the **Program start** (January 1, 2027; the deploy script moves the first version's December 1 date once, unless it was changed by hand).
3. When the AI Committee accepts a tool: in AI Tools, set **Built by (Cassin)** and **Listed on hub**. Nothing to do for the top tool: it's worked out from runs.
4. The standings are worked out whenever an admin opens **Tool usage**, so AI Admin's weekly visit keeps them current. After uploading 1.10 (and again after 1.13) the counts are recounted once (to add day-by-day Copilot use), so the standings appear after that recount, one or two AI Admin visits.

The standings list holds only what the board shows: per person, this month's working-day counts and the awards. No dates of use, prompts or content.

### 8d. AI tool guides (Copilot Chat or a tool, and building your own)
Two Word guides in **Training Materials** (session *AI tool guides*, shown on Training & Videos): **Copilot Chat or a tool?** and **Build and share your own AI tool** (pick the job, build and test an agent in Agent Builder or an app in App Builder, share, submit to the AI Hub, get colleagues using it). The files keep their first names (`Copilot-Chat-or-an-Agent.docx`, `Build-and-Share-Your-Own-Agent.docx`) so links keep working. Alongside them: four Prompt Library prompts (*Find my prior comments with the same opposing counsel* from email, *Find my prior redlines in NetDocs*, which Copilot Chat runs through the firm's NetDocuments connector (everyone has it), *Compare my comments across prior redlines* for drafts you attach, and *Write instructions for my agent*), four FAQ questions, a Feedback type for submitting a tool, and two panels at the top of AI Tools.

Run the deploy script with `-RebuildPage Agents-and-Tools` to add the panels (this replaces any edits made to that page by hand). Everything else is added on a normal run. To change a guide, edit it in the library, or upload a new copy with the same name and choose **Replace**; the script only adds files that aren't there. Prompts and FAQ answers from `prompt-additions.json` and `faq-additions.json` can be revised with a `Was` entry holding the old text (or a list of every earlier text): the script updates the list item only if it still has one of them, so edits made in the list are kept.

### 8e. Votes: Most useful right now
Everyone can click **▲** on a prompt (Prompt Library) or a live tool (AI Tools) that saved them time: one vote each, and clicking again takes it back. You can't vote for your own. Home's **Most useful right now** replaces Featured prompts and sits under the incentive program:
- **Prompts | Tools**, ranked **Popular this month** (votes in the last 30 days), **All time** or **New** (added in the last two weeks are tagged New). Until there are votes, prompts ticked **Featured** fill the board. Tools show their colleagues' runs this quarter from the incentive standings.
- **Most useful contributors**: votes this quarter on the prompts and tools each person shared. Credit goes to the **Source** name on a prompt (for example Eric Kaden), or to whoever submitted it; a tool's to **Built by (Cassin)**. AI Working Group, Fortify, starter-set and Friday-tip entries aren't counted. It isn't part of the cash awards.
- The Prompt Library gets a **Sort: Most useful** option, and Home's "See all prompts" link opens it sorted that way.

To turn it on: upload web part **1.12.0**, run the deploy script with `-RebuildPage Hub-Home` (this replaces any edits made to Home by hand). The script adds the **Hub Votes** list and gives visitors Contribute on it, like the Prompt Library and Feedback lists. No Entra changes. Votes are rows in that list (what was voted for, who, when): pages show only counts, but anyone who opens the list can see who voted for what. Don't edit it by hand; a duplicate row counts once.

### 8f. "Tools" instead of "agents", and app opens (1.13)
Microsoft replaced Copilot's **Agents** button with **Plugins** (Message Center MC1484008), and the firm also builds apps, so the hub now says **AI tools**: Copilot agents, plugins and apps. Microsoft's own names stay where people click them (Plugins, Agent Builder, App Builder, Copilot Studio). Web addresses don't change.

To update:
1. Upload web part **1.13.0** to the app catalog.
2. Run the deploy script with `-RebuildPage Hub-Home, Agents-and-Tools, Agent-Usage, Get-Started, Feedback, Program-Status` (this replaces any edits made to those pages by hand; leave out any page you've edited and change its wording by hand instead). On every run the script also: renames the **AI Agents** list to **AI Tools** and **Agent Time Savings** to **Tool Time Savings**; renames the menu items (**AI Tools**, **Tool usage (admins)**); moves existing feedback to the new types (*Idea for a tool or workflow*, *Submit my tool to the AI Hub*), FAQ questions to the topic *AI tools* and videos to the app *AI tools*, without changing their Modified dates; and updates the three FAQ questions, the prompt's how-to text and the two guides' titles in Training Materials, if nobody has edited them in the list.
3. Replace the two guides: in **Training Materials**, upload the new `Copilot-Chat-or-an-Agent.docx` and `Build-and-Share-Your-Own-Agent.docx` from `content/training/` and choose **Replace**.
4. Open **Tool usage** as AI Admin. The counts are recounted once from the first day counted, now with app opens; this takes one or two visits. Then fill in **Built by** and **Minutes saved per run** for any app it adds to Tool Time Savings, and add the app to **AI Tools** if the AI Committee accepts it.

The Friday tips and news posts already sent keep their wording.

### 8g. What building tools costs (1.14)
The Tool usage page has a section with the Copilot credits each person used to build apps and agents, one line per person (select it for the tools), with an estimated cost (credits × $0.01). Building in Microsoft 365's Agent Builder isn't included, and the page says so. It needs no extra permission:

1. Power Platform admin center → Licensing → Copilot Studio → Summary → **Download report**: download the **user** report and the **agent** report.
2. On Tool usage, choose both files together under *What building tools costs*. Each new report replaces the last (they cover 30 days).

The files are read in the browser. Only totals per person and tool are saved, to the admin-only Copilot Adoption History list. Microsoft doesn't name apps being built, so an admin can name them on the page. Building in Cowork or Copilot Code is billed separately and isn't included.

`updates/Test-LiveToolCosts.ps1` checks (read only) whether Power Platform's API returns the same figures per person, which the section would need to update itself.

### 9. AI Program status for the working group (5 min, once)
The roadmap that lived in Notion ("Cassin & Cassin × Fortify — AI Program Status") is now on the hub, for the AI Working Group only. The firm keeps seeing only what's ready on AI Tools.

1. Upload the web part (version 1.2) to the app catalog as in step 8.1, and run the deploy script as usual. It creates the **AI Roadmap** and **Waiting on Cassin** lists, imports the 19 roadmap items, 11 open items and 3 feedback items from Notion (once), adds *How is it working?* and *Done on* to Hub Feedback and *Expected* to AI Agents, and builds the **AI Program status** page.
2. Add the working group to the **AI Working Group** group: read-only access to the page and its two lists, with no edit rights on the site. Run the script with `-WorkingGroup person1@cassinllp.com, person2@cassinllp.com`, or add them in **Settings → Site permissions → Advanced permissions settings → AI Working Group → New → Add users**. Site owners and members can always open the page too; owners and members are also the only ones who can edit the roadmap lists and see the Feedback tab (feedback is private to the sender and the site owners).
3. Open `https://cassinllp.sharepoint.com/sites/AIHub/SitePages/Program-Status.aspx`. Owners and members also see it in the **For the AI Working Group and admins** bar at the top of Home.
4. On **AI Tools**, fill in **Expected** (for example "Late November") for anything in pilot or up next; it appears under *Coming next*.

How it fits together:
- **The roadmap is the workshop; the hub's lists are the shelf.** When an item reaches *Firm rollout*, publish it where staff will use it (AI Tools, the Prompt Library or a Friday tip), then paste that link into the item's **Published on hub** column. Program status flags anything at Firm rollout or Live without one.
- **Feedback** is the firm's one form (the Feedback page). Its *About* choice links feedback to a roadmap item; an item named differently in the form (Friday Copilot Tip is "Friday Tips") has that name in **Name in the feedback form**.
- **Owners** on Waiting on Cassin are real people, so they can be @mentioned and filtered; give each item an owner and a due date. Overdue items show in red.
- For a board inside the list itself: open AI Roadmap, then **All items → Board**, grouped by Stage or Track.

## Keeping it current

| Task | How |
|---|---|
| Add this week's Friday tip | Friday Tips → **+ New**. Fill in Tip #, Sent on, prompt and video. Home shows the newest tip automatically, and its prompt appears in the Prompt Library under **From Friday Tips** (no need to add it there too) |
| Add a prompt someone shared (with credit) | Prompt Library → **+ New**: set **Team** (for example Agency team) and **Source** to their name; it shows as "Shared by …". Or add it to `content/prompt-additions.json` and run the deploy script, which adds it once |
| Review a tool someone built | Hub Feedback, type **Submit my tool to the AI Hub**: the builder gives the tool's name, what it does, how to start and the share link. When the AI Committee accepts it, add it to **AI Tools** (Status *Live*, **Built by (Cassin)**, **Listed on hub**) and set the feedback's Status to Done. Use the tool's name exactly as it appears in Copilot (for an app, its name in App Builder), or put that name in **Name in Microsoft 365** |
| Add an FAQ question | AI FAQ → **+ New**. Or add it to `content/faq-additions.json` and run the deploy script, which adds it once |
| Take down a prompt | Prompt Library list → select it → **Delete** (site owners). Prompts aren't approved first (from 1.13.7), so glance at new ones now and then for client names or deal details |
| Feature a prompt on Home | Edit the prompt and tick **Featured**: featured prompts fill Home's *Most useful* board while there are few votes. After that, votes decide what's on Home |
| Answer feedback | Hub Feedback → set **Status** and **Our response**. The submitter sees both |
| Add training material | **Training Materials** library (link on the Training & Videos page) → **Upload** the presentation, worksheet or recording, then fill in **Training session** (the same name for every file from one session), **Type**, **Session date**, **Presented by** and **What it covers**. The page groups files by session, newest first. Starter files are in `content/training/` and listed in `content/training.json` (added once) |
| Add a Cassin video | Upload it to **Recordings**, copy its link, then add a row in Demo Videos with *From = Cassin* |
| Update a tool's status or champion | AI Tools → edit the row |
| Post news | Home → News → **+ Add → News post**. For an outside article (for example a Microsoft announcement), **+ Add → News link** and paste the address: no writing needed |
| Edit or remove a news post | Open the post → **Edit** → **Republish**. To remove one: **Settings → Site contents → Site Pages**, select it, **Delete** (it stays in the recycle bin for 93 days) |
| Load or update the client opt-out list | Client AI Opt-Outs list → **Edit in grid view**, then paste rows from Excel (columns in this order: Client, Client number, Restriction, Applies to, Effective, Responsible partner, Notes). Restriction must match one of its choices. Then edit the page and remove the "being compiled" note |
| Update the roadmap | AI Roadmap list: edit the item's Stage, Target window, Confidence, Next up or Notes. **+ New** for a new idea. Set Stage to **On hold** or **Won't do** to park an item without deleting it (they get their own columns on the By stage board). Program status updates as soon as you save |
| Log something Fortify needs from Cassin | Waiting on Cassin list → **+ New**, with an Owner and Due date. Set Status to Done when it arrives |
| Show a tool to the firm | Add or edit it in **AI Tools** (Status *Live*, *Pilot* or *Up next*, plus *Expected*), then paste the AI Tools link into the roadmap item's **Published on hub** |
| Add or remove a working group member | **Settings → Site permissions → Advanced permissions settings → AI Working Group** (read only), or in the Entra group if you set up the menu |
| Change a tool's time saved or author | **Tool Time Savings** list (link at the bottom of the Tool usage page): edit **Minutes saved per run** or **Built by**. Applies to every run counted |
| Add or remove an adoption admin | **Settings → Site permissions → Advanced permissions settings → AI Hub Admins**, then **New → Add users** (or remove). Nothing else is needed: they see the figures last saved by the AI Admin account |
| Move or replace the AI policy document | Change `policyUrl` in `content/settings.json`, then run the script with `-RebuildPage Hub-Home, Use-AI-Responsibly, Client-AI-Opt-Outs` (the menu updates on every run) |

**Friday Tip automation.** The weekly tip flow currently runs from Fortify's tenant (`fortifycyber.sharepoint.com/sites/AI`), so it can't write to Cassin's site directly. Either add each tip to the hub by hand (about 2 minutes), or later move the flow into Cassin's tenant and have it add a row to **Friday Tips** when it sends.

## Rolling back
Delete the site in **SharePoint admin center → Active sites**. It stays restorable from *Deleted sites* for 93 days. To remove the theme as well: `Remove-PnPTenantTheme -Identity Cassin`. To remove the web part, delete *Cassin AI Hub web part* from the app catalog's **Manage apps**, and remove its Microsoft Graph permissions in **SharePoint admin center → Advanced → API access**.

## Files
```
Deploy-CassinAIHub.ps1   builds or updates the site (PnP.PowerShell 3.x)
content/                 everything the site shows: prompts, tips, videos, AI tools, FAQ, news, page layouts
theme/cassin-theme.json  SharePoint theme palette from Cassin's brand colors
assets/                  Cassin logo (white, for the navy header)
preview/                 clickable preview: build_preview.py turns template.html + content into index.html
package/                 cassin-ai-hub-webpart.sppkg, the built web part to upload (step 3)
webpart/                 the web part's source (SharePoint Framework); see webpart/README.md to rebuild
updates/                 one-off scripts that apply working group decisions to the live lists (run once each)
```
After editing `content/`, run `python3 preview/build_preview.py` to refresh the preview, and re-run the deploy script to load new list content. The deploy script only seeds **empty** lists, so add rows to an existing list in SharePoint itself.
