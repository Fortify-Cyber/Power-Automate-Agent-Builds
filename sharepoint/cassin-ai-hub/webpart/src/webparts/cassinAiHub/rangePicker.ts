// A small date-range picker shared by the admin pages: preset buttons (last 7 / 28 / 90 days,
// this month, last month, everything) and a custom from–to. Dates are UTC days (YYYY-MM-DD),
// like Microsoft's reports. Pure string building; the page wires the clicks.

export type RangeKey = '7' | '28' | '90' | 'mtd' | 'lastmonth' | 'all' | 'custom';
export interface IRange { key: RangeKey; from: string; to: string; label: string }

const DAY = 864e5;
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
export const shiftDay = (d: string, n: number): string => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const daysIn = (r: { from: string; to: string }): number => Math.round((Date.parse(r.to) - Date.parse(r.from)) / DAY) + 1;
const fmt = (d: string, year = false): string =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' });
const monthLabel = (d: string): string => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export const RANGE_LABELS: Record<RangeKey, string> = {
  '7': 'Last 7 days', '28': 'Last 28 days', '90': 'Last 90 days', mtd: 'This month', lastmonth: 'Last month', all: 'All', custom: 'Custom'
};

/** The days a preset covers, ending on `end` (the newest day with data) and not before `min`. */
export function resolveRange(key: RangeKey, end: string, min: string, custom?: { from?: string; to?: string }): IRange {
  let from: string, to = end;
  switch (key) {
    case '7': case '28': case '90': from = shiftDay(end, -(Number(key) - 1)); break;
    case 'mtd': from = `${end.slice(0, 7)}-01`; break;
    case 'lastmonth': {
      to = shiftDay(`${end.slice(0, 7)}-01`, -1);
      from = `${to.slice(0, 7)}-01`;
      break;
    }
    case 'all': from = min; break;
    default: {
      from = isDate(custom?.from) ? custom!.from as string : shiftDay(end, -27);
      to = isDate(custom?.to) ? custom!.to as string : end;
      if (to > end) to = end;
      if (from > to) from = to;
    }
  }
  const clamped = from < min;
  if (clamped) from = min;
  if (to < from) to = from;
  const label = key === 'mtd' ? `This month (${fmt(from)}–${fmt(to)})`
    : key === 'lastmonth' ? monthLabel(from)
    : key === 'all' || (clamped && (key === '7' || key === '28' || key === '90')) ? `Since ${fmt(from, true)}`
    : key === 'custom' ? `${fmt(from)} – ${fmt(to, true)}`
    : RANGE_LABELS[key];
  return { key, from, to, label };
}

/** The picker: preset buttons, plus from/to dates when Custom is chosen. `scope` names the
 *  picker, so a page can have more than one. */
export function rangeBar(scope: string, keys: RangeKey[], r: IRange, min: string, max: string, allLabel = 'All'): string {
  const btn = (k: RangeKey): string => {
    const on = k === r.key;
    return `<button type="button" data-rg="${scope}:${k}" class="${on ? 'on' : ''}" aria-pressed="${on}">${k === 'all' ? allLabel : RANGE_LABELS[k]}</button>`;
  };
  const custom = r.key === 'custom'
    ? `<span class="rg-dates"><label>From <input type="date" data-rg-from="${scope}" value="${r.from}" min="${min}" max="${max}"></label>
       <label>to <input type="date" data-rg-to="${scope}" value="${r.to}" min="${min}" max="${max}"></label></span>`
    : '';
  return `<div class="rg" role="group" aria-label="Date range"><div class="ah-seg">${keys.map(btn).join('')}</div>${custom}</div>`;
}

/** A click or date change in the picker named `scope`: the new key and/or dates. A click on a
 *  date box is not a change (it opens the box's calendar), and a date outside the days the box
 *  allows (as while a year is half typed) is ignored. */
export function rangeEvent(e: Event, scope: string): { key?: RangeKey; from?: string; to?: string } | null {
  const t = e.target as HTMLElement;
  if (!t || !t.closest) return null;
  const b = t.closest<HTMLElement>('[data-rg]');
  if (b) {
    const [s, k] = (b.getAttribute('data-rg') || '').split(':');
    return s === scope ? { key: k as RangeKey } : null;
  }
  if (e.type === 'click') return null;
  const el = t as HTMLInputElement;
  const which = el.getAttribute('data-rg-from') === scope ? 'from' : el.getAttribute('data-rg-to') === scope ? 'to' : null;
  if (!which || !isDate(el.value)) return null;
  const min = el.getAttribute('min'), max = el.getAttribute('max');
  if ((min && el.value < min) || (max && el.value > max)) return null;
  return which === 'from' ? { key: 'custom', from: el.value } : { key: 'custom', to: el.value };
}

/** Redraws `host` as `fresh` (its new version, not in the page) but leaves the element matching
 *  `keepSel` where it is, so a date box being typed in, or with its calendar open, isn't replaced.
 *  Only the kept element's note (`.faint`) and its other date box are brought up to date.
 *  Returns false, changing nothing, when either version lacks the element. */
export function redrawKeeping(host: HTMLElement, fresh: HTMLElement, keepSel: string): boolean {
  const oldKeep = host.querySelector<HTMLElement>(keepSel), newKeep = fresh.querySelector<HTMLElement>(keepSel);
  if (!oldKeep || !newKeep) return false;
  const chain = (n: HTMLElement, top: HTMLElement): HTMLElement[] => {
    const out: HTMLElement[] = [];
    for (let x: HTMLElement | null = n; x && x !== top; x = x.parentElement) out.push(x);
    return out;
  };
  const oldChain = chain(oldKeep, host), newChain = chain(newKeep, fresh);
  if (oldChain.length !== newChain.length || oldChain[oldChain.length - 1].parentElement !== host ||
      newChain[newChain.length - 1].parentElement !== fresh) return false;
  // At each level from the kept element up to the host, swap in the new siblings around it.
  for (let i = 0; i < oldChain.length; i++) {
    const o = oldChain[i], n = newChain[i];
    const parent = o.parentElement as HTMLElement, newParent = n.parentElement as HTMLElement;
    Array.prototype.slice.call(parent.childNodes).forEach((c: Node) => { if (c !== o) parent.removeChild(c); });
    let before = true;
    Array.prototype.slice.call(newParent.childNodes).forEach((c: Node) => {
      if (c === n) { before = false; return; }
      if (before) parent.insertBefore(c, o); else parent.appendChild(c);
    });
  }
  const oldNote = oldKeep.querySelector('.faint'), newNote = newKeep.querySelector('.faint');
  if (oldNote && newNote) oldNote.innerHTML = newNote.innerHTML;
  ['data-rg-from', 'data-rg-to'].forEach(attr => {
    const o = oldKeep.querySelector<HTMLInputElement>(`input[${attr}]`), n = newKeep.querySelector<HTMLInputElement>(`input[${attr}]`);
    if (!o || !n || o === document.activeElement) return;
    o.setAttribute('min', n.getAttribute('min') || '');
    o.setAttribute('max', n.getAttribute('max') || '');
    if (o.value !== n.value) o.value = n.value;
  });
  return true;
}
