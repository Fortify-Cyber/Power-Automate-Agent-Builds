// What building tools costs, per person and tool, from Power Platform's Copilot credit reports.
// Pure functions, so they can be checked on their own.
//
// The figures come from two exports of the Power Platform admin center (Licensing → Copilot
// Studio → Summary → Download report): "user" (credits per person and tool) and "agent" (credits
// per tool and feature). The user export doesn't say what the credits were for and the agent
// export doesn't say who, so they're joined on the tool's id. Seen in Cassin's exports of
// December 2026:
//  - building an app (App Builder / Copilot Studio) is feature "AppStudio";
//  - building and testing an agent is channel "pva-studio" (Copilot Studio's own editor);
//  - people with a Microsoft 365 Copilot license use tools at no charge ("non-billed").
// Microsoft gives credits, not money; cost is credits x CREDIT_PRICE.

export type CostKind = 'app' | 'agent' | 'use';
export interface ICostTool { id: string; name: string; billed: number; app: number; agent: number; free: number }
export interface ICostUse { email: string; toolId: string; billed: number; used: number }
/** What's saved for the page: the last export, and the names admins gave unnamed tools. */
export interface ICostReport {
  through: string; days: number; tools: ICostTool[]; uses: ICostUse[]; names: Record<string, string>;
  /** The two exports' charged credits don't agree (downloaded at different times, say). */
  mismatch: boolean;
}

export interface ICostRow { email: string; toolId: string; tool: string; unnamed: boolean; kind: CostKind; credits: number }
export interface ICostPerson { email: string; credits: number; rows: ICostRow[] }
export interface ICostView {
  build: number; people: ICostPerson[]; tools: number;
  /** People in the report who weren't charged for building anything. */
  others: number;
  /** Charged everyday use, and use that isn't charged (per tool). */
  use: ICostRow[]; useTotal: number;
  free: Array<{ toolId: string; tool: string; unnamed: boolean; credits: number; people: number }>; freeTotal: number;
}

/** Rows of a CSV file, as objects keyed by the header (quotes, commas and line breaks handled). */
export function parseCsv(text: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = ''; rows.push(row); row = [];
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const head = (rows.shift() || []).map(h => h.trim().toLowerCase());
  return rows.filter(r => r.some(c => c.trim())).map(r => {
    const o: Record<string, string> = {};
    head.forEach((h, i) => { o[h] = (r[i] || '').trim(); });
    return o;
  });
}

const amount = (v: unknown): number => {
  const x = typeof v === 'number' ? v : Number(String(v ?? '').replace(/,/g, '') || NaN);
  return isFinite(x) ? Math.max(0, Math.min(x, 1e10)) : NaN;
};
const has = (r: Record<string, string> | undefined, ...cols: string[]): boolean => !!r && cols.every(c => c in r);
const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);

/** Reads the two exports, in either order. Throws a message for the person uploading them. */
export function readCostFiles(files: Array<{ name: string; text: string; date: string }>, names: Record<string, string>): ICostReport {
  const parsed = files.map(f => ({ ...f, rows: parseCsv(f.text) }));
  const users = parsed.filter(f => has(f.rows[0], 'user email', 'agent id', 'billable credit used', 'credits used'))[0];
  const agents = parsed.filter(f => has(f.rows[0], 'agent id', 'ai feature/billable feature', 'billed credit', 'non-billed credit', 'channel'))[0];
  if (!users || !agents) {
    throw new Error(`${users ? 'The agent report is' : agents ? 'The user report is' : 'Both reports are'} missing, or its columns have changed. Choose the user and agent CSV files together.`);
  }
  const num = (v: string, file: string): number => {
    const x = amount(v);
    if (isNaN(x)) throw new Error(`"${file}" has a credit amount that isn't a number, so nothing was saved.`);
    return x;
  };
  const tools = new Map<string, ICostTool>();
  agents.rows.forEach(r => {
    const id = r['agent id'].toLowerCase(), billed = num(r['billed credit'], agents.name);
    const t = tools.get(id) || { id, name: r['agent name'] || id, billed: 0, app: 0, agent: 0, free: 0 };
    t.billed += billed;
    t.free += num(r['non-billed credit'], agents.name);
    if (/^appstudio$/i.test(r['ai feature/billable feature'])) t.app += billed;
    else if (/^pva-studio$/i.test(r.channel)) t.agent += billed;
    tools.set(id, t);
  });
  const uses = users.rows.map(r => {
    const toolId = r['agent id'].toLowerCase();
    if (!tools.has(toolId)) tools.set(toolId, { id: toolId, name: r['agent name'] || toolId, billed: 0, app: 0, agent: 0, free: 0 });
    return { email: (r['user email'] || r['user id'] || '').toLowerCase(), toolId, billed: num(r['billable credit used'], users.name), used: num(r['credits used'], users.name) };
  });
  const list = Array.from(tools.values());
  const a = sum(uses.map(u => u.billed)), b = sum(list.map(t => t.billed));
  // "…_MCSMessages_30.csv" (or "…_30 (1).csv"): the days covered.
  const days = Number((/_(\d{1,3})(?:\s*\(\d+\))?\.csv$/i.exec(users.name) || [])[1]) || 30;
  return { through: users.date, days, tools: list, uses, names, mismatch: Math.abs(a - b) > Math.max(1, b * 0.01) };
}

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');
/** The saved copy, keeping only well-formed values. */
export function cleanCosts(raw: unknown): ICostReport | null {
  const x = raw as Partial<ICostReport> | null;
  if (!x || typeof x !== 'object' || !/^\d{4}-\d{2}-\d{2}$/.test(String(x.through)) || !Array.isArray(x.tools) || !Array.isArray(x.uses)) return null;
  const n = (v: unknown): number => amount(v) || 0;
  const names: Record<string, string> = {};
  Object.keys(x.names || {}).forEach(k => { const v = text((x.names as Record<string, unknown>)[k], 100); if (v) names[k] = v; });
  return {
    through: String(x.through), days: n(x.days) || 30, names, mismatch: x.mismatch === true,
    tools: x.tools.filter(t => t && t.id).map(t => ({ id: text(t.id, 100), name: text(t.name, 255), billed: n(t.billed), app: n(t.app), agent: n(t.agent), free: n(t.free) })),
    uses: x.uses.filter(u => u && u.toolId).map(u => ({ email: text(u.email, 255), toolId: text(u.toolId, 100), billed: n(u.billed), used: n(u.used) }))
  };
}

/** Microsoft leaves some tools without a name: every app being built is "CopilotStudio_AppStudio",
 *  and a few have only their id. */
const isUnnamed = (t: ICostTool): boolean => !t.name || t.name.toLowerCase() === t.id || /^copilotstudio_/i.test(t.name);

export function buildCosts(r: ICostReport): ICostView {
  const byId = new Map(r.tools.map(t => [t.id, t] as [string, ICostTool]));
  const label = (id: string): { tool: string; unnamed: boolean } => {
    const t = byId.get(id), given = r.names[id];
    if (given) return { tool: given, unnamed: false };
    if (!t || isUnnamed(t)) return { tool: `${t && t.app ? 'Unnamed app' : 'Unnamed tool'} (…${id.slice(-6)})`, unnamed: true };
    return { tool: t.name, unnamed: false };
  };
  const people = new Map<string, ICostPerson>(), use: ICostRow[] = [], built = new Set<string>();
  r.uses.forEach(u => {
    if (u.billed <= 0) return;
    const t = byId.get(u.toolId) as ICostTool, l = label(u.toolId);
    // A tool charged for both building and everyday use is split in proportion: the exports
    // don't say which of a person's credits were which.
    const part = (k: number): number => (t && t.billed > 0 ? u.billed * Math.min(1, k / t.billed) : 0);
    const app = part(t ? t.app : 0), agent = part(t ? t.agent : 0), rest = u.billed - app - agent;
    const add = (kind: CostKind, credits: number): void => {
      if (credits < 0.005) return;
      const row = { email: u.email, toolId: u.toolId, ...l, kind, credits };
      if (kind === 'use') { use.push(row); return; }
      const p = people.get(u.email) || { email: u.email, credits: 0, rows: [] };
      p.credits += credits; p.rows.push(row); people.set(u.email, p); built.add(u.toolId);
    };
    add('app', app); add('agent', agent); add('use', rest);
  });
  const most = <T extends { credits: number }>(a: T, b: T): number => b.credits - a.credits;
  const list = Array.from(people.values()).sort(most);
  list.forEach(p => p.rows.sort(most));
  const free = r.tools.filter(t => t.free > 0).map(t => ({
    toolId: t.id, ...label(t.id), credits: t.free, people: new Set(r.uses.filter(u => u.toolId === t.id && u.used > u.billed).map(u => u.email)).size
  })).sort(most);
  return { build: sum(list.map(p => p.credits)), people: list, tools: built.size,
    others: new Set(r.uses.map(u => u.email).filter(e => e && !people.has(e))).size, use: use.sort(most), useTotal: sum(use.map(u => u.credits)), free, freeTotal: sum(free.map(f => f.credits)) };
}
