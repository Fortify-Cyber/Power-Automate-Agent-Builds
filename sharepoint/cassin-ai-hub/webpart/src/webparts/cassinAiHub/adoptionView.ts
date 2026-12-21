import { MOVES, STAGES, stageOf, daysBetween, type IAdoption, type IGroupRow, type IPerson, type Move } from './adoptionModel';
import { esc } from './render';
import { CREDIT_PRICE, creditsInRange, dollars, type ICreditsRange, type ICreditsView } from './creditsModel';
import { rangeBar, rangeEvent, redrawKeeping, resolveRange, type RangeKey } from './rangePicker';
const CREDIT_RANGES: RangeKey[] = ['7', '28', 'mtd', 'lastmonth', '90', 'custom'];
/** A range label inside a sentence: "last 7 days", but "November 2026" and "Nov 1 – Nov 10" as they are. */
const inSentence = (l: string): string => (/^(Last|This|Since)\b/.test(l) ? l.charAt(0).toLowerCase() + l.slice(1) : l);

// The admin "Copilot adoption" page, laid out as in preview/adoption-preview.html. Every value
// that comes from Graph or Entra ID goes through esc().

type Tab = 'overview' | 'habits' | 'roles' | 'people' | 'credits';
const TABS: Array<[Tab, string]> = [['overview', 'Overview'], ['habits', 'Habits'], ['roles', 'Roles'], ['people', 'People'], ['credits', 'Cowork & credits']];
const SERVICE_COLORS = ['#00426C', '#6FA9D6', '#B87A1F', '#2F8A5B', '#9FBFDB', '#B4463A', '#7E6BA8'];
const MOVE_COLOR: Record<Move, string> = { new: '#0077CE', ramped_up: '#2F8A5B', steady: '#C7D5DF', cooled: '#B87A1F', lapsed: '#B4463A' };
const MOVE_RANK: Record<Move, number> = { ramped_up: 0, new: 1, steady: 2, cooled: 3, lapsed: 4 };
const PAGE = 15;
interface IFilter { q: string; role: string; stage: string; move: string }

const pct = (a: number, b: number): number => (b ? Math.round(100 * a / b) : 0);
const monthName = (m: string): string => new Date(`${m}-15T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
const shortDate = (d: string): string => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const longDate = (d: string): string => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export class AdoptionView {
  private _tab: Tab = 'overview';
  private _sort: { key: string; dir: number } = { key: 'days', dir: -1 };
  private _filter: IFilter = { q: '', role: '', stage: '', move: '' };
  private _showAll = false;
  /** Charts show each day as reported (weekend dips included) instead of the 7-day average. */
  private _daily = false;
  private _root: HTMLElement | undefined;
  private readonly _onResize = (): void => this._drawCharts();
  /** Copilot credits are still being read from Microsoft (they arrive after the rest of the page). */
  private _creditsPending = false;
  /** The Cowork & credits tab's date range. */
  private _cr: { key: RangeKey; from?: string; to?: string } = { key: '28' };
  /** The People tab's period (days): Microsoft reports per-person totals for 7, 28, 90, 180. */
  private _period = '28';

  public constructor(private _m: IAdoption, private readonly _saved: boolean,
                     private readonly _src: { source: 'live' | 'stored'; savedAt?: string; shared: boolean; creditsPending?: boolean } = { source: 'live', shared: false }) {
    this._creditsPending = !!_src.creditsPending;
  }

  /** The page rebuilt with the credits read in the background, once Microsoft has answered
   *  (null: keep what's shown). Credits change people's stages, so everything is redrawn,
   *  keeping the tab, filters and sort. */
  public setModel(m: IAdoption | null): void {
    this._creditsPending = false;
    if (m) this._m = m;
    if (!this._m.credits && this._tab === 'credits') this._tab = 'overview';
    const el = this._root?.querySelector<HTMLElement>('.ah');
    if (!this._root || !el) return;
    const focused = (document.activeElement as HTMLElement | null)?.getAttribute('data-ah-f');
    // Build the new page first: if that fails, the current page stays on screen.
    const html = this.html();
    el.outerHTML = html;
    (Object.keys(this._filter) as Array<keyof IFilter>).forEach(k => {
      const f = this._root?.querySelector<HTMLInputElement>(`[data-ah-f="${k}"]`);
      if (f) f.value = this._filter[k];
    });
    if (focused) this._root.querySelector<HTMLElement>(`[data-ah-f="${focused}"]`)?.focus();
    this._renderPeople();
    this._drawCharts();
  }

  private _tabButtons(): string {
    return TABS.filter(([k]) => k !== 'credits' || !!this._m.credits || this._creditsPending).map(([k, l]) =>
      `<button type="button" role="tab" data-ah-tab="${k}" aria-selected="${k === this._tab}" class="${k === this._tab ? 'on' : ''}">${l}</button>`).join('');
  }

  private _creditsContent(): string {
    const c = this._m.credits;
    const wait = this._creditsPending
      ? `<div class="ah-info">${c ? 'Showing the credits saved earlier while the latest are read from Microsoft.' : 'Reading Copilot credits from Microsoft.'} This can take a minute; the other tabs are ready to use.</div>`
      : '';
    return wait + (c ? this._creditsTab(c) : '');
  }

  public html(): string {
    const m = this._m;
    return `<div class="ah">
      <div class="ah-head">
        <div class="ah-lock">🔒 Visible to AI Hub Admins only</div>
        <div class="ah-tabs" role="tablist">${this._tabButtons()}</div>
      </div>
      ${m.namesHidden ? `<div class="ah-warn"><b>Names are hidden in Microsoft's reports.</b> Microsoft 365 is set to conceal user names in usage reports, so people can't be matched to names or job titles. A Global Admin can change this in the Microsoft 365 admin center: <b>Settings → Org settings → Services → Reports</b>, then clear <b>Display concealed user, group, and site names in all reports</b>. Monthly history isn't saved while names are hidden.</div>` : ''}
      ${this._src.source === 'stored' ? `<div class="ah-info">Microsoft's figures up to ${m.refresh ? longDate(m.refresh) : 'the last saved date'}${this._src.savedAt && /^\d{4}-\d{2}-\d{2}/.test(this._src.savedAt) ? `, saved ${longDate(this._src.savedAt.slice(0, 10))}` : ''}. They're refreshed whenever an account that can read Microsoft's usage reports (such as AI Admin) opens this page.</div>` : ''}
      <section data-ah-view="overview" ${this._tab === 'overview' ? '' : 'hidden'}>${this._overview()}</section>
      <section data-ah-view="habits" ${this._tab === 'habits' ? '' : 'hidden'}>${this._habits()}</section>
      <section data-ah-view="roles" ${this._tab === 'roles' ? '' : 'hidden'}>${this._roles()}</section>
      <section data-ah-view="people" ${this._tab === 'people' ? '' : 'hidden'}>${this._peopleShell()}</section>
      <section data-ah-view="credits" ${this._tab === 'credits' ? '' : 'hidden'}>${this._creditsContent()}</section>
      <p class="ah-note">Source: Microsoft 365 Copilot usage reports and Entra ID (names and job titles) through Microsoft Graph, ${this._src.source === 'live' ? `read as you${this._src.shared ? ' and saved for the other admins' : ''}` : 'as saved for admins'}.
        ${m.refresh ? `Microsoft's data is up to ${longDate(m.refresh)}.` : ''}
        Monthly history is saved to the admin-only Copilot Adoption History list on this site${this._saved ? ' (this month\'s was just saved)' : ''}.
        Everything stays in Cassin's Microsoft 365. This page counts usage only; it never reads what anyone asks Copilot.</p>
      <div class="ah-pd" data-ah-drawer hidden><div class="ah-scrim" data-ah-close></div><aside class="ah-drawer" aria-label="Person detail"></aside></div>
    </div>`;
  }

  public mount(root: HTMLElement): void {
    this._root = root;
    this._renderPeople();
    this._drawCharts();
    window.removeEventListener('resize', this._onResize);
    window.addEventListener('resize', this._onResize);
  }

  public dispose(): void {
    window.removeEventListener('resize', this._onResize);
  }

  /** Returns true when the click belonged to the adoption page. */
  public onClick(e: Event): boolean {
    const t = e.target as HTMLElement;
    const rg = rangeEvent(e, 'cr');
    if (rg) { this._setCreditsRange(rg); return true; }
    const per = t.closest<HTMLElement>('[data-ah-period]');
    if (per) { this._setPeriod(per.getAttribute('data-ah-period') || '28'); return true; }
    const tab = t.closest<HTMLElement>('[data-ah-tab]');
    if (tab) { this._setTab(tab.getAttribute('data-ah-tab') as Tab); return true; }
    const smooth = t.closest<HTMLElement>('[data-ah-smooth]');
    if (smooth) {
      this._daily = smooth.getAttribute('data-ah-smooth') === 'daily';
      this._root?.querySelectorAll<HTMLElement>('[data-ah-smooth]').forEach(b => {
        const on = (b.getAttribute('data-ah-smooth') === 'daily') === this._daily;
        b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
      });
      this._root?.querySelectorAll<HTMLElement>('[data-ah-smoothnote]').forEach(n => { n.textContent = this._daily ? '(as Microsoft reports it)' : '(7-day average)'; });
      this._drawCharts();
      return true;
    }
    const goto = t.closest<HTMLElement>('[data-ah-goto]');
    if (goto) {
      this._filter.move = goto.getAttribute('data-ah-goto') || '';
      const sel = this._root?.querySelector<HTMLSelectElement>('[data-ah-f="move"]');
      if (sel) sel.value = this._filter.move;
      this._setTab('people'); this._renderPeople(); return true;
    }
    const person = t.closest<HTMLElement>('[data-ah-person]');
    if (person) { this._openPerson(Number(person.getAttribute('data-ah-person'))); return true; }
    if (t.closest('[data-ah-close]')) { this._closePerson(); return true; }
    const sort = t.closest<HTMLElement>('[data-ah-sort]');
    if (sort) {
      const key = sort.getAttribute('data-ah-sort') || 'days';
      this._sort = { key, dir: this._sort.key === key ? -this._sort.dir : (key === 'name' ? 1 : -1) };
      this._renderPeople(); return true;
    }
    if (t.closest('[data-ah-more]')) { e.preventDefault(); this._showAll = true; this._renderPeople(); return true; }
    return false;
  }

  public onInput(e: Event): boolean {
    // Dates in the credits range picker: act once, when a date is chosen.
    const rg = rangeEvent(e, 'cr');
    if (rg) { if (e.type === 'change') this._setCreditsRange(rg); return true; }
    const el = e.target as HTMLInputElement;
    const f = el.getAttribute('data-ah-f') as keyof IFilter | null;
    if (!f) return false;
    this._filter[f] = el.value;
    this._showAll = false;
    this._renderPeople();
    return true;
  }

  public onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') this._closePerson();
  }

  // ---------------------------------------------------------------- overview
  private _overview(): string {
    const m = this._m;
    const active = m.people.filter(p => p.status === 'active').length;
    const never = m.people.filter(p => p.status === 'never');
    const lapsed = m.people.filter(p => p.status === 'lapsed').sort((a, b) => (b.last || '').localeCompare(a.last || ''));
    const n = (v: number): string => v.toLocaleString('en-US');
    let promptsTile = { accent: false, label: 'Licensed', value: String(m.licensed), sub: 'Microsoft 365 Copilot licenses assigned', delta: '' };
    if (m.promptsNow !== null) {
      // Against the 28 days before (Microsoft's daily counts, as in the chart below); without
      // those, against the monthly average of the five months before (180-day report).
      const vsPrev = m.promptsChange28 !== null;
      const change = vsPrev ? m.promptsChange28 : m.promptsBefore ? Math.round(100 * (m.promptsNow - m.promptsBefore) / m.promptsBefore) : null;
      promptsTile = {
        accent: false, label: 'Prompts, last 28 days', value: n(m.promptsNow), sub: `About ${active ? n(Math.round(m.promptsNow / active)) : 0} per active person`,
        delta: change === null ? '' : `<div class="delta ${change >= 0 ? 'up' : 'down'}">${change >= 0 ? '▲' : '▼'} ${Math.abs(change)}% vs ${vsPrev ? 'the 28 days before' : 'the monthly average before'}</div>`
      };
    }
    const tiles: Array<{ accent: boolean; label: string; value: string; sub: string; delta: string }> = [
      { accent: true, label: 'Active last 28 days', value: `${pct(active, m.licensed)}%`, sub: `${active} of ${m.licensed} licensed people`, delta: '' },
      promptsTile,
      { accent: false, label: 'Not started', value: String(never.length), sub: 'Licensed, never used', delta: '' },
      { accent: false, label: 'Recently lapsed', value: String(lapsed.length), sub: 'No activity in 28 days', delta: '' }
    ];
    const rows = (list: IPerson[], cols: (p: IPerson) => string, span: number): string =>
      list.slice(0, 8).map(p => `<tr class="click" data-ah-person="${this._m.people.indexOf(p)}">${cols(p)}</tr>`).join('') +
      (list.length > 8 ? `<tr><td colspan="${span}" class="faint">+ ${list.length - 8} more on the People tab</td></tr>` : '') +
      (list.length ? '' : `<tr><td colspan="${span}" class="faint">No one.</td></tr>`);
    return `<div class="ah-tiles">${tiles.map(t => `<div class="ah-tile${t.accent ? ' accent' : ''}"><div class="k">${t.label}</div><div class="v">${t.value}</div><div class="s">${t.sub}</div>${t.delta}</div>`).join('')}</div>
      <div class="ah-grid2">
        <div class="ah-panel"><h3>Copilot use over time</h3>
          <p class="hint">People using Copilot each day <span data-ah-smoothnote>(7-day average)</span>, against licensed people.</p>
          ${this._smoothSwitch()}
          <div class="ah-legend"><span><i style="background:#00426C"></i>Active people</span><span><i style="background:#C7D5DF"></i>Licensed</span></div>
          <div data-ah-chart="trend"></div></div>
        <div class="ah-panel"><h3>Where people use it</h3><p class="hint">Active users by app, last 28 days.</p>
          <div class="ah-bars">${m.appCounts.map(a => `<div class="row"><span>${esc(a.app.label)}</span><div class="track"><div class="fill" style="width:${pct(a.users, m.licensed)}%"></div></div><span class="num">${a.users} · ${pct(a.users, m.licensed)}%</span></div>`).join('') || '<p class="faint">No app activity in the report.</p>'}</div></div>
      </div>
      ${m.promptsNow !== null ? `<div class="ah-panel"><h3>Prompts over time</h3>
          <p class="hint">${m.hasDailyPrompts ? 'Prompts people sent Copilot each day <span data-ah-smoothnote>(7-day average)</span>. More prompts from the same people means Copilot is becoming part of the work.'
            : 'Prompts people sent Copilot each month. The first bar is the monthly average over the five months before the last 28 days, from Microsoft\'s 180-day report; each month after launch is added as it\'s saved.'}</p>
          ${m.hasDailyPrompts ? this._smoothSwitch() : ''}
          <div data-ah-chart="prompts"></div></div>` : ''}
      <div class="ah-grid2b">
        <div class="ah-panel"><h3>Not started <span class="count">(${never.length})</span></h3>
          <p class="hint">Licensed, but no Copilot activity yet. A quick check-in or the Get Started page usually helps.</p>
          <table><thead><tr><th>Name</th><th>Role</th></tr></thead><tbody>${rows(never, p => `<td>${esc(p.name)}</td><td>${esc(p.role)}</td>`, 2)}</tbody></table></div>
        <div class="ah-panel"><h3>Recently lapsed <span class="count">(${lapsed.length})</span></h3>
          <p class="hint">Used Copilot before, but not in the last 28 days.</p>
          <table><thead><tr><th>Name</th><th>Last used</th><th>Where</th></tr></thead><tbody>${rows(lapsed, p => `<td>${esc(p.name)}</td><td>${p.last ? shortDate(p.last) : ''}</td><td>${esc(this._lastApp(p))}</td>`, 3)}</tbody></table></div>
      </div>`;
  }

  private _lastApp(p: IPerson): string {
    const keys = Object.keys(p.apps).sort((a, b) => p.apps[b].localeCompare(p.apps[a]));
    return keys.length ? (this._m.apps.find(a => a.key === keys[0])?.label || '') : '';
  }

  // ---------------------------------------------------------------- habits
  private _habits(): string {
    const m = this._m;
    if (!m.hasDays) {
      return `<div class="ah-warn">Microsoft's Copilot usage report for Cassin doesn't include active days per person yet, so habit stages can't be shown. Microsoft is rolling this out in its updated report; this tab fills in by itself once it arrives. The other tabs work in the meantime.</div>`;
    }
    const first = m.monthStages[0];
    const tiles = STAGES.map((s, i) => {
      const n = m.nowStages[i];
      let delta = '';
      if (first) {
        const d = n - first[i], good = i === 0 ? d < 0 : d > 0;
        delta = `<div class="delta ${d === 0 ? '' : good ? 'up' : 'down'}">${d > 0 ? '▲' : d < 0 ? '▼' : '='} ${Math.abs(d)} since ${monthName(m.months[0])}</div>`;
      }
      return `<div class="ah-tile stage" style="--c:${s.color}"><div class="k">${s.label}</div><div class="v">${n}</div><div class="s">${s.range} · ${pct(n, m.licensed)}%</div>${delta}</div>`;
    }).join('');
    const moveCounts = (Object.keys(MOVES) as Move[]).map(k => m.moves[k]);
    const total = moveCounts.reduce((a, b) => a + b, 0);
    const maxMove = Math.max(1, ...moveCounts);
    const moved = m.hasMoves
      ? `<div class="ah-bars">${(Object.keys(MOVES) as Move[]).map(k => `<div class="row mv-row"><button type="button" class="link mv ${k}" data-ah-goto="${k}">${MOVES[k]}</button><div class="track"><div class="fill" style="width:${100 * m.moves[k] / maxMove}%;background:${MOVE_COLOR[k]}"></div></div><span class="num">${m.moves[k]}</span></div>`).join('')}</div>
         <p class="hint" style="margin-top:12px">Select a group to see who. ${total ? '' : 'No change to report yet.'}</p>`
      : '<p class="faint">Microsoft\'s 180-day report didn\'t include active days, so changes can\'t be worked out yet.</p>';
    return `<div class="ah-tiles five">${tiles}</div>
      <div class="ah-grid2">
        <div class="ah-panel"><h3>Habit formation by month</h3>
          <p class="hint">Licensed people by number of days they used Copilot each month.${m.months.length ? '' : ' Each month is saved here as it completes, so this chart grows from launch.'}</p>
          <div class="ah-legend">${STAGES.map(s => `<span><i style="background:${s.color}"></i>${s.label} <span class="faint">${s.range}</span></span>`).join('')}</div>
          <div data-ah-chart="monthly"></div>
          <p class="hint" style="margin-top:6px">The number on each bar is people at Habitual or Power.</p></div>
        <div class="ah-panel"><h3>Who moved</h3>
          <p class="hint">Each person's last 28 days against their monthly average over the five months before, from Microsoft's 180-day report.</p>${moved}</div>
      </div>`;
  }

  // ---------------------------------------------------------------- roles
  private _groupTable(rows: IGroupRow[], extras: boolean): string {
    const m = this._m;
    const head = `<th>Name</th><th class="n">People</th><th class="n">Active</th>${m.hasDays ? '<th>Habit mix</th><th class="n">Habitual or Power</th><th class="n">Median days</th>' : ''}` +
      (extras ? `${m.hasPrompts ? '<th class="n">Prompts / person</th>' : ''}<th class="n">Apps / person</th>${m.hasMoves ? '<th class="n">Moved up</th><th class="n">Dropped</th>' : ''}` : '');
    const body = rows.map(g => {
      const total = g.stages.reduce((a, b) => a + b, 0) || 1;
      const mix = `<div class="stack" title="${STAGES.map((s, i) => `${s.label}: ${g.stages[i]}`).join(', ')}">${STAGES.map((s, i) => g.stages[i] ? `<span style="width:${100 * g.stages[i] / total}%;background:${s.color}"></span>` : '').join('')}</div>`;
      return `<tr><td>${esc(g.name)}</td><td class="n">${g.people}</td><td class="n">${g.activePct}%</td>` +
        (m.hasDays ? `<td>${mix}</td><td class="n">${g.habitualPct}%</td><td class="n">${g.medianDays}</td>` : '') +
        (extras ? `${m.hasPrompts ? `<td class="n">${g.promptsPerPerson ?? '–'}</td>` : ''}<td class="n">${g.appsPerPerson ?? '–'}</td>` +
          (m.hasMoves ? `<td class="n"><span class="delta up">${g.movedUp}</span></td><td class="n"><span class="delta ${g.dropped ? 'down' : ''}">${g.dropped}</span></td>` : '') : '') +
        '</tr>';
    }).join('');
    return `<div class="scroll"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  }

  private _roles(): string {
    const m = this._m;
    const none = m.people.length > 0 && m.people.every(p => !p.role);
    return `<div class="ah-panel"><h3>By role</h3>
        <p class="hint">Last 28 days, by job title in Entra ID. Titles held by fewer than 5 people are combined into "Other".</p>
        ${none ? '<p class="faint">No job titles found in Entra ID, or the web part can\'t read them yet (it needs the User.Read.All permission approved).</p>' : this._groupTable(m.roles, true).replace('<th>Name</th>', '<th>Role</th>')}</div>`;
  }

  // ---------------------------------------------------------------- people
  private _peopleShell(): string {
    const m = this._m;
    const roles = Array.from(new Set(m.people.map(p => p.role).filter(Boolean))).sort();
    const opt = (v: string, l: string): string => `<option value="${esc(v)}">${esc(l)}</option>`;
    const per = this._period, perLabel = `Last ${per} days`;
    const periodBar = m.periods.length > 1
      ? `<div class="ah-seg" role="group" aria-label="Period">${m.periods.map(k => `<button type="button" data-ah-period="${k}" class="${k === per ? 'on' : ''}" aria-pressed="${k === per}">Last ${k} days</button>`).join('')}</div>`
      : '';
    return `<div class="ah-panel"><h3>People <span class="count" data-ah-count></span></h3>
      ${periodBar}
      <p class="hint">${perLabel}${per !== '28' ? ': active days, prompts and credits are for this period; Stage and Change stay on the last 28 days, the window they\'re defined on' : ''}${per === '180' && m.hasCreditPeople ? ' (credits are kept for 90 days, so they show a dash)' : ''}. Microsoft reports per-person totals for 7, 28, 90 and 180 days only. Select a person for their history, apps and a suggested next step.${m.hasCreditPeople ? ` Stage includes Cowork: each day someone used Copilot credits counts as an active day${m.powerCredits !== null ? `, and anyone using ${Math.round(m.powerCredits).toLocaleString('en-US')}+ credits (the top quarter of credit users) counts as Power` : ''}, even with few prompts.` : ''}${m.leftOut ? ` ${m.leftOut} ${m.leftOut === 1 ? 'person who has' : 'people who have'} left (account disabled or removed in Entra ID) ${m.leftOut === 1 ? "isn't" : "aren't"} shown.` : ''}</p>
      <div class="ah-filters">
        <input data-ah-f="q" placeholder="Search by name" aria-label="Search by name">
        <select data-ah-f="role" aria-label="Role">${opt('', 'All roles')}${roles.map(r => opt(r, r)).join('')}</select>
        ${m.hasDays ? `<select data-ah-f="stage" aria-label="Stage">${opt('', 'All stages')}${STAGES.map((s, i) => opt(String(i), s.label)).join('')}</select>` : ''}
        <select data-ah-f="move" aria-label="Change">${opt('', 'Any change')}${(Object.keys(MOVES) as Move[]).map(k => opt(k, MOVES[k])).join('')}</select>
      </div>
      <div class="scroll"><table><thead><tr>
        <th data-ah-sort="name" class="sort">Name</th><th>Role</th>
        ${m.hasDays ? `<th data-ah-sort="stage" class="sort">${per !== '28' ? 'Stage (28 days)' : 'Stage'}</th><th data-ah-sort="days" class="sort n">${m.hasCreditPeople ? 'Copilot days' : 'Active days'}</th>` : '<th data-ah-sort="last" class="sort">Last used</th>'}
        ${m.hasPrompts ? '<th data-ah-sort="prompts" class="sort n">Prompts</th>' : ''}
        ${m.hasCreditPeople ? `<th data-ah-sort="credits" class="sort n" title="Copilot credits, last 28 days: Cowork and the other pay-as-you-go services">Cowork credits</th><th data-ah-sort="credits" class="sort n" title="Credits x $${CREDIT_PRICE.toFixed(2)} per credit (estimate)">Cost</th>` : ''}
        ${m.months.length && m.hasDays ? `<th>${monthName(m.months[0])} → now</th>` : ''}
        <th data-ah-sort="move" class="sort">${per !== '28' ? 'Change (28 days)' : 'Change'}</th>
      </tr></thead><tbody data-ah-rows></tbody></table></div>
      <p><button type="button" class="btn ghost" data-ah-more hidden></button></p></div>`;
  }

  private _setPeriod(p: string): void {
    if (this._m.periods.indexOf(p) < 0) return;
    this._period = p;
    if (this._sort.key === 'stage' || this._sort.key === 'move') this._sort = { key: 'days', dir: -1 };
    const sec = this._root?.querySelector<HTMLElement>('[data-ah-view="people"]');
    if (!sec) return;
    sec.innerHTML = this._peopleShell();
    (Object.keys(this._filter) as Array<keyof IFilter>).forEach(k => {
      const f = sec.querySelector<HTMLInputElement>(`[data-ah-f="${k}"]`);
      if (f) f.value = this._filter[k];
    });
    this._renderPeople();
  }

  /** A person's figures for the chosen period (28 days when Microsoft didn't report it). */
  private _pv(p: IPerson): { days: number | null; prompts: number | null; credits: number | null } {
    return (p.byPeriod && p.byPeriod[this._period]) || { days: p.days, prompts: p.prompts, credits: p.credits };
  }

  private _renderPeople(): void {
    const root = this._root;
    if (!root) return;
    const m = this._m, f = this._filter, q = f.q.trim().toLowerCase();
    if (!m.hasDays && this._sort.key === 'days') this._sort = { key: 'last', dir: -1 };
    const rows = m.people.filter(p => (!q || p.name.toLowerCase().includes(q)) && (!f.role || p.role === f.role) &&
      (f.stage === '' || p.stage === Number(f.stage)) && (!f.move || p.move === f.move));
    const val = (p: IPerson): string | number => {
      switch (this._sort.key) {
        case 'name': return p.name.toLowerCase();
        case 'stage': return (p.stage ?? -1) * 100 + (p.days ?? 0);
        case 'prompts': return this._pv(p).prompts ?? -1;
        case 'credits': return this._pv(p).credits ?? -1;
        case 'last': return p.last || '';
        case 'move': return p.move ? -MOVE_RANK[p.move] : -9;
        default: return this._pv(p).days ?? -1;
      }
    };
    rows.sort((a, b) => { const x = val(a), y = val(b); return x > y ? this._sort.dir : x < y ? -this._sort.dir : a.name.localeCompare(b.name); });
    const shown = this._showAll ? rows : rows.slice(0, PAGE);
    const cols = 4 + (m.hasPrompts ? 1 : 0) + (m.hasCreditPeople ? 2 : 0) + (m.months.length && m.hasDays ? 1 : 0) + (m.hasDays ? 1 : 0);
    const tbody = root.querySelector('[data-ah-rows]');
    if (tbody) {
      tbody.innerHTML = shown.map(p => { const v = this._pv(p); return `<tr class="click" data-ah-person="${m.people.indexOf(p)}">
        <td>${esc(p.name)}</td><td>${esc(p.role)}</td>
        ${m.hasDays ? `<td>${this._stage(p.stage)}${p.viaCredits ? this._viaTag(p) : ''}</td><td class="n">${v.days ?? '–'}</td>` : `<td>${p.last ? shortDate(p.last) : '–'}</td>`}
        ${m.hasPrompts ? `<td class="n">${v.prompts ?? '–'}</td>` : ''}
        ${m.hasCreditPeople ? (v.credits !== null ? `<td class="n">${Math.round(v.credits).toLocaleString('en-US')}</td><td class="n">${dollars(v.credits)}</td>` : '<td class="n"><span class="faint">–</span></td><td class="n"><span class="faint">–</span></td>') : ''}
        ${m.months.length && m.hasDays ? `<td>${this._spark(p)}</td>` : ''}
        <td>${this._move(p.move)}</td></tr>`; }).join('') ||
        `<tr><td colspan="${cols}" class="faint">No one matches.</td></tr>`;
    }
    const count = root.querySelector('[data-ah-count]');
    if (count) count.textContent = `(${rows.length})`;
    const more = root.querySelector<HTMLButtonElement>('[data-ah-more]');
    if (more) { more.hidden = this._showAll || rows.length <= PAGE; more.textContent = `Show all ${rows.length}`; }
  }

  private _stage(s: number | null): string {
    return s === null ? '–' : `<span class="stg" style="--c:${STAGES[s].color}"><i></i>${STAGES[s].label}</span>`;
  }
  private _viaTag(p: IPerson): string {
    const why = `Raised by Cowork: ${p.creditDays ? `${p.creditDays} day${p.creditDays === 1 ? '' : 's'} with Copilot credits` : 'Copilot credits'}${p.credits !== null ? `, ${Math.round(p.credits).toLocaleString('en-US')} credits` : ''} in the last 28 days`;
    return ` <span class="via" title="${esc(why)}">via Cowork</span>`;
  }
  private _move(mv: Move | null): string {
    return mv ? `<span class="mv ${mv}">${MOVES[mv]}</span>` : '<span class="faint">–</span>';
  }
  private _spark(p: IPerson): string {
    const vals = [...p.monthly, p.days];
    const W = vals.length * 14, H = 22;
    return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-label="Active days by month">${vals.map((d, i) => {
      const h = d ? Math.max(2, Math.round(H * Math.min(d, 21) / 21)) : 1;
      return `<rect x="${i * 14}" y="${H - h}" width="11" height="${h}" fill="${d ? STAGES[stageOf(d)].color : '#E1E5EA'}"/>`;
    }).join('')}</svg>`;
  }

  // ---------------------------------------------------------------- person drawer
  private _nextStep(p: IPerson): string {
    const used = (k: string): boolean => p.appsRecent.indexOf(k) >= 0;
    const has = (k: string): boolean => this._m.apps.some(a => a.key === k);
    if (p.status === 'never') return 'Hasn\'t tried Copilot yet. Send the Get Started page, or offer 15 minutes with someone from the AI Working Group.';
    if (p.status === 'lapsed') return `Last used ${p.last ? shortDate(p.last) : 'a while ago'}. A quick check-in often finds a blocker. Share this week's Friday Tip as a reason to try it again.`;
    if (p.stage === 4 && p.viaCredits) return 'A heavy Cowork user, even if they rarely prompt Copilot directly. A good person to show the AI Working Group how they use Cowork.';
    if (p.stage === 4) return 'Uses Copilot just about every working day. A good candidate to share prompts in the Prompt Library or join the AI Working Group.';
    if (has('word') && !used('word')) return 'Not using Copilot in Word yet. Point them to the drafting and summarizing prompts in the Prompt Library.';
    if (has('outlook') && !used('outlook')) return 'Not using Copilot in Outlook yet. Summarizing long threads is the quickest win for most people at the firm.';
    if (p.move === 'cooled') return 'Using it less than before. Worth asking what changed; a Demo Video for their practice area may help.';
    if (p.stage !== null && p.stage <= 2) return 'Uses it some weeks. The Friday Tips archive is a good way to build a weekly habit.';
    return 'Using it regularly. Nothing needed.';
  }

  private _openPerson(i: number): void {
    const p = this._m.people[i], m = this._m;
    const pd = this._root?.querySelector<HTMLElement>('[data-ah-drawer]');
    if (!p || !pd) return;
    const vals = m.hasDays ? [...p.monthly, p.days ?? 0] : [];
    const labels = [...m.months.map(monthName), 'Now'];
    const H = 120, W = Math.max(400, vals.length * 64), bw = 46, gap = 18, T = 18;
    const chart = vals.length ? `<h4>Active days by month</h4><svg width="100%" viewBox="0 -${T} ${W} ${H + 22 + T}" role="img" aria-label="Active days by month">
      ${[0, 10, 20].map(v => `<line x1="0" x2="${W}" y1="${H - H * v / 22}" y2="${H - H * v / 22}" stroke="#E4E1DD"/>`).join('')}
      ${vals.map((d, j) => { const v = d ?? 0, h = Math.max(1, H * Math.min(v, 22) / 22), x = 8 + j * (bw + gap); return `<rect x="${x}" y="${H - h}" width="${bw}" height="${h}" fill="${v ? STAGES[stageOf(v)].color : '#E1E5EA'}"/><text x="${x + bw / 2}" y="${H - h - 5}" font-size="12" text-anchor="middle" fill="#021D3C">${v}</text><text x="${x + bw / 2}" y="${H + 16}" font-size="11.5" text-anchor="middle" fill="#6E7C8C">${labels[j]}</text>`; }).join('')}
    </svg>${m.months.length ? '' : '<p class="faint">Earlier months appear here as they are saved.</p>'}` : '';
    const apps = m.apps.filter(a => p.apps[a.key]).sort((a, b) => p.apps[b.key].localeCompare(p.apps[a.key]))
      .map(a => `<tr><td>${esc(a.label)}</td><td class="n">${shortDate(p.apps[a.key])}${m.refresh && daysBetween(p.apps[a.key], m.refresh) > 28 ? ' <span class="faint">(over 28 days)</span>' : ''}</td></tr>`).join('') ||
      '<tr><td colspan="2" class="faint">No Copilot activity</td></tr>';
    const mini = [
      m.hasDays ? [String(p.days), p.credits !== null ? 'Copilot active days (28)' : 'Active days (28)'] : [p.last ? shortDate(p.last) : '–', 'Last used'],
      p.creditDays ? [String(p.creditDays), 'Days using Cowork (28)'] : null,
      m.hasPrompts ? [String(p.prompts), 'Prompts (28)'] : null,
      this._personCredits(p.upn),
      p.credits !== null ? [dollars(p.credits), 'Credit cost (28), est.'] : null,
      [String(p.appsRecent.length), 'Apps used (28)']
    ].filter((x): x is string[] => !!x);
    pd.querySelector('aside')!.innerHTML = `
      <div class="hd"><button type="button" class="x" data-ah-close aria-label="Close">×</button>
        <h3>${esc(p.name)}</h3><p>${esc(p.role)}</p>
        <div class="tags">${p.stage !== null ? `<span>${this._stage(p.stage)}${p.viaCredits ? this._viaTag(p) : ''}</span>` : ''}${p.move ? `<span>${this._move(p.move)}</span>` : ''}</div></div>
      <div class="bd">
        <div class="mini">${mini.map(([v, k]) => `<div><div class="v">${v}</div><div class="k">${k}</div></div>`).join('')}</div>
        ${chart}
        <h4>Last used, by app</h4><table>${apps}</table>
        <h4>Suggested next step</h4><div class="next">${this._nextStep(p)}</div>
        <p class="faint" style="margin-top:14px">This page counts usage only. It never reads what anyone asks Copilot.</p>
      </div>`;
    pd.hidden = false;
    pd.querySelector<HTMLElement>('.x')?.focus();
  }

  private _closePerson(): void {
    const pd = this._root?.querySelector<HTMLElement>('[data-ah-drawer]');
    if (pd) pd.hidden = true;
  }

  // ---------------------------------------------------------------- tabs and charts
  private _setTab(tab: Tab): void {
    this._tab = tab;
    this._root?.querySelectorAll<HTMLElement>('[data-ah-tab]').forEach(b => {
      const on = b.getAttribute('data-ah-tab') === tab;
      b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on));
    });
    this._root?.querySelectorAll<HTMLElement>('[data-ah-view]').forEach(v => { v.hidden = v.getAttribute('data-ah-view') !== tab; });
    this._drawCharts();
  }

  // ---------------------------------------------------------------- Cowork & credits
  private _setCreditsRange(rg: { key?: RangeKey; from?: string; to?: string }): void {
    this._cr = { ...this._cr, ...rg, key: rg.key || this._cr.key };
    const sec = this._root?.querySelector<HTMLElement>('[data-ah-view="credits"]');
    if (sec) {
      // A date typed or picked: keep the date boxes in place. A button: draw it all again.
      const fresh = document.createElement('section');
      fresh.innerHTML = this._creditsContent();
      if (!(rg.from || rg.to) || !redrawKeeping(sec, fresh, '.ah-range')) sec.innerHTML = fresh.innerHTML;
    }
    this._drawCharts();
  }

  /** The chosen range, within the days Microsoft's figures are kept for. */
  private _creditsRange(c: ICreditsView): ICreditsRange & { label: string; min: string; max: string } {
    const min = c.days[0].date, max = c.days[c.days.length - 1].date;
    const r = resolveRange(this._cr.key, max, min, this._cr);
    this._cr = { key: r.key, from: r.from, to: r.to };
    return { ...creditsInRange(c, r.from, r.to), label: r.label, min, max };
  }

  private _creditsTab(c: ICreditsView): string {
    if (c.error) {
      const why = c.error === 'consent'
        ? "The web part's access to Microsoft's Copilot cost reports hasn't been approved yet. A SharePoint admin approves it in SharePoint admin center → Advanced → API access (CopilotCostManagement.Read.All)."
        : c.error === 'role'
        ? "Microsoft didn't share the Copilot cost reports with the account that refreshes this page. It needs billing read access in Microsoft 365 (for example Billing Administrator or Global Reader)."
        : "Microsoft's Copilot cost reports couldn't be read. They're a preview from Microsoft; this tab tries again the next time the page is refreshed by AI Admin.";
      return `<div class="ah-warn">${why}${c.detail ? `<p class="detail">Microsoft's reply: <code>${esc(c.detail)}</code></p>` : ''}</div>`;
    }
    if (!c.hasUsage || !c.days.length) return '<div class="ah-info">No Copilot credits used recently. Cowork and the other pay-as-you-go Copilot services appear here once they are used.</div>';
    const r = this._creditsRange(c);
    const n = (v: number): string => Math.round(v).toLocaleString('en-US');
    const delta = (now: number, before: number | null): string => {
      if (before === null) return '';
      if (!before) return now ? '<div class="delta up">New this period</div>' : '';
      const ch = Math.round(100 * (now - before) / before);
      // Neutral colour: more credits can mean more cost or more adoption.
      if (ch === 0) return `<div class="delta">Same as the ${r.dayCount} days before</div>`;
      return `<div class="delta">${ch > 0 ? '▲' : '▼'} ${Math.abs(ch)}% vs the ${r.dayCount} days before</div>`;
    };
    const tiles = [
      `<div class="ah-tile accent"><div class="k">Cowork credits</div><div class="v">${n(r.cowork)}</div><div class="s">≈ ${dollars(r.cowork)} · ${r.total ? Math.round(100 * r.cowork / r.total) : 0}% of all Copilot credits</div>${delta(r.cowork, r.prevCowork)}</div>`,
      `<div class="ah-tile"><div class="k">All Copilot credits</div><div class="v">${n(r.total)}</div><div class="s">≈ ${dollars(r.total)} · ${r.services.filter(x => x.total).length} service${r.services.filter(x => x.total).length === 1 ? '' : 's'}</div>${delta(r.total, r.prevTotal)}</div>`,
      `<div class="ah-tile"><div class="k">People using credits</div><div class="v">${r.people.length}</div><div class="s">${r.peopleComplete ? r.label : 'Per person kept for fewer days'}</div></div>`,
      c.balance && c.balance.remaining !== null
        ? `<div class="ah-tile"><div class="k">Credits remaining</div><div class="v">${n(c.balance.remaining)}</div><div class="s">≈ ${dollars(c.balance.remaining)}${c.balance.purchased !== null ? ` · of ${n(c.balance.purchased)} purchased` : ' · prepaid balance'}</div></div>`
        : `<div class="ah-tile"><div class="k">Average per day</div><div class="v">${n(r.total / Math.max(1, r.days.length))}</div><div class="s">Credits a day ≈ ${dollars(r.total / Math.max(1, r.days.length))}</div></div>`
    ].join('');
    const people = r.people.slice(0, 25).map(p => {
      const i = p.upn ? this._m.people.findIndex(x => x.upn.toLowerCase() === p.upn!.toLowerCase()) : -1;
      return `<tr${i >= 0 ? ` class="click" data-ah-person="${i}"` : ''}><td>${esc(p.name)}</td><td>${esc(p.role)}</td><td class="n">${n(p.credits)}</td><td class="n">${dollars(p.credits)}</td><td class="n">${n(p.sessions)}</td><td class="n">${p.share}%</td></tr>`;
    }).join('');
    return `<div class="ah-range">${rangeBar('cr', CREDIT_RANGES, { key: this._cr.key, from: r.from, to: r.to, label: r.label }, r.min, r.max)}
        <span class="faint">Showing ${r.label}. Microsoft's credit figures are kept from ${shortDate(r.min)} to ${shortDate(r.max)}.</span></div>
      <div class="ah-tiles">${tiles}</div>
      <div class="ah-panel"><h3>Copilot credits per day</h3>
        <p class="hint">Credits used each day, by service, ${inSentence(r.label)}. Microsoft reports credits, not dollars; costs on this page are credits × $${CREDIT_PRICE.toFixed(2)}.</p>
        <div class="ah-legend">${r.services.filter(sv => sv.total).map(sv => `<span><i style="background:${SERVICE_COLORS[c.services.findIndex(x => x.id === sv.id) % SERVICE_COLORS.length]}"></i>${esc(sv.name)} <span class="faint">${n(sv.total)}</span></span>`).join('')}</div>
        <div data-ah-chart="credits"></div></div>
      <div class="ah-panel"><h3>Who uses credits <span class="count">(${r.people.length})</span></h3>
        <p class="hint">Copilot credits per person, ${inSentence(r.label)}, all services together.${r.peopleComplete ? '' : ` Per-person figures are kept from ${c.userByDay.length ? shortDate(c.userByDay[0].date) : 'recent days'} only, so they cover part of the range.`}${r.people.length > 25 ? ' Top 25 shown.' : ''}</p>
        ${r.people.length ? `<div class="scroll"><table><thead><tr><th>Name</th><th>Role</th><th class="n">Credits</th><th class="n">Cost</th><th class="n">Sessions</th><th class="n">Share</th></tr></thead><tbody>${people}</tbody></table></div>` : '<p class="faint">No per-person usage in this range.</p>'}</div>
      <p class="ah-note">From Microsoft's Copilot Cost Management reports (a Microsoft preview), read when AI Admin opens this page and saved with the other figures. Costs are estimates: credits × $${CREDIT_PRICE.toFixed(2)}, the pay-as-you-go price per Copilot credit. Prepaid credit packs can cost less per credit, and Microsoft's invoice is the final word.</p>`;
  }

  private _personCredits(upn: string): string[] | null {
    const c = this._m.credits;
    if (!c || c.error) return null;
    const p = c.people.find(x => x.upn && x.upn.toLowerCase() === upn.toLowerCase());
    return p ? [Math.round(p.credits).toLocaleString('en-US'), `Copilot credits (${c.userDays})`] : null;
  }

  private _creditsSvg(W: number): string {
    const cv = this._m.credits;
    if (!cv || !cv.days.length) return '';
    const c = { services: cv.services, days: this._creditsRange(cv).days };
    if (!c.days.length) return '<p class="faint">No credits in this range.</p>';
    const H = 220, P = { l: 48, r: 8, t: 14, b: 26 };
    const top = Math.max(1, ...c.days.map(d => d.total)) * 1.1;
    const slot = (W - P.l - P.r) / c.days.length, bw = Math.max(2, slot * 0.72);
    const y = (v: number): number => P.t + (H - P.t - P.b) * (1 - v / top);
    const ticks = [0, 0.5, 1].map(f => top / 1.1 * f);
    let out = ticks.map(v => `<line x1="${P.l}" x2="${W - P.r}" y1="${y(v)}" y2="${y(v)}" stroke="#E4E1DD"/><text x="${P.l - 6}" y="${y(v) + 4}" font-size="11" text-anchor="end" fill="#6E7C8C">${Math.round(v).toLocaleString('en-US')}</text>`).join('');
    c.days.forEach((d, i) => {
      const x = P.l + slot * i + (slot - bw) / 2;
      let acc = 0;
      c.services.forEach((sv, k) => {
        const v = d.byService[sv.id] || 0;
        if (!v) return;
        out += `<rect x="${x.toFixed(1)}" y="${y(acc + v).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0, y(acc) - y(acc + v)).toFixed(1)}" fill="${SERVICE_COLORS[k % SERVICE_COLORS.length]}"><title>${shortDate(d.date)}: ${esc(sv.name)} ${Math.round(v).toLocaleString('en-US')}</title></rect>`;
        acc += v;
      });
      if (i % 7 === 0 || i === c.days.length - 1) out += `<text x="${x + bw / 2}" y="${H - 8}" font-size="11" text-anchor="${i === c.days.length - 1 ? 'end' : 'middle'}" fill="#6E7C8C">${shortDate(d.date)}</text>`;
    });
    return `<svg width="100%" viewBox="0 0 ${W} ${H}" role="img" aria-label="Copilot credits per day">${out}</svg>`;
  }

  private _drawCharts(): void {
    const credits = this._root?.querySelector<HTMLElement>('[data-ah-chart="credits"]');
    if (credits && credits.offsetParent) credits.innerHTML = this._creditsSvg(credits.clientWidth || 700);
    const trend = this._root?.querySelector<HTMLElement>('[data-ah-chart="trend"]');
    if (trend && trend.offsetParent) trend.innerHTML = this._trendSvg(trend.clientWidth || 700);
    const prompts = this._root?.querySelector<HTMLElement>('[data-ah-chart="prompts"]');
    if (prompts && prompts.offsetParent) prompts.innerHTML = this._promptsSvg(prompts.clientWidth || 700);
    const monthly = this._root?.querySelector<HTMLElement>('[data-ah-chart="monthly"]');
    if (monthly && monthly.offsetParent) monthly.innerHTML = this._monthlySvg(monthly.clientWidth || 700);
  }

  // Both time charts share one switch: the 7-day average (the trend) or each day as reported.
  private _smoothSwitch(): string {
    const b = (k: string, label: string): string => {
      const on = (k === 'daily') === this._daily;
      return `<button type="button" data-ah-smooth="${k}" class="${on ? 'on' : ''}" aria-pressed="${on}">${label}</button>`;
    };
    return `<div class="ah-seg" role="group" aria-label="Show">${b('avg', '7-day average')}${b('daily', 'Daily')}</div>`;
  }

  private _trendSvg(W: number): string {
    const pts = this._m.trend;
    if (pts.length < 2) return '<p class="faint">Microsoft\'s trend report isn\'t available yet.</p>';
    // 7-day average: daily use dips every weekend.
    const avg = pts.map((p, i) => {
      const win = pts.slice(Math.max(0, i - 6), i + 1);
      return { date: p.date, active: win.reduce((s, x) => s + x.active, 0) / win.length, enabled: p.enabled };
    }).slice(6);
    const series = this._daily || avg.length < 2 ? pts : avg;
    const H = 260, P = { l: 36, r: 12, t: 10, b: 28 };
    const max = Math.max(10, ...series.map(p => Math.max(p.enabled, p.active)));
    const top = Math.ceil(max / 20) * 20;
    const x = (i: number): number => P.l + (W - P.l - P.r) * i / (series.length - 1);
    const y = (v: number): number => P.t + (H - P.t - P.b) * (1 - v / top);
    const line = (k: 'active' | 'enabled'): string => series.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[k]).toFixed(1)}`).join('');
    const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => Math.round(top * f));
    const grid = ticks.map(v => `<line x1="${P.l}" x2="${W - P.r}" y1="${y(v)}" y2="${y(v)}" stroke="#E4E1DD"/><text x="${P.l - 6}" y="${y(v) + 4}" font-size="11" text-anchor="end" fill="#6E7C8C">${v}</text>`).join('');
    const step = Math.max(1, Math.round(series.length / 6));
    const labels = series.map((p, i) => (i % step === 0 && i < series.length - step / 2) || i === series.length - 1
      ? `<text x="${x(i)}" y="${H - 8}" font-size="11" text-anchor="${i === series.length - 1 ? 'end' : 'middle'}" fill="#6E7C8C">${shortDate(p.date)}</text>` : '').join('');
    const last = series[series.length - 1];
    return `<svg width="100%" viewBox="0 0 ${W} ${H}" role="img" aria-label="Copilot use over time">${grid}
      <path d="${line('active')}L${x(series.length - 1)},${y(0)}L${x(0)},${y(0)}Z" fill="#00426C" fill-opacity=".10"/>
      ${series.some(p => p.enabled) ? `<path d="${line('enabled')}" fill="none" stroke="#C7D5DF" stroke-width="2" stroke-dasharray="5 4"/>` : ''}
      <path d="${line('active')}" fill="none" stroke="#00426C" stroke-width="2.5"/>
      <circle cx="${x(series.length - 1)}" cy="${y(last.active)}" r="4.5" fill="#00426C"/>
      <text x="${x(series.length - 1) - 10}" y="${y(last.active) - 12}" font-size="12" font-weight="600" text-anchor="end" fill="#021D3C" stroke="#fff" stroke-width="4" stroke-linejoin="round" paint-order="stroke">${Math.round(last.active)} ${this._daily ? 'on ' + shortDate(last.date) : 'a day'}</text>
      ${labels}</svg>`;
  }

  // Daily prompts (7-day average) when Microsoft's trend report has them; otherwise one bar
  // per month: the average before (180-day report), each saved month, then the last 28 days.
  private _promptsSvg(W: number): string {
    const m = this._m;
    const H = 240, P = { l: 48, r: 12, t: 18, b: 28 };
    const n = (v: number): string => Math.round(v).toLocaleString('en-US');
    if (m.hasDailyPrompts) {
      const pts = m.trend.filter(t => t.prompts !== null) as Array<{ date: string; prompts: number }>;
      if (pts.length < 2) return '<p class="faint">Not enough days yet.</p>';
      const avg = pts.map((p, i) => { const w = pts.slice(Math.max(0, i - 6), i + 1); return { date: p.date, v: w.reduce((t, x) => t + x.prompts, 0) / w.length }; });
      const series = this._daily ? pts.map(p => ({ date: p.date, v: p.prompts })) : avg.length > 8 ? avg.slice(6) : avg;
      const top = Math.max(10, ...series.map(p => p.v)) * 1.1;
      const x = (i: number): number => P.l + (W - P.l - P.r) * i / (series.length - 1);
      const y = (v: number): number => P.t + (H - P.t - P.b) * (1 - v / top);
      const line = series.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
      const ticks = [0, 0.5, 1].map(f => top / 1.1 * f);
      const step = Math.max(1, Math.round(series.length / 6));
      const last = series[series.length - 1];
      return `<svg width="100%" viewBox="0 0 ${W} ${H}" role="img" aria-label="Prompts per day">
        ${ticks.map(v => `<line x1="${P.l}" x2="${W - P.r}" y1="${y(v)}" y2="${y(v)}" stroke="#E4E1DD"/><text x="${P.l - 6}" y="${y(v) + 4}" font-size="11" text-anchor="end" fill="#6E7C8C">${n(v)}</text>`).join('')}
        <path d="${line}L${x(series.length - 1)},${y(0)}L${x(0)},${y(0)}Z" fill="#2A73B0" fill-opacity=".12"/>
        <path d="${line}" fill="none" stroke="#2A73B0" stroke-width="2.5"/>
        <circle cx="${x(series.length - 1)}" cy="${y(last.v)}" r="4.5" fill="#2A73B0"/>
        <text x="${x(series.length - 1) - 10}" y="${Math.max(14, y(last.v) - 12)}" font-size="12" font-weight="600" text-anchor="end" fill="#021D3C" stroke="#fff" stroke-width="4" stroke-linejoin="round" paint-order="stroke">${n(last.v)} ${this._daily ? 'on ' + shortDate(last.date) : 'a day'}</text>
        ${series.map((p, i) => (i % step === 0 && i < series.length - step / 2) || i === series.length - 1
          ? `<text x="${x(i)}" y="${H - 8}" font-size="11" text-anchor="${i === series.length - 1 ? 'end' : 'middle'}" fill="#6E7C8C">${shortDate(p.date)}</text>` : '').join('')}
      </svg>`;
    }
    const bars: Array<[string, number, boolean]> = [];
    if (m.promptsBefore !== null) bars.push(['Monthly average before', m.promptsBefore, false]);
    m.months.forEach((mo, i) => bars.push([monthName(mo), m.monthPrompts[i] || 0, false]));
    bars.push(['Last 28 days', m.promptsNow || 0, true]);
    const top = Math.max(1, ...bars.map(b => b[1])) * 1.15;
    const slot = (W - P.l - P.r) / Math.max(bars.length, 3), bw = Math.min(90, slot * 0.6);
    const y = (v: number): number => P.t + (H - P.t - P.b) * (1 - v / top);
    return `<svg width="100%" viewBox="0 0 ${W} ${H}" role="img" aria-label="Prompts per month">
      <line x1="${P.l}" x2="${W - P.r}" y1="${y(0)}" y2="${y(0)}" stroke="#C7D5DF"/>
      ${bars.map(([label, v, now], i) => {
        const x = P.l + slot * i + (slot - bw) / 2;
        return `<rect x="${x}" y="${y(v)}" width="${bw}" height="${Math.max(0, y(0) - y(v))}" fill="${now ? '#00426C' : '#9FBFDB'}"/>
          <text x="${x + bw / 2}" y="${y(v) - 6}" font-size="12" font-weight="600" text-anchor="middle" fill="#021D3C">${n(v)}</text>
          <text x="${x + bw / 2}" y="${H - 8}" font-size="11.5" text-anchor="middle" fill="#3B5068" font-weight="${now ? 600 : 400}">${label}</text>`;
      }).join('')}
    </svg>`;
  }

  private _monthlySvg(W: number): string {
    const m = this._m;
    const cols = [...m.monthStages, m.nowStages];
    const names = [...m.months.map(monthName), 'Last 28 days'];
    const H = 280, P = { l: 36, r: 12, t: 10, b: 28 };
    const top = Math.max(1, ...cols.map(c => c.reduce((a, b) => a + b, 0)));
    const slot = (W - P.l - P.r) / Math.max(cols.length, 3), bw = Math.min(64, slot * 0.62);
    const y = (v: number): number => P.t + (H - P.t - P.b) * (1 - v / top);
    const ticks = [0, Math.round(top / 3), Math.round(2 * top / 3), top];
    let out = ticks.map(v => `<line x1="${P.l}" x2="${W - P.r}" y1="${y(v)}" y2="${y(v)}" stroke="#E4E1DD"/><text x="${P.l - 6}" y="${y(v) + 4}" font-size="11" text-anchor="end" fill="#6E7C8C">${v}</text>`).join('');
    cols.forEach((counts, i) => {
      const x = P.l + slot * i + (slot - bw) / 2;
      let acc = 0;
      counts.forEach((n, s) => {
        if (!n) return;
        const y0 = y(acc), y1 = y(acc + n);
        out += `<rect x="${x}" y="${y1}" width="${bw}" height="${Math.max(0, y0 - y1 - 1)}" fill="${STAGES[s].color}"><title>${names[i]}: ${STAGES[s].label} ${n}</title></rect>`;
        acc += n;
      });
      const hab = counts[3] + counts[4];
      if (y(acc - hab) - y(acc) >= 18) out += `<text x="${x + bw / 2}" y="${y(acc - hab / 2) + 4}" font-size="11.5" text-anchor="middle" fill="#fff" font-weight="600">${hab}</text>`;
      out += `<text x="${x + bw / 2}" y="${H - 8}" font-size="11.5" text-anchor="middle" fill="#3B5068" font-weight="${i === cols.length - 1 ? 600 : 400}">${names[i]}</text>`;
    });
    return `<svg width="100%" viewBox="0 0 ${W} ${H}" role="img" aria-label="Habit stages by month">${out}</svg>`;
  }
}
