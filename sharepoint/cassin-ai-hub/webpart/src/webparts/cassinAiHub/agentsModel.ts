// Tool usage for the admin "Tool usage" page: which Copilot tools (agents, plugins and apps) people at Cassin use, how
// often, who built them, and the time they save. Pure functions, no Graph or SharePoint calls.
//
// Source: Microsoft Purview's audit log (CopilotInteraction records, read through Microsoft
// Graph by agentsData.ts). Each record says who talked to which agent and when. The records
// also describe what Copilot touched, but only the agent, the person, the day and the
// conversation id are read here, and only counts are kept: nothing anyone asked is stored.
//
// A "run" is one conversation with an agent: the records of one conversation (thread) on one
// day count once. Microsoft doesn't record whether the agent's task finished, so a run counts
// once the agent has answered.
//
// Apps built in Copilot Studio can be logged without an agent name or id, identified only by
// AppIdentity "Copilot.Studio.<app id>" (and possibly as ConnectedAIAppInteraction records):
// those count too, named "Copilot Studio app (…id)" until an admin names them in the Agent
// Time Savings list.
//
// Apps built in Microsoft Frontier (Copilot's App Builder, "Copilot managed runtime" apps)
// are logged differently: each time someone opens one, Purview logs a
// LaunchedCopilotManagedRuntimeApp record (Microsoft writes two or three within a second for
// one open). One open is one run: launches of the same app by the same person within a minute
// count once. The Copilot calls an app makes while open are logged without its name and aren't
// counted, so a run is the open, whatever the person did in the app. This record type comes
// from a Microsoft preview and may change. Apps are kept as "<name> (app)", and on the page an
// app and an agent of the same name (an app that replaced an agent) are one tool: one row.
//
// Microsoft's own tools (Copilot Cowork, Researcher, Outlook's draft steering and the like) are
// listed apart from the firm's and third-party tools, and left out of the totals: a tool is
// Microsoft's when its "Built by" in the Tool Time Savings list starts with Microsoft, or, with
// "Built by" blank, when its name is one of MICROSOFT_TOOLS.
//
// Tools are counted by name, not by Microsoft's agent id: the same agent can show up under
// several ids (Microsoft logs some conversations once per id, and an agent republished or
// used from another app gets another id). A conversation logged twice counts once: same
// person, same agent name, and the same conversation id or the same second.

export type Row = Record<string, unknown>;

/** What one audit record says, for counting. */
export interface IAgentHit {
  day: string; key: string; id: string; name: string; upn: string; thread: string; when: string;
  /** An app open (Frontier): repeats within a minute are the same open. */
  app?: boolean;
}

/** Agent names compared loosely: case, spaces and punctuation don't matter. */
export const normName = (n: string): string => n.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Counts per day, per agent, per person: runs. Kept in the hub's admin-only history list. */
export interface IAgentStore {
  v: 1;
  /** How runs are counted. Counts saved by an earlier version are thrown away and recounted. */
  cv: 9;
  /** Who used Copilot at all on each day (New York time, the firm's working day), for the AI
   *  incentive program's power-user award: people listed once in `users`, days hold indexes. */
  users: string[];
  active: Record<string, number[]>;
  /** Set when earlier counts were thrown away: the first new search starts here. */
  recountFrom: string | null;
  /** The last UTC day counted, inclusive (YYYY-MM-DD); null before the first search. */
  through: string | null;
  /** The first day counted. */
  since: string | null;
  /** A search Microsoft is still running: picked up on a later visit. */
  pending: {
    queryId: string; appQueryId?: string | null; appProblem?: string | null; start: string; end: string; createdAt: string;
    /** One search per app an admin has identified (by its id, and by its name as a fallback),
     *  plus a control that should match nothing: they say which opens belong to which app. */
    appQueries?: IAppQuery[];
  } | null;
  /** The ids of the apps the counts were split by: when the list changes, everything is recounted. */
  appIds?: string;
  /** What the app-open search found for the last days counted, shown on the page so a search
   *  Microsoft refused, or records this page couldn't read, aren't silently missing. */
  apps?: {
    start: string; end: string; records: number; opens: number; problem: string | null;
    /** Records that couldn't be read, by reason, and the operations Microsoft returned. */
    why?: Record<string, number>; ops?: Record<string, number>;
    /** The layout (field names, no values) of one record that couldn't be read. */
    shape?: string;
    /** Set when Graph v1.0 sent the opens without details and its beta version was tried:
     *  'named' (beta had the app names), 'empty' (it didn't) or 'error'. */
    beta?: 'named' | 'empty' | 'error';
    /** Records Microsoft matched to each identified app ("<name> (by id)"), and to the control. */
    byApp?: Record<string, number>;
  } | null;
  agents: Record<string, { id: string; name: string }>;
  days: Record<string, Record<string, Record<string, number>>>;
}

export const emptyStore = (): IAgentStore => ({ v: 1, cv: 9, recountFrom: null, through: null, since: null, pending: null, agents: {}, days: {}, users: [], active: {} });


const DAY = 864e5;
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
export const addDays = (d: string, n: number): string => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** Finds a field anywhere in an audit record (Microsoft nests it differently by version), ignoring case. */
function find(o: unknown, name: string, depth = 0): unknown {
  if (!o || typeof o !== 'object' || depth > 4) return undefined;
  const lower = name.toLowerCase();
  for (const k of Object.keys(o as Row)) if (k.toLowerCase() === lower) return (o as Row)[k];
  for (const k of Object.keys(o as Row)) {
    const v = (o as Row)[k];
    if (v && typeof v === 'object' && !Array.isArray(v)) { const f = find(v, name, depth + 1); if (f !== undefined) return f; }
  }
  return undefined;
}
const s = (v: unknown, max = 200): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** The operation Purview logs when someone opens an app built in Microsoft Frontier. */
export const APP_LAUNCH = 'LaunchedCopilotManagedRuntimeApp';
const APP = 'copilotmanagedruntime.analytics.';
/** Launches of one app by one person this close together are one open. */
const APP_GAP_MS = 60e3;

/** An app launch record's properties, names in lower case. Purview's export sends them as a
 *  Name/Value list (PropertyCollection) and as a JSON string (JsonPropertiesCollection);
 *  Microsoft Graph may nest or case them differently, so the whole record is searched: any
 *  name/value pair, any dotted property name, and any JSON text inside it. */
function launchProps(data: Row): Record<string, string> {
  const out: Record<string, string> = {};
  const prim = (v: unknown): v is string | number | boolean => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
  const put = (k: string, v: unknown): void => { const n = k.toLowerCase(); if (prim(v) && !(n in out)) out[n] = s(String(v)); };
  const walk = (o: unknown, depth: number): void => {
    if (depth > 6 || o === null || o === undefined) return;
    if (typeof o === 'string') {
      const t = o.trim();
      if ((t[0] === '{' || t[0] === '[') && t.length < 100000) { try { walk(JSON.parse(t), depth + 1); } catch { /* not JSON */ } }
      return;
    }
    if (Array.isArray(o)) { o.forEach(x => walk(x, depth + 1)); return; }
    if (typeof o !== 'object') return;
    const r = o as Row;
    const keys = Object.keys(r);
    const nk = keys.find(k => k.toLowerCase() === 'name'), vk = keys.find(k => k.toLowerCase() === 'value');
    if (nk && vk && typeof r[nk] === 'string') put(r[nk] as string, r[vk]);
    keys.forEach(k => { if (k.indexOf('.') > 0) put(k, r[k]); walk(r[k], depth + 1); });
  };
  walk(data, 0);
  return out;
}

/** Tools Microsoft makes (normalised names): listed apart from the firm's own and left out of
 *  the totals, unless "Built by" in the Tool Time Savings list says someone else built it. */
export const MICROSOFT_TOOLS = ['copilot cowork', 'cowork', 'outlookdraftschatsteering', 'analyst', 'researcher', 'work iq',
  'surveys', 'prompt coach', 'writing coach', 'idea coach', 'career coach', 'learning coach', 'visual creator', 'facilitator',
  'project manager', 'interpreter', 'skills'];
/** A tool's name without " (app)", for matching an app to the agent or list row of the same name. */
export const baseName = (name: string): string => name.replace(/\s*\(app\)\s*$/i, '');
export const isMicrosoftTool = (name: string, builtBy: string): boolean =>
  builtBy.trim() ? /^microsoft\b/i.test(builtBy.trim()) : MICROSOFT_TOOLS.indexOf(normName(baseName(name))) >= 0;

/** What reading an app-open search turned up, kept for the page. */
export interface IAppDiag { why: Record<string, number>; ops: Record<string, number>; shape: string; beta?: 'named' | 'empty' | 'error'; byApp?: Record<string, number> }

/** An app an admin has identified: its Microsoft id and the tool name its opens count under. */
export interface IKnownApp { id: string; name: string }
export interface IAppQuery { app: string; name: string; by: 'id' | 'name' | 'control'; queryId: string }
/** Searched for as a control: no app has this id, so a search that finds it isn't filtering. */
export const CONTROL_APP_ID = '00000000-dead-4bad-8bad-000000000000';
const GUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
/** The app id in a Tool Time Savings "Microsoft ID" value: the app's link (…/apps/<id>) or "app:<id>". */
export function appIdOf(value: string): string {
  // eslint-disable-next-line @rushstack/security/no-unsafe-regexp
  const m = new RegExp(`(?:/apps/|^\\s*app:\\s*)(${GUID})`, 'i').exec(value || '');
  return m ? m[1].toLowerCase() : '';
}
/**
 * Microsoft Graph returns app opens without saying which app, so the page asks Microsoft, per
 * app, which opens mention that app's id. The apps are the rows of the Tool Time Savings list
 * whose "Microsoft ID" holds the app's link. At most 7: with the two main searches and the
 * control that makes 10, the searches Microsoft runs at once for one account.
 */
export function knownApps(savings: ITimeSaving[]): IKnownApp[] {
  const out: IKnownApp[] = [];
  savings.forEach(x => {
    const id = appIdOf(x.agentId), name = baseName(x.name).trim();
    if (id && name && out.length < 7 && !out.some(a => a.id === id)) out.push({ id, name });
  });
  return out;
}
/** An open Microsoft didn't name, now known to be this app's. */
export const nameApp = (h: IAgentHit, a: IKnownApp): IAgentHit => ({ ...h, key: `app:${normName(a.name) || a.id}`, id: a.id, name: `${a.name} (app)` });

/** App opens Microsoft logs without saying which app: counted together under this key. An
 *  admin can rename the row in the Tool Time Savings list (it's matched by this id). */
export const UNNAMED_APPS = { key: 'app:unnamed', id: 'apps-not-named', name: 'Copilot apps (not named by Microsoft) (app)' };

/** Why an app-open record couldn't be read (or, for 'name', was counted without the app's name). */
export type AppWhy = 'operation' | 'failed' | 'name' | 'date' | 'user';

/**
 * One app launch record → who opened which app and when, and if not, why not. Purview's export
 * and Microsoft Graph lay these records out differently, so every field is looked for in several
 * places: Graph's own fields, the audit data (an object or JSON text), the launch properties,
 * and last the record's text.
 */
export function readAppLaunch(rec: Row): { hit: IAgentHit | null; why: AppWhy | null } {
  const L = APP_LAUNCH.toLowerCase();
  const data = (rec.auditData ?? rec.AuditData ?? rec) as Row;
  const op = (s(rec.operation) || s(rec.Operation) || s(find(data, 'Operation'))).toLowerCase();
  // Another operation (every Copilot interaction comes through here): not a launch.
  if (op && op !== L) return { hit: null, why: 'operation' };
  const p = launchProps(rec);
  let text: string | undefined;
  // The record as text without JSON escaping, to find a property wherever Microsoft nests it.
  const grab = (re: RegExp): string => {
    if (text === undefined) { try { text = JSON.stringify(rec).replace(/\\+/g, ''); } catch { text = ''; } }
    const m = re.exec(text);
    return m ? s(m[1]) : '';
  };
  // `name` is always one of this file's own property names, never text from a record.
  const prop = (name: string): string => {
    if (p[name]) return p[name];
    const n = name.replace(/\./g, '\\.');
    // eslint-disable-next-line @rushstack/security/no-unsafe-regexp
    const after = new RegExp(`${n}"\\s*(?:,\\s*"value"\\s*)?:\\s*"([^"]{1,200})"`, 'i');
    // eslint-disable-next-line @rushstack/security/no-unsafe-regexp
    const before = new RegExp(`"value"\\s*:\\s*"([^"]{1,200})"\\s*,\\s*"name"\\s*:\\s*"${n}"`, 'i');
    return grab(after) || grab(before);
  };
  if (!op && prop(`${APP}activity.name`).toLowerCase() !== L) return { hit: null, why: 'operation' };
  if (/^false$/i.test(prop(`${APP}operation.is_successful`)) || /^fail/i.test(s(find(data, 'ResultStatus')))) return { hit: null, why: 'failed' };
  const when = s(rec.createdDateTime) || s(find(data, 'CreationTime')) || s(rec.CreationDate) ||
    grab(/"creationtime"\s*:\s*"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)/i);
  const day = when.slice(0, 10);
  if (!isDate(day)) return { hit: null, why: 'date' };
  const upn = (s(rec.userPrincipalName) || prop('enduser.principal_name') || s(find(data, 'UserId')) || s(rec.userId) || s(rec.UserId)).toLowerCase();
  if (!upn) return { hit: null, why: 'user' };
  const name = prop(`${APP}resource.app.display_name`);
  const appId = prop(`${APP}resource.app.id`) || (name ? '' : s(rec.objectId) || s(find(data, 'ObjectId')));
  const id = name || appId ? appId : UNNAMED_APPS.id;
  // Kept apart from an agent of the same name in the counts ("<name> (app)"); the page shows
  // them as one tool. An open Microsoft logs with no app name or id is still counted.
  const key = name && normName(name) ? `app:${normName(name)}` : appId ? `app:id:${appId.toLowerCase()}` : UNNAMED_APPS.key;
  const shown = name ? `${name} (app)` : appId ? `Copilot app (…${appId.replace(/[^0-9a-z]/gi, '').slice(-6)})` : UNNAMED_APPS.name;
  return {
    hit: { day, key, id, name: shown, upn, thread: s(rec.id) || s(find(data, 'Id')) || `${upn}|${when}`, when: when.slice(0, 19), app: true },
    why: name || appId ? null : 'name'
  };
}

export function parseAppLaunch(rec: Row): IAgentHit | null {
  return readAppLaunch(rec).hit;
}

/**
 * The layout of a record, for working out why one couldn't be read: field names and the kind
 * and length of each value, never the values. The exceptions are a property's own name (a
 * dotted identifier such as "enduser.principal_name") and Microsoft's type labels.
 */
export function recordShape(rec: Row): string {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (line: string): void => { if (!seen.has(line) && out.length < 90) { seen.add(line); out.push(line); } };
  const label = /^(operation|recordtype|auditlogrecordtype|service|workload|@odata\.type|usertype)$/i;
  const walk = (o: unknown, path: string, depth: number): void => {
    if (depth > 7) return;
    if (o === null || o === undefined) { add(`${path}: ${o === null ? 'null' : 'missing'}`); return; }
    if (typeof o === 'string') {
      const t = o.trim();
      if ((t[0] === '{' || t[0] === '[') && t.length < 100000) {
        try { const j = JSON.parse(t); add(`${path}: JSON text (${o.length})`); walk(j, `${path}{json}`, depth + 1); return; } catch { /* plain text */ }
      }
      const key = /@odata\.type$/.test(path) ? '@odata.type' : path.split('.').pop() || '';
      const show = (/^name$/i.test(key) && /^[a-z_]+(\.[a-z_]+)+$/i.test(t)) || (label.test(key) && /^[\w.#-]{1,80}$/.test(t));
      add(`${path}: text (${o.length})${show ? ` = ${t}` : ''}`);
      return;
    }
    if (typeof o !== 'object') {
      const key = /@odata\.type$/.test(path) ? '@odata.type' : path.split('.').pop() || '';
      add(`${path}: ${typeof o}${label.test(key) ? ` = ${String(o)}` : ''}`);
      return;
    }
    if (Array.isArray(o)) { add(`${path}: list (${o.length})`); o.slice(0, 40).forEach(x => walk(x, `${path}[]`, depth + 1)); return; }
    const keys = Object.keys(o as Row);
    if (!keys.length) add(`${path}: empty object`);
    keys.forEach(k => walk((o as Row)[k], path ? `${path}.${k}` : k, depth + 1));
  };
  walk(rec, '', 0);
  return out.join('\n').slice(0, 4000);
}

/**
 * One audit record → who used which tool and when: an agent or plugin in a CopilotInteraction
 * record, or an app launch. Null for Copilot use that isn't a tool, or a record where the agent
 * hasn't answered.
 */
export function parseAuditRecord(rec: Row): IAgentHit | null {
  const launch = parseAppLaunch(rec);
  if (launch) return launch;
  const data = (rec.auditData ?? rec.AuditData ?? rec) as Row;
  const op = s(rec.operation || find(data, 'Operation')).toLowerCase();
  // A failed app launch isn't a run; the tool calls an open app makes are counted by its open.
  if (op === APP_LAUNCH.toLowerCase() || op === 'executetoolbygateway') return null;
  let id = s(find(data, 'AgentId'));
  const name = s(find(data, 'AgentName'));
  // A placeholder id (all ones) says nothing about which agent it was.
  if (/^[1-]+$/.test(id)) id = '';
  if (!id && !name) {
    const app = s(find(data, 'AppIdentity'));
    if (!/^Copilot\.Studio\./i.test(app)) return null;
    id = app;
  }
  const when = s(rec.createdDateTime) || s(find(data, 'CreationTime'));
  const day = when.slice(0, 10);
  if (!isDate(day)) return null;
  const upn = (s(rec.userPrincipalName) || s(find(data, 'UserId'))).toLowerCase();
  if (!upn) return null;
  // Only prompts so far, no answer: not a run (yet).
  const msgs = find(data, 'Messages');
  if (Array.isArray(msgs) && msgs.length && msgs.every(m => m && (m as Row).isPrompt === true)) return null;
  const thread = s(find(data, 'ThreadId')) || s(rec.id) || `${upn}|${when}`;
  const key = name && normName(name) ? `name:${normName(name)}` : id.toLowerCase();
  return { day, key, id, name: name || unnamed(id), upn, thread, when: when.slice(0, 19) };
}

/** A name for an agent or app Microsoft logs without one. */
export function unnamed(id: string): string {
  const tail = id.replace(/[^0-9a-z]/gi, '').slice(-6);
  return /^Copilot\.Studio\./i.test(id) ? `Copilot Studio app (…${tail})` : id;
}

/** The firm's calendar day (New York) of a UTC timestamp, YYYY-MM-DD. */
export function firmDay(iso: string): string {
  const t = Date.parse(iso);
  if (!isFinite(t)) return '';
  try { return new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); } catch { return new Date(t).toISOString().slice(0, 10); }
}

/** Someone used Copilot (any app or agent) on a firm day. */
export interface IActivity { upn: string; day: string }

/** Any Copilot interaction record → who and which firm day; null when it says neither. */
export function parseActivity(rec: Row): IActivity | null {
  const data = (rec.auditData ?? rec.AuditData ?? rec) as Row;
  const when = s(rec.createdDateTime) || s(find(data, 'CreationTime'));
  const upn = (s(rec.userPrincipalName) || s(find(data, 'UserId'))).toLowerCase();
  if (!when || !upn || upn.indexOf('@') < 0) return null;
  const day = firmDay(/Z$|[+-]\d\d:?\d\d$/.test(when) ? when : `${when}Z`);
  return isDate(day) ? { upn, day } : null;
}

/** Adds who used Copilot on which day. Days are unions (a day can span two searches), so a
 *  repeat is harmless. */
export function mergeActivity(store: IAgentStore, acts: IActivity[]): IAgentStore {
  const users = [...store.users];
  const index = new Map(users.map((u, i) => [u, i]));
  const active: Record<string, number[]> = { ...store.active };
  const sets = new Map<string, Set<number>>();
  acts.forEach(a => {
    let i = index.get(a.upn);
    if (i === undefined) { i = users.length; users.push(a.upn); index.set(a.upn, i); }
    let set = sets.get(a.day);
    if (!set) { set = new Set(active[a.day] || []); sets.set(a.day, set); }
    set.add(i);
  });
  sets.forEach((set, day) => { active[day] = Array.from(set).sort((x, y) => x - y); });
  return { ...store, users, active };
}

/** Puts a search's results for [start, end] into the store, replacing those days (so a repeat is harmless). */
export function mergeHits(store: IAgentStore, start: string, end: string, hits: IAgentHit[]): IAgentStore {
  const days = { ...store.days };
  for (let d = start; d <= end; d = addDays(d, 1)) delete days[d];
  const seen = new Set<string>();
  const agents = { ...store.agents };
  const opened = new Map<string, number>();
  const time = (w: string): number => Date.parse(/Z$|[+-]\d\d:?\d\d$/.test(w) ? w : `${w}Z`);
  // Oldest first, so app launches collapse in order and the latest name Microsoft reports wins.
  hits.slice().sort((x, y) => (x.when < y.when ? -1 : x.when > y.when ? 1 : 0)).forEach(h => {
    if (h.day < start || h.day > end) return;
    if (h.app) {
      // Two or three launch records for one open, a second or so apart: count the first.
      const k = `${h.key}|${h.upn}`, t = time(h.when), last = opened.get(k);
      if (isFinite(t) && last !== undefined && t - last < APP_GAP_MS) return;
      if (isFinite(t)) opened.set(k, t);
    }
    const byThread = `${h.day}|${h.key}|${h.upn}|t|${h.thread}`, byTime = `${h.key}|${h.upn}|w|${h.when}`;
    const dup = seen.has(byThread) || (h.when.length >= 19 && seen.has(byTime));
    seen.add(byThread); if (h.when.length >= 19) seen.add(byTime);
    if (dup) return;
    const day = days[h.day] || (days[h.day] = {});
    const agent = day[h.key] || (day[h.key] = {});
    agent[h.upn] = (agent[h.upn] || 0) + 1;
    // Keep the latest name Microsoft reports for the agent.
    if (!agents[h.key] || h.name) agents[h.key] = { id: h.id || agents[h.key]?.id || '', name: h.name || agents[h.key]?.name || h.key };
  });
  const through = !store.through || end > store.through ? end : store.through;
  const since = !store.since || start < store.since ? start : store.since;
  return { ...store, days, agents, through, since, recountFrom: null };
}

/** The saved store comes back from a list admins can edit: keep only well-formed values. */
export function cleanStore(raw: unknown): IAgentStore {
  const x = raw as Partial<IAgentStore> | null;
  const out = emptyStore();
  if (!x || typeof x !== 'object' || x.v !== 1) return out;
  if ((x as { cv?: unknown }).cv !== 9) {
    // Counted an older way (by agent id, so repeats; without Copilot Studio apps; without
    // daily Copilot use for the incentive program; without app opens; with an app and an
    // agent of the same name counted together; or before app records were read in the
    // layout Microsoft Graph sends them): start again from the same first day.
    out.recountFrom = isDate(x.since) ? x.since : null;
    return out;
  }
  out.recountFrom = isDate(x.recountFrom) ? x.recountFrom : null;
  out.users = (Array.isArray(x.users) ? x.users : []).map(u => s(u).toLowerCase()).filter(u => /^[^\s<>"']{1,200}$/.test(u));
  Object.keys(x.active || {}).forEach(d => {
    const v = (x.active as Record<string, unknown>)[d];
    if (isDate(d) && Array.isArray(v)) out.active[d] = v.map(Number).filter(i => Number.isInteger(i) && i >= 0 && i < out.users.length);
  });
  out.through = isDate(x.through) ? x.through : null;
  out.since = isDate(x.since) ? x.since : null;
  const p = x.pending;
  if (p && typeof p.queryId === 'string' && /^[\w-]{1,80}$/.test(p.queryId) && isDate(p.start) && isDate(p.end)) {
    const appQueryId = typeof p.appQueryId === 'string' && /^[\w-]{1,80}$/.test(p.appQueryId) ? p.appQueryId : null;
    const appQueries: IAppQuery[] = (Array.isArray(p.appQueries) ? p.appQueries : []).slice(0, 20)
      .filter(q => q && /^[\w-]{1,80}$/.test(s(q.queryId)) && /^[0-9a-f-]{36}$/.test(s(q.app)) && (q.by === 'id' || q.by === 'name' || q.by === 'control'))
      .map(q => ({ app: s(q.app), name: s(q.name), by: q.by, queryId: s(q.queryId) }));
    out.pending = { queryId: p.queryId, appQueryId, appProblem: s(p.appProblem, 300) || null, start: p.start, end: p.end, createdAt: s(p.createdAt, 40), appQueries };
  }
  if (typeof x.appIds === 'string' && /^[0-9a-f,-]{0,400}$/.test(x.appIds)) out.appIds = x.appIds;
  const ap = x.apps;
  if (ap && isDate(ap.start) && isDate(ap.end)) {
    const num = (v: unknown): number => Math.max(0, Math.min(1e7, Math.round(Number(v)) || 0));
    const tally = (v: unknown): Record<string, number> => {
      const t: Record<string, number> = {};
      if (v && typeof v === 'object') Object.keys(v as Row).slice(0, 24).forEach(k => { if (/^[\w .,&'()-]{1,100}$/.test(k)) t[k] = num((v as Row)[k]); });
      return t;
    };
    out.apps = { start: ap.start, end: ap.end, records: num(ap.records), opens: num(ap.opens), problem: s(ap.problem, 300) || null,
      why: tally(ap.why), ops: tally(ap.ops), shape: typeof ap.shape === 'string' ? ap.shape.slice(0, 4000) : '',
      ...(ap.beta === 'named' || ap.beta === 'empty' || ap.beta === 'error' ? { beta: ap.beta } : {}), byApp: tally(ap.byApp) };
  }
  const keyOk = (k: string): boolean => k.length > 0 && k.length <= 200;
  Object.keys(x.agents || {}).forEach(k => {
    const a = (x.agents as Record<string, { id?: unknown; name?: unknown }>)[k];
    if (keyOk(k) && a) out.agents[k] = { id: s(a.id), name: s(a.name) || k };
  });
  Object.keys(x.days || {}).forEach(d => {
    if (!isDate(d)) return;
    const day: Record<string, Record<string, number>> = {};
    const src = (x.days as Record<string, Record<string, Record<string, unknown>>>)[d] || {};
    Object.keys(src).forEach(k => {
      if (!keyOk(k) || !src[k] || typeof src[k] !== 'object') return;
      const people: Record<string, number> = {};
      Object.keys(src[k]).forEach(u => {
        const n = Math.round(Number(src[k][u]));
        if (/^[^\s<>"']{1,200}$/.test(u) && isFinite(n) && n > 0) people[u.toLowerCase()] = Math.min(n, 10000);
      });
      if (Object.keys(people).length) day[k] = people;
    });
    out.days[d] = day;
  });
  return out;
}

// ---- what the page shows ---------------------------------------------------

/** A row of the Tool Time Savings list (Lists/AgentTimeSavings): who built a tool and the minutes one run saves. */
export interface ITimeSaving { itemId?: number; name: string; agentId: string; builtBy: string; minutes: number | null }

export interface IAgentRow {
  key: string; name: string; builtBy: string; minutes: number | null; listed: boolean;
  /** Includes app opens (an app built in Frontier, possibly alongside an agent of the same name). */
  app: boolean;
  /** Made by Microsoft: shown apart and left out of the totals. */
  microsoft: boolean;
  /** Runs and people in the chosen date range, and since counting began. */
  runsR: number; peopleR: number; runsAll: number; peopleAll: number; lastUsed: string | null;
  /** Minutes saved: in the range and since counting began (null without a minutes figure). */
  savedR: number | null; savedAll: number | null;
  /** Copilot credits in the range, for an agent that is itself a credit service (Copilot
   *  Cowork); null for agents Microsoft's credit reports don't cover. */
  creditsR: number | null;
  /** Runs per week, oldest first, the 8 weeks ending with the range. */
  weekly: number[];
  users: Array<{ upn: string; name: string; runsR: number; runsAll: number }>;
}

export interface IAgentsView {
  through: string | null; since: string | null; pending: IAgentStore['pending'];
  /** Earlier counts were thrown away and are being recounted from this day. */
  recountFrom: string | null;
  /** The days the "range" figures cover (the last 28 days unless another range was chosen). */
  range: { from: string; to: string } | null;
  /** The firm's and third-party tools; the totals below count only these. */
  rows: IAgentRow[];
  /** Microsoft's own tools (Copilot Cowork, Researcher…), listed apart. */
  msRows: IAgentRow[];
  /** What the last app-open search found. */
  apps: IAgentStore['apps'] | null;
  runsR: number; peopleR: number; agentsR: number; savedR: number; savedAll: number; runsAll: number;
  /** Whether Microsoft's credit figures were available to the page, and the days they cover. */
  hasCredits: boolean; creditsFrom: string | null;
  /** Agents with runs but no minutes figure yet. */
  noMinutes: number;
}

/** Credits per service per day, as the adoption page saves them (Cost Management reports). */
export type CreditDays = Array<{ date: string; byService: Record<string, number> }>;

export function buildAgents(store: IAgentStore, savings: ITimeSaving[], names: Map<string, string>,
                            credits: CreditDays | null = null, serviceAgents: Record<string, string[]> = {},
                            range?: { from: string; to: string }): IAgentsView {
  const through = store.through;
  const r = through ? (range || { from: addDays(through, -27), to: through }) : null;
  const inRange = (d: string): boolean => !!r && d >= r.from && d <= r.to;
  const byId = new Map(savings.filter(x => x.agentId).map(x => [x.agentId.toLowerCase(), x]));
  // A row identified by its app's link also answers for that app's id.
  savings.forEach(x => { const app = appIdOf(x.agentId); if (app && !byId.has(app)) byId.set(app, x); });
  // Two list rows can share a name (an unnamed-apps row renamed to its app): the one filled in wins.
  const byName = new Map<string, ITimeSaving>();
  savings.forEach(x => { const k = normName(x.name), cur = byName.get(k); if (!cur || (!cur.builtBy && cur.minutes === null)) byName.set(k, x); });
  const weekStart = (i: number): string => (r ? addDays(r.to, -7 * (8 - i) + 1) : '');
  // One row per tool name: an app and an agent of the same name (an app that replaced an agent)
  // are one tool. The name an admin gave a tool in the list wins (for apps logged without a name).
  const groups = new Map<string, { keys: string[]; name: string; sv: ITimeSaving | undefined; app: boolean }>();
  Object.keys(store.agents).forEach(key => {
    const a = store.agents[key];
    const svById = a.id ? byId.get(a.id.toLowerCase()) : undefined;
    const name = baseName(svById?.name || a.name || key);
    const g = normName(name) || key;
    const sv = byName.get(normName(name)) || svById || byName.get(normName(a.name));
    const cur = groups.get(g);
    const isApp = key.indexOf('app:') === 0;
    if (!cur) { groups.set(g, { keys: [key], name, sv, app: isApp }); return; }
    cur.keys.push(key);
    cur.app = cur.app || isApp;
    if (!cur.sv) cur.sv = sv;
    if (!isApp) cur.name = name;   // the agent's spelling over the app's
  });
  const all = Array.from(groups.entries()).map(([g, grp]) => {
    const sv = grp.sv;
    const a = { name: grp.name };
    let runsR = 0, runsAll = 0;
    let last: string | null = null;
    const weekly = [0, 0, 0, 0, 0, 0, 0, 0];
    const users = new Map<string, { runsR: number; runsAll: number }>();
    Object.keys(store.days).forEach(d => {
      const people: Record<string, number> = {};
      grp.keys.forEach(k => { const p = store.days[d][k]; if (p) Object.keys(p).forEach(u => { people[u] = (people[u] || 0) + p[u]; }); });
      if (!Object.keys(people).length) return;
      Object.keys(people).forEach(u => {
        const n = people[u];
        const t = users.get(u) || { runsR: 0, runsAll: 0 };
        t.runsAll += n; runsAll += n;
        if (inRange(d)) { t.runsR += n; runsR += n; }
        users.set(u, t);
      });
      if (!last || d > last) last = d;
      for (let i = 0; i < 8; i++) {
        if (r && d >= weekStart(i) && d < (i === 7 ? addDays(r.to, 1) : weekStart(i + 1))) {
          weekly[i] += Object.keys(people).reduce((t, u) => t + people[u], 0);
        }
      }
    });
    const minutes = sv && sv.minutes !== null && sv.minutes >= 0 ? sv.minutes : null;
    const service = Object.keys(serviceAgents).find(k => serviceAgents[k].indexOf(normName(a.name)) >= 0 ||
      (!!sv && serviceAgents[k].indexOf(normName(sv.name)) >= 0));
    const creditsR = service && credits && r
      ? credits.filter(d => inRange(d.date)).reduce((t, d) => t + (d.byService[service] || 0), 0)
      : null;
    const builtBy = sv?.builtBy || '';
    return {
      key: `tool:${g}`, name: a.name, builtBy, minutes, listed: !!sv, app: grp.app, microsoft: isMicrosoftTool(a.name, builtBy),
      runsR, runsAll, lastUsed: last,
      peopleR: Array.from(users.values()).filter(u => u.runsR > 0).length, peopleAll: users.size,
      savedR: minutes === null ? null : runsR * minutes, savedAll: minutes === null ? null : runsAll * minutes,
      creditsR,
      weekly,
      users: Array.from(users.entries()).map(([upn, u]) => ({ upn, name: names.get(upn) || upn, ...u }))
        .sort((x, y) => y.runsR - x.runsR || y.runsAll - x.runsAll || x.name.localeCompare(y.name))
    };
  }).filter(row => row.runsAll > 0)
    .sort((x, y) => y.runsR - x.runsR || y.runsAll - x.runsAll || x.name.localeCompare(y.name));
  const rows = all.filter(row => !row.microsoft), msRows = all.filter(row => row.microsoft);
  const peopleR = new Set<string>();
  rows.forEach(row => row.users.forEach(u => { if (u.runsR) peopleR.add(u.upn); }));
  const creditDates = (credits || []).map(d => d.date).sort();
  return {
    through, since: store.since, pending: store.pending, recountFrom: store.recountFrom, range: r, rows, msRows, apps: store.apps || null,
    runsR: rows.reduce((t, row) => t + row.runsR, 0), runsAll: rows.reduce((t, row) => t + row.runsAll, 0),
    peopleR: peopleR.size, agentsR: rows.filter(row => row.runsR > 0).length,
    savedR: rows.reduce((t, row) => t + (row.savedR || 0), 0), savedAll: rows.reduce((t, row) => t + (row.savedAll || 0), 0),
    noMinutes: rows.filter(row => row.minutes === null).length,
    hasCredits: !!credits, creditsFrom: creditDates[0] || null
  };
}
