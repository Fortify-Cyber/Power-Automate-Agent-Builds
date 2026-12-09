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

/** A click or date change in the picker named `scope`: the new key and/or dates. */
export function rangeEvent(e: Event, scope: string): { key?: RangeKey; from?: string; to?: string } | null {
  const t = e.target as HTMLElement;
  const b = t.closest<HTMLElement>('[data-rg]');
  if (b) {
    const [s, k] = (b.getAttribute('data-rg') || '').split(':');
    return s === scope ? { key: k as RangeKey } : null;
  }
  const el = t as HTMLInputElement;
  if (el.getAttribute && el.getAttribute('data-rg-from') === scope && isDate(el.value)) return { key: 'custom', from: el.value };
  if (el.getAttribute && el.getAttribute('data-rg-to') === scope && isDate(el.value)) return { key: 'custom', to: el.value };
  return null;
}
