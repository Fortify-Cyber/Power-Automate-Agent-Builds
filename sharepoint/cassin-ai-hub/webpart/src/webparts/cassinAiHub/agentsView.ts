import type { AdoptionError } from './adoptionData';
import type { IAgentRow, IAgentsView } from './agentsModel';
import type { AgentsBuild } from './agentsData';
import { rangeBar, rangeEvent, redrawKeeping, resolveRange, type RangeKey } from './rangePicker';
import { esc } from './render';
import { CREDIT_PRICE, dollars } from './creditsModel';
import type { CostsView } from './costsView';

// The admin "Tool usage" page: which tools are used, how often, who built them, and the
// time they save. Every value from Microsoft or a list goes through esc().

const longDate = (d: string): string => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const shortDate = (d: string): string => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const n = (v: number): string => Math.round(v).toLocaleString('en-US');
/** Minutes as hours, e.g. "12.5 h"; under an hour as minutes. */
const hours = (min: number): string => (min < 60 ? `${n(min)} min` : `${(min / 60).toLocaleString('en-US', { maximumFractionDigits: min < 600 ? 1 : 0 })} h`);

type SortKey = 'runsR' | 'runsAll' | 'saved' | 'name';
const RANGES: RangeKey[] = ['7', '28', 'mtd', 'lastmonth', 'all', 'custom'];

export class AgentsView {
  private _root: HTMLElement | undefined;
  private _open = new Set<string>();
  private _sort: { key: SortKey; dir: number } = { key: 'runsR', dir: -1 };
  private _range: { key: RangeKey; from?: string; to?: string } = { key: '28' };
  private _v: IAgentsView;
  private _searching = false;
  private _msOpen = false;

  public constructor(private _build: AgentsBuild, private _problem: AdoptionError | null,
                     private readonly _links: { savingsUrl: string; savingsMissing: boolean }, searching: boolean,
                     private readonly _costs?: CostsView) {
    this._searching = searching;
    this._v = this._rebuild();
  }

  /** The figures for the chosen range: the last day counted and the first day bound it. */
  private _rebuild(): IAgentsView {
    const all = this._build();
    if (!all.through) return all;
    const r = resolveRange(this._range.key, all.through, all.since || all.through, this._range);
    this._range = { key: r.key, from: r.from, to: r.to };
    return this._build({ from: r.from, to: r.to });
  }

  private _rangeLabel(): string {
    const v = this._v;
    if (!v.through || !v.range) return 'last 28 days';
    return resolveRange(this._range.key, v.through, v.since || v.through, this._range).label;
  }

  public html(): string {
    return `<div class="ah ag">
      <div class="ah-head"><div class="ah-lock">🔒 Visible to AI Hub Admins only</div></div>
      ${this._status()}
      ${this._v.rows.length || this._v.msRows.length ? this._picker() + this._tiles() + this._table() + this._msTable() : this._empty()}
      ${this._costs ? this._costs.html() : ''}
      ${this._note()}
    </div>`;
  }

  public mount(root: HTMLElement): void {
    this._root = root;
    this._costs?.mount(root);
  }

  /** After this visit's audit search: the new counts (or null: keep what's shown) and any problem. */
  public update(build: AgentsBuild | null, problem: AdoptionError | null): void {
    this._searching = false;
    if (build) { this._build = build; this._v = this._rebuild(); }
    this._problem = problem;
    this._redraw();
  }

  public onClick(e: Event): boolean {
    if (this._costs?.onClick(e)) return true;
    const t = e.target as HTMLElement;
    const rg = rangeEvent(e, 'ag');
    if (rg) { this._setRange(rg); return true; }
    if (t.closest('[data-ag-ms]')) { this._msOpen = !this._msOpen; this._redraw(); return true; }
    const sort = t.closest<HTMLElement>('[data-ag-sort]');
    if (sort) {
      const key = sort.getAttribute('data-ag-sort') as SortKey;
      this._sort = { key, dir: this._sort.key === key ? -this._sort.dir : (key === 'name' ? 1 : -1) };
      this._redraw(); return true;
    }
    const row = t.closest<HTMLElement>('[data-ag-row]');
    if (row) {
      const key = row.getAttribute('data-ag-row') || '';
      if (this._open.has(key)) this._open.delete(key); else this._open.add(key);
      this._redraw(); return true;
    }
    return false;
  }

  /** Custom dates typed into the picker. */
  public onInput(e: Event): boolean {
    if (this._costs?.onInput(e)) return true;
    const rg = rangeEvent(e, 'ag');
    if (!rg) return false;
    this._setRange(rg);
    return true;
  }

  private _setRange(rg: { key?: RangeKey; from?: string; to?: string }): void {
    this._range = { ...this._range, ...rg, key: rg.key || this._range.key };
    this._v = this._rebuild();
    // A date typed or picked: keep the date boxes in place. A button: draw it all again.
    this._redraw(!!(rg.from || rg.to));
  }

  private _redraw(keepDates = false): void {
    const el = this._root?.querySelector<HTMLElement>('.ag');
    if (!el) return;
    if (keepDates) {
      const tmp = document.createElement('div');
      tmp.innerHTML = this.html();
      const fresh = tmp.firstElementChild as HTMLElement | null;
      if (fresh && redrawKeeping(el, fresh, '.ag-range')) return;
    }
    el.outerHTML = this.html();
  }

  private _status(): string {
    const v = this._v, out: string[] = [];
    if (this._problem) {
      const why = this._problem.kind === 'consent'
        ? "This page can't search Microsoft's audit log yet. A SharePoint admin needs to approve the web part's AuditLogsQuery.Read.All permission: SharePoint admin center → Advanced → API access."
        : this._problem.kind === 'role'
        ? "Your account can't search Microsoft's audit log, so it can't add newer figures. The AI Admin account (or anyone with Purview's Audit Reader role) refreshes them when it opens this page."
        : "Microsoft's audit log couldn't be searched on this visit. The page tries again next time.";
      out.push(`<div class="ah-warn">${why}${this._problem.message ? `<p class="detail">Microsoft's reply: <code>${esc(this._problem.message.slice(0, 300))}</code></p>` : ''}</div>`);
    }
    if (this._links.savingsMissing) {
      out.push('<div class="ah-warn">The Tool Time Savings list isn\'t on this site yet, so time saved and "built by" can\'t be shown. Run the deploy script again to add it.</div>');
    }
    if (v.apps && v.apps.problem) {
      out.push(`<div class="ah-warn">App opens (apps built in Microsoft Frontier, such as Deal Checklist) aren't counted for ${shortDate(v.apps.start)} to ${longDate(v.apps.end)}: Microsoft's audit search for them didn't run, so those days count agents and plugins only.<p class="detail">Microsoft's reply: <code>${esc(v.apps.problem)}</code></p></div>`);
    }
    // App opens: Microsoft Graph says who opened an app and when, but not which app. Apps whose
    // link an admin has put in the Tool Time Savings list are found by searching for their id.
    if (v.apps && !v.apps.problem && v.apps.records) {
      const a = v.apps, why = a.why || {}, ops = a.ops || {}, byApp = a.byApp || {};
      const unread = Object.keys(why).reduce((t, k) => t + why[k], 0), unnamed = why.name || 0;
      const reasons: Record<string, string> = { operation: 'not an app open', failed: 'the open failed', name: 'no app name', date: 'no date', user: 'no person' };
      const list = (o: Record<string, number>, label?: Record<string, string>): string => Object.keys(o).map(k => `${(label && label[k]) || k}: ${o[k]}`).join(', ') || 'none';
      const detail = `Tool usage app-open search, ${a.start} to ${a.end}\nRecords from Microsoft: ${a.records}; read as app opens: ${a.opens}\nNot read or not named: ${list(why, reasons)}\nMatched to an app by Microsoft's search: ${list(byApp)}\nOperations: ${list(ops)}\nGraph beta: ${a.beta || 'not tried'}\nLayout of one record (field names only, no values):\n${a.shape || '(none)'}`;
      const more = `<details><summary>Details (field names and counts only: no people, prompts or file names)</summary><pre style="white-space:pre-wrap;font-size:12px;user-select:all;max-height:320px;overflow:auto">${esc(detail)}</pre></details>`;
      const listLink = `<a href="${esc(this._links.savingsUrl)}">Tool Time Savings list</a>`;
      const hasApps = Object.keys(byApp).length > 0, ignored = (byApp['control (should be 0)'] || 0) > 0;
      const how = `open the app, copy its address from the browser (it looks like <code>https://play.managedapps.cloud.microsoft/apps/…</code>) and paste it into "Microsoft ID" on the app's row in the ${listLink} (add a row with the app's name if it has none)`;
      if (unread > unnamed) {
        out.push(`<div class="ah-warn">Microsoft returned ${n(a.records)} app-open record${a.records === 1 ? '' : 's'} for ${shortDate(a.start)} to ${longDate(a.end)}, but ${n(unread - unnamed)} couldn't be read (${esc(list(why, reasons))}), so some app opens are missing. Send the details below to Fortify.${more}</div>`);
      } else if (ignored) {
        out.push(`<div class="ah-warn"><b>App opens can't be split by app.</b> The page asked Microsoft which opens belong to each app listed in the ${listLink}, but Microsoft's search ignored the app's id (a search for an id no app has also found records). Every app's opens stay together in "Copilot apps (not named by Microsoft)". Send the details below to Fortify.${more}</div>`);
      } else if (unnamed && !hasApps) {
        out.push(`<div class="ah-info"><b>App opens are counted, but not yet split by app.</b> Microsoft's audit search (through Microsoft Graph) gives who opened an app and when, with the app's name left out, so every app's opens are together in the row "Copilot apps (not named by Microsoft)". To count an app on its own: ${how}. On the next visit by AI Admin the page asks Microsoft which opens were that app's and counts everything again.${more}</div>`);
      } else if (unnamed) {
        out.push(`<div class="ah-info"><b>${n(a.records - unnamed)} of ${n(a.records)} app-open records belong to the apps you've identified; ${n(unnamed)} don't.</b> Those are in the row "Copilot apps (not named by Microsoft)": opens of an app that isn't identified yet. To count it on its own: ${how}.${more}</div>`);
      }
    }
    const pending = v.pending;
    if (this._searching) {
      const days = pending ? `${shortDate(pending.start)} to ${longDate(pending.end)}` : v.through ? `the days after ${longDate(v.through)}` : 'tool use';
      out.push(`<div class="ah-info">Searching Microsoft's audit log for ${days}. Microsoft usually takes 5 to 15 minutes; keep this page open and the new figures appear here. If it's closed first, they're added the next time this page is opened.</div>`);
    } else if (pending) {
      out.push(`<div class="ah-info">Microsoft is still searching the audit log for ${shortDate(pending.start)} to ${longDate(pending.end)}. Those days are added the next time this page is opened by an account that can search the audit log (such as AI Admin).</div>`);
    }
    return out.join('');
  }

  private _empty(): string {
    if (!this._v.through && this._v.recountFrom) {
      return `<div class="ah-info">Tool use is being recounted from ${longDate(this._v.recountFrom)}, now including app opens (apps built in Microsoft Frontier), with tools Microsoft lists under more than one id combined and conversations it logs twice counted once. The figures appear when Microsoft's audit search finishes: on this visit if it's quick, otherwise the next time an account that can search the audit log (such as AI Admin) opens this page.</div>`;
    }
    if (!this._v.through) {
      return '<div class="ah-info">No tool use counted yet. The first count covers the last 30 days and starts the first time an account that can search Microsoft\'s audit log (such as AI Admin) opens this page.</div>';
    }
    return `<div class="ah-info">No one used a Copilot tool between ${longDate(this._v.since || this._v.through)} and ${longDate(this._v.through)}.</div>`;
  }

  private _picker(): string {
    const v = this._v;
    if (!v.through) return '';
    const since = v.since || v.through;
    const r = resolveRange(this._range.key, v.through, since, this._range);
    return `<div class="ag-range">${rangeBar('ag', RANGES, r, since, v.through, 'Since counting began')}
      <span class="faint">Showing ${this._rangeLabel()}. Counted from ${shortDate(since)} to ${shortDate(v.through)}.</span></div>`;
  }

  private _tiles(): string {
    const v = this._v;
    const tile = (k: string, val: string, sub: string, accent = false): string =>
      `<div class="ah-tile${accent ? ' accent' : ''}"><div class="k">${k}</div><div class="v">${val}</div><div class="s">${sub}</div></div>`;
    return `<div class="ah-tiles">
      ${tile(`Tool runs, ${this._rangeLabel()}`, n(v.runsR), `${v.peopleR} ${v.peopleR === 1 ? 'person' : 'people'}, ${v.agentsR} tool${v.agentsR === 1 ? '' : 's'}`)}
      ${tile(`Time saved, ${this._rangeLabel()}`, hours(v.savedR), 'Estimate: runs × minutes per run', true)}
      ${tile(`Time saved since ${v.since ? shortDate(v.since) : 'counting began'}`, hours(v.savedAll), `${n(v.runsAll)} runs in all`, true)}
      ${tile('Tools used', String(v.rows.length), v.noMinutes ? `${v.noMinutes} without a time estimate yet` : 'All have a time estimate')}
    </div>`;
  }

  private _table(): string {
    if (!this._v.rows.length) return '';
    const v = this._v;
    return `<div class="ah-panel"><h3>Tools <span class="count">(${v.rows.length})</span></h3>
      <p class="hint">The firm's own tools and third-party ones (Microsoft's are listed below). Runs, people, time saved and credits are for ${this._rangeLabel()}; the "since" columns are the running totals. Each conversation with an agent or plugin counts as one run, and so does each time someone opens an app; an app and an agent of the same name are one tool. Select a tool to see who uses it.${v.hasCredits && v.creditsFrom && v.range && v.range.from < v.creditsFrom ? ` Credits are kept from ${shortDate(v.creditsFrom)}, so earlier days in the range have none.` : ''}</p>
      ${this._grid(v.rows)}</div>`;
  }

  /** Microsoft's own tools, collapsed: not in the totals above. */
  private _msTable(): string {
    const v = this._v;
    if (!v.msRows.length) return '';
    const runs = v.msRows.reduce((t, r) => t + r.runsR, 0);
    return `<div class="ah-panel"><h3 class="click" data-ag-ms role="button" aria-expanded="${this._msOpen}"><span class="caret">${this._msOpen ? '▾' : '▸'}</span> Built into Microsoft 365 <span class="count">(${v.msRows.length} · ${n(runs)} runs)</span></h3>
      <p class="hint">Tools Microsoft makes, such as Copilot Cowork, Researcher and Outlook's drafting help. They aren't in the totals above. A tool is listed here when its "Built by" in the Tool Time Savings list starts with Microsoft; to move one up, put who built it there.</p>
      ${this._msOpen ? this._grid(v.msRows) : ''}</div>`;
  }

  private _grid(list: IAgentRow[]): string {
    const v = this._v;
    const val = (r: IAgentRow): number | string => {
      switch (this._sort.key) {
        case 'name': return r.name.toLowerCase();
        case 'runsAll': return r.runsAll;
        case 'saved': return r.savedAll ?? -1;
        default: return r.runsR;
      }
    };
    const rows = [...list].sort((a, b) => { const x = val(a), y = val(b); return x > y ? this._sort.dir : x < y ? -this._sort.dir : b.runsAll - a.runsAll; });
    const th = (k: SortKey, label: string, cls = 'n'): string =>
      `<th data-ag-sort="${k}" class="sort ${cls}${this._sort.key === k ? ' on' : ''}">${label}</th>`;
    const since = v.since ? shortDate(v.since) : 'start';
    const body = rows.map(r => {
      const open = this._open.has(r.key);
      const main = `<tr class="click" data-ag-row="${esc(r.key)}" aria-expanded="${open}">
        <td><span class="caret">${open ? '▾' : '▸'}</span> ${esc(r.name)}${r.app ? ' <span class="faint" title="Includes each time someone opens the app built in Microsoft Frontier">app</span>' : ''}</td>
        <td>${r.builtBy ? esc(r.builtBy) : r.microsoft ? 'Microsoft' : '<span class="faint">Not set</span>'}</td>
        <td class="n">${n(r.runsR)}</td><td class="n">${r.peopleR}</td>
        <td>${this._spark(r.weekly)}</td>
        <td>${r.lastUsed ? shortDate(r.lastUsed) : '–'}</td>
        <td class="n">${n(r.runsAll)}</td>
        <td class="n">${r.minutes === null ? '<span class="faint">–</span>' : n(r.minutes)}</td>
        <td class="n">${r.savedR === null ? '<span class="faint">–</span>' : hours(r.savedR)}</td>
        <td class="n">${r.savedAll === null ? '<span class="faint">Add minutes</span>' : `<b>${hours(r.savedAll)}</b>`}</td>
        ${v.hasCredits ? (r.creditsR === null ? '<td class="n"><span class="faint">–</span></td><td class="n"><span class="faint">–</span></td>'
          : `<td class="n">${n(r.creditsR)}</td><td class="n">${dollars(r.creditsR)}</td>`) : ''}</tr>`;
      if (!open) return main;
      const people = r.users.slice(0, 50).map(u => `<li><span>${esc(u.name || u.upn)}</span><span class="faint">${n(u.runsR)} in range · ${n(u.runsAll)} in all</span></li>`).join('');
      return `${main}<tr class="ag-detail"><td colspan="${v.hasCredits ? 12 : 10}"><div class="ag-people"><b>Who uses it</b> <span class="faint">(${r.users.length})</span><ul>${people}</ul>${r.users.length > 50 ? '<p class="faint">Top 50 shown.</p>' : ''}</div></td></tr>`;
    }).join('');
    return `<div class="scroll"><table class="ag-table"><thead><tr>
        ${th('name', 'Tool', '')}<th>Built by</th>${th('runsR', 'Runs')}<th class="n">People</th><th>8 weeks to ${v.range ? shortDate(v.range.to) : ''}</th><th>Last used</th>
        ${th('runsAll', `Runs since ${since}`)}<th class="n">Min per run</th><th class="n">Time saved</th>${th('saved', `Time saved since ${since}`)}
        ${v.hasCredits ? `<th class="n" title="Copilot credits in the range">Credits</th><th class="n" title="Credits x $${CREDIT_PRICE.toFixed(2)} per credit (estimate)">Cost</th>` : ''}
      </tr></thead><tbody>${body}</tbody></table></div>`;
  }

  private _spark(w: number[]): string {
    const max = Math.max(1, ...w), H = 20;
    return `<svg width="${w.length * 9}" height="${H}" viewBox="0 0 ${w.length * 9} ${H}" aria-label="Runs per week, last 8 weeks">${w.map((v, i) => {
      const h = v ? Math.max(2, Math.round(H * v / max)) : 1;
      return `<rect x="${i * 9}" y="${H - h}" width="7" height="${h}" fill="${v ? '#2A73B0' : '#E1E5EA'}"><title>${n(v)} runs</title></rect>`;
    }).join('')}</svg>`;
  }

  private _note(): string {
    const v = this._v;
    return `<p class="ah-note">Source: Microsoft Purview's audit log of Copilot use, through Microsoft Graph${v.through ? `, counted up to ${longDate(v.through)}` : ''}. Microsoft's log runs a day or two behind, and new days are added when an account that can search it (such as AI Admin) opens this page. An agent or plugin run counts once it answers, and an app run when the app opens: Microsoft doesn't record whether a task was finished. App opens come from a Microsoft preview record and could change${v.apps && !v.apps.problem ? `; Microsoft's search for them found ${n(v.apps.records)} record${v.apps.records === 1 ? '' : 's'} for ${shortDate(v.apps.start)} to ${shortDate(v.apps.end)} (${n(v.apps.opens)} counted before repeats within a minute were merged)` : ''}.
      Time saved is an estimate: the minutes per run and "built by" come from the admin-only <a href="${esc(this._links.savingsUrl)}">Tool Time Savings list</a>, where you can change them (a change applies to every run counted). Tools seen for the first time are added to that list for you to fill in.
      ${v.hasCredits ? `Credits and cost: Microsoft's credit reports split Copilot credits by service and person, not by tool, so they're shown for tools that are themselves a billed service (Copilot Cowork), from the figures the Copilot adoption page last saved. Agents built in Copilot Studio and Microsoft's included agents don't use these credits; Copilot Studio usage is billed separately. Cost is credits × $${CREDIT_PRICE.toFixed(2)}, the pay-as-you-go price (an estimate). ` : ''}Each admin visit also updates the AI incentive standings on the home page. Everything stays in Cassin's Microsoft 365. This page counts use only; it never reads what anyone asks a tool.</p>`;
  }
}
