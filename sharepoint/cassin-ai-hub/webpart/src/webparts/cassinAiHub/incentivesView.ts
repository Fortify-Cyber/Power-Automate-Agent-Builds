import { esc } from './render';
import { AWARD, RULES, quarterLabel, totals, type IStandingPerson, type IStandings } from './incentivesModel';

/** Two-digit month or day (the web part's ES2015 target has no padStart). */
const pad2 = (v: string | number): string => `0${v}`.slice(-2);

// The AI incentive program on the hub's home page: the signed-in person's standing (with their
// own dollar amounts), a leaderboard of awards for everyone (no dollar amounts, by the firm's
// choice), the agents still in their 60-day colleague-adoption window, and the rules.

const longDate = (d: string): string => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const shortDate = (d: string): string => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const monthName = (m: string): string => new Date(`${m}-15T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
const money = (v: number): string => `$${v.toLocaleString('en-US')}`;
const daysBetween = (a: string, b: string): number => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const nextMonthName = (m: string): string => { const [y, mo] = m.split('-').map(Number); return monthName(`${mo === 12 ? y + 1 : y}-${pad2(mo === 12 ? 1 : mo + 1)}`); };

export function incentives(s: IStandings | null, me: string[], today: string): string {
  if (!s) {
    return `<section class="inc"><div class="inc-head"><h2>AI incentive program</h2></div>
      <p class="inc-empty">Standings appear here after the next weekly update.</p>${rules(null)}</section>`;
  }
  const mine = s.people.find(p => me.indexOf(p.upn) >= 0) || null;
  const updated = /^\d{4}-\d{2}-\d{2}/.test(s.updatedAt) ? shortDate(s.updatedAt.slice(0, 10)) : '';
  return `<section class="inc">
    <div class="inc-head"><h2>AI incentive program</h2>
      <p>${updated ? `Updated ${updated}` : ''}${s.coveredThrough ? ` · Copilot use counted through ${shortDate(s.coveredThrough)}` : ''}</p></div>
    <div class="inc-grid">
      <div class="inc-card">${standing(s, mine, today)}</div>
      <div class="inc-card">${board(s, mine)}</div>
    </div>
    ${running(s, today)}
    ${rules(s)}
  </section>`;
}

// ---- the signed-in person: this month, their awards (with dollars), their agents
function standing(s: IStandings, p: IStandingPerson | null, today: string): string {
  if (!p) {
    return `<h3>Your standing</h3><p class="inc-muted">You're not in the standings yet. They include everyone with a Microsoft 365 Copilot licence and update weekly; if you've just been given Copilot, you'll appear after the next update.</p>`;
  }
  const m = p.month, month = monthName(s.month);
  let progress = '';
  if (m && m.required > 0) {
    const pct = Math.round(100 * m.used / m.required);
    const status = m.missed === 0
      ? `<b class="inc-ok">On track.</b> You've used Copilot on all ${m.required} working day${m.required === 1 ? '' : 's'} of ${month} so far.${m.left ? ` ${m.left} to go.` : ''}`
      : `You've used Copilot on ${m.used} of ${m.required} working days in ${month}, so ${month}'s award is out of reach. ${nextMonthName(s.month)} is a fresh start.`;
    progress = `<div class="inc-bar" role="img" aria-label="${m.used} of ${m.required} working days"><i style="width:${pct}%"></i></div><p>${status}</p>`;
  } else {
    progress = `<p class="inc-muted">${month}'s working days are counted once Microsoft's log catches up (it runs a day or two behind).</p>`;
  }
  const t = totals(p, s.quarter);
  const awards = p.awards.length
    ? `<ul class="inc-awards">${p.awards.slice().reverse().map(a => `<li><span>${esc(a.label)}</span><b>${money(a.amount)}</b></li>`).join('')}</ul>
       <p class="inc-total">${quarterLabel(s.quarter)}: <b>${money(t.quarter)}</b> · Since ${shortDate(s.programStart)}: <b>${money(t.all)}</b></p>`
    : '<p class="inc-muted">No awards yet. A month of daily Copilot use is the quickest first one.</p>';
  const agents = s.agents.filter(a => a.builderUpn === p.upn);
  const agentList = agents.length ? `<h4>Your agents</h4><ul class="inc-agents">${agents.map(a => {
    const left = Math.max(0, daysBetween(today, a.windowEnd) + 1);
    const adoption = a.adoption === 'earned' ? `<span class="inc-ok">${RULES.colleagues} colleagues reached</span>`
      : a.adoption === 'open' ? `${Math.min(a.colleagues, RULES.colleagues)} of ${RULES.colleagues} colleagues · ${left} day${left === 1 ? '' : 's'} left`
      : `Closed at ${a.colleagues} of ${RULES.colleagues} colleagues`;
    return `<li><b>${esc(a.title)}</b><span>Listed ${shortDate(a.listedOn)}${a.listing === 'limit' ? ' (over the two-a-quarter limit)' : ''} · ${adoption}${a.top.length ? ` · Top agent ${a.top.map(quarterLabel).join(', ')}` : ''}</span></li>`;
  }).join('')}</ul>` : '';
  return `<h3>Your standing</h3>
    <h4>Power user: ${month}</h4>${progress}
    <h4>Your awards</h4>${awards}
    ${agentList}`;
}

// ---- everyone: awards only, no dollar amounts
function board(s: IStandings, me: IStandingPerson | null): string {
  const rows = s.people.map(p => ({ p, t: totals(p, s.quarter), onTrack: !!p.month && p.month.required > 0 && p.month.missed === 0 }))
    .filter(r => r.p.awards.length || r.onTrack)
    .sort((a, b) => b.t.all - a.t.all || b.t.count.power - a.t.count.power || Number(b.onTrack) - Number(a.onTrack) || a.p.name.localeCompare(b.p.name));
  const onTrack = rows.filter(r => r.onTrack).length;
  const head = `<h3>Leaderboard</h3><p class="inc-muted">${onTrack ? `<b>${onTrack}</b> ${onTrack === 1 ? 'person is' : 'people are'} on track for ${monthName(s.month)}'s power-user award.` : `Use Copilot every working day this month to get on the board.`} Awards since ${shortDate(s.programStart)}.</p>`;
  if (!rows.length) return `${head}<p class="inc-muted">No awards yet. The first power-user awards are made when ${monthName(s.month)} ends.</p>`;
  const top = rows.slice(0, 15);
  const meIndex = me ? rows.findIndex(r => r.p.upn === me.upn) : -1;
  const show = meIndex >= 15 ? [...top, rows[meIndex]] : top;
  const cell = (n: number, icon: string, title: string): string => (n ? `<span class="inc-badge" title="${title}">${icon} ${n}</span>` : '<span class="inc-none">–</span>');
  return `${head}<div class="inc-scroll"><table class="inc-board"><thead><tr><th>#</th><th>Name</th>
      <th title="Months with Copilot every working day">Power months</th><th title="Agents accepted into the hub">Agents listed</th>
      <th title="Agents used by five colleagues">Adoptions</th><th title="Top agent of the quarter">Top agent</th><th title="On track this month">${monthName(s.month)}</th></tr></thead>
    <tbody>${show.map(r => {
      const rank = rows.indexOf(r) + 1;
      return `<tr${me && r.p.upn === me.upn ? ' class="me"' : ''}><td>${rank}</td><td>${esc(r.p.name)}</td>
        <td>${cell(r.t.count.power, '★', 'Power-user months')}</td><td>${cell(r.t.count.listing, '⬆', 'Agents listed')}</td>
        <td>${cell(r.t.count.adoption, '👥', 'Colleague adoptions')}</td><td>${cell(r.t.count.top, '🏆', 'Top agent of the quarter')}</td>
        <td>${r.onTrack ? '<span class="inc-ok" title="On track">✓</span>' : '<span class="inc-none">–</span>'}</td></tr>`;
    }).join('')}</tbody></table></div>`;
}

// ---- agents still collecting colleagues
function running(s: IStandings, today: string): string {
  const open = s.agents.filter(a => a.adoption === 'open').sort((a, b) => b.colleagues - a.colleagues || a.windowEnd.localeCompare(b.windowEnd));
  if (!open.length) return '';
  return `<div class="inc-card inc-run"><h3>Agents in their first 60 days</h3>
    <p class="inc-muted">Try a colleague's agent: when ${RULES.colleagues} people each use it at least twice in its first ${RULES.windowDays} days, its builder earns the colleague adoption award.</p>
    <ul>${open.map(a => {
      const left = Math.max(0, daysBetween(today, a.windowEnd) + 1);
      const pct = Math.round(100 * Math.min(a.colleagues, RULES.colleagues) / RULES.colleagues);
      return `<li><div><b>${esc(a.title)}</b> <span class="inc-muted">by ${esc(a.builderName || a.builderUpn)}</span></div>
        <div class="inc-bar small"><i style="width:${pct}%"></i></div>
        <span class="inc-muted">${Math.min(a.colleagues, RULES.colleagues)} of ${RULES.colleagues} colleagues · ${left} day${left === 1 ? '' : 's'} left (to ${shortDate(a.windowEnd)})</span></li>`;
    }).join('')}</ul></div>`;
}

function rules(s: IStandings | null): string {
  return `<details class="inc-rules"><summary>How the awards work</summary><ul>
    <li><b>Power user, ${money(AWARD.power)} a month.</b> Use Copilot at least once on every working day of a calendar month (Monday to Friday; firm holidays don't count).</li>
    <li><b>Hub listing, ${money(AWARD.listing)}.</b> For each agent you build that the AI Committee accepts into the Cassin AI Hub, up to two per person per quarter.</li>
    <li><b>Colleague adoption, ${money(AWARD.adoption)}.</b> Once per agent, when at least ${RULES.colleagues} colleagues (not counting you) each use your hub agent at least twice within ${RULES.windowDays} days of its listing.</li>
    <li><b>Top agent of the quarter, ${money(AWARD.top)}.</b> The agent the AI Committee picks as the most valuable to the firm each quarter. Committee members don't vote on their own agents.</li>
  </ul><p class="inc-muted">Copilot use comes from Microsoft 365's own record of Copilot activity (any Copilot app or agent counts), by New York date. It runs a day or two behind and the standings update weekly.${s ? ` The program started ${longDate(s.programStart)}.` : ''} The board shows awards only; your own card shows your amounts.</p></details>`;
}
