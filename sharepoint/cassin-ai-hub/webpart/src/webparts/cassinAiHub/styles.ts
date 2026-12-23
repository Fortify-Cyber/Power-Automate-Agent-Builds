import { FONT_FACES } from './fonts';

// The Cassin look from the hub mockup (sharepoint/cassin-ai-hub/preview), scoped under .cah
// so it can't leak into the rest of the SharePoint page. Injected once per page.
export const CSS = `
.cah { --navy:#021D3C; --primary:#00426C; --primary-dark:#003251; --blue:#0077CE; --sky:#4DD8FF;
  --sand:#EFE7DF; --sand-2:#F2ECE6; --sand-line:#DDD3CA; --soft:#EFF3F6; --soft-line:#C7D5DF;
  --prompt-bg:#F7F9FC; --muted:#3B5068; --faint:#6E7C8C; --line:#E4E1DD;
  --serif:"Cassin Serif","Roboto Serif",Georgia,"Times New Roman",serif; --sans:"Cassin Plex","IBM Plex Sans","Segoe UI",system-ui,sans-serif;
  color:var(--navy); font:16px/1.55 var(--sans); }
.cah *, .cah *::before, .cah *::after { box-sizing:border-box; }
.cah a { color:var(--blue); }
.cah h3, .cah h4 { font-family:var(--serif); font-weight:400; line-height:1.25; color:var(--navy); margin:0 0 8px; }
.cah h3 { font-size:21px; } .cah h4 { font-size:18px; }
.cah p { margin:0 0 10px; }
.cah button { font:inherit; }
.cah .btn { display:inline-flex; align-items:center; gap:6px; background:var(--primary); color:#fff; border:0; padding:6px 13px;
  font-weight:600; font-size:14px; text-decoration:none; cursor:pointer; line-height:1.4; }
.cah .btn:hover { background:var(--primary-dark); color:#fff; }
.cah .btn.ghost { background:#fff; color:var(--primary); border:1px solid var(--soft-line); }
.cah .btn.ghost:hover { background:var(--soft); }
.cah .row { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
.cah .chip { display:inline-block; font-size:12px; padding:2px 9px; border-radius:12px; background:var(--soft); color:var(--primary);
  font-weight:600; margin:0 4px 4px 0; }
.cah .chip.n { background:var(--sand-2); color:var(--muted); }
.cah details.more p { white-space:pre-line; }
.cah a.chip.tipchip { background:var(--sand); color:var(--navy); text-decoration:none; } .cah a.chip.tipchip:hover { text-decoration:underline; }
.cah .pill { display:inline-block; font-size:12px; padding:2px 10px; border-radius:12px; font-weight:600; background:#eee; }
.cah .s-Live, .cah .s-Done { background:#D7F0DD; } .cah .s-Pilot, .cah .s-Reviewing { background:#D6E9F8; }
.cah .s-Upnext, .cah .s-New { background:var(--sand); } .cah .s-Planned { background:#E4DCF5; }
.cah .grid { display:grid; gap:18px; grid-template-columns:repeat(auto-fill,minmax(300px,1fr)); }
.cah .card { background:#fff; border:1px solid var(--line); padding:18px 20px; display:flex; flex-direction:column; }
.cah .tr-session { border:1px solid var(--line); background:#fff; margin-bottom:20px; }
.cah .inc-head { display:flex; justify-content:space-between; align-items:baseline; gap:12px; flex-wrap:wrap; margin-bottom:14px; }
.cah .inc-head h2 { margin:0; }
.cah .inc-head p { margin:0; font-size:13px; color:var(--faint); }
.cah .inc-grid { display:grid; grid-template-columns:minmax(0,5fr) minmax(0,7fr); gap:18px; }
.cah .inc-card { background:#fff; border:1px solid var(--line); padding:18px 20px; min-width:0; }
.cah .inc-card h3 { margin:0 0 6px; }
.cah .inc-card h4 { font:600 12px var(--sans); letter-spacing:1.4px; text-transform:uppercase; color:var(--muted); margin:16px 0 6px; }
.cah .inc-card p { margin:4px 0; font-size:14.5px; }
.cah .inc-muted { color:var(--muted); font-size:14px; }
.cah .inc-ok { color:#2F8A5B; font-weight:600; }
.cah .inc-none { color:var(--faint); }
.cah .inc-bar { height:10px; background:var(--soft); margin:6px 0; }
.cah .inc-bar.small { height:6px; }
.cah .inc-bar i { display:block; height:100%; background:var(--primary); }
.cah .inc-awards, .cah .inc-agents, .cah .inc-run ul { list-style:none; margin:0; padding:0; }
.cah .inc-awards li { display:flex; justify-content:space-between; gap:12px; padding:5px 0; border-bottom:1px solid var(--line); font-size:14px; }
.cah .inc-total { margin-top:8px !important; }
.cah .inc-agents li { padding:6px 0; border-bottom:1px solid var(--line); font-size:14px; display:flex; flex-direction:column; }
.cah .inc-agents li span { color:var(--muted); font-size:13.5px; }
.cah .inc-scroll { overflow-x:auto; }
.cah .inc-board { width:100%; border-collapse:collapse; font-size:14px; margin-top:6px; }
.cah .inc-board th { text-align:left; font-weight:600; font-size:12px; color:var(--muted); border-bottom:1px solid var(--line); padding:6px; white-space:nowrap; }
.cah .inc-board td { border-bottom:1px solid var(--line); padding:7px 6px; }
.cah .inc-board tr.me td { background:#EEF5FB; font-weight:600; }
.cah .inc-badge { white-space:nowrap; }
.cah .inc-run { margin-top:18px; }
.cah .inc-run li { padding:8px 0; border-bottom:1px solid var(--line); }
.cah .inc-run ol.inc-race { list-style:none; margin:0 0 16px; padding:0; }
.cah .inc-race .inc-rank { color:var(--muted); min-width:18px; }
.cah .inc-race li { display:flex; flex-wrap:wrap; gap:4px 8px; align-items:baseline; }
.cah .inc-race .inc-runs { margin-left:auto; font-weight:600; color:var(--navy); white-space:nowrap; }
.cah .inc-run h3 + p { margin-top:2px; }
.cah .inc-rules { margin-top:16px; background:var(--soft); padding:10px 16px; }
.cah .inc-rules summary { cursor:pointer; font-weight:600; color:var(--navy); }
.cah .inc-rules li { margin:6px 0; font-size:14.5px; }
.cah .inc-empty { color:var(--muted); }
.cah .inc-mini { display:grid; grid-template-columns:repeat(4,1fr); gap:10px; margin:10px 0; }
.cah .inc-mini .v { font:300 26px/1.2 var(--serif); }
.cah .inc-mini .v small { font:400 13px var(--sans); color:var(--faint); }
.cah .inc-mini .k { font-size:12px; color:var(--muted); text-transform:uppercase; letter-spacing:1px; }
.cah .inc-mini .inc-stage { font:600 14px var(--sans); }
.cah .inc-stage { display:inline-flex; align-items:center; gap:6px; white-space:nowrap; }
.cah .inc-stage i { width:10px; height:10px; border-radius:2px; background:var(--c); }
.cah .inc-board .n { text-align:right; font-variant-numeric:tabular-nums; }
.cah .inc-awardboard { margin-top:18px; }
.cah .inc-wait { margin:16px 0 0; }
@media (max-width: 640px) { .cah .inc-mini { grid-template-columns:repeat(2,1fr); } }
@media (max-width: 900px) { .cah .inc-grid { grid-template-columns:1fr; } }
.cah .tr-head { padding:16px 20px 12px; border-bottom:1px solid var(--line); background:var(--soft); }
.cah .tr-head h3 { margin:0 0 2px; }
.cah .tr-head p { margin:0; font-size:14px; color:var(--muted); }
.cah .tr-list { list-style:none; margin:0; padding:0; }
.cah .tr-item { display:flex; gap:16px; align-items:flex-start; padding:14px 20px; border-top:1px solid var(--line); }
.cah .tr-item:first-child { border-top:0; }
.cah .tr-icon { flex:0 0 44px; height:44px; display:flex; align-items:center; justify-content:center; background:var(--primary); color:#fff; font:600 12px var(--sans); letter-spacing:.5px; }
.cah .tr-icon.vid { background:var(--navy); font-size:16px; }
.cah .tr-body { flex:1; min-width:0; }
.cah .tr-title { font-weight:600; font-size:16px; color:var(--navy); text-decoration:none; }
.cah .tr-title:hover { text-decoration:underline; }
.cah .tr-body .meta { margin:4px 0; }
.cah .tr-body p { margin:4px 0 0; font-size:14.5px; color:var(--muted); }
.cah .tr-actions { display:flex; gap:8px; flex-shrink:0; }
@media (max-width: 640px) { .cah .tr-item { flex-wrap:wrap; } .cah .tr-actions { width:100%; padding-left:60px; } }
.cah .card .meta { margin-bottom:8px; }
.cah .card .foot { margin-top:auto; padding-top:4px; }
.cah .prompt { border-left:4px solid var(--primary); background:var(--prompt-bg); padding:10px 14px; font-style:italic;
  white-space:pre-wrap; font-size:15px; margin:0 0 12px; overflow-wrap:anywhere; }
.cah .clamp { display:-webkit-box; overflow-wrap:anywhere; -webkit-line-clamp:6; -webkit-box-orient:vertical; overflow:hidden; }
.cah .clamp.open { display:block; -webkit-line-clamp:unset; overflow:visible; }
.cah .grid:has(.clamp.open) { align-items:start; }
.cah .prompt-actions { margin:2px 0 10px; }
.cah .toolbar-label { font-size:12px; letter-spacing:1px; text-transform:uppercase; font-weight:600; color:var(--muted); margin-right:4px; }
.cah .hintline { font-size:14px; color:var(--muted); margin:0 0 14px; }
.cah details.more { font-size:14.5px; color:var(--muted); margin-bottom:12px; }
.cah details.more summary { cursor:pointer; color:var(--primary); font-weight:600; }
.cah details.more p { margin:6px 0 0; }
.cah .toolbar { display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:14px; }
.cah .toolbar input { flex:1 1 260px; padding:9px 12px; border:1px solid var(--soft-line); font:inherit; color:var(--navy); }
.cah .filter { border:1px solid var(--soft-line); background:#fff; padding:5px 12px; cursor:pointer; font-size:14px; color:var(--primary); }
.cah .filter.on { background:var(--primary); color:#fff; border-color:var(--primary); }
.cah .group { font-family:var(--sans); font-size:13px; letter-spacing:2px; text-transform:uppercase; color:var(--muted);
  font-weight:600; margin:26px 0 12px; border-bottom:1px solid var(--line); padding-bottom:6px; }
.cah .group:first-child { margin-top:0; }
.cah .empty { color:var(--muted); padding:22px; text-align:center; border:1px dashed var(--sand-line); background:#fff; }
.cah .eyebrow { font-size:12px; letter-spacing:1.5px; text-transform:uppercase; color:var(--muted); font-weight:600; margin-bottom:4px; }
.cah .tip { display:grid; grid-template-columns:92px 1fr; gap:20px; background:#fff; border:1px solid var(--line); padding:20px; margin-bottom:16px; }
.cah .tip .num { background:var(--primary); color:#fff; text-align:center; padding:10px 6px; height:fit-content; }
.cah .tip .num b { display:block; font-family:var(--serif); font-size:34px; font-weight:300; line-height:1.1; }
.cah .tip .num span { font-size:12px; letter-spacing:1px; text-transform:uppercase; }
.cah .tip ol { padding-left:20px; margin:4px 0 12px; }
.cah .tip ol li { margin-bottom:4px; }
.cah .tip h5 { font-size:12px; letter-spacing:1.5px; text-transform:uppercase; color:var(--muted); margin:12px 0 4px; font-weight:600; }
.cah .compact { background:#fff; border:1px solid var(--line); padding:16px 18px; }
.cah .compact .prompt { font-size:14px; }
.cah details.faq { border-bottom:1px solid var(--line); padding:12px 0; }
.cah details.faq summary { cursor:pointer; font-weight:600; font-size:17px; list-style:none; display:flex; justify-content:space-between; gap:12px; }
.cah details.faq summary::-webkit-details-marker { display:none; }
.cah details.faq summary::after { content:"+"; color:var(--primary); font-size:22px; line-height:1; }
.cah details.faq[open] summary::after { content:"\\2013"; }
.cah details.faq p { margin:8px 0 4px; color:var(--muted); max-width:820px; white-space:pre-wrap; }
.cah table.list { width:100%; border-collapse:collapse; font-size:15px; background:#fff; }
.cah table.list th { text-align:left; font-weight:600; color:var(--muted); border-bottom:1px solid var(--line); padding:8px; }
.cah table.list td { border-bottom:1px solid var(--line); padding:10px 8px; vertical-align:top; }
.cah .manage { margin-top:14px; font-size:13px; }
.cah .loading { color:var(--faint); padding:18px 0; }
.cah .toast { position:fixed; left:50%; bottom:28px; transform:translateX(-50%); background:var(--navy); color:#fff; padding:10px 18px;
  z-index:1000; font-size:15px; pointer-events:none; }
.cah .next-list { list-style:none; margin:0; padding:0; display:grid; gap:10px; grid-template-columns:repeat(auto-fill,minmax(300px,1fr)); }
.cah .next-item { border:1px solid var(--line); border-left:4px solid var(--soft-line); padding:12px 16px; background:#fff; }
.cah .next-item .next-name { display:flex; gap:10px; align-items:center; justify-content:space-between; margin-bottom:4px; }
.cah .next-item p { margin:0 0 4px; font-size:14.5px; color:var(--muted); }
.cah .next-item .when { font-size:13px; color:var(--faint); }
.cah .next-item .pill { white-space:nowrap; flex-shrink:0; }
.cah .restricted-nav { display:flex; flex-wrap:wrap; gap:6px 18px; align-items:center; border:1px solid var(--soft-line); background:var(--soft);
  padding:10px 14px; margin:16px 0; font-size:14px; }
.cah .restricted-nav .lbl { font-weight:600; color:var(--muted); font-size:12.5px; letter-spacing:.5px; text-transform:uppercase; }
.cah .restricted-nav a { font-weight:600; text-decoration:none; } .cah .restricted-nav a:hover { text-decoration:underline; }
.cah .restricted-nav a::after { content:" →"; }
.cah .restricted-nav .on { font-weight:600; color:var(--navy); border-bottom:2px solid var(--blue); }
.cah .restricted-nav.top { margin:0; }
/* Program status (working group page) */
.cah .ps .ah-tile .v { font-size:30px; }
.cah .ps-board { display:grid; grid-template-columns:repeat(var(--cols),minmax(220px,1fr)); gap:12px; overflow-x:auto; padding-bottom:6px; }
.cah .ps-col { background:var(--sand-2); padding:10px; min-width:220px; }
.cah .ps-col-head { display:flex; justify-content:space-between; align-items:baseline; font-weight:600; font-size:14px; color:var(--navy); margin:2px 2px 10px; }
.cah .ps-card { background:#fff; border:1px solid var(--line); padding:12px 14px; margin-bottom:10px; font-size:13.5px; }
.cah .ps-card h4 { font-size:16px; margin:0 0 6px; }
.cah .ps-tags { display:flex; flex-wrap:wrap; gap:4px; margin-bottom:6px; }
.cah .ps-tags .chip { margin:0; font-size:11px; padding:1px 7px; }
.cah .ps-pill { display:inline-block; font-size:11.5px; font-weight:600; padding:1px 8px; border-radius:10px; background:var(--soft); color:var(--navy); white-space:nowrap; }
.cah .ps-pill.ok { background:#D7F0DD; } .cah .ps-pill.risk { background:#FBE7C6; } .cah .ps-pill.slip { background:#F6D5D5; }
.cah .ps-pill.track { background:var(--sand); }
.cah .ps-pill.st-Onhold { background:#FBE7C6; } .cah .ps-pill.st-Wontdo { background:#E1E5EA; color:var(--muted); }
.cah .ps-parked { margin:-8px 0 16px; font-size:13.5px; color:var(--muted); }
.cah .ps-pill.w-Open, .cah .ps-pill.f-New { background:var(--sand); } .cah .ps-pill.w-Inprogress, .cah .ps-pill.f-Reviewing { background:#D6E9F8; }
.cah .ps-pill.w-Done, .cah .ps-pill.f-Done { background:#D7F0DD; } .cah .ps-pill.f-Planned { background:#E4DCF5; } .cah .ps-pill.f-Wontdo { background:#E1E5EA; }
.cah .ps-card dl { margin:0 0 6px; display:grid; gap:2px; }
.cah .ps-card dl div { display:flex; gap:6px; } .cah .ps-card dt { color:var(--faint); min-width:62px; } .cah .ps-card dd { margin:0; }
.cah .ps-next { margin:4px 0; color:var(--muted); }
.cah .ps-fb { margin:4px 0; color:#B4463A; font-weight:600; font-size:12.5px; }
.cah .ps-card details summary, .cah .ps td details summary { cursor:pointer; color:var(--primary); font-size:12.5px; }
.cah .ps-card details p, .cah .ps td details p { margin:6px 0 0; white-space:pre-wrap; color:var(--muted); }
.cah .ps-links { display:flex; gap:12px; margin:6px 0 0; font-size:13px; }
.cah .ps td.wide { min-width:220px; }
.cah .ps td.overdue { color:#B4463A; font-weight:600; }
.cah .ps .ah-head { margin-top:4px; }
/* Copilot adoption (admin page) */
.cah .ah { --good:#2F8A5B; --warn:#B87A1F; --bad:#B4463A; }
.cah .ah .faint { color:var(--faint); font-size:13.5px; }
.cah .ah-head { display:flex; justify-content:space-between; align-items:flex-end; gap:12px; flex-wrap:wrap; border-bottom:1px solid var(--line); margin-bottom:20px; }
.cah .ah-lock { font-size:12.5px; color:var(--muted); background:var(--soft); padding:3px 10px; margin-bottom:10px; }
.cah .ah-tabs { display:flex; gap:2px; overflow-x:auto; }
.cah .ah-tabs button { background:none; border:0; border-bottom:3px solid transparent; color:var(--muted); font-weight:500; font-size:15px; padding:8px 14px 10px; cursor:pointer; white-space:nowrap; }
.cah .ah-tabs button:hover { color:var(--navy); }
.cah .ah-tabs button.on { color:var(--navy); border-bottom-color:var(--blue); font-weight:600; }
.cah .ah section[hidden], .cah .ah [hidden] { display:none !important; }
.cah .ah-seg { display:inline-flex; border:1px solid var(--soft-line); margin:0 0 8px; }
.cah .ah-seg button { background:#fff; border:0; padding:4px 12px; font-size:13px; color:var(--muted); cursor:pointer; }
.cah .ah-seg button + button { border-left:1px solid var(--soft-line); }
.cah .ah-seg button.on { background:var(--primary); color:#fff; }
.cah .ah-info { background:var(--soft); border-left:4px solid var(--primary); padding:10px 16px; font-size:14px; margin-bottom:16px; color:var(--muted); }
.cah .ah-warn .detail { margin:8px 0 0; font-size:13px; color:var(--muted); }
.cah .ah-warn code { font-size:12.5px; overflow-wrap:anywhere; }
.cah .ah-warn { background:#FBF3E4; border-left:4px solid var(--warn); padding:12px 16px; font-size:14.5px; margin-bottom:16px; }
.cah .ah-tiles { display:grid; grid-template-columns:repeat(4,1fr); gap:16px; margin-bottom:20px; }
.cah .ah-tiles.five { grid-template-columns:repeat(5,1fr); }
.cah .ah-tile { background:#fff; border:1px solid var(--line); padding:16px 18px; }
.cah .ah-tile.accent { background:var(--primary); border-color:var(--primary); color:#fff; }
.cah .ah-tile.stage { border-top:6px solid var(--c); }
.cah .ah-tile .k { font-size:12px; letter-spacing:1.5px; text-transform:uppercase; font-weight:600; color:var(--muted); }
.cah .ah-tile.accent .k { color:#C7D5DF; }
.cah .ah-tile .v { font:300 38px/1.1 var(--serif); margin:6px 0 4px; }
.cah .ah-tile .s { font-size:13.5px; color:var(--faint); }
.cah .ah-tile.accent .s { color:#E3ECF3; }
.cah .ah .delta { font-weight:600; font-size:13px; color:var(--faint); }
.cah .ah .delta.up { color:var(--good); } .cah .ah .delta.down { color:var(--bad); }
.cah .ah .ah-tile.accent .delta { color:#C7D5DF; } .cah .ah .ah-tile.accent .delta.up { color:#9FE0B8; }
.cah .ah-panel { border:1px solid var(--line); background:#fff; padding:18px 20px; margin-bottom:16px; min-width:0; }
.cah .ah-panel h3 { margin:0 0 2px; }
.cah .ah-panel h4 { font:600 12px var(--sans); letter-spacing:1.5px; text-transform:uppercase; color:var(--muted); margin:18px 0 8px; }
.cah .ah .hint { font-size:13.5px; color:var(--faint); margin:0 0 12px; }
.cah .ah .count { font:400 13px var(--sans); color:var(--faint); }
.cah .ah-grid2 { display:grid; grid-template-columns:2fr 1fr; gap:16px; }
.cah .ah-grid2b { display:grid; grid-template-columns:1fr 1fr; gap:16px; }
.cah .ah-legend { display:flex; gap:14px; flex-wrap:wrap; font-size:13px; color:var(--muted); margin-bottom:6px; }
.cah .ah-legend i { display:inline-block; width:10px; height:10px; border-radius:2px; margin-right:6px; vertical-align:middle; }
.cah .ah svg text { font-family:var(--sans); }
.cah .ah-bars .row { display:grid; grid-template-columns:130px 1fr 80px; gap:10px; align-items:center; margin:9px 0; font-size:14px; }
.cah .ah-bars .mv-row { grid-template-columns:96px 1fr 40px; }
.cah .ah-bars .track { background:var(--soft); height:14px; }
.cah .ah-bars .fill { background:var(--primary); height:14px; }
.cah .ah-bars .num { text-align:right; color:var(--muted); font-size:13px; }
.cah .ah .scroll { overflow-x:auto; }
.cah .ah table { width:100%; border-collapse:collapse; font-size:14px; }
.cah .ah th { text-align:left; color:var(--muted); font-weight:600; font-size:12.5px; border-bottom:1px solid var(--line); padding:6px; white-space:nowrap; }
.cah .ah th.sort { cursor:pointer; } .cah .ah th.sort:hover { color:var(--navy); }
.cah .ah td { border-bottom:1px solid var(--line); padding:8px 6px; vertical-align:middle; }
.cah .ah .n { text-align:right; font-variant-numeric:tabular-nums; }
.cah .ah tr.click { cursor:pointer; } .cah .ah tr.click:hover td { background:#F7F9FB; }
.cah .ag th.sort.on { color:var(--navy); }
.cah .rg { display:flex; flex-wrap:wrap; align-items:center; gap:10px; }
.cah .rg .ah-seg { flex-wrap:wrap; }
.cah .rg-dates { display:inline-flex; gap:10px; align-items:center; font-size:13.5px; color:var(--muted); }
.cah .rg-dates input { font:inherit; padding:4px 6px; border:1px solid var(--soft-line); }
.cah .ag-range, .cah .ah-range { display:flex; flex-direction:column; gap:6px; margin:0 0 16px; }
.cah .ag .caret { display:inline-block; width:12px; color:var(--muted); } .cah .ag h3[data-ag-ms] { cursor:pointer; } .cah .ag h3[data-ag-ms]:hover { color:var(--accent, #2A73B0); }
.cah .bc .bc-total { font-size:16px; margin:0 0 10px; } .cah .bc .bc-total b { font:400 26px/1.2 var(--serif); }
.cah .bc tr.bc-tool td { background:#F7F9FB; font-size:13.5px; } .cah .bc tr.bc-tool td:first-child { padding-left:30px; } .cah .bc tr.bc-tool .faint { margin-left:8px; }
.cah .bc .bc-note { font-size:14px; margin:0 0 12px; } .cah .bc h4.bc-free { cursor:pointer; }
.cah .bc .bc-link { background:none; border:0; padding:0; margin-left:6px; font:inherit; font-size:13px; color:var(--primary); text-decoration:underline; cursor:pointer; }
.cah .bc input[type=text] { font:inherit; padding:4px 6px; border:1px solid var(--soft-line); max-width:220px; }
.cah .bc .bc-up summary { cursor:pointer; color:var(--primary); font-size:14px; } .cah .bc .bc-up ol { margin:8px 0; padding-left:20px; font-size:14px; }
.cah .bc .ah-info, .cah .bc .ah-warn { margin:12px 0; }
.cah .ag tr.ag-detail td { background:#F7F9FB; padding:10px 14px 14px 30px; }
.cah .ag .ag-people ul { list-style:none; margin:8px 0 0; padding:0; columns:2; column-gap:32px; }
.cah .ag .ag-people li { display:flex; justify-content:space-between; gap:12px; padding:3px 0; break-inside:avoid; font-size:13.5px; }
@media (max-width: 700px) { .cah .ag .ag-people ul { columns:1; } }
.cah .ah .pill { background:var(--sand-2); font-weight:400; white-space:nowrap; }
.cah .ah .stg { display:inline-flex; align-items:center; gap:6px; font-size:13px; white-space:nowrap; }
.cah .ah .stg i { width:10px; height:10px; border-radius:2px; background:var(--c); }
.cah .ah .via { font-size:11px; color:var(--primary); background:var(--soft); border-radius:3px; padding:1px 5px; margin-left:4px; white-space:nowrap; cursor:help; }
.cah .ah .mv { font-size:12.5px; font-weight:600; white-space:nowrap; }
.cah .ah .mv.new { color:var(--blue); } .cah .ah .mv.ramped_up { color:var(--good); } .cah .ah .mv.steady { color:var(--faint); font-weight:500; }
.cah .ah .mv.cooled { color:var(--warn); } .cah .ah .mv.lapsed { color:var(--bad); }
.cah .ah button.link { background:none; border:0; padding:0; cursor:pointer; text-align:left; text-decoration:underline; text-underline-offset:3px; }
.cah .ah .stack { display:flex; height:16px; min-width:120px; }
.cah .ah .stack span { height:16px; }
.cah .ah-filters { display:flex; gap:10px; flex-wrap:wrap; margin-bottom:12px; }
.cah .ah-filters input, .cah .ah-filters select { font:14px var(--sans); padding:7px 10px; border:1px solid var(--soft-line); background:#fff; color:var(--navy); }
.cah .ah-filters input { flex:1; min-width:180px; }
.cah .ah-note { font-size:12.5px; color:var(--faint); margin-top:8px; }
.cah .ah-pd .ah-scrim { position:fixed; inset:0; background:rgba(2,29,60,.35); z-index:1000; }
.cah .ah-drawer { position:fixed; top:0; right:0; bottom:0; width:min(460px,100%); background:#fff; box-shadow:-8px 0 24px rgba(2,29,60,.18); overflow-y:auto; z-index:1001; }
.cah .ah-drawer .hd { background:var(--navy); color:#fff; padding:20px 22px; position:relative; }
.cah .ah-drawer .hd h3 { color:#fff; font:300 26px var(--serif); margin:0; padding-right:28px; }
.cah .ah-drawer .hd p { margin:2px 0 0; color:#C7D5DF; font-size:14px; }
.cah .ah-drawer .x { position:absolute; right:14px; top:10px; background:none; border:0; color:#fff; font-size:26px; cursor:pointer; line-height:1; }
.cah .ah-drawer .tags { display:flex; gap:8px; margin-top:12px; }
.cah .ah-drawer .tags > span { background:#fff; color:var(--navy); padding:2px 10px; border-radius:11px; }
.cah .ah-drawer h4 { font:600 12px var(--sans); letter-spacing:1.5px; text-transform:uppercase; color:var(--muted); margin:18px 0 8px; }
.cah .ah-drawer .bd { padding:18px 22px; }
.cah .ah-drawer .mini { display:grid; grid-template-columns:repeat(3,1fr); gap:10px; }
.cah .ah-drawer .mini > div { border:1px solid var(--line); padding:10px 12px; }
.cah .ah-drawer .mini .v { font:300 24px var(--serif); } .cah .ah-drawer .mini .k { font-size:12px; color:var(--faint); }
.cah .ah-drawer .next { background:var(--soft); border-left:4px solid var(--primary); padding:12px 14px; font-size:14px; }
@media (max-width:900px) {
  .cah .ah-tiles, .cah .ah-tiles.five { grid-template-columns:1fr 1fr; }
  .cah .ah-grid2, .cah .ah-grid2b { grid-template-columns:1fr; }
  .cah .ah-bars .row { grid-template-columns:100px 1fr 72px; }
}
@media (max-width:640px) {
  .cah .grid { grid-template-columns:1fr; }
  .cah .tip { grid-template-columns:1fr; gap:12px; }
  .cah .tip .num { display:flex; gap:10px; align-items:baseline; padding:6px 12px; }
  .cah .tip .num b { font-size:24px; }
}
/* Votes: the ▲ button (votesView.ts) and the home page's Most useful board */
.cah .vote { display:inline-flex; flex-direction:column; align-items:center; justify-content:center; flex:none; width:52px; height:50px;
  border:1px solid var(--soft-line); background:#fff; color:var(--primary); cursor:pointer; font:600 15px var(--sans); line-height:1.1; padding:0; }
.cah .vote .a { font-size:13px; }
.cah button.vote:hover { background:var(--soft); }
.cah .vote.on, .cah button.vote.on:hover { background:var(--primary); border-color:var(--primary); color:#fff; }
.cah .vote.own { cursor:default; color:var(--faint); border-style:dashed; }
.cah .vote.sm { width:46px; height:44px; font-size:14px; }
.cah .card-top { display:flex; justify-content:space-between; align-items:flex-start; gap:12px; }
.cah .card-top h4 { margin-bottom:6px; }
.cah .mu-head { display:flex; justify-content:space-between; align-items:baseline; gap:12px; flex-wrap:wrap; margin-bottom:14px; }
.cah .mu-head h2 { font:400 28px/1.2 var(--serif); margin:0; color:var(--navy); }
.cah .mu-head p { margin:0; font-size:14px; color:var(--muted); }
.cah .mu-grid { display:grid; grid-template-columns:minmax(0,8fr) minmax(0,4fr); gap:18px; }
.cah .mu-card { background:#fff; border:1px solid var(--line); padding:18px 20px; min-width:0; }
.cah .mu-bar { display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; border-bottom:1px solid var(--line); margin:-4px 0 6px; }
.cah .mu-tabs button { background:none; border:0; border-bottom:3px solid transparent; padding:8px 2px; margin-right:18px; font:600 15px var(--sans); color:var(--muted); cursor:pointer; }
.cah .mu-tabs button.on { color:var(--primary); border-color:var(--primary); }
.cah .mu-sorts { display:flex; gap:6px; padding-bottom:6px; flex-wrap:wrap; }
.cah .mu-sorts button { font:600 12.5px var(--sans); padding:3px 11px; border-radius:14px; border:1px solid var(--soft-line); background:#fff; color:var(--muted); cursor:pointer; }
.cah .mu-sorts button.on { background:var(--primary); border-color:var(--primary); color:#fff; }
.cah .mu-list { list-style:none; margin:0; padding:0; }
.cah .mu-row { display:grid; grid-template-columns:26px 56px minmax(0,1fr); gap:10px; align-items:center; padding:10px 0; border-bottom:1px solid #F0ECE8; }
.cah .mu-row:last-child { border-bottom:0; }
.cah .mu-rank { font:300 22px var(--serif); color:var(--faint); text-align:right; }
.cah .mu-t a { color:var(--navy); font-weight:600; text-decoration:none; font-size:15.5px; }
.cah .mu-t a:hover { color:var(--blue); text-decoration:underline; }
.cah .mu-m { font-size:13px; color:var(--faint); margin-top:2px; display:flex; flex-wrap:wrap; align-items:center; gap:2px 8px; }
.cah .mu-m .chip { margin:0; font-size:11.5px; padding:1px 8px; }
.cah .mu-m .chip.new { background:var(--sand); color:#7a4b00; }
.cah .mu-m .up { color:#2F8A5B; font-weight:600; }
.cah .mu-m .up:empty { display:none; }
.cah .mu-more { display:inline-block; margin-top:12px; font-size:14px; font-weight:600; text-decoration:none; }
.cah .mu-lb h4 { font:600 12px var(--sans); letter-spacing:1.4px; text-transform:uppercase; color:var(--muted); margin:0 0 4px; }
.cah .mu-lb p.s { font-size:13px; color:var(--faint); margin:0 0 10px; }
.cah .mu-lb ol { list-style:none; margin:0; padding:0; }
.cah .mu-lb li { display:grid; grid-template-columns:22px minmax(0,1fr) auto; gap:8px; align-items:center; padding:8px 0; border-bottom:1px solid #F0ECE8; font-size:14.5px; }
.cah .mu-lb li.me { background:var(--soft); }
.cah .mu-lb li b { font-weight:600; }
.cah .mu-lb .w { display:block; font-size:12.5px; color:var(--faint); }
.cah .mu-lb .v { font-weight:600; color:var(--primary); white-space:nowrap; }
.cah .mu-lb .n { font:300 18px var(--serif); color:var(--faint); }
.cah .mu-lb .you { background:var(--soft); margin-top:12px; padding:10px 12px; font-size:13.5px; }
.cah .mu-lb .mu-none { font-size:14px; color:var(--muted); }
.cah .mu-lb .how { font-size:13px; color:var(--faint); margin:12px 0 0; border-top:1px solid var(--line); padding-top:10px; }
@media (max-width:820px) { .cah .mu-grid { grid-template-columns:1fr; } }
@media (max-width:480px) { .cah .mu-row { grid-template-columns:52px minmax(0,1fr); } .cah .mu-rank { display:none; } }`;

export function ensureStyles(): void {
  if (document.getElementById('cassin-ai-hub-css')) return;
  const style = document.createElement('style');
  style.id = 'cassin-ai-hub-css';
  // Fonts are bundled (fonts.ts), so nothing is fetched from outside Microsoft 365. If a
  // content policy blocks data: fonts, the stack falls back to Georgia and Segoe UI.
  style.textContent = FONT_FACES + CSS;
  document.head.appendChild(style);
}
