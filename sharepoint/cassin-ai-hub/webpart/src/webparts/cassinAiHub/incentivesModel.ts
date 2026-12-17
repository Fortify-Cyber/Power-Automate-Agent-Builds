// The AI incentive program (launched December 2026): who has earned what, and where everyone
// stands this month. Pure functions over the Agent usage counts (agentsModel) and the hub's
// lists, so the rules can be checked on their own.
//
//  - Power user: $10 for each calendar month in which someone used Copilot at least once on
//    every working day (Monday to Friday, firm holidays excepted). "Used Copilot" is any
//    Copilot interaction in Microsoft Purview's audit log that day (New York time).
//  - Hub listing: $25 for each agent someone builds that the AI Committee accepts into the hub
//    (AI Agents list: Builder and Listed on), up to two per person per calendar quarter.
//  - Colleague adoption: $100, once per agent, when at least five colleagues (not the
//    builder) each use the agent at least twice within 60 days of its listing.
//  - Top agent of the quarter: $250 for the agent the AI Committee picks (AI Agents list: Top
//    agent of quarter, e.g. "2026 Q4").
//
// The standings are saved to a list everyone can read and shown on the hub's home page, so
// they hold only what the leaderboard shows: per person, this month's working-day counts and
// the awards earned. No dates of use, prompts or content.

import { addDays, normName, type IAgentStore } from './agentsModel';
import type { IAdoption } from './adoptionModel';

/** Two-digit month or day (the web part's ES2015 target has no padStart). */
const pad2 = (v: string | number): string => `0${v}`.slice(-2);

export const AWARD = { power: 10, listing: 25, adoption: 100, top: 250 } as const;
export const RULES = { colleagues: 5, uses: 2, windowDays: 60, listingsPerQuarter: 2 } as const;

export type AwardKind = keyof typeof AWARD;
export interface IAward { kind: AwardKind; amount: number; label: string; date: string; quarter: string }

/** An agent in the hub's AI Agents list, as the incentive program reads it. */
export interface IHubAgent {
  title: string;
  /** The agent's name as Microsoft logs it, when it differs from the hub title. */
  msName: string;
  builderUpn: string; builderName: string;
  /** When the AI Committee accepted it into the hub (YYYY-MM-DD). */
  listedOn: string | null;
  /** Quarters it was picked as top agent, e.g. ["2026-Q4"]. */
  topQuarters: string[];
}

export interface IStandingPerson {
  upn: string; name: string;
  /** This month's power-user progress: working days so far, days with Copilot use, days missed. */
  month: { required: number; used: number; missed: number; left: number } | null;
  awards: IAward[];
}
export interface IStandingAgent {
  title: string; builderUpn: string; builderName: string; listedOn: string;
  listing: 'earned' | 'limit';
  /** Colleagues who used it at least twice in its first 60 days, and the outcome. */
  colleagues: number; windowEnd: string; adoption: 'earned' | 'open' | 'closed';
  top: string[];
}
export interface IStandings {
  v: 1; updatedAt: string; programStart: string;
  /** Firm days with complete Copilot use data. */
  coveredFrom: string | null; coveredThrough: string | null;
  month: string; monthWorkDays: number; monthWorkDaysLeft: number; quarter: string;
  people: IStandingPerson[]; agents: IStandingAgent[];
}

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
export const quarterOf = (d: string): string => `${d.slice(0, 4)}-Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;
export const quarterLabel = (q: string): string => { const m = /^(\d{4})-Q([1-4])$/.exec(q); return m ? `Q${m[2]} ${m[1]}` : q; };
const quarterEnd = (q: string): string => {
  const m = /^(\d{4})-Q([1-4])$/.exec(q) as RegExpExecArray;
  const endMonth = Number(m[2]) * 3;
  return addDays(`${endMonth === 12 ? Number(m[1]) + 1 : m[1]}-${pad2(endMonth === 12 ? 1 : endMonth + 1)}-01`, -1);
};
const monthEnd = (m: string): string => { const [y, mo] = m.split('-').map(Number); return addDays(`${mo === 12 ? y + 1 : y}-${pad2(mo === 12 ? 1 : mo + 1)}-01`, -1); };
const monthName = (m: string): string => new Date(`${m}-15T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const isWeekday = (d: string): boolean => { const w = new Date(`${d}T00:00:00Z`).getUTCDay(); return w !== 0 && w !== 6; };
/** "2026 Q4", "Q4 2026", "2026-Q4" → "2026-Q4". */
export function parseQuarter(v: string): string | null {
  const a = /(\d{4})\s*-?\s*Q\s*([1-4])/i.exec(v) || /Q\s*([1-4])\s*-?\s*(\d{4})/i.exec(v);
  if (!a) return null;
  return /^\d{4}$/.test(a[1]) ? `${a[1]}-Q${a[2]}` : `${a[2]}-Q${a[1]}`;
}

export interface IIncentiveInput {
  store: IAgentStore;
  /** Everyone in the program (Copilot-licensed staff), with names. */
  people: Array<{ upn: string; name: string }>;
  agents: IHubAgent[];
  programStart: string;
  holidays: string[];
  /** Today, as a firm day (New York). */
  today: string;
}

export function buildStandings(input: IIncentiveInput): IStandings {
  const { store, programStart } = input;
  const holidays = new Set(input.holidays.filter(isDate));
  const workDay = (d: string): boolean => isWeekday(d) && !holidays.has(d);
  // The audit searches cover whole UTC days; a New York day runs into the next UTC day, so
  // the last searched day's evening isn't in yet: complete firm days end the day before.
  const coveredFrom = store.since;
  const coveredThrough = store.through ? addDays(store.through, -1) : null;
  const usersOn = (d: string): Set<string> => new Set((store.active[d] || []).map(i => store.users[i]));

  const people = new Map<string, IStandingPerson>();
  const person = (upn: string, name: string): IStandingPerson => {
    const k = upn.toLowerCase();
    let p = people.get(k);
    if (!p) { p = { upn: k, name: name || k, month: null, awards: [] }; people.set(k, p); }
    if (name && p.name === k) p.name = name;
    return p;
  };
  input.people.forEach(p => person(p.upn, p.name));

  // ---- power user: each month from the program start
  const thisMonth = input.today.slice(0, 7);
  let monthWorkDays = 0, monthWorkDaysLeft = 0;
  for (let m = programStart.slice(0, 7); m <= thisMonth; m = addDays(`${monthEnd(m)}`, 1).slice(0, 7)) {
    const from = `${m}-01` < programStart ? programStart : `${m}-01`;
    const end = monthEnd(m);
    const known = !!coveredFrom && !!coveredThrough && coveredFrom <= from;
    const upTo = coveredThrough && coveredThrough < end ? coveredThrough : end;
    const days: string[] = [];
    if (known) for (let d = from; d <= upTo; d = addDays(d, 1)) if (workDay(d)) days.push(d);
    const complete = known && !!coveredThrough && end <= coveredThrough;
    const daySets = days.map(usersOn);
    const usedBy = (upn: string): number => daySets.filter(set => set.has(upn)).length;
    if (complete && days.length) {
      people.forEach(p => {
        if (usedBy(p.upn) === days.length) p.awards.push({ kind: 'power', amount: AWARD.power, label: `Power user, ${monthName(m)}`, date: end, quarter: quarterOf(end) });
      });
    }
    if (m === thisMonth) {
      monthWorkDays = days.length;
      for (let d = addDays(upTo, 1) > from ? addDays(upTo, 1) : from; d <= end; d = addDays(d, 1)) if (workDay(d)) monthWorkDaysLeft++;
      people.forEach(p => { const used = usedBy(p.upn); p.month = { required: days.length, used, missed: days.length - used, left: monthWorkDaysLeft }; });
    }
  }

  // ---- agents: listing, colleague adoption, top agent
  const keyFor = (a: IHubAgent): string[] => {
    const want = new Set([normName(a.msName || ''), normName(a.title)].filter(Boolean));
    return Object.keys(store.agents).filter(k => want.has(normName(store.agents[k].name)));
  };
  const listed = input.agents.filter(a => a.builderUpn && isDate(a.listedOn) && (a.listedOn as string) >= programStart)
    .sort((x, y) => (x.listedOn as string).localeCompare(y.listedOn as string) || x.title.localeCompare(y.title));
  const perQuarter = new Map<string, number>();
  const agents: IStandingAgent[] = listed.map(a => {
    const on = a.listedOn as string, builder = a.builderUpn.toLowerCase();
    const owner = person(builder, a.builderName);
    const q = quarterOf(on), slot = `${builder}|${q}`;
    const n = (perQuarter.get(slot) || 0) + 1;
    perQuarter.set(slot, n);
    const listing: IStandingAgent['listing'] = n <= RULES.listingsPerQuarter ? 'earned' : 'limit';
    if (listing === 'earned') owner.awards.push({ kind: 'listing', amount: AWARD.listing, label: `Listed on the hub: ${a.title}`, date: on, quarter: q });

    // Colleagues using it at least twice within 60 days of listing (the builder doesn't count).
    const windowEnd = addDays(on, RULES.windowDays - 1);
    const keys = keyFor(a);
    const runs = new Map<string, number>();
    let reached: string | null = null;
    for (let d = on; d <= windowEnd && !reached; d = addDays(d, 1)) {
      keys.forEach(k => {
        const day = (store.days[d] || {})[k];
        if (day) Object.keys(day).forEach(u => { if (u !== builder) runs.set(u, (runs.get(u) || 0) + day[u]); });
      });
      if (Array.from(runs.values()).filter(v => v >= RULES.uses).length >= RULES.colleagues) reached = d;
    }
    const colleagues = Array.from(runs.values()).filter(v => v >= RULES.uses).length;
    if (reached) owner.awards.push({ kind: 'adoption', amount: AWARD.adoption, label: `${RULES.colleagues} colleagues using ${a.title}`, date: reached, quarter: quarterOf(reached) });
    const adoption: IStandingAgent['adoption'] = reached ? 'earned' : (coveredThrough && coveredThrough >= windowEnd ? 'closed' : 'open');

    const top = a.topQuarters.filter(tq => tq >= quarterOf(programStart));
    top.forEach(tq => owner.awards.push({ kind: 'top', amount: AWARD.top, label: `Top agent of ${quarterLabel(tq)}: ${a.title}`, date: quarterEnd(tq), quarter: tq }));
    return { title: a.title, builderUpn: builder, builderName: owner.name, listedOn: on, listing, colleagues: Math.min(colleagues, 99), windowEnd, adoption, top };
  });

  people.forEach(p => p.awards.sort((x, y) => x.date.localeCompare(y.date)));
  return {
    v: 1, updatedAt: new Date().toISOString(), programStart, coveredFrom, coveredThrough,
    month: thisMonth, monthWorkDays, monthWorkDaysLeft, quarter: quarterOf(input.today),
    people: Array.from(people.values()), agents
  };
}

/** Totals for one person: everything, and the current quarter. */
export function totals(p: IStandingPerson, quarter: string): { all: number; quarter: number; count: Record<AwardKind, number> } {
  const count: Record<AwardKind, number> = { power: 0, listing: 0, adoption: 0, top: 0 };
  let all = 0, q = 0;
  p.awards.forEach(a => { count[a.kind]++; all += a.amount; if (a.quarter === quarter) q += a.amount; });
  return { all, quarter: q, count };
}

// ---- the Copilot leaderboard ------------------------------------------------------

/** Everyone's Copilot use over the last 28 days, from Microsoft's usage report (the same as the
 *  Copilot adoption page). Saved for the home page when AI Admin opens Copilot adoption.
 *  Only people with some use are included. */
export interface IUsageBoard {
  v: 1; savedAt: string;
  /** Microsoft's data is up to this day. */
  refresh: string | null;
  people: Array<{ upn: string; name: string; stage: number | null; days: number | null; prompts: number | null; via: boolean }>;
}

export function makeUsageBoard(m: IAdoption): IUsageBoard {
  return {
    v: 1, savedAt: new Date().toISOString(), refresh: m.refresh,
    people: m.people.filter(p => (p.days || 0) > 0 || (p.prompts || 0) > 0 || p.credits !== null)
      .map(p => ({ upn: p.upn.toLowerCase(), name: p.name, stage: p.stage, days: p.days, prompts: p.prompts, via: p.viaCredits }))
  };
}

export function cleanUsageBoard(raw: unknown): IUsageBoard | null {
  const x = raw as Partial<IUsageBoard> | null;
  if (!x || x.v !== 1 || !Array.isArray(x.people)) return null;
  const n = (v: unknown, max: number): number | null => { const k = Number(v); return v === null || v === undefined || !isFinite(k) || k < 0 ? null : Math.min(Math.round(k), max); };
  return {
    v: 1, savedAt: typeof x.savedAt === 'string' ? x.savedAt.slice(0, 40) : '', refresh: isDate(x.refresh) ? x.refresh : null,
    people: x.people.slice(0, 2000).filter(p => p && typeof p.upn === 'string').map(p => ({
      upn: String(p.upn).toLowerCase().slice(0, 200), name: typeof p.name === 'string' ? p.name.slice(0, 200) : String(p.upn),
      stage: n(p.stage, 4), days: n(p.days, 31), prompts: n(p.prompts, 1e6), via: p.via === true
    }))
  };
}

/** The saved standings come from a list admins can edit: keep only well-formed values. */
export function cleanStandings(raw: unknown): IStandings | null {
  const x = raw as Partial<IStandings> | null;
  if (!x || x.v !== 1 || !isDate(x.programStart)) return null;
  const str = (v: unknown, max = 200): string => (typeof v === 'string' ? v.slice(0, max) : '');
  const num = (v: unknown): number => { const n = Number(v); return isFinite(n) && n >= 0 ? Math.min(Math.round(n), 100000) : 0; };
  const kinds = Object.keys(AWARD);
  const people = (Array.isArray(x.people) ? x.people : []).slice(0, 2000).map(p => ({
    upn: str(p?.upn).toLowerCase(), name: str(p?.name),
    month: p?.month ? { required: num(p.month.required), used: num(p.month.used), missed: num(p.month.missed), left: num(p.month.left) } : null,
    awards: (Array.isArray(p?.awards) ? p.awards : []).filter(a => a && kinds.indexOf(a.kind) >= 0 && isDate(a.date)).slice(0, 500).map(a => ({
      kind: a.kind, amount: AWARD[a.kind as AwardKind], label: str(a.label), date: a.date, quarter: /^\d{4}-Q[1-4]$/.test(a.quarter) ? a.quarter : quarterOf(a.date)
    }))
  })).filter(p => p.upn);
  const agents = (Array.isArray(x.agents) ? x.agents : []).slice(0, 500).filter(a => a && isDate(a.listedOn)).map(a => ({
    title: str(a.title), builderUpn: str(a.builderUpn).toLowerCase(), builderName: str(a.builderName), listedOn: a.listedOn,
    listing: a.listing === 'limit' ? 'limit' as const : 'earned' as const,
    colleagues: num(a.colleagues), windowEnd: isDate(a.windowEnd) ? a.windowEnd : addDays(a.listedOn, RULES.windowDays - 1),
    adoption: a.adoption === 'earned' || a.adoption === 'closed' ? a.adoption : 'open' as const,
    top: (Array.isArray(a.top) ? a.top : []).filter(q => /^\d{4}-Q[1-4]$/.test(q))
  }));
  return {
    v: 1, updatedAt: str(x.updatedAt, 40), programStart: x.programStart,
    coveredFrom: isDate(x.coveredFrom) ? x.coveredFrom : null, coveredThrough: isDate(x.coveredThrough) ? x.coveredThrough : null,
    month: /^\d{4}-\d{2}$/.test(String(x.month)) ? String(x.month) : x.programStart.slice(0, 7),
    monthWorkDays: num(x.monthWorkDays), monthWorkDaysLeft: num(x.monthWorkDaysLeft),
    quarter: /^\d{4}-Q[1-4]$/.test(String(x.quarter)) ? String(x.quarter) : quarterOf(x.programStart),
    people, agents
  };
}
