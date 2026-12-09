// Copilot credits (Cowork and the other usage-billed services) for the adoption page's Credits
// tab, from Microsoft's Copilot Cost Management API (Graph beta, /copilot/costManagement).
// Pure functions, no Graph calls, so they can be checked on their own.
//
// Microsoft reports credits, not money: no prices, invoices or currency. Service usage comes
// per completed UTC day; per-person usage too (credits and sessions). Field names are taken
// from Microsoft's response examples, and read defensively since the API is a preview.

export type CreditsError = 'consent' | 'role' | 'other';

export interface ICreditDay { date: string; byService: Record<string, number> }
export interface ICreditUser {
  userId: string; credits: number; sessions: number;
  /** Days with any credits or sessions (per-person records come one day at a time). */
  activeDays?: number;
}
export interface ICreditBalance { purchased: number | null; consumed: number | null; remaining: number | null }

/** What the page reads (and saves for other admins). */
export interface ICreditsRaw {
  days: ICreditDay[]; users: ICreditUser[]; userDays: number; balance: ICreditBalance | null; error: CreditsError | null;
  /** Per-person records for each day read, so a later visit only asks Microsoft for new days. */
  userByDay?: Array<{ date: string; users: ICreditUser[] }>;
  /** Microsoft's own wording when it refused, to pass on to an administrator. */
  detail?: string;
}

type Row = Record<string, unknown>;
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return isFinite(n) ? Math.max(0, Math.min(n, 1e9)) : null;
};
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** One day's service usage records: credits per service id (lower case). */
export function parseServiceRecords(rows: Row[]): Record<string, number> {
  const out: Record<string, number> = {};
  rows.forEach(r => {
    const id = (str(r.serviceId) || str(r.id) || str(r.service)).trim();
    const q = num(r.consumedQuantity ?? r.quantity);
    if (id && q !== null) out[id.toLowerCase()] = (out[id.toLowerCase()] || 0) + q;
  });
  return out;
}

/** One day's per-person records. */
export function parseUserRecords(rows: Row[]): ICreditUser[] {
  return rows.map(r => {
    const credits = num(r.consumedQuantity ?? r.quantity) ?? 0, sessions = num(r.sessionCount) ?? 0;
    return { userId: (str(r.userId) || str(r.id)).toLowerCase(), credits, sessions, activeDays: credits > 0 || sessions > 0 ? 1 : 0 };
  }).filter(u => u.userId);
}

/** Adds up the per-person records of several days. */
export function sumUsers(days: ICreditUser[][]): ICreditUser[] {
  const m = new Map<string, ICreditUser>();
  days.forEach(d => d.forEach(u => {
    const t = m.get(u.userId) || { userId: u.userId, credits: 0, sessions: 0, activeDays: 0 };
    t.credits += u.credits; t.sessions += u.sessions; t.activeDays = (t.activeDays || 0) + (u.activeDays || 0); m.set(u.userId, t);
  }));
  return Array.from(m.values()).filter(u => u.credits > 0 || u.sessions > 0);
}

/** The tenant's credit balance, summed over its billing methods (prepaid, pay-as-you-go). */
export function parseBalance(body: unknown): ICreditBalance | null {
  const list = (body as { billingMethodBalances?: Row[] } | null)?.billingMethodBalances;
  if (!Array.isArray(list) || !list.length) return null;
  const total = (k: string): number | null => {
    const vals = list.map(b => num(b[k])).filter((v): v is number => v !== null);
    return vals.length ? vals.reduce((a, b) => a + b, 0) : null;
  };
  return { purchased: total('purchasedQuantity'), consumed: total('consumedQuantity'), remaining: total('remainingQuantity') };
}

/** The saved copy comes back from a list admins can edit: keep only well-formed values. */
export function cleanCredits(raw: unknown): ICreditsRaw | null {
  const x = raw as Partial<ICreditsRaw> | null;
  if (!x || typeof x !== 'object') return null;
  const days = (Array.isArray(x.days) ? x.days : []).filter(d => d && isDate(d.date)).map(d => {
    const byService: Record<string, number> = {};
    Object.keys(d.byService || {}).forEach(k => { const v = num((d.byService as Record<string, unknown>)[k]); if (/^[\w.-]{1,40}$/.test(k) && v !== null) byService[k.toLowerCase()] = v; });
    return { date: d.date, byService };
  });
  const users = (Array.isArray(x.users) ? x.users : []).map(u => ({ userId: str(u?.userId).toLowerCase(), credits: num(u?.credits) ?? 0, sessions: num(u?.sessions) ?? 0, activeDays: Math.min(num(u?.activeDays) ?? 0, 31) }))
    .filter(u => /^[0-9a-f-]{36}$/.test(u.userId));
  const b = x.balance as ICreditBalance | null | undefined;
  const balance = b ? { purchased: num(b.purchased), consumed: num(b.consumed), remaining: num(b.remaining) } : null;
  const error = x.error === 'consent' || x.error === 'role' || x.error === 'other' ? x.error : null;
  const cleanUser = (u: Partial<ICreditUser> | null | undefined): ICreditUser => ({ userId: str(u?.userId).toLowerCase(), credits: num(u?.credits) ?? 0, sessions: num(u?.sessions) ?? 0, activeDays: Math.min(num(u?.activeDays) ?? 0, 31) });
  const userByDay = (Array.isArray(x.userByDay) ? x.userByDay : []).filter(d => d && isDate(d.date)).slice(-100).map(d => ({
    date: d.date, users: (Array.isArray(d.users) ? d.users : []).map(cleanUser).filter(u => /^[0-9a-f-]{36}$/.test(u.userId))
  }));
  return { days, users, userDays: Math.min(num(x.userDays) ?? 0, 60), balance, error, detail: str(x.detail).slice(0, 300), userByDay };
}

// ---- cost -------------------------------------------------------------------

/** Dollars per Copilot credit, the pay-as-you-go price. Microsoft's reports give credits only,
 *  so cost on the hub is credits x this (an estimate: prepaid packs can cost less per credit). */
export const CREDIT_PRICE = 0.01;

/** Credits as dollars: cents under 100 dollars, whole dollars above. */
export function dollars(credits: number): string {
  const v = Math.max(0, credits) * CREDIT_PRICE;
  return v < 100 ? `$${v.toFixed(2)}` : `$${Math.round(v).toLocaleString('en-US')}`;
}

/** Credit services that are themselves an agent on the Agent usage page (matched by name). */
export const SERVICE_AGENTS: Record<string, string[]> = { cowork: ['copilot cowork', 'cowork'], workiq: ['work iq'] };

// ---- what the Credits tab shows ----------------------------------------------

const SERVICE_NAMES: Record<string, string> = {
  cowork: 'Cowork', workiq: 'Work IQ', code: 'Code', copilotmanagedruntime: 'Copilot Managed Runtime',
  managedruntime: 'Copilot Managed Runtime', teamsphoneagent: 'Teams Phone Agent',
  advancedworkinsharepoint: 'Advanced work in SharePoint', advancedworkinonedrive: 'Advanced work in OneDrive'
};
/** A readable name for a service id ("workIQ" → "Work IQ"; unknown ids are spaced out). */
export function serviceName(id: string): string {
  const key = id.toLowerCase().replace(/[^a-z0-9]/g, '');
  return SERVICE_NAMES[key] || id.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^./, c => c.toUpperCase());
}

export interface ICreditPerson { userId: string; upn: string | null; name: string; role: string; credits: number; sessions: number; share: number }
export interface ICreditsView {
  error: CreditsError | null;
  detail: string;
  /** Services seen, most credits first; Cowork first if present. */
  services: Array<{ id: string; name: string; last28: number }>;
  days: Array<{ date: string; byService: Record<string, number>; total: number }>;
  coworkLast28: number; coworkPrev28: number | null; allLast28: number; allPrev28: number | null;
  people: ICreditPerson[]; userDays: number; balance: ICreditBalance | null;
  hasUsage: boolean;
  /** Per-person credits for each day kept, and who each person is, for any date range. */
  userByDay: Array<{ date: string; users: ICreditUser[] }>;
  who: Record<string, { upn: string | null; name: string; role: string }>;
}

/** What the Cowork & credits tab shows for one date range. */
export interface ICreditsRange {
  from: string; to: string; dayCount: number;
  days: ICreditsView['days'];
  services: Array<{ id: string; name: string; total: number }>;
  total: number; cowork: number;
  /** The same number of days just before the range, when all of them are kept. */
  prevTotal: number | null; prevCowork: number | null;
  people: ICreditPerson[];
  /** Per-person figures cover the whole range (they're kept for fewer days than the totals). */
  peopleComplete: boolean;
}

export function creditsInRange(c: ICreditsView, from: string, to: string): ICreditsRange {
  const days = c.days.filter(d => d.date >= from && d.date <= to);
  const sum = (ds: ICreditsView['days'], k?: string): number => ds.reduce((t, d) => t + (k ? d.byService[k] || 0 : d.total), 0);
  const span = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
  const prevTo = new Date(Date.parse(from) - 864e5).toISOString().slice(0, 10);
  const prevFrom = new Date(Date.parse(from) - span * 864e5).toISOString().slice(0, 10);
  const prev = c.days.filter(d => d.date >= prevFrom && d.date <= prevTo);
  const prevKnown = !!c.days.length && c.days[0].date <= prevFrom;
  const services = c.services.map(sv => ({ id: sv.id, name: sv.name, total: sum(days, sv.id) }));
  const uDays = c.userByDay.filter(d => d.date >= from && d.date <= to);
  const users = sumUsers(uDays.map(d => d.users));
  const total = users.reduce((t, u) => t + u.credits, 0);
  const people = users.map(u => {
    const w = c.who[u.userId];
    return { userId: u.userId, upn: w?.upn || null, name: w?.name || 'Unknown person', role: w?.role || '', credits: u.credits, sessions: u.sessions,
      share: total ? Math.round(1000 * u.credits / total) / 10 : 0 };
  }).sort((a, b) => b.credits - a.credits || a.name.localeCompare(b.name));
  const firstUserDay = c.userByDay.length ? c.userByDay[0].date : null;
  return {
    from, to, dayCount: span, days, services, total: sum(days), cowork: sum(days, 'cowork'),
    prevTotal: prevKnown ? sum(prev) : null, prevCowork: prevKnown ? sum(prev, 'cowork') : null,
    people, peopleComplete: !!firstUserDay && firstUserDay <= from
  };
}

export function buildCredits(raw: ICreditsRaw | null | undefined,
                             directory: Array<{ upn: string; name: string; title: string; id?: string }>): ICreditsView | null {
  if (!raw) return null;
  const days = [...raw.days].sort((a, b) => a.date.localeCompare(b.date)).map(d => ({
    date: d.date, byService: d.byService, total: Object.keys(d.byService).reduce((t, k) => t + d.byService[k], 0)
  }));
  const last = days.slice(-28), prev = days.length > 28 ? days.slice(-56, -28) : [];
  const sum = (ds: typeof days, k?: string): number => ds.reduce((t, d) => t + (k ? d.byService[k] || 0 : d.total), 0);
  const ids = Array.from(new Set(days.reduce<string[]>((a, d) => a.concat(Object.keys(d.byService)), [])));
  const services = ids.map(id => ({ id, name: serviceName(id), last28: sum(last, id) }))
    .sort((a, b) => (a.id === 'cowork' ? -1 : b.id === 'cowork' ? 1 : b.last28 - a.last28));
  const byId = new Map(directory.filter(d => d.id).map(d => [String(d.id).toLowerCase(), d]));
  const total = raw.users.reduce((t, u) => t + u.credits, 0);
  const people = raw.users.map(u => {
    const d = byId.get(u.userId);
    return { userId: u.userId, upn: d?.upn || null, name: d?.name || 'Unknown person', role: d?.title || '', credits: u.credits, sessions: u.sessions,
      share: total ? Math.round(1000 * u.credits / total) / 10 : 0 };
  }).sort((a, b) => b.credits - a.credits || a.name.localeCompare(b.name));
  const allLast28 = sum(last);
  const userByDay = [...(raw.userByDay || [])].sort((a, b) => a.date.localeCompare(b.date));
  const who: ICreditsView['who'] = {};
  userByDay.forEach(d => d.users.forEach(u => {
    if (who[u.userId]) return;
    const e = byId.get(u.userId);
    who[u.userId] = { upn: e?.upn || null, name: e?.name || 'Unknown person', role: e?.title || '' };
  }));
  return {
    error: raw.error, detail: raw.detail || '', services, days, userByDay, who,
    coworkLast28: sum(last, 'cowork'), coworkPrev28: prev.length >= 28 ? sum(prev, 'cowork') : null,
    allLast28, allPrev28: prev.length >= 28 ? sum(prev) : null,
    people, userDays: raw.userDays, balance: raw.balance,
    hasUsage: allLast28 > 0 || people.length > 0 || !!raw.balance
  };
}
