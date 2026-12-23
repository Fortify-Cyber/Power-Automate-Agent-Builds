import type { MSGraphClientFactory, MSGraphClientV3, SPHttpClient } from '@microsoft/sp-http';
import { SPHttpClient as Http } from '@microsoft/sp-http';

import { AdoptionData, AdoptionError, HISTORY_LIST, withTimeout } from './adoptionData';
import { SERVICE_AGENTS } from './creditsModel';
import { LISTS } from './data';
import { cleanCosts, type ICostReport } from './costsModel';
import type { ICostsSource } from './costsView';
import { readListFile, saveListFile } from './listFiles';
import { buildStandings, type IHubAgent } from './incentivesModel';
import {
  addDays, APP_LAUNCH, appIdOf, baseName, buildAgents, CONTROL_APP_ID, cleanStore, emptyStore, firmDay, isMicrosoftTool, knownApps, mergeActivity, mergeHits, nameApp, normName, parseActivity, parseAuditRecord, readAppLaunch, recordShape,
  type CreditDays, type IActivity, type IAgentHit, type IAppDiag, type IAppQuery, type IKnownApp, type IAgentStore, type IAgentsView, type ITimeSaving, type Row
} from './agentsModel';

/** Two-digit month or day (the web part's ES2015 target has no padStart). */
const pad2 = (v: string | number): string => `0${v}`.slice(-2);

// Everything the Tool usage page reads, all inside Cassin's Microsoft 365:
//  - Microsoft Purview's audit log, searched through Microsoft Graph as the signed-in admin
//    (AuditLogsQuery.Read.All, approved in SharePoint admin center → Advanced → API access;
//    the account also needs audit search rights in Purview, such as Audit Reader). A search
//    takes Microsoft minutes to an hour, so it's started on one visit and read on a later one.
//    Only counts are kept (agent, person, day): nothing anyone asked an agent is read or saved.
//  - The admin-only Copilot Adoption History list: an "agents" item whose agents.json
//    attachment holds the counts, so everyone who can open the page sees them.
//  - The same list's "costs" item: what building tools costs, from the Power Platform exports an
//    admin adds on the page (costsModel.ts).
//  - The admin-only Tool Time Savings list (Lists/AgentTimeSavings): who built each tool and the minutes one run
//    saves (estimates admins can edit). Agents seen for the first time are added to it.
//  - Names from Entra ID (User.Read.All), to show people's names rather than addresses.

export const SAVINGS_LIST = 'Lists/AgentTimeSavings';
/** The AI incentive program: settings, and the standings the home page shows. Everyone at the
 *  firm can read it; owners and AI Hub Admins write it. */
export const INCENTIVE_LIST = LISTS.incentives;
const PROGRAM_START = '2027-01-01';
const ITEM = 'agents';
const FILE = 'agents.json';
const FIRST_DAYS = 30;     // the first search covers the last 30 days
const MAX_WINDOW = 90;     // later searches (and a recount) catch up to 90 days at a time
const SETTLE_DAYS = 2;     // audit records can arrive a day or more late: leave the last 2 days
const POLL_MS = 20e3, POLL_FOR_MS = 20 * 60e3;   // check every 20 s for up to 20 min while the page is open
const CALL_MS = 45e3;
const MAX_PAGES = 1000;

/** Builds the page's figures for a date range (the last 28 days when none is given). */
export type AgentsBuild = (range?: { from: string; to: string }) => IAgentsView;

export interface IAgentsLoad {
  build: AgentsBuild;
  /** Why this account couldn't refresh the counts (shown, not saved). */
  problem: AdoptionError | null;
  /** The counts after this visit's audit search, when it finishes while the page is open. */
  refresh?: Promise<{ build: AgentsBuild | null; problem: AdoptionError | null }>;
  savingsUrl: string;
  savingsMissing: boolean;
  costs: ICostsSource;
}

const sleep = (ms: number): Promise<void> => new Promise(resolve => window.setTimeout(resolve, ms));
const todayUtc = (): string => new Date().toISOString().slice(0, 10);

export class AgentsData {
  private _graph: MSGraphClientV3 | undefined;
  private _earlier: { at: number; list: Promise<Array<{ id?: string; displayName?: string; status?: string }>> } | undefined;

  public constructor(private readonly _factory: MSGraphClientFactory, private readonly _http: SPHttpClient,
                     private readonly _webUrl: string, private readonly _webRelUrl: string) {}

  public async load(): Promise<IAgentsLoad> {
    // Copilot credits as the adoption page last saved them: Cowork's credits and cost.
    const creditsP = withTimeout(new AdoptionData(this._factory, this._http, this._webUrl, this._webRelUrl).storedCredits(), 30e3, 'SharePoint')
      .then(c => (c ? c.days as CreditDays : null)).catch(() => null);
    const [stored, savingsRes, names, credits, costs] = await Promise.all([
      withTimeout(this._readStore(), 30e3, 'SharePoint').catch(() => null),
      withTimeout(this._savings(), 30e3, 'SharePoint').then(v => ({ v, missing: false })).catch(() => ({ v: [] as ITimeSaving[], missing: true })),
      withTimeout(this._names(), 45e3, 'Microsoft Graph').catch(() => new Map<string, string>()),
      creditsP,
      withTimeout(readListFile(this._http, this._webUrl, this._webRelUrl, HISTORY_LIST, 'costs', 'costs.json'), 30e3, 'SharePoint')
        .then(t => (t ? cleanCosts(JSON.parse(t)) : null)).catch(() => null)
    ]);
    const store = stored?.store || emptyStore();
    const savings = savingsRes.v;
    const build: AgentsBuild = r => buildAgents(store, savings, names, credits, SERVICE_AGENTS, r);
    const base = { savingsUrl: `${this._webUrl}/${SAVINGS_LIST}`, savingsMissing: savingsRes.missing, costs: {
      report: costs, canWrite: !!stored?.canWrite, nameOf: (email: string) => names.get(email.toLowerCase()) || '',
      save: (r: ICostReport) => saveListFile(this._http, this._webUrl, this._webRelUrl, HISTORY_LIST, 'costs', 'costs.json', JSON.stringify(r))
    } };
    // Only people who can write the history list (owners, AI Hub Admins) can save new counts.
    if (!stored?.canWrite) return { build, problem: null, ...base };
    // The incentive standings on the home page follow the counts (and any change to the AI
    // Agents list or the holidays), so they're worked out again on every admin visit.
    this._saveStandings(store, names);
    const refresh = this._refresh(store, stored.itemId, savings, names, savingsRes.missing)
      .then(s => ({ build: s ? ((r?: { from: string; to: string }) => buildAgents(s, savings, names, credits, SERVICE_AGENTS, r)) : null, problem: null }))
      .catch(err => {
        const e = (err as AdoptionError)?.isAdoptionError ? err as AdoptionError : new AdoptionError(String((err as Error)?.message || err), 'other');
        console.warn('Cassin AI Hub agents: could not refresh from the audit log', e.message);
        return { build: null, problem: e };
      });
    return { build, problem: null, refresh, ...base };
  }

  // Picks up a finished search, or starts the next one, and keeps going while the page is open:
  // after one window is counted the next is started, until the counts reach two days ago or
  // POLL_FOR_MS has passed. Resolves to the counts as they now stand (with any search still
  // running in `pending`, so the page can say so), or null when there was nothing to do.
  private async _refresh(store: IAgentStore, itemId: number | null, savings: ITimeSaving[], names: Map<string, string>, noSavings: boolean): Promise<IAgentStore | null> {
    let s = store;
    let id = itemId;
    let changed = false;
    const lastFull = addDays(todayUtc(), -SETTLE_DAYS);
    const started = Date.now();
    // Apps an admin has identified (their link in the Tool Time Savings list). Microsoft doesn't
    // say which app an open was for, so each is searched for by id. When the list of apps
    // changes, earlier days were split the old way: count everything again.
    const known = knownApps(savings);
    const sig = known.map(a => a.id).sort().join(',');
    if (!noSavings && (s.appIds || '') !== sig) {
      if (s.through || s.pending) {
        s = { ...emptyStore(), recountFrom: s.since || s.recountFrom };
        console.info('Cassin AI Hub tools: the apps identified in the Tool Time Savings list changed; counting again');
      }
      s = { ...s, appIds: sig };
      id = await this._writeStore(s, id);
      changed = true;
    }
    for (;;) {
      if (!s.pending) {
        // A recount picks up from the old first day; a catch-up covers up to MAX_WINDOW days.
        const start = s.through ? addDays(s.through, 1) : (s.recountFrom && s.recountFrom <= lastFull ? s.recountFrom : addDays(lastFull, -(FIRST_DAYS - 1)));
        if (start > lastFull) return changed ? s : null;
        const end = addDays(start, MAX_WINDOW - 1) < lastFull ? addDays(start, MAX_WINDOW - 1) : lastFull;
        // Two searches, because Microsoft's filters narrow each other: Copilot interactions
        // (agents and plugins), and app opens (apps built in Microsoft Frontier).
        // Then, per identified app, which opens mention its id (and, with few apps, its name, in
        // case Microsoft's keyword search doesn't match ids), plus a control that should find none.
        const wanted: Array<{ app: IKnownApp; by: IAppQuery['by'] }> = [];
        known.forEach(a => { wanted.push({ app: a, by: 'id' }); if (known.length <= 3) wanted.push({ app: a, by: 'name' }); });
        if (known.length) wanted.push({ app: { id: CONTROL_APP_ID, name: 'control' }, by: 'control' });
        const [queryId, app, perApp] = await Promise.all([this._startSearch(start, end), this._startAppSearch(start, end),
          Promise.all(wanted.map(w => this._startAppSearch(start, end, w).then(r => ({ ...w, id: r.id }))))]);
        const appQueries: IAppQuery[] = app.id ? perApp.filter(q => q.id).map(q => ({ app: q.app.id, name: q.app.name, by: q.by, queryId: q.id as string })) : [];
        s = { ...s, pending: { queryId, appQueryId: app.id, appProblem: app.problem, start, end, createdAt: new Date().toISOString(), appQueries } };
        id = await this._writeStore(s, id);
        changed = true;
      }
      const p = s.pending as NonNullable<IAgentStore['pending']>;
      const ready = await this._waitFor(p, s, id, started);
      if (!ready) return s;   // still searching: the page shows the dates it is waiting on
      const { hits, acts } = await this._records(p.queryId);
      let appRecords = 0, appHits: IAgentHit[] = [];
      let diag: IAppDiag = { why: {}, ops: {}, shape: '' };
      if (ready.app) {
        // Which opens Microsoft matched to which app: by id, or by name when the id found none.
        const claimed = new Map<string, IKnownApp>();
        const byApp: Record<string, number> = {};
        const found: Record<string, string[]> = {};
        for (const q of ready.appQueries) {
          const ids: string[] = [];
          await this._pages(q.queryId, false, r => { if (typeof r.id === 'string') ids.push(r.id); });
          found[`${q.by}|${q.app}`] = ids;
          byApp[q.by === 'control' ? 'control (should be 0)' : `${q.name} (by ${q.by})`] = ids.length;
        }
        // A control that finds records means Microsoft ignored the keyword: nothing can be split.
        const filtering = !(found[`control|${CONTROL_APP_ID}`] || []).length;
        if (filtering) {
          ready.appQueries.filter(q => q.by === 'id').forEach(q => (found[`id|${q.app}`] || []).forEach(r => { if (!claimed.has(r)) claimed.set(r, { id: q.app, name: q.name }); }));
          ready.appQueries.filter(q => q.by === 'name' && !(found[`id|${q.app}`] || []).length)
            .forEach(q => (found[`name|${q.app}`] || []).forEach(r => { if (!claimed.has(r)) claimed.set(r, { id: q.app, name: q.name }); }));
        }
        const apps = await this._records(ready.app, true, claimed);
        if (ready.appQueries.length) apps.diag.byApp = byApp;
        appRecords = apps.count;
        appHits = apps.hits.filter(h => h.app);
        diag = apps.diag;
        apps.hits.forEach(h => hits.push(h));
        apps.acts.forEach(a => acts.push(a));
        if (appRecords && Object.keys(diag.why).length) console.warn('Cassin AI Hub tools: some app-open records could not be read', diag.why, diag.ops, `\n${diag.shape}`);
      }
      s = mergeActivity(mergeHits({ ...s, pending: null }, p.start, p.end, hits), acts);
      // What the app-open search found, for the page: opens counted, before repeats within a minute are merged.
      s = { ...s, apps: { start: p.start, end: p.end, records: appRecords, opens: appHits.length, problem: ready.app ? null : (ready.problem || p.appProblem || 'Microsoft did not run the search'), ...diag } };
      changed = true;
      await this._writeStore(s, id);
      this._saveStandings(s, names);
      if (!noSavings) await this._addNewAgents(s, savings).catch(err => console.warn('Cassin AI Hub tools: could not add new tools to the time savings list', err));
      console.info(`Cassin AI Hub tools: counted ${hits.length} tool records for ${p.start} to ${p.end}`);
      if (Date.now() - started > POLL_FOR_MS) return s;
    }
  }

  /** Waits for a pending search (both parts). Resolves to the app-open search id to read (or
   *  null without one) once done, or null when the page has waited POLL_FOR_MS. */
  private async _waitFor(p: NonNullable<IAgentStore['pending']>, s: IAgentStore, id: number | null, started: number): Promise<{ app: string | null; problem?: string; appQueries: IAppQuery[] } | null> {
    let app = p.appQueryId || null;
    let problem: string | undefined;
    let appQueries = p.appQueries || [];
    for (;;) {
      const status = await this._status(p.queryId);
      let appStatus = app ? await this._status(app) : 'succeeded';
      // The per-app searches: one Microsoft drops is left out (its app's opens stay unnamed).
      let perAppDone = true;
      for (const q of appQueries.slice()) {
        const st = app ? await this._status(q.queryId).catch(() => 'failed') : 'failed';
        if (st === 'failed' || st === 'cancelled' || st === 'gone') appQueries = appQueries.filter(x => x !== q);
        else if (st !== 'succeeded') perAppDone = false;
      }
      if (appStatus === 'failed' || appStatus === 'cancelled' || appStatus === 'gone') {
        // App opens are a Microsoft preview: count agents and plugins without them this time.
        console.warn(`Cassin AI Hub tools: the app-open search ended as "${appStatus}"; counting without app opens for ${p.start} to ${p.end}`);
        problem = `Microsoft's search ended as "${appStatus}"`;
        app = null; appStatus = 'succeeded';
      }
      if (status === 'succeeded' && appStatus === 'succeeded' && perAppDone) return { app, problem, appQueries: app ? appQueries : [] };
      if (status === 'failed' || status === 'cancelled' || status === 'gone' ||
          (Date.now() - Date.parse(p.createdAt) > 24 * 3600e3)) {
        // Start again on the next visit.
        await this._writeStore({ ...s, pending: null }, id);
        throw new AdoptionError(`Microsoft's audit search ${status === 'gone' ? 'is no longer available' : `ended as "${status}"`}; a new one starts on the next visit.`, 'other');
      }
      if (Date.now() - started > POLL_FOR_MS) return null;
      await sleep(POLL_MS);
    }
  }

  // ---- Microsoft Graph: the audit log ----------------------------------------

  private async _startSearch(start: string, end: string): Promise<string> {
    const client = await this._client();
    const body = {
      displayName: `Cassin AI Hub agent usage ${start} to ${end}`,
      filterStartDateTime: `${start}T00:00:00Z`,
      filterEndDateTime: `${addDays(end, 1)}T00:00:00Z`,
      // Copilot and agent use, and apps built in Copilot Studio (which Microsoft can log as
      // "connected AI app" interactions).
      recordTypeFilters: ['copilotInteraction', 'connectedAIAppInteraction']
    };
    const post = (b: object): Promise<{ id?: string }> =>
      withTimeout(client.api('/security/auditLog/queries').post(b) as Promise<{ id?: string }>, CALL_MS, 'Microsoft Graph');
    const earlier = await this._findSearch(body.displayName);
    if (earlier) return earlier;
    try {
      let res: { id?: string };
      try {
        res = await post(body);
      } catch (err) {
        // A tenant whose Graph doesn't know the second record type: search Copilot use only.
        if ((err as { statusCode?: number })?.statusCode !== 400) throw err;
        res = await post({ ...body, recordTypeFilters: ['copilotInteraction'] });
      }
      if (!res?.id) throw new Error('Microsoft returned no search id');
      return res.id;
    } catch (err) { throw this._explain(err); }
  }

  /** The app-open search; null when Microsoft won't run it (the record type is a preview).
   *  With `only`, the opens that mention one app's id (or name): Microsoft's keyword filter
   *  runs on its own full copy of the record, which has the app details Graph leaves out. */
  private async _startAppSearch(start: string, end: string, only?: { app: IKnownApp; by: IAppQuery['by'] }): Promise<{ id: string | null; problem: string | null }> {
    try {
      const client = await this._client();
      const keyword = only ? (only.by === 'name' ? only.app.name : only.app.id) : '';
      const displayName = `Cassin AI Hub app opens ${start} to ${end}${only ? ` ${only.by} ${keyword}`.slice(0, 120) : ''}`;
      const earlier = await this._findSearch(displayName);
      if (earlier) return { id: earlier, problem: null };
      const res = await withTimeout(client.api('/security/auditLog/queries').post({
        displayName,
        filterStartDateTime: `${start}T00:00:00Z`,
        filterEndDateTime: `${addDays(end, 1)}T00:00:00Z`,
        operationFilters: [APP_LAUNCH],
        ...(only ? { keywordFilter: keyword } : {})
      }) as Promise<{ id?: string }>, CALL_MS, 'Microsoft Graph');
      return res?.id ? { id: res.id, problem: null } : { id: null, problem: 'Microsoft returned no search id' };
    } catch (err) {
      console.warn('Cassin AI Hub tools: could not start the app-open search; counting agents and plugins only', err);
      const e = err as { message?: string; statusCode?: number };
      return { id: null, problem: `Microsoft wouldn't start the search${e?.statusCode ? ` (${e.statusCode})` : ''}: ${String(e?.message || err).slice(0, 200)}` };
    }
  }

  private async _status(id: string): Promise<string> {
    const client = await this._client();
    try {
      const q = await withTimeout(client.api(`/security/auditLog/queries/${encodeURIComponent(id)}`).select('id,status').get() as Promise<{ status?: string }>, CALL_MS, 'Microsoft Graph');
      return String(q?.status || 'unknown');
    } catch (err) {
      if ((err as { statusCode?: number })?.statusCode === 404) return 'gone';
      throw this._explain(err);
    }
  }

  /** A finished search for the same days, left by an earlier visit (Microsoft keeps searches for
   *  30 days): reused, so counting again doesn't wait for a new search. */
  private async _findSearch(name: string): Promise<string | null> {
    type Q = { id?: string; displayName?: string; status?: string };
    // Listed once for the searches started together.
    if (!this._earlier || Date.now() - this._earlier.at > 60e3) {
      const list = (async (): Promise<Q[]> => {
        const all: Q[] = [];
        try {
          const client = await this._client();
          let next: string | undefined = '/security/auditLog/queries';
          for (let i = 0; next && i < 5; i++) {
            const page: { value?: Q[]; '@odata.nextLink'?: string } = await withTimeout(client.api(next).get() as Promise<typeof page>, CALL_MS, 'Microsoft Graph');
            (page.value || []).forEach(q => all.push(q));
            next = page['@odata.nextLink'];
          }
        } catch (err) {
          console.info('Cassin AI Hub tools: could not list earlier audit searches; starting new ones', err);
        }
        return all;
      })();
      this._earlier = { at: Date.now(), list };
    }
    const hit = (await this._earlier.list).find(q => q.displayName === name && q.status === 'succeeded' && typeof q.id === 'string' && /^[\w-]{1,80}$/.test(q.id));
    return hit ? hit.id as string : null;
  }

  /** Every record of a finished search, a page at a time, from Graph v1.0 or beta. */
  private async _pages(id: string, beta: boolean, each: (r: Row) => void): Promise<number> {
    const client = await this._client();
    let count = 0;
    let next: string | undefined = `/security/auditLog/queries/${encodeURIComponent(id)}/records?$top=1000`;
    const seen = new Set<string>();
    let retried = false;
    while (next && !seen.has(next)) {
      if (seen.size >= MAX_PAGES) throw new AdoptionError('Too many audit records to count in one visit', 'other');
      seen.add(next);
      let page: { value?: Row[]; '@odata.nextLink'?: string };
      try {
        // A next-page link is a full address that already carries its version.
        const req = client.api(next);
        page = await withTimeout((beta && next[0] === '/' ? req.version('beta') : req).get() as Promise<typeof page>, CALL_MS, 'Microsoft Graph');
      } catch (err) {
        // If Microsoft won't take $top here, page with its own size instead.
        if (!retried && (err as { statusCode?: number })?.statusCode === 400 && /\$top/.test(next)) {
          retried = true; seen.clear(); next = next.replace(/\?\$top=1000$/, ''); continue;
        }
        throw this._explain(err);
      }
      count += (page.value || []).length;
      (page.value || []).forEach(each);
      next = page['@odata.nextLink'];
    }
    return count;
  }

  private async _records(id: string, appSearch = false, claimed: Map<string, IKnownApp> = new Map()): Promise<{ hits: IAgentHit[]; acts: IActivity[]; count: number; diag: IAppDiag }> {
    let diag: IAppDiag = { why: {}, ops: {}, shape: '' };
    let hits: IAgentHit[] = [];
    const acts: IActivity[] = [];
    const read = (into: IAgentHit[], d: IAppDiag, withActs: boolean): ((r: Row) => void) => (r: Row): void => {
      if (appSearch) {
        // Every record of this search should be an app open: note any that can't be read,
        // and the layout (field names only) of the first, so the page can say why.
        const res = readAppLaunch(r);
        // An open Microsoft sent without its app, matched to an identified app by a per-app search.
        const app = res.why === 'name' && res.hit && typeof r.id === 'string' ? claimed.get(r.id) : undefined;
        if (res.why && !app) {
          d.why[res.why] = (d.why[res.why] || 0) + 1;
          if (!d.shape) d.shape = recordShape(r);
        }
        const op = String((r as { operation?: unknown }).operation || '(none)').replace(/[^\w .()-]/g, '').slice(0, 80);
        if (op in d.ops || Object.keys(d.ops).length < 8) d.ops[op] = (d.ops[op] || 0) + 1;
        if (res.hit) into.push(app ? nameApp(res.hit, app) : res.hit);
        if (withActs) { const a = parseActivity(r); if (a) acts.push(a); }
        return;
      }
      const h = parseAuditRecord(r); if (h) into.push(h);
      if (withActs) { const a = parseActivity(r); if (a) acts.push(a); }
    };
    const count = await this._pages(id, false, read(hits, diag, true));
    // Graph v1.0 returns app opens with their details empty (no app name). Its beta version may
    // include them: read the same search again there, and use that when it names the apps.
    if (appSearch && count && !claimed.size && (diag.why.name || 0) >= count) {
      const betaHits: IAgentHit[] = [];
      const betaDiag: IAppDiag = { why: {}, ops: {}, shape: '' };
      try {
        const n = await this._pages(id, true, read(betaHits, betaDiag, false));
        if (n && (betaDiag.why.name || 0) < n) { hits = betaHits; diag = { ...betaDiag, beta: 'named' }; }
        else diag = { ...diag, beta: 'empty' };
      } catch (err) {
        console.warn('Cassin AI Hub tools: could not read app opens from Graph beta', err);
        diag = { ...diag, beta: 'error' };
      }
    }
    return { hits, acts, count, diag };
  }

  private async _names(): Promise<Map<string, string>> {
    const client = await this._client();
    const out = new Map<string, string>();
    let next: string | undefined = '/users?$select=userPrincipalName,displayName&$top=999';
    const seen = new Set<string>();
    while (next && !seen.has(next) && seen.size < 50) {
      seen.add(next);
      type UsersPage = { value: Array<Record<string, unknown>>; '@odata.nextLink'?: string };
      const page: UsersPage = await withTimeout(client.api(next).get() as Promise<UsersPage>, CALL_MS, 'Microsoft Graph');
      page.value.forEach((u: Record<string, unknown>) => { if (typeof u.userPrincipalName === 'string') out.set(u.userPrincipalName.toLowerCase(), typeof u.displayName === 'string' ? u.displayName : ''); });
      next = page['@odata.nextLink'];
    }
    return out;
  }

  private async _client(): Promise<MSGraphClientV3> {
    if (!this._graph) {
      try { this._graph = await this._factory.getClient('3'); } catch (err) { throw this._explain(err); }
    }
    return this._graph;
  }

  private _explain(err: unknown): AdoptionError {
    if ((err as AdoptionError)?.isAdoptionError) return err as AdoptionError;
    const e = err as { statusCode?: number; code?: string; message?: string };
    const msg = `${e?.code || ''} ${e?.message || String(err)}`.trim();
    if (/AADSTS65001|consent|AADSTS650057|invalid_resource|has not been approved/i.test(msg)) return new AdoptionError(msg, 'consent');
    if (e?.statusCode === 401 || e?.statusCode === 403 || /Forbidden|Authorization_RequestDenied|Unauthorized/i.test(msg)) return new AdoptionError(msg, 'role');
    return new AdoptionError(msg, 'other');
  }

  // ---- SharePoint: the saved counts and the time savings list -----------------

  private _listApi(list: string): string {
    const path = `${this._webRelUrl.replace(/\/$/, '')}/${list}`.replace(/'/g, "''");
    return `${this._webUrl}/_api/web/GetList('${encodeURIComponent(path)}')`;
  }

  private async _readStore(): Promise<{ store: IAgentStore; itemId: number | null; canWrite: boolean } | null> {
    const api = this._listApi(HISTORY_LIST);
    const res = await this._http.get(`${api}/items?$select=Id,Title&$filter=Title eq '${ITEM}'&$top=1`, Http.configurations.v1,
      { headers: { Accept: 'application/json;odata=nometadata' } });
    if (!res.ok) return null;
    const item = ((await res.json()) as { value: Array<{ Id: number }> }).value[0];
    const perms = await this._http.get(`${api}/EffectiveBasePermissions`, Http.configurations.v1, { headers: { Accept: 'application/json;odata=nometadata' } })
      .then(r => (r.ok ? r.json() : null)).catch(() => null) as { Low?: number | string } | null;
    // AddListItems (0x2) and EditListItems (0x4) are in the low half of the permission mask.
    const low = Number(perms?.Low ?? 0);
    const canWrite = (low & 0x2) !== 0 && (low & 0x4) !== 0;
    if (!item) return { store: emptyStore(), itemId: null, canWrite };
    const file = await this._http.get(`${api}/items(${item.Id})/AttachmentFiles('${FILE}')/$value`, Http.configurations.v1, { headers: { Accept: 'application/json' } });
    let store = emptyStore();
    if (file.ok) { try { store = cleanStore(JSON.parse(await file.text())); } catch { /* damaged: start again */ } }
    return { store, itemId: item.Id, canWrite };
  }

  private async _writeStore(store: IAgentStore, itemId: number | null): Promise<number | null> {
    const api = this._listApi(HISTORY_LIST);
    const headers = { Accept: 'application/json;odata=nometadata', 'Content-Type': 'application/json;odata=nometadata' };
    let id = itemId;
    if (!id) {
      const res = await this._http.post(`${api}/items`, Http.configurations.v1, { headers, body: JSON.stringify({ Title: ITEM }) });
      if (!res.ok) throw new AdoptionError(`Couldn't save the tool counts (${res.status})`, 'other');
      id = ((await res.json()) as { Id: number }).Id;
    }
    const json = JSON.stringify(store);
    const file = `${api}/items(${id})/AttachmentFiles`;
    let res = await this._http.post(`${file}('${FILE}')/$value`, Http.configurations.v1, { headers: { 'X-HTTP-Method': 'PUT' }, body: json });
    if (!res.ok) res = await this._http.post(`${file}/add(FileName='${FILE}')`, Http.configurations.v1, { body: json });
    if (!res.ok) throw new AdoptionError(`Couldn't save the tool counts (${res.status})`, 'other');
    return id;
  }

  private async _savings(): Promise<ITimeSaving[]> {
    const res = await this._http.get(`${this._listApi(SAVINGS_LIST)}/items?$select=Id,Title,AgentId,BuiltBy,MinutesPerRun&$top=500`, Http.configurations.v1,
      { headers: { Accept: 'application/json;odata=nometadata' } });
    if (!res.ok) throw new Error(`Tool Time Savings list: ${res.status}`);
    const body = await res.json() as { value: Array<{ Id: number; Title: string | null; AgentId: string | null; BuiltBy: string | null; MinutesPerRun: number | null }> };
    return body.value.filter(v => v.Title).map(v => ({
      itemId: v.Id, name: String(v.Title), agentId: String(v.AgentId || ''), builtBy: String(v.BuiltBy || ''),
      minutes: typeof v.MinutesPerRun === 'number' && isFinite(v.MinutesPerRun) && v.MinutesPerRun >= 0 ? Math.min(v.MinutesPerRun, 10000) : null
    }));
  }

  // ---- the AI incentive program -------------------------------------------------

  /** Works out the incentive standings and saves them for the home page. Never throws: the
   *  Tool usage page doesn't depend on it. */
  private _saveStandings(store: IAgentStore, names: Map<string, string>): void {
    if (!store.through) return;
    Promise.all([
      this._hubAgents(),
      this._incentiveSettings(),
      new AdoptionData(this._factory, this._http, this._webUrl, this._webRelUrl).storedPeople().catch(() => null)
    ]).then(([agents, settings, roster]) => {
      const people = roster || store.users.filter(u => names.has(u)).map(u => ({ upn: u, name: names.get(u) || u }));
      const standings = buildStandings({ store, people, agents, programStart: settings.programStart, holidays: settings.holidays, today: firmDay(new Date().toISOString()) });
      return this._saveFile(INCENTIVE_LIST, 'standings', 'standings.json', JSON.stringify(standings));
    }).then(() => console.info('Cassin AI Hub incentives: standings saved'))
      .catch(err => console.warn('Cassin AI Hub incentives: standings not saved', err));
  }

  // AI Agents list: who built each agent and when the AI Committee listed it.
  private async _hubAgents(): Promise<IHubAgent[]> {
    const select = 'Title,MicrosoftName,ListedOn,Builder/EMail,Builder/Title,Builder/Name';
    const res = await this._http.get(`${this._listApi('Lists/AIAgents')}/items?$select=${select}&$expand=Builder&$top=500`, Http.configurations.v1,
      { headers: { Accept: 'application/json;odata=nometadata' } });
    if (!res.ok) throw new Error(`AI Tools list: ${res.status} (run the deploy script to add the incentive columns)`);
    type Row = { Title?: string; MicrosoftName?: string | null; ListedOn?: string | null; Builder?: { EMail?: string; Title?: string; Name?: string } | null };
    const body = await res.json() as { value: Row[] };
    return body.value.map(r => {
      // The account name ends with the sign-in name (the UPN), which is what the audit log uses.
      const login = String(r.Builder?.Name || '').split('|').pop() || '';
      return {
        title: String(r.Title || ''), msName: String(r.MicrosoftName || ''),
        builderUpn: (login.indexOf('@') > 0 ? login : String(r.Builder?.EMail || '')).toLowerCase(),
        builderName: String(r.Builder?.Title || ''),
        listedOn: r.ListedOn ? firmDay(r.ListedOn) : null
      };
    }).filter(a => a.title);
  }

  // Program settings: the start date and firm holidays (dates as YYYY-MM-DD or M/D/YYYY).
  private async _incentiveSettings(): Promise<{ programStart: string; holidays: string[] }> {
    const res = await this._http.get(`${this._listApi(INCENTIVE_LIST)}/items?$select=Title,ProgramStart,FirmHolidays&$filter=Title eq 'settings'&$top=1`, Http.configurations.v1,
      { headers: { Accept: 'application/json;odata=nometadata' } });
    if (!res.ok) throw new Error(`AI Incentive Program list: ${res.status} (run the deploy script to add it)`);
    const item = ((await res.json()) as { value: Array<{ ProgramStart?: string | null; FirmHolidays?: string | null }> }).value[0];
    const text = String(item?.FirmHolidays || '');
    const holidays: string[] = [];
    (text.match(/\d{4}-\d{2}-\d{2}/g) || []).forEach(d => holidays.push(d));
    (text.match(/\b\d{1,2}\/\d{1,2}\/\d{4}\b/g) || []).forEach(d => {
      const [m, day, y] = d.split('/');
      holidays.push(`${y}-${pad2(m)}-${pad2(day)}`);
    });
    return { programStart: item?.ProgramStart ? firmDay(item.ProgramStart) : PROGRAM_START, holidays };
  }

  // Saves `text` as the attachment `file` of the item titled `title` (created if missing).
  private async _saveFile(list: string, title: string, file: string, text: string): Promise<void> {
    const api = this._listApi(list);
    const headers = { Accept: 'application/json;odata=nometadata', 'Content-Type': 'application/json;odata=nometadata' };
    const found = await this._http.get(`${api}/items?$select=Id&$filter=Title eq '${title}'&$top=1`, Http.configurations.v1, { headers: { Accept: 'application/json;odata=nometadata' } });
    if (!found.ok) throw new Error(`${list}: ${found.status}`);
    let id = ((await found.json()) as { value: Array<{ Id: number }> }).value[0]?.Id;
    if (!id) {
      const res = await this._http.post(`${api}/items`, Http.configurations.v1, { headers, body: JSON.stringify({ Title: title }) });
      if (!res.ok) throw new Error(`${list}: ${res.status}`);
      id = ((await res.json()) as { Id: number }).Id;
    }
    const files = `${api}/items(${id})/AttachmentFiles`;
    let res = await this._http.post(`${files}('${file}')/$value`, Http.configurations.v1, { headers: { 'X-HTTP-Method': 'PUT' }, body: text });
    if (!res.ok) res = await this._http.post(`${files}/add(FileName='${file}')`, Http.configurations.v1, { body: text });
    if (!res.ok) throw new Error(`${list}: ${res.status}`);
  }

  // Agents seen for the first time go into the time savings list, so admins can fill in who
  // built them and the minutes a run saves. A listed agent that matches by name gets its id.
  private async _addNewAgents(store: IAgentStore, savings: ITimeSaving[]): Promise<void> {
    const api = this._listApi(SAVINGS_LIST);
    const headers = { Accept: 'application/json;odata=nometadata', 'Content-Type': 'application/json;odata=nometadata' };
    const byId = new Set(savings.filter(x => x.agentId).map(x => x.agentId.toLowerCase()));
    savings.forEach(x => { const app = appIdOf(x.agentId); if (app) byId.add(app); });
    const byName = new Map(savings.map(x => [normName(x.name), x]));
    for (const key of Object.keys(store.agents)) {
      const a = store.agents[key];
      if (a.id && byId.has(a.id.toLowerCase())) continue;
      // An app is the same tool as a listed agent of its name ("Deal Checklist (app)" → "Deal Checklist").
      const match = byName.get(normName(a.name)) || byName.get(normName(baseName(a.name)));
      if (match) {
        if (a.id && !match.agentId && match.itemId && key.indexOf('app:') !== 0) {
          await this._http.post(`${api}/items(${match.itemId})`, Http.configurations.v1,
            { headers: { ...headers, 'X-HTTP-Method': 'MERGE', 'IF-MATCH': '*' }, body: JSON.stringify({ AgentId: a.id }) });
          match.agentId = a.id;
        }
        continue;
      }
      // Apps logged without a name get "Copilot Studio app (…id)": rename the row to name it.
      const name = baseName(a.name).slice(0, 255);
      const builtBy = isMicrosoftTool(name, '') ? 'Microsoft' : '';
      const res = await this._http.post(`${api}/items`, Http.configurations.v1, { headers, body: JSON.stringify({ Title: name, AgentId: a.id, ...(builtBy ? { BuiltBy: builtBy } : {}) }) });
      if (res.ok) { const row = { name, agentId: a.id, builtBy, minutes: null }; savings.push(row); byName.set(normName(name), row); }
    }
  }
}
