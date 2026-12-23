import { Version } from '@microsoft/sp-core-library';
import {
  type IPropertyPaneConfiguration,
  PropertyPaneDropdown,
  PropertyPaneSlider
} from '@microsoft/sp-property-pane';
import { BaseClientSideWebPart } from '@microsoft/sp-webpart-base';
import { SPPermission } from '@microsoft/sp-page-context';

import { HubData, LISTS, ListNotFoundError, type IPrompt } from './data';
import { AdoptionData, AdoptionError, HISTORY_LIST } from './adoptionData';
import { AdoptionView } from './adoptionView';
import { AgentsData, SAVINGS_LIST, type IAgentsLoad } from './agentsData';
import { AgentsView } from './agentsView';
import { CostsView } from './costsView';
import { firmDay } from './agentsModel';
import { incentives as renderIncentives } from './incentivesView';
import type { IAdoption } from './adoptionModel';
import { ProgramStatusView } from './programStatus';
import * as R from './render';
import { ensureStyles } from './styles';
import { VotesData, VOTES_LIST } from './votesData';
import { quarterAt, type IVote, type IVoteItem } from './votesModel';
import { agentItem, MostUsefulView, promptItem, Votes, type IMe } from './votesView';

/**
 * One web part for every list-driven section of the Cassin AI Hub. The Section property
 * picks what it shows; Deploy-CassinAIHub.ps1 places one per section with that property
 * set. All content is read live from the hub's lists, so adding a tip, prompt, video,
 * agent or FAQ in SharePoint shows up here with no code change.
 *
 * The "adoption" section is the admin-only Copilot adoption page. It reads Microsoft's
 * Copilot usage reports and Entra ID through Microsoft Graph as the signed-in admin
 * (adoptionData.ts); the page itself is restricted to owners and AI Hub Admins by the
 * deploy script.
 *
 * The "agentUsage" section is the admin-only Tool usage page (agentsData.ts): which Copilot
 * tools (agents, plugins and apps) people use, how often, who built them and the time they save, counted from
 * Microsoft Purview's audit log through Microsoft Graph.
 *
 * The "programStatus" section is the AI Working Group's roadmap page (programStatus.ts), read
 * from lists only site owners and members can open.
 *
 * "mostUseful" is the home page's board of the prompts and agents people voted most useful, with
 * the contributors leaderboard (votesView.ts). The Prompt Library and AI Tools sections
 * show the same ▲ buttons. Votes are rows in the Hub Votes list; without it (before the deploy
 * script adds it) the pages show no buttons.
 */
export type Section = 'latestTip' | 'mostUseful' | 'featuredPrompts' | 'promptLibrary' | 'fridayTips' |
  'videos' | 'training' | 'incentives' | 'agents' | 'faq' | 'myFeedback' | 'adoption' | 'agentUsage' | 'programStatus' | 'restrictedNav';

export interface ICassinAiHubWebPartProps {
  section: Section;
  maxItems: number;
}

const SECTIONS: Array<{ key: Section; text: string; list: string }> = [
  { key: 'latestTip', text: "This week's Friday tip", list: LISTS.tips },
  { key: 'mostUseful', text: 'Most useful right now (votes and contributors)', list: VOTES_LIST },
  { key: 'featuredPrompts', text: 'Featured prompts', list: LISTS.prompts },
  { key: 'promptLibrary', text: 'Prompt Library (search and filters)', list: LISTS.prompts },
  { key: 'fridayTips', text: 'All Friday tips', list: LISTS.tips },
  { key: 'videos', text: 'Demo videos', list: LISTS.videos },
  { key: 'training', text: 'Training materials (by session)', list: LISTS.training },
  { key: 'incentives', text: 'AI incentive program (standings and leaderboard)', list: LISTS.incentives },
  { key: 'agents', text: 'AI tools', list: LISTS.agents },
  { key: 'faq', text: 'FAQ', list: LISTS.faq },
  { key: 'myFeedback', text: 'My feedback', list: LISTS.feedback },
  { key: 'adoption', text: 'Copilot adoption (admins only)', list: HISTORY_LIST },
  { key: 'agentUsage', text: 'Tool usage (admins only)', list: SAVINGS_LIST },
  { key: 'programStatus', text: 'Program status (working group)', list: LISTS.roadmap },
  { key: 'restrictedNav', text: 'Links to the restricted pages (top of Home)', list: LISTS.roadmap }
];

const ADOPTION_PAGE = 'Copilot-Adoption';
const AGENTS_PAGE = 'Agent-Usage';
const STATUS_PAGE = 'Program-Status';

export default class CassinAiHubWebPart extends BaseClientSideWebPart<ICassinAiHubWebPartProps> {
  private _data!: HubData;
  private _prompts: IPrompt[] = [];
  private _filter: R.IPromptFilter = { q: '', cat: 'All', team: 'All' };
  private _toastTimer: number | undefined;
  private _adoption: AdoptionView | undefined;
  private _agents: AgentsView | undefined;
  private _agentsRefresh: IAgentsLoad['refresh'];
  /** Copilot credits still being read after the adoption page is shown. */
  private _adoptionCredits: Promise<IAdoption | null> | undefined;
  private _status: ProgramStatusView | undefined;
  private _votes: Votes | undefined;
  private _board: MostUsefulView | undefined;
  private _promptVotes: R.IPromptVotes | undefined;

  protected onInit(): Promise<void> {
    ensureStyles();
    const web = this.context.pageContext.web;
    this._data = new HubData(this.context.spHttpClient, web.absoluteUrl, web.serverRelativeUrl);
    this.domElement.addEventListener('click', e => this._onClick(e));
    this.domElement.addEventListener('input', e => this._onInput(e));
    this.domElement.addEventListener('change', e => this._onInput(e));
    this.domElement.addEventListener('keydown', e => this._adoption?.onKey(e));
    return Promise.resolve();
  }

  public render(): void {
    if (this.properties.section === 'restrictedNav') {
      // Just the bar of links to the restricted pages, for the people who can open them; empty
      // for everyone else. The marker tells the Friday tip section not to show its own copy.
      this.domElement.innerHTML = '<div class="cah" data-restricted-host></div>';
      const host = this.domElement.querySelector<HTMLElement>('.cah');
      if (host) this._addRestrictedNav(host, 'restrictedNav');
      return;
    }
    this.domElement.innerHTML = '<div class="cah"><div class="loading">Loading…</div></div>';
    this._adoption?.dispose();
    this._adoption = undefined;
    this._agents = undefined;
    this._status = undefined;
    this._votes = undefined;
    this._board = undefined;
    this._promptVotes = undefined;
    this._load()
      .then(html => {
        this.domElement.innerHTML = `<div class="cah">${html}${this._manageLink()}</div>`;
        const root = this.domElement.querySelector<HTMLElement>('.cah');
        if (this._adoption && root) {
          const view = this._adoption, credits = this._adoptionCredits;
          this._adoptionCredits = undefined;
          view.mount(root);
          // A problem redrawing with the new credits keeps the page as it is, never blank.
          const redraw = (m: IAdoption | null): void => {
            if (this._adoption !== view) return;
            try { view.setModel(m); } catch (err) { console.error('Cassin AI Hub adoption: could not redraw with the new credits', err); }
          };
          if (credits) credits.then(redraw, () => redraw(null));
        }
        if (this._status && root) this._status.mount(root);
        if (this._agents && root) {
          const view = this._agents, refresh = this._agentsRefresh;
          this._agentsRefresh = undefined;
          view.mount(root);
          if (refresh) refresh.then(r => { if (this._agents === view) view.update(r.build, r.problem); }, () => view.update(null, null));
        }
        const sec = this.properties.section;
        if (root && (sec === 'latestTip' || sec === 'programStatus' || sec === 'adoption' || sec === 'agentUsage')) this._addRestrictedNav(root, sec);
      })
      .catch(err => {
        const section = SECTIONS.find(s => s.key === this.properties.section);
        const isAdoption = err instanceof AdoptionError || (err as { isAdoptionError?: boolean })?.isAdoptionError === true;
        const msg = isAdoption ? this._adoptionMessage(err as AdoptionError)
          : err instanceof ListNotFoundError && section?.key === 'incentives'
          ? 'The AI incentive program isn\'t set up on this site yet. A site owner runs the hub\'s deploy script to add it.'
          : err instanceof ListNotFoundError
          ? `Couldn't find the ${section?.list.replace('Lists/', '')} list on this site. This web part only works on the Cassin AI Hub site.`
          : "Couldn't load this section. Refresh the page; if it keeps happening, tell the AI Working Group.";
        this.domElement.innerHTML = `<div class="cah">${R.empty(msg)}</div>`;
        console.error('Cassin AI Hub web part', err);
      });
  }

  private _load(): Promise<string> {
    const web = this.context.pageContext.web.absoluteUrl;
    const page = (name: string): string => `${web}/SitePages/${name}.aspx`;
    switch (this.properties.section) {
      case 'latestTip':
        return this._data.tips().then(t => R.latestTip(t, page('Friday-Tips')));
      case 'mostUseful': {
        const data = this._votesData();
        return Promise.all([this._data.prompts(), this._data.tips().catch(() => []), this._data.agents().catch(() => []),
          this._data.incentives().catch(() => null), data.load().catch(() => null)])
          .then(([lib, tips, agents, inc, votes]) => {
            const prompts = R.withTipPrompts(lib, tips, page('Friday-Tips')).map(promptItem);
            // Colleagues' runs this quarter, from the incentive standings (when they're this quarter's).
            const s = inc?.standings;
            const runs = new Map<string, number>();
            if (s && s.quarter === quarterAt(new Date().toISOString())) s.agents.forEach(a => runs.set(a.title.toLowerCase(), a.quarterRuns));
            const live = agents.filter(a => a.AgentStatus === 'Live').map(a => agentItem(a, runs.get(a.Title.toLowerCase())));
            this._votes = this._newVotes(votes ? data : null, votes, [...prompts, ...live]);
            this._board = new MostUsefulView(this._votes, prompts, live,
              { library: page('Prompt-Library'), agents: page('Agents-and-Tools'), submit: `${web}/${LISTS.prompts}/NewForm.aspx` });
            return this._board.html();
          });
      }
      case 'featuredPrompts':
        return this._data.prompts().then(p => R.featuredPrompts(p, page('Prompt-Library'), this.properties.maxItems || 6));
      case 'promptLibrary':
        // The library's own prompts plus every Friday tip's prompt (render.withTipPrompts).
        // Votes too: a ▲ on each card and a Most useful sort. Links from the home page board
        // open it searched for one prompt (?q=) or sorted by votes (?sort=useful).
        return Promise.all([this._data.prompts(), this._data.tips().catch(() => []), this._votesData().load().catch(() => null)])
          .then(([lib, tips, votes]) => {
            this._prompts = R.withTipPrompts(lib, tips, page('Friday-Tips'));
            const items = new Map<number, IVoteItem>();
            this._prompts.forEach(p => items.set(p.Id, promptItem(p)));
            const v = this._newVotes(votes ? this._votesData() : null, votes, Array.from(items.values()));
            this._votes = v;
            if (v.enabled) {
              this._promptVotes = {
                button: p => { const i = items.get(p.Id); return i ? v.button(i, true) : ''; },
                score: p => { const i = items.get(p.Id); return i ? v.of(i.key).all : 0; }
              };
            }
            const params = new URLSearchParams(window.location.search);
            if (params.get('q')) this._filter.q = params.get('q') || '';
            if (params.get('sort') === 'useful') this._filter.sort = 'useful';
            return R.promptLibraryShell(this._prompts, this._filter, this._promptVotes);
          });
      case 'fridayTips':
        return this._data.tips().then(R.allTips);
      case 'videos':
        return this._data.videos().then(R.videos);
      case 'training':
        return this._data.training().then(rows => R.training(rows, web));
      case 'incentives': {
        // The signed-in person, as the audit log names them (their sign-in name), or their email.
        const u = this.context.pageContext.user;
        const me = [u.loginName, u.email].filter(Boolean).map(x => String(x).toLowerCase());
        return this._data.incentives().then(d => renderIncentives(d.standings, d.usage, me, firmDay(new Date().toISOString())));
      }
      case 'agents':
        return Promise.all([this._data.agents(), this._votesData().load().catch(() => null)]).then(([rows, votes]) => {
          const items = new Map<number, IVoteItem>();
          rows.filter(a => a.AgentStatus === 'Live').forEach(a => items.set(a.Id, agentItem(a)));
          const v = this._newVotes(votes ? this._votesData() : null, votes, Array.from(items.values()));
          this._votes = v;
          return R.agents(rows, a => { const i = items.get(a.Id); return i ? v.button(i, true) : ''; });
        });
      case 'faq':
        return this._data.faq().then(R.faq);
      case 'myFeedback':
        return this._data.myFeedback(Number(this.context.pageContext.legacyPageContext.userId)).then(R.myFeedback);
      case 'programStatus': {
        // Owners and members manage the lists; the AI Working Group group only reads them.
        const canManage = this.context.pageContext.web.permissions.hasPermission(SPPermission.manageLists);
        return Promise.all([this._data.roadmap(), this._data.waiting(), canManage ? this._data.allFeedback() : Promise.resolve([])]).then(([items, waiting, feedback]) => {
          this._status = new ProgramStatusView(items, waiting, feedback, {
            roadmap: this._data.listUrl(LISTS.roadmap), waiting: this._data.listUrl(LISTS.waiting), feedback: this._data.listUrl(LISTS.feedback)
          }, canManage);
          return this._status.html();
        });
      }
      case 'adoption': {
        const web = this.context.pageContext.web;
        return new AdoptionData(this.context.msGraphClientFactory, this.context.spHttpClient, web.absoluteUrl, web.serverRelativeUrl)
          .load().then(({ model, saved, source, savedAt, shared, credits }) => {
            this._adoption = new AdoptionView(model, saved, { source, savedAt, shared, creditsPending: !!credits });
            this._adoptionCredits = credits;
            return this._adoption.html();
          });
      }
      case 'agentUsage': {
        const web = this.context.pageContext.web;
        return new AgentsData(this.context.msGraphClientFactory, this.context.spHttpClient, web.absoluteUrl, web.serverRelativeUrl)
          .load().then(({ build, problem, refresh, savingsUrl, savingsMissing, costs }) => {
            this._agents = new AgentsView(build, problem, { savingsUrl, savingsMissing }, !!refresh, new CostsView(costs));
            this._agentsRefresh = refresh;
            return this._agents.html();
          });
      }
      default:
        return Promise.resolve(R.empty('Pick a section in this web part’s settings.'));
    }
  }

  private _votesData(): VotesData {
    const web = this.context.pageContext.web;
    return new VotesData(this.context.spHttpClient, web.absoluteUrl, web.serverRelativeUrl);
  }

  private _newVotes(data: VotesData | null, votes: IVote[] | null, items: IVoteItem[]): Votes {
    return new Votes(data, votes || [], items, this._me(), m => this._toast(m));
  }

  /** The signed-in person: their id on this site (who added a vote or a prompt) and name. */
  private _me(): IMe {
    return { id: Number(this.context.pageContext.legacyPageContext.userId) || -1, name: this.context.pageContext.user.displayName || '' };
  }

  // Site owners get a link to the underlying list, where content is added and edited.
  private _manageLink(): string {
    const section = SECTIONS.find(s => s.key === this.properties.section);
    if (!section || section.key === 'mostUseful' || section.key === 'adoption' || section.key === 'agentUsage' || section.key === 'incentives' || section.key === 'programStatus' || section.key === 'restrictedNav' || !this.context.pageContext.web.permissions.hasPermission(SPPermission.manageLists)) return '';
    return `<p class="manage"><a href="${R.esc(this._data.listUrl(section.list))}">Owners: add or edit items in the list →</a></p>`;
  }

  // Links to the restricted pages, for the people who can open them. SharePoint's menu can only
  // hide links from Microsoft 365 or security groups, not from the site's own groups, so the web
  // part shows them instead: on Home under this week's tip, and at the top of each restricted
  // page so you can move between them. Access is checked by reading each page's list:
  // AI Roadmap (owners and members) and Copilot Adoption History (owners and AI Hub Admins).
  private _addRestrictedNav(root: HTMLElement, section: Section): void {
    const web = this.context.pageContext.web.absoluteUrl;
    // A link only for pages that exist and this person can open (a page is added by the deploy
    // script, which can run after a new web part version is uploaded).
    Promise.all([this._data.canRead(LISTS.roadmap).catch(() => false), this._data.canRead(HISTORY_LIST).catch(() => false),
      this._data.pageExists(AGENTS_PAGE).catch(() => false)])
      .then(([wg, admin, agentsPage]) => {
        if (root.querySelector('.restricted-nav')) return;
        // Home has the bar at the top (restrictedNav); older Home pages only have it here.
        if (section === 'latestTip' && document.querySelector('[data-restricted-host]')) return;
        const pages: Array<[boolean, string, string, Section]> = [
          [wg, STATUS_PAGE, 'AI Program status', 'programStatus'],
          [admin, ADOPTION_PAGE, 'Copilot adoption', 'adoption'],
          [admin && agentsPage, AGENTS_PAGE, 'Tool usage', 'agentUsage']
        ];
        const links = pages.filter(([ok]) => ok).map(([, page, label, sec]) => sec === section
          ? `<span class="on" aria-current="page">${label}</span>`
          : `<a href="${R.esc(`${web}/SitePages/${page}.aspx`)}">${label}</a>`);
        const onHome = section === 'latestTip' || section === 'restrictedNav';
        // With the audience-targeted "AI Working Group" menu in place (deploy script,
        // -WorkingGroupAudience/-AdminAudience), Home doesn't need the bar as well.
        const inMenu = Array.from(document.querySelectorAll<HTMLAnchorElement>(`a[href*="/SitePages/${STATUS_PAGE}.aspx"], a[href*="/SitePages/${ADOPTION_PAGE}.aspx"], a[href*="/SitePages/${AGENTS_PAGE}.aspx"]`))
          .some(a => !a.closest('.cah'));
        if (onHome && inMenu) return;
        // On a restricted page, a bar with only that page in it adds nothing.
        if (!links.length || (!onHome && links.length < 2)) return;
        const bar = `<nav class="restricted-nav${section === 'restrictedNav' ? ' top' : ''}" aria-label="Restricted pages"><span class="lbl">🔒 ${onHome ? 'For the AI Working Group and admins' : 'Restricted pages'}</span>${links.join('')}</nav>`;
        root.insertAdjacentHTML(section === 'latestTip' ? 'beforeend' : 'afterbegin', bar);
      }).catch(() => undefined);
  }

  private _adoptionMessage(err: AdoptionError): string {
    console.error('Cassin AI Hub adoption', err.message);
    if (err.kind === 'consent') {
      return "This page can't read Microsoft's Copilot reports yet. A SharePoint admin needs to approve the web part's Microsoft Graph access: SharePoint admin center → Advanced → API access, then approve Reports.Read.All and User.Read.All for Cassin AI Hub web part.";
    }
    if (err.kind === 'nodata') {
      return "No Copilot figures have been saved here yet. They're saved the first time an account that can read Microsoft's usage reports (such as AI Admin) opens this page; after that, everyone who can open this page sees them.";
    }
    if (err.kind === 'role') {
      return "Microsoft only shows Copilot usage reports to people with a reports role. Ask an IT admin to give your account the Reports Reader role in Microsoft Entra ID (it can take an hour to apply), then reload this page.";
    }
    // Unexpected: show a short reason so it can be reported (the message is escaped by R.empty).
    return `Couldn't load Microsoft's Copilot usage reports. Refresh the page; if it keeps happening, tell Fortify Cyber and include this: ${String(err.message || '').slice(0, 200)}`;
  }

  protected onDispose(): void {
    this._adoption?.dispose();
    super.onDispose();
  }

  private _onClick(e: Event): void {
    if (this._adoption?.onClick(e)) return;
    if (this._agents?.onClick(e)) return;
    if (this._status?.onClick(e)) return;
    if (this._board?.onClick(e, this.domElement)) return;
    if (this._votes?.onClick(e, this.domElement)) return;
    const target = e.target as HTMLElement;
    const psort = target.closest<HTMLElement>('[data-psort]');
    if (psort) {
      this._filter.sort = psort.getAttribute('data-psort') === 'useful' ? 'useful' : 'category';
      this.domElement.querySelectorAll<HTMLElement>('[data-psort]').forEach(b => {
        const on = b === psort;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      });
      this._redrawResults();
      return;
    }
    const copy = target.closest<HTMLElement>('[data-copy]');
    if (copy) { this._copy(copy.getAttribute('data-copy') || ''); return; }
    const expand = target.closest<HTMLElement>('[data-expand]');
    if (expand) {
      const clamp = expand.closest('.card')?.querySelector('.clamp');
      const open = !clamp?.classList.contains('open');
      clamp?.classList.toggle('open', open);
      expand.textContent = open ? 'Show less' : 'Show full prompt';
      expand.setAttribute('aria-expanded', String(open));
      return;
    }
    const team = target.closest<HTMLElement>('[data-team]');
    if (team) {
      this._filter.team = team.getAttribute('data-team') || 'All';
      this.domElement.querySelectorAll<HTMLElement>('[data-team]').forEach(b => {
        const on = b === team;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      });
      this._redrawResults();
      return;
    }
    const cat = target.closest<HTMLElement>('[data-cat]');
    if (cat) {
      this._filter.cat = cat.getAttribute('data-cat') || 'All';
      this.domElement.querySelectorAll<HTMLElement>('[data-cat]').forEach(b => {
        const on = b === cat;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      });
      this._redrawResults();
    }
  }

  private _onInput(e: Event): void {
    if (this._adoption?.onInput(e)) return;
    // Dates in the Tool usage range picker: act once, when a date is chosen.
    if (e.type === 'change' && this._agents?.onInput(e)) return;
    const input = e.target as HTMLInputElement;
    if (!input.hasAttribute('data-search')) return;
    this._filter.q = input.value;
    this._redrawResults();
  }

  private _redrawResults(): void {
    const results = this.domElement.querySelector('[data-results]');
    if (results) results.innerHTML = R.promptResults(this._prompts, this._filter, this._promptVotes);
  }

  private _copy(text: string): void {
    const done = (): void => this._toast('Prompt copied. Paste it into Copilot.');
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(done, () => this._copyFallback(text, done));
    } else {
      this._copyFallback(text, done);
    }
  }

  private _copyFallback(text: string, done: () => void): void {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try {
      // execCommand is deprecated but still the only fallback where the Clipboard API is blocked.
      if (document.execCommand('copy')) done(); else this._toast('Select the prompt text and copy it.');
    } finally {
      document.body.removeChild(area);
    }
  }

  private _toast(msg: string): void {
    let el = this.domElement.querySelector<HTMLElement>('.toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast';
      el.setAttribute('role', 'status');
      this.domElement.querySelector('.cah')?.appendChild(el);
    }
    el.textContent = msg;
    window.clearTimeout(this._toastTimer);
    this._toastTimer = window.setTimeout(() => el?.remove(), 2800);
  }

  protected get disableReactivePropertyChanges(): boolean {
    return false;
  }

  protected get dataVersion(): Version {
    return Version.parse('1.0');
  }

  protected getPropertyPaneConfiguration(): IPropertyPaneConfiguration {
    return {
      pages: [{
        header: { description: 'Shows one section of the Cassin AI Hub, read live from the hub’s lists.' },
        groups: [{
          groupName: 'Section',
          groupFields: [
            PropertyPaneDropdown('section', {
              label: 'What to show',
              options: SECTIONS.map(s => ({ key: s.key, text: s.text }))
            }),
            PropertyPaneSlider('maxItems', { label: 'Featured prompts to show', min: 3, max: 12, step: 3 })
          ]
        }]
      }]
    };
  }
}
