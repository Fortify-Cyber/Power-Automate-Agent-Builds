import { firmDay } from './agentsModel';
import { quarterOf } from './incentivesModel';

/**
 * Upvotes ("Useful") on prompts and agents, and the rankings built from them: the home page's
 * "Most useful right now" board, the Prompt Library's Most useful sort and the contributors
 * leaderboard. Pure functions, so they can be tested without SharePoint.
 *
 * A vote is one row in the Hub Votes list: its Title is the key of what was voted for
 * ("prompt:12", "tip:5", "agent:3") and SharePoint records who added it and when. Taking a vote
 * back deletes the row. Everyone can read the list; people can only change their own rows.
 * Counts are one per person per item, so an extra row added outside the page counts for nothing.
 */

export type VoteKind = 'prompt' | 'tip' | 'agent';
export type BoardSort = 'month' | 'all' | 'new';

export interface IVote {
  /** The list item's id, used to take the vote back. */
  id: number;
  key: string;
  /** The voter's site user id. */
  voter: number;
  /** When the vote was cast (ISO). */
  at: string;
}

/** Votes for one item: everyone's, the last 30 days', and the signed-in person's own (its row id). */
export interface ITally { all: number; recent: number; mine: number | null }

/** Something people can vote for, as the board and the leaderboard see it. */
export interface IVoteItem {
  key: string; kind: VoteKind; title: string;
  /** The prompt's category, for the board's chip. */
  category?: string;
  /** Who gets the credit, by name, or '' when it isn't a person (starter set, tips, the working group). */
  credit: string;
  /** The site user id of the person credited, when known (who submitted the prompt, the agent's builder). */
  creditId?: number;
  /** Where it came from, shown on the board when nobody is credited, e.g. "Friday Tip, Oct 2". */
  source?: string;
  /** When it was added (ISO), for New. */
  created: string;
  /** Picked by hand; fills the board while there are few votes. */
  featured?: boolean;
  /** Agents: colleagues' runs this quarter, from the incentive standings. */
  runs?: number;
}

export const RECENT_DAYS = 30;
export const NEW_DAYS = 14;
export const BOARD_SIZE = 8;

export const voteKey = (kind: VoteKind, id: number): string => `${kind}:${id}`;
export const isVoteKey = (k: string): boolean => /^(prompt|tip|agent):\d+$/.test(k);

// Names that stand for a group or a source rather than a person: no credit, no leaderboard place.
const NOT_A_PERSON = /starter set|friday tip|ai working group|working group|fortify|ai committee/i;
export const creditName = (name: string | null | undefined): string => {
  const n = String(name || '').trim();
  return n && !NOT_A_PERSON.test(n) ? n : '';
};

/** True when the signed-in person is the one credited, so they can't vote for it. */
export function isOwn(item: IVoteItem, me: { id: number; name: string }): boolean {
  if (item.creditId && item.creditId === me.id) return true;
  return !!item.credit && !!me.name && item.credit.toLowerCase() === me.name.toLowerCase();
}

/**
 * One tally per key. Each person counts once per item (their earliest vote), and a vote from the
 * person credited for an item doesn't count for it. `now` is ISO; "recent" is the last 30 days.
 */
export function tally(votes: IVote[], meId: number, now: string, items?: IVoteItem[]): Map<string, ITally> {
  const owner = new Map<string, number>();
  (items || []).forEach(i => { if (i.creditId) owner.set(i.key, i.creditId); });
  const since = Date.parse(now) - RECENT_DAYS * 864e5;
  const seen = new Set<string>();
  const out = new Map<string, ITally>();
  [...votes].sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id).forEach(v => {
    if (!isVoteKey(v.key) || owner.get(v.key) === v.voter) return;
    const who = `${v.key}|${v.voter}`;
    if (seen.has(who)) return;
    seen.add(who);
    const t = out.get(v.key) || { all: 0, recent: 0, mine: null };
    t.all++;
    if (Date.parse(v.at) >= since) t.recent++;
    if (v.voter === meId) t.mine = v.id;
    out.set(v.key, t);
  });
  return out;
}

export const NONE: ITally = { all: 0, recent: 0, mine: null };
export const tallyOf = (t: Map<string, ITally>, key: string): ITally => t.get(key) || NONE;

export const isNew = (item: IVoteItem, now: string): boolean =>
  !!item.created && Date.parse(item.created) >= Date.parse(now) - NEW_DAYS * 864e5;

/**
 * The board's order.
 * - month: votes in the last 30 days, then all votes. Items nobody voted for lately follow,
 *   featured ones first, so the board is never empty while votes come in.
 * - all: all votes, then featured.
 * - new: newest first.
 * Ties go by title.
 */
export function rank(items: IVoteItem[], t: Map<string, ITally>, sort: BoardSort): IVoteItem[] {
  const byTitle = (a: IVoteItem, b: IVoteItem): number => a.title.localeCompare(b.title);
  const f = (i: IVoteItem): number => (i.featured ? 1 : 0);
  return [...items].sort((a, b) => {
    const ta = tallyOf(t, a.key), tb = tallyOf(t, b.key);
    if (sort === 'new') return (Date.parse(b.created) || 0) - (Date.parse(a.created) || 0) || byTitle(a, b);
    if (sort === 'month') return tb.recent - ta.recent || tb.all - ta.all || f(b) - f(a) || byTitle(a, b);
    return tb.all - ta.all || f(b) - f(a) || byTitle(a, b);
  });
}

export interface IContributor { name: string; votes: number; prompts: number; agents: number; me: boolean }

/** The quarter a moment falls in, by the firm's (New York) calendar, e.g. "2027-Q1". */
export const quarterAt = (iso: string): string => quarterOf(firmDay(iso));

/**
 * Most useful contributors: votes cast this quarter (firm calendar) for the prompts and agents
 * credited to each person. People are matched by name. `me` marks the signed-in person's row;
 * their row is returned even with no votes so the page can show "You".
 */
export function contributors(items: IVoteItem[], votes: IVote[], now: string, me: { id: number; name: string }): IContributor[] {
  const q = quarterAt(now);
  const inQuarter = votes.filter(v => quarterAt(v.at) === q);
  const t = tally(inQuarter, -1, now, items);
  const people = new Map<string, IContributor>();
  items.forEach(i => {
    if (!i.credit) return;
    const k = i.credit.toLowerCase();
    const p = people.get(k) || { name: i.credit, votes: 0, prompts: 0, agents: 0, me: false };
    p.votes += tallyOf(t, i.key).all;
    if (i.kind === 'agent') p.agents++; else p.prompts++;
    if (isOwn(i, me)) p.me = true;
    people.set(k, p);
  });
  return Array.from(people.values()).sort((a, b) => b.votes - a.votes || a.name.localeCompare(b.name));
}

/** "2 prompts, 1 agent". */
export function sharedText(c: IContributor): string {
  const part = (n: number, w: string): string => (n ? `${n} ${w}${n === 1 ? '' : 's'}` : '');
  return [part(c.prompts, 'prompt'), part(c.agents, 'agent')].filter(Boolean).join(', ');
}

