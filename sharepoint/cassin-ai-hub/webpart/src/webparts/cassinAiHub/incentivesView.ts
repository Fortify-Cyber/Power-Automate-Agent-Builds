import { esc } from './render';
import { AWARD, RULES, quarterLabel, totals, type IStandingPerson, type IStandings, type IUsageBoard } from './incentivesModel';
import { STAGES } from './adoptionModel';

/** Two-digit month or day (the web part's ES2015 target has no padStart). */
const pad2 = (v: string | number): string => `0${v}`.slice(-2);

// The AI incentive program on the hub's home page: the signed-in person's standing (with their
// own dollar amounts), a leaderboard of awards for everyone (no dollar amounts, by the firm's
// choice), the top agent race this quarter, agents still collecting colleagues, and the rules.

const longDate = (d: string): string => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const shortDate = (d: string): string => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const monthName = (m: string): string => new Date(`${m}-15T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
const money = (v: number): string => `$${v.toLocaleString('en-US')}`;
const runsText = (n: number): string => `${n.toLocaleString('en-US')} run${n === 1 ? '' : 's'}`;
const nextMonthName = (m: string): string => { const [y, mo] = m.split('-').map(Number); return monthName(`${mo === 12 ? y + 1 : y}-${pad2(mo === 12 ? 1 : mo + 1)}`); };

const rank = (u: IUsageBoard): IUsageBoard['people'] => [...u.people].sort((a, b) =>
  (b.days ?? -1) - (a.days ?? -1) || (b.prompts ?? -1) - (a.prompts ?? -1) || a.name.localeCompare(b.name));

const stageChip = (st: number): string => `<span class="inc-stage" style="--c:${STAGES[st].color}"><i></i>${STAGES[st].label}</span>`;

export function incentives(s: IStandings | null, u: IUsageBoard | null, me: string[], today: string): string {
  const mine = s ? s.people.find(p => me.indexOf(p.upn) >= 0) || null : null;
  const updated = s && /^\d{4}-\d{2}-\d{2}/.test(s.updatedAt) ? shortDate(s.updatedAt.slice(0, 10)) : '';
  const head = [u?.refresh ? `Copilot use up to ${shortDate(u.refresh)}` : '', updated ? `awards updated ${updated}` : ''].filter(Boolean).join(' · ');
  return `<section class="inc">
    <div class="inc-head"><h2>AI incentive program</h2>${head ? `<p>${head.charAt(0).toUpperCase() + head.slice(1)}</p>` : ''}</div>
    <div class="inc-grid">
      <div class="inc-card">${you(u, me)}${s ? standing(s, mine, today) : ''}</div>
      <div class="inc-card">${u ? usageBoard(u, me) : '<h3>Copilot leaderboard</h3><p class="inc-muted">Appears the next time AI Admin opens the Copilot adoption page.</p>'}</div>
    </div>
    ${s ? `<div class="inc-card inc-awardboard">${board(s, mine)}</div>${running(s, today)}`
      : '<p class="inc-muted inc-wait">Award standings (power-user months, tools listed, colleague adoptions) appear here after the next weekly update.</p>'}
    ${rules(s, today)}
  </section>`;
}

// ---- the signed-in person's Copilot use, last 28 days (Microsoft's usage report)
function you(u: IUsageBoard | null, me: string[]): string {
  if (!u) return '<h3>Your Copilot use</h3><p class="inc-muted">Appears the next time AI Admin opens the Copilot adoption page.</p>';
  const ranked = rank(u);
  const i = ranked.findIndex(p => me.indexOf(p.upn) >= 0);
  if (i < 0) return '<h3>Your Copilot use</h3><p class="inc-muted">No Copilot use in the last 28 days yet. Try a prompt from the Prompt Library to get on the board.</p>';
  const p = ranked[i];
  const mini = (v: string, k: string): string => `<div><div class="v">${v}</div><div class="k">${k}</div></div>`;
  return `<h3>Your Copilot use</h3><p class="inc-muted">Last 28 days</p>
    <div class="inc-mini">${mini(p.stage !== null ? stageChip(p.stage) : '–', 'Stage')}${mini(`${i + 1}<small> of ${ranked.length}</small>`, 'Rank')}
      ${mini(p.days !== null ? String(p.days) : '–', 'Active days')}${mini(p.prompts !== null ? p.prompts.toLocaleString('en-US') : '–', 'Prompts')}</div>
    ${p.stage !== null && p.stage < 4 ? `<p class="inc-muted">${nextStage(p.stage, p.days)}</p>` : p.stage === 4 ? '<p class="inc-ok">Power user: Copilot just about every working day.</p>' : ''}`;
}

function nextStage(st: number, days: number | null): string {
  const need = [1, 6, 12, 18][st];
  const more = days !== null ? need - days : 0;
  return more > 0 ? `${more} more active day${more === 1 ? '' : 's'} in a 28-day stretch reaches ${STAGES[st + 1].label} (${STAGES[st + 1].range}).` : '';
}

// ---- everyone's Copilot use, last 28 days: the "where am I" board
function usageBoard(u: IUsageBoard, me: string[]): string {
  const ranked = rank(u);
  const meIndex = ranked.findIndex(p => me.indexOf(p.upn) >= 0);
  const show = ranked.slice(0, 20);
  if (meIndex >= 20) show.push(ranked[meIndex]);
  const counts = STAGES.map((_, i) => ranked.filter(p => p.stage === i).length);
  return `<h3>Copilot leaderboard</h3>
    <p class="inc-muted">Last 28 days, by active days then prompts. ${counts[4]} Power, ${counts[3]} Habitual, ${counts[2]} Developing, ${counts[1]} Beginner.</p>
    <div class="inc-scroll"><table class="inc-board"><thead><tr><th>#</th><th>Name</th><th>Stage</th><th class="n">Active days</th><th class="n">Prompts</th></tr></thead>
    <tbody>${show.map(p => `<tr${me.indexOf(p.upn) >= 0 ? ' class="me"' : ''}><td>${ranked.indexOf(p) + 1}</td><td>${esc(p.name)}</td>
      <td>${p.stage !== null ? stageChip(p.stage) : '–'}${p.via ? ' <span class="inc-muted" title="Days using Cowork count too">(Cowork)</span>' : ''}</td>
      <td class="n">${p.days ?? '–'}</td><td class="n">${p.prompts !== null ? p.prompts.toLocaleString('en-US') : '–'}</td></tr>`).join('')}</tbody></table></div>
    ${ranked.length > show.length ? `<p class="inc-muted">Top 20 of ${ranked.length} people using Copilot.</p>` : ''}`;
}

// ---- the signed-in person: this month, their awards (with dollars), their agents
function standing(s: IStandings, p: IStandingPerson | null, today: string): string {
  if (!p) {
    return '<h4>Awards</h4><p class="inc-muted">Not in the award standings yet. They include everyone with a Microsoft 365 Copilot licence and update weekly.</p>';
  }
  const m = p.month, month = monthName(s.month);
  let progress = '';
  if (today < s.programStart) {
    progress = `<p class="inc-muted">The program starts ${longDate(s.programStart)}, so ${monthName(s.programStart.slice(0, 7))} is the first month that counts. Use Copilot every working day that month.</p>`;
  } else if (m && m.required > 0) {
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
  const agentList = agents.length ? `<h4>Your tools</h4><ul class="inc-agents">${agents.map(a => {
    const adoption = a.adoption === 'earned' ? `<span class="inc-ok">${RULES.colleagues} colleagues reached</span>`
      : `${Math.min(a.colleagues, RULES.colleagues)} of ${RULES.colleagues} colleagues`;
    const listed = a.listing === 'limit' ? ' (over the two-a-quarter limit)' : a.listing === 'before' ? ' (before the program started)' : '';
    const race = today >= s.programStart ? ` · ${runsText(a.quarterRuns)} by colleagues in ${quarterLabel(s.quarter)}` : '';
    return `<li><b>${esc(a.title)}</b><span>Listed ${shortDate(a.listedOn)}${listed} · ${adoption}${race}${a.top.length ? ` · Top tool ${a.top.map(quarterLabel).join(', ')}` : ''}</span></li>`;
  }).join('')}</ul>` : '';
  return `<h4>Power user: ${today < s.programStart ? monthName(s.programStart.slice(0, 7)) : month}</h4>${progress}
    <h4>Your awards</h4>${awards}
    ${agentList}`;
}

// ---- everyone: awards only, no dollar amounts
function board(s: IStandings, me: IStandingPerson | null): string {
  const rows = s.people.map(p => ({ p, t: totals(p, s.quarter), onTrack: !!p.month && p.month.required > 0 && p.month.missed === 0 }))
    .filter(r => r.p.awards.length || r.onTrack)
    .sort((a, b) => b.t.all - a.t.all || b.t.count.power - a.t.count.power || Number(b.onTrack) - Number(a.onTrack) || a.p.name.localeCompare(b.p.name));
  const onTrack = rows.filter(r => r.onTrack).length;
  if (s.month < s.programStart.slice(0, 7)) {
    return `<h3>Award board</h3><p class="inc-muted">Awards count from ${longDate(s.programStart)}. Until then, the Copilot leaderboard above shows where everyone stands.</p>`;
  }
  const head = `<h3>Award board</h3><p class="inc-muted">${onTrack ? `<b>${onTrack}</b> ${onTrack === 1 ? 'person is' : 'people are'} on track for ${monthName(s.month)}'s power-user award.` : `Use Copilot every working day this month to get on the board.`} Awards since ${shortDate(s.programStart)}.</p>`;
  if (!rows.length) return `${head}<p class="inc-muted">No awards yet. The first power-user awards are made when ${monthName(s.month)} ends.</p>`;
  const top = rows.slice(0, 15);
  const meIndex = me ? rows.findIndex(r => r.p.upn === me.upn) : -1;
  const show = meIndex >= 15 ? [...top, rows[meIndex]] : top;
  const cell = (n: number, icon: string, title: string): string => (n ? `<span class="inc-badge" title="${title}">${icon} ${n}</span>` : '<span class="inc-none">–</span>');
  return `${head}<div class="inc-scroll"><table class="inc-board"><thead><tr><th>#</th><th>Name</th>
      <th title="Months with Copilot every working day">Power months</th><th title="Tools accepted into the hub">Tools listed</th>
      <th title="Tools used by five colleagues">Adoptions</th><th title="Top tool of the quarter">Top tool</th><th title="On track this month">${monthName(s.month)}</th></tr></thead>
    <tbody>${show.map(r => {
      const rank = rows.indexOf(r) + 1;
      return `<tr${me && r.p.upn === me.upn ? ' class="me"' : ''}><td>${rank}</td><td>${esc(r.p.name)}</td>
        <td>${cell(r.t.count.power, '★', 'Power-user months')}</td><td>${cell(r.t.count.listing, '⬆', 'Tools listed')}</td>
        <td>${cell(r.t.count.adoption, '👥', 'Colleague adoptions')}</td><td>${cell(r.t.count.top, '🏆', 'Top tool of the quarter')}</td>
        <td>${r.onTrack ? '<span class="inc-ok" title="On track">✓</span>' : '<span class="inc-none">–</span>'}</td></tr>`;
    }).join('')}</tbody></table></div>`;
}

// ---- the top tool race this quarter, and tools still collecting colleagues
function running(s: IStandings, today: string): string {
  const started = today >= s.programStart;
  const race = started ? s.agents.filter(a => a.quarterRuns > 0).sort((a, b) => b.quarterRuns - a.quarterRuns || a.title.localeCompare(b.title)).slice(0, 5) : [];
  const open = !started ? [] : s.agents.filter(a => a.adoption === 'open').sort((a, b) => b.colleagues - a.colleagues || a.title.localeCompare(b.title)).slice(0, 8);
  if (!race.length && !open.length) return '';
  const raceHtml = race.length ? `<h3>Top tool race: ${quarterLabel(s.quarter)}</h3>
    <p class="inc-muted">Runs by colleagues this quarter (the builder's own runs don't count). The leader when the quarter ends is top tool.</p>
    <ol class="inc-race">${race.map((a, i) => `<li><span class="inc-rank">${i + 1}.</span><b>${esc(a.title)}</b> <span class="inc-muted">by ${esc(a.builderName || a.builderUpn)}</span><span class="inc-runs">${runsText(a.quarterRuns)}</span></li>`).join('')}</ol>` : '';
  const openHtml = open.length ? `<h3>Tools collecting colleagues</h3>
    <p class="inc-muted">Try a colleague's tool: when ${RULES.colleagues} people each use it at least twice, its builder earns the colleague adoption award.</p>
    <ul>${open.map(a => {
      const pct = Math.round(100 * Math.min(a.colleagues, RULES.colleagues) / RULES.colleagues);
      return `<li><div><b>${esc(a.title)}</b> <span class="inc-muted">by ${esc(a.builderName || a.builderUpn)}</span></div>
        <div class="inc-bar small"><i style="width:${pct}%"></i></div>
        <span class="inc-muted">${Math.min(a.colleagues, RULES.colleagues)} of ${RULES.colleagues} colleagues</span></li>`;
    }).join('')}</ul>` : '';
  return `<div class="inc-card inc-run">${raceHtml}${openHtml}</div>`;
}

function rules(s: IStandings | null, today: string): string {
  return `<details class="inc-rules"><summary>How the awards work</summary><ul>
    <li><b>Power user, ${money(AWARD.power)} a month.</b> Use Copilot at least once on every working day of a calendar month (Monday to Friday; firm holidays don't count).</li>
    <li><b>Hub listing, ${money(AWARD.listing)}.</b> For each tool you develop (an agent, plugin or app) that's accepted into the Cassin AI Hub, up to two per person per quarter.</li>
    <li><b>Colleague adoption, ${money(AWARD.adoption)}.</b> Once per tool, when at least ${RULES.colleagues} colleagues (not counting you) each use your hub tool two or more times.</li>
    <li><b>Top tool of the quarter, ${money(AWARD.top)}.</b> For the developer of the hub tool with the most runs during the quarter. Runs by the tool's developer don't count.</li>
  </ul><p class="inc-muted">Copilot use and tool runs come from Microsoft 365's own record of Copilot activity (any Copilot app, agent or plugin counts), by New York date. A run is one conversation with an agent or plugin, or one time someone opens an app. It runs a day or two behind and the standings update weekly.${s ? ` The program ${today < s.programStart ? 'starts' : 'started'} ${longDate(s.programStart)}.` : ''} Awards are paid in cash or by gift card, as the firm decides, at the end of each month or quarter. The board shows awards only; your own card shows your amounts.</p></details>`;
}
