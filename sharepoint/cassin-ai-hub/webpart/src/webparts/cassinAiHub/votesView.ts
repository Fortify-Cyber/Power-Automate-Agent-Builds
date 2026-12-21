import type { IAgent, IPrompt } from './data';
import type { VotesData } from './votesData';
import {
  BOARD_SIZE, contributors, creditName, isNew, isOwn, rank, sharedText, tally, tallyOf, voteKey, quarterAt,
  type BoardSort, type ITally, type IVote, type IVoteItem
} from './votesModel';
import { quarterLabel } from './incentivesModel';
import { esc } from './render';

export interface IMe { id: number; name: string }

// ---- Items -----------------------------------------------------------------

/** A Prompt Library prompt (or a Friday tip's prompt, which has a negative id) as a vote item. */
export function promptItem(p: IPrompt): IVoteItem {
  const tip = p.Id < 0;
  // Prompts the working group added carry a Source ("Fortify starter set", "Eric Kaden"); a
  // prompt someone submitted has none, so the credit goes to whoever submitted it.
  const byName = creditName(p.Contributor);
  const submitted = !tip && !p.Contributor;
  return {
    key: voteKey(tip ? 'tip' : 'prompt', Math.abs(p.Id)), kind: tip ? 'tip' : 'prompt', title: p.Title,
    category: p.Source && p.Category === 'From Friday Tips' ? 'Friday tip' : p.Category,
    credit: byName || (submitted ? creditName(p.AuthorName) : ''),
    creditId: submitted ? p.AuthorId : undefined,
    source: p.Source ? p.Source.label : (p.Contributor || ''),
    created: p.Created || '', featured: !!p.Featured
  };
}

/** A live agent as a vote item; `runs` comes from the incentive standings, when they have it. */
export function agentItem(a: IAgent, runs?: number): IVoteItem {
  return {
    key: voteKey('agent', a.Id), kind: 'agent', title: a.Title,
    credit: creditName(a.BuilderName), creditId: a.BuilderId || undefined,
    source: a.BuilderName || '', created: a.ListedOn || a.Created || '', runs
  };
}

// ---- Votes: the buttons and what happens on a click ---------------------------

/**
 * Holds every vote on the page and draws the ▲ buttons. A click adds or takes back the
 * signed-in person's vote, updates every button for that item at once, and saves; if the save
 * fails the button goes back and a message says so.
 */
export class Votes {
  private _t: Map<string, ITally>;
  private readonly _busy = new Set<string>();

  public constructor(private readonly _data: VotesData | null, private _votes: IVote[],
                     public readonly items: IVoteItem[], public readonly me: IMe,
                     private readonly _say: (msg: string) => void, private readonly _now: () => string = () => new Date().toISOString()) {
    this._t = tally(_votes, me.id, _now(), items);
  }

  /** Voting needs the Hub Votes list; without it the pages show no buttons. */
  public get enabled(): boolean { return !!this._data; }
  public get votes(): IVote[] { return this._votes; }
  public get tallies(): Map<string, ITally> { return this._t; }
  public of(key: string): ITally { return tallyOf(this._t, key); }

  public button(item: IVoteItem, small = false): string {
    if (!this.enabled) return '';
    const t = this.of(item.key);
    const cls = `vote${small ? ' sm' : ''}`;
    if (isOwn(item, this.me)) {
      return `<span class="${cls} own" title="Yours: you can't vote for your own" data-vote-count="${esc(item.key)}"><span class="a" aria-hidden="true">▲</span><span class="c">${t.all}</span></span>`;
    }
    return `<button type="button" class="${cls}${t.mine ? ' on' : ''}" data-vote="${esc(item.key)}" aria-pressed="${!!t.mine}"
      aria-label="${esc(`Useful: ${item.title}`)}" title="${t.mine ? 'You found this useful. Click to take your vote back.' : 'Click if this saved you time'}"><span class="a" aria-hidden="true">▲</span><span class="c">${t.all}</span></button>`;
  }

  public onClick(e: Event, root: HTMLElement): boolean {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-vote]');
    if (!btn || !this._data) return false;
    const key = btn.getAttribute('data-vote') || '';
    if (this._busy.has(key)) return true;
    this._busy.add(key);
    const before = this._votes;
    const mine = this.of(key).mine;
    const data = this._data;
    let save: Promise<void>;
    if (mine) {
      this._set(before.filter(v => v.id !== mine && !(v.key === key && v.voter === this.me.id)), root, key);
      save = data.remove(mine);
    } else {
      const temp: IVote = { id: -Date.now(), key, voter: this.me.id, at: this._now() };
      this._set([...before, temp], root, key);
      save = data.add(key).then(saved => {
        this._set(this._votes.map(v => (v.id === temp.id ? saved : v)), root, key);
      });
    }
    save.catch(err => {
      console.error('Cassin AI Hub votes', err);
      this._set(before, root, key);
      this._say("Couldn't save your vote. Refresh the page and try again.");
    }).then(() => this._busy.delete(key), () => this._busy.delete(key));
    return true;
  }

  private _set(votes: IVote[], root: HTMLElement, key: string): void {
    this._votes = votes;
    this._t = tally(votes, this.me.id, this._now(), this.items);
    const t = this.of(key);
    root.querySelectorAll<HTMLElement>(`[data-vote="${key}"], [data-vote-count="${key}"]`).forEach(b => {
      if (b.hasAttribute('data-vote')) {
        b.classList.toggle('on', !!t.mine);
        b.setAttribute('aria-pressed', String(!!t.mine));
        b.title = t.mine ? 'You found this useful. Click to take your vote back.' : 'Click if this saved you time';
      }
      const c = b.querySelector('.c');
      if (c) c.textContent = String(t.all);
    });
    root.querySelectorAll<HTMLElement>(`[data-recent="${key}"]`).forEach(el => {
      el.textContent = t.recent ? `+${t.recent} this month` : '';
    });
  }
}

// ---- The home page board -----------------------------------------------------

export interface IBoardLinks { library: string; agents: string; submit: string }

/** "Most useful right now": prompts and agents ranked by votes, and the contributors leaderboard. */
export class MostUsefulView {
  private _tab: 'prompts' | 'agents' = 'prompts';
  private _sort: BoardSort = 'month';

  public constructor(private readonly _votes: Votes, private readonly _prompts: IVoteItem[],
                     private readonly _agents: IVoteItem[], private readonly _links: IBoardLinks,
                     private readonly _now: () => string = () => new Date().toISOString()) {}

  public html(): string {
    const v = this._votes;
    const hint = v.enabled ? 'Click ▲ on anything that saved you time. One vote each; click again to take it back.'
      : 'Voting starts once the site is updated. Until then these are the AI Working Group\'s picks.';
    return `<div class="mu" data-mu>
      <div class="mu-head"><h2>Most useful right now</h2><p>${esc(hint)}</p></div>
      <div class="mu-grid">
        <div class="mu-card">
          <div class="mu-bar">
            <div class="mu-tabs" role="tablist">${this._tabBtn('prompts', 'Prompts')}${this._tabBtn('agents', 'Agents')}</div>
            <div class="mu-sorts" role="group" aria-label="Order">${this._sortBtn('month', 'Popular this month')}${this._sortBtn('all', 'All time')}${this._sortBtn('new', 'New')}</div>
          </div>
          <div data-mu-list>${this._list()}</div>
        </div>
        ${this._leaders()}
      </div></div>`;
  }

  public onClick(e: Event, root: HTMLElement): boolean {
    const t = e.target as HTMLElement;
    const tab = t.closest<HTMLElement>('[data-mu-tab]');
    const sort = t.closest<HTMLElement>('[data-mu-sort]');
    if (!tab && !sort) return false;
    if (tab) this._tab = tab.getAttribute('data-mu-tab') === 'agents' ? 'agents' : 'prompts';
    if (sort) this._sort = (sort.getAttribute('data-mu-sort') as BoardSort) || 'month';
    root.querySelectorAll<HTMLElement>('[data-mu-tab]').forEach(b => {
      const on = b.getAttribute('data-mu-tab') === this._tab;
      b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on));
    });
    root.querySelectorAll<HTMLElement>('[data-mu-sort]').forEach(b => {
      const on = b.getAttribute('data-mu-sort') === this._sort;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
    });
    const list = root.querySelector('[data-mu-list]');
    if (list) list.innerHTML = this._list();
    return true;
  }

  private _tabBtn(k: 'prompts' | 'agents', label: string): string {
    const on = this._tab === k;
    return `<button type="button" role="tab" class="${on ? 'on' : ''}" data-mu-tab="${k}" aria-selected="${on}">${label}</button>`;
  }

  private _sortBtn(k: BoardSort, label: string): string {
    const on = this._sort === k;
    return `<button type="button" class="${on ? 'on' : ''}" data-mu-sort="${k}" aria-pressed="${on}">${label}</button>`;
  }

  private _list(): string {
    const agents = this._tab === 'agents';
    const items = agents ? this._agents : this._prompts;
    if (!items.length) return `<div class="empty">${agents ? 'No agents listed yet.' : 'No prompts yet.'}</div>`;
    const v = this._votes, now = this._now();
    const rows = rank(items, v.tallies, this._sort).slice(0, BOARD_SIZE).map((i, n) => {
      const t = v.of(i.key);
      const href = agents ? this._links.agents : `${this._links.library}?q=${encodeURIComponent(i.title)}`;
      const bits = [
        isNew(i, now) ? '<span class="chip new">New</span>' : '',
        !agents && i.category ? `<span class="chip">${esc(i.category)}</span>` : '',
        agents && i.runs ? `<span>${i.runs} colleague run${i.runs === 1 ? '' : 's'} this quarter</span>` : '',
        i.credit ? `<span>${agents ? 'built by' : 'shared by'} ${esc(i.credit)}</span>` : (!agents && i.source ? `<span>${esc(i.source)}</span>` : ''),
        `<span class="up" data-recent="${esc(i.key)}">${t.recent ? `+${t.recent} this month` : ''}</span>`
      ].filter(Boolean).join('');
      return `<li class="mu-row"><span class="mu-rank">${n + 1}</span>${v.button(i)}
        <div class="mu-t"><a href="${esc(href)}">${esc(i.title)}</a><div class="mu-m">${bits}</div></div></li>`;
    }).join('');
    const more = agents ? `<a class="mu-more" href="${esc(this._links.agents)}">See all agents on Agents &amp; Tools →</a>`
      : `<a class="mu-more" href="${esc(`${this._links.library}?sort=useful`)}">See all ${items.length} prompts, sorted by most useful →</a>`;
    return `<ol class="mu-list">${rows}</ol>${more}`;
  }

  private _leaders(): string {
    const v = this._votes;
    if (!v.enabled) return '';
    const now = this._now();
    const all = contributors([...this._prompts, ...this._agents], v.votes, now, v.me);
    const ranked = all.filter(c => c.votes > 0);
    const top = ranked.slice(0, 5);
    const mine = all.find(c => c.me);
    const rows = top.map((c, i) => `<li class="${c.me ? 'me' : ''}"><span class="n">${i + 1}</span>
      <span><b>${esc(c.name)}</b><span class="w">${esc(sharedText(c))}</span></span><span class="v">▲ ${c.votes}</span></li>`).join('');
    let you = '';
    if (!mine) you = `You haven't shared anything yet. <a href="${esc(this._links.submit)}">Share a prompt →</a>`;
    else if (!top.some(c => c.me)) you = `You: ▲ ${mine.votes} this quarter for ${esc(sharedText(mine))}.`;
    return `<div class="mu-card mu-lb">
      <h4>Most useful contributors</h4>
      <p class="s">Votes this quarter (${esc(quarterLabel(quarterAt(now)))}) on the prompts and agents people shared. AI Working Group and Fortify entries aren't counted.</p>
      ${rows ? `<ol>${rows}</ol>` : '<p class="mu-none">No votes yet this quarter. Click ▲ on a prompt or agent that saved you time.</p>'}
      ${you ? `<div class="you">${you}</div>` : ''}
      <p class="how">Votes count once per person, and you can't vote for your own.</p></div>`;
  }
}
