// The AI incentive program (effective January 1, 2027, as the managing partner announced it):
// who has earned what, and where everyone stands this month. Pure functions over the Tool usage counts (agentsModel) and the hub's
// lists, so the rules can be checked on their own.
//
//  - Power user: $10 for each calendar month in which someone used Copilot at least once on
//    every working day (Monday to Friday, firm holidays excepted). "Used Copilot" is any
//    Copilot interaction in Microsoft Purview's audit log that day (New York time).
//  - Hub listing: $25 for each agent someone builds that the AI Committee accepts into the hub
//    (AI Agents list: Builder and Listed on), up to two per person per calendar quarter.
//  - Colleague adoption: $100, once per agent, when at least five colleagues (not the
//    builder) each use the agent at least twice. Uses count from the program start; there is
//    no time limit.
//  - Top agent of the quarter: $250 for the builder of the hub agent with the most runs in the
//    quarter. The builder's own runs don't count. Awarded once the quarter's data is complete;
//    a tie pays each tied builder.
// Adoption and top agent apply to agents in the AI Agents list with a builder and a listing
// date (the only way to know whose agent it is).
//
// The standings are saved to a list everyone can read and shown on the hub's home page, so
// they hold only what the leaderboard shows: per person, this month's working-day counts and
// the awards earned. No dates of use, prompts or content.

import { addDays, normName, type IAgentStore } from './agentsModel';
import type { IAdoption } from './adoptionModel';

/** Two-digit month or day (the web part's ES2015 target has no padStart). */
const pad2 = (v: string | number): string => `0${v}`.slice(-2);

export const AWARD = { power: 10, listing: 25, adoption: 100, top: 250 } as const;
export const RULES = { colleagues: 5, uses: 2, listingsPerQuarter: 2 } as const;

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
}

export interface IStandingPerson {
  upn: string; name: string;
  /** This month's power-user progress: working days so far, days with Copilot use, days missed. */
  month: { required: number; used: number; missed: number; left: number } | null;
  awards: IAward[];
}
export interface IStandingAgent {
  title: string; builderUpn: string; builderName: string; listedOn: string;
  /** earned, over the two-a-quarter limit, or listed before the program started (no award). */
  listing: 'earned' | 'limit' | 'before';
  /** Colleagues who have used it at least twice since the program started. */
  colleagues: number; adoption: 'earned' | 'open';
  /** Quarters it was top agent, e.g. ["2027-Q1"]. */
  top: string[];
  /** Colleagues' runs (not the builder's) in the current quarter: the top agent race. */
  quarterRuns: number;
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
const quarterStart = (q: string): string => `${q.slice(0, 4)}-${pad2((Number(q.slice(6)) - 1) * 3 + 1)}-01`;
const quarterEnd = (q: string): string => {
  const m = /^(\d{4})-Q([1-4])$/.exec(q) as RegExpExecArray;
  const endMonth = Number(m[2]) * 3;
  return addDays(`${endMonth === 12 ? Number(m[1]) + 1 : m[1]}-${pad2(endMonth === 12 ? 1 : endMonth + 1)}-01`, -1);
};
const nextQuarter = (q: string): string => quarterOf(addDays(quarterEnd(q), 1));
const monthEnd = (m: string): string => { const [y, mo] = m.split('-').map(Number); return addDays(`${mo === 12 ? y + 1 : y}-${pad2(mo === 12 ? 1 : mo + 1)}-01`, -1); };
const monthName = (m: string): string => new Date(`${m}-15T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const isWeekday = (d: string): boolean => { const w = new Date(`${d}T00:00:00Z`).getUTCDay(); return w !== 0 && w !== 6; };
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

  // ---- tools: listing, colleague adoption, top tool
  // An app is counted as "<name> (app)", apart from an agent of the same name, so the hub
  // title "Deal Checklist" matches both the app and an earlier agent called that.
  const keyFor = (a: IHubAgent): string[] => {
    const want = new Set([normName(a.msName || ''), normName(a.title)].filter(Boolean));
    return Object.keys(store.agents).filter(k => {
      const name = store.agents[k].name;
      return want.has(normName(name)) || (k.indexOf('app:') === 0 && want.has(normName(name.replace(/\s*\(app\)\s*$/i, ''))));
    });
  };
  /** Colleagues' runs of an agent per person over [from, to] (the builder's own runs left out). */
  const colleagueRuns = (keys: string[], builder: string, from: string, to: string, each?: (d: string, runs: Map<string, number>) => boolean): Map<string, number> => {
    const runs = new Map<string, number>();
    for (let d = from; d <= to; d = addDays(d, 1)) {
      keys.forEach(k => {
        const day = (store.days[d] || {})[k];
        if (day) Object.keys(day).forEach(u => { if (u !== builder) runs.set(u, (runs.get(u) || 0) + day[u]); });
      });
      if (each && each(d, runs)) break;
    }
    return runs;
  };
  const sum = (m: Map<string, number>): number => Array.from(m.values()).reduce((t, v) => t + v, 0);
  const regulars = (m: Map<string, number>): number => Array.from(m.values()).filter(v => v >= RULES.uses).length;

  const hub = input.agents.filter(a => a.builderUpn && isDate(a.listedOn))
    .sort((x, y) => (x.listedOn as string).localeCompare(y.listedOn as string) || x.title.localeCompare(y.title));
  const perQuarter = new Map<string, number>();
  const thisQuarter = quarterOf(input.today);
  const counted = coveredThrough && coveredThrough >= programStart ? coveredThrough : null;
  const agents: IStandingAgent[] = hub.map(a => {
    const on = a.listedOn as string, builder = a.builderUpn.toLowerCase();
    const owner = person(builder, a.builderName);
    const keys = keyFor(a);

    // Listing: agents accepted on or after the program start, two per person per quarter.
    let listing: IStandingAgent['listing'] = 'before';
    if (on >= programStart) {
      const q = quarterOf(on), slot = `${builder}|${q}`;
      const n = (perQuarter.get(slot) || 0) + 1;
      perQuarter.set(slot, n);
      listing = n <= RULES.listingsPerQuarter ? 'earned' : 'limit';
      if (listing === 'earned') owner.awards.push({ kind: 'listing', amount: AWARD.listing, label: `Listed on the hub: ${a.title}`, date: on, quarter: q });
    }

    // Colleague adoption: five colleagues with two or more uses each, counted from the program
    // start with no time limit. Paid no earlier than the listing.
    const hit: { day: string | null } = { day: null };
    const runs = counted ? colleagueRuns(keys, builder, programStart, counted, (d, r) => {
      if (regulars(r) >= RULES.colleagues) { hit.day = d; return true; }
      return false;
    }) : new Map<string, number>();
    const colleagues = regulars(runs), reached = hit.day;
    if (reached) {
      const paid = reached < on ? on : reached;
      owner.awards.push({ kind: 'adoption', amount: AWARD.adoption, label: `${RULES.colleagues} colleagues using ${a.title}`, date: paid, quarter: quarterOf(paid) });
    }

    const qFrom = quarterStart(thisQuarter) < programStart ? programStart : quarterStart(thisQuarter);
    const quarterRuns = counted && counted >= qFrom ? sum(colleagueRuns(keys, builder, qFrom, counted)) : 0;
    return { title: a.title, builderUpn: builder, builderName: owner.name, listedOn: on, listing,
      colleagues: Math.min(colleagues, 99), adoption: reached ? 'earned' : 'open', top: [], quarterRuns };
  });

  // Top agent: each quarter whose data is complete, the most colleague runs among hub agents
  // listed by the quarter's end.
  if (counted) {
    for (let q = quarterOf(programStart); quarterEnd(q) <= counted; q = nextQuarter(q)) {
      const from = quarterStart(q) < programStart ? programStart : quarterStart(q), to = quarterEnd(q);
      const scores = hub.map((a, i) => ({ i, a, runs: (a.listedOn as string) <= to ? sum(colleagueRuns(keyFor(a), a.builderUpn.toLowerCase(), from, to)) : 0 }));
      const best = Math.max(0, ...scores.map(x => x.runs));
      if (!best) continue;
      scores.filter(x => x.runs === best).forEach(x => {
        agents[x.i].top.push(q);
        person(x.a.builderUpn, x.a.builderName).awards.push({ kind: 'top', amount: AWARD.top, label: `Top tool of ${quarterLabel(q)}: ${x.a.title} (${best} runs)`, date: to, quarter: q });
      });
    }
  }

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
    listing: a.listing === 'limit' || a.listing === 'before' ? a.listing : 'earned' as const,
    colleagues: num(a.colleagues), adoption: a.adoption === 'earned' ? 'earned' as const : 'open' as const,
    top: (Array.isArray(a.top) ? a.top : []).filter(q => /^\d{4}-Q[1-4]$/.test(q)),
    quarterRuns: num(a.quarterRuns)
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
