import { CREDIT_PRICE, dollars } from './creditsModel';
import { buildCosts, readCostFiles, type CostKind, type ICostReport, type ICostRow } from './costsModel';
import { esc } from './render';

// The Tool usage page's "What building tools costs" section (costsModel.ts). An admin adds the
// two Power Platform exports here; they're read in the browser, and only the totals per person
// and tool are saved, to the admin-only Copilot Adoption History list.

export interface ICostsSource {
  report: ICostReport | null;
  canWrite: boolean;
  save: (r: ICostReport) => Promise<void>;
  nameOf: (email: string) => string;
}

const KIND: Record<CostKind, string> = { app: 'Building an app', agent: 'Building an agent', use: 'Everyday use' };
const n = (v: number): string => (v > 0 && v < 100 ? v.toLocaleString('en-US', { maximumFractionDigits: 1 }) : Math.round(v).toLocaleString('en-US'));
const longDate = (d: string): string => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const localDay = (ms: number): string => {
  const d = new Date(ms), two = (x: number): string => `${x < 10 ? '0' : ''}${x}`;
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};
const PPAC = 'https://admin.powerplatform.microsoft.com/';

export class CostsView {
  private _root: HTMLElement | undefined;
  private _message = '';
  private _error = false;
  private _naming = '';
  private _freeOpen = false;
  private _open = new Set<string>();
  private _busy = false;

  public constructor(private readonly _src: ICostsSource) {}

  public mount(root: HTMLElement): void { this._root = root; }

  public html(): string {
    const r = this._src.report;
    return `<div class="ah-panel bc"><h3>What building tools costs</h3>
      ${r ? this._report(r) : '<p class="hint">Copilot credits each person used to build apps and agents, from Power Platform. No report has been added yet.</p>'}
      ${this._message ? `<div class="${this._error ? 'ah-warn' : 'ah-info'}" role="status">${esc(this._message)}</div>` : ''}
      ${this._src.canWrite ? this._upload(!!r) : ''}</div>`;
  }

  public onClick(e: Event): boolean {
    const t = e.target as HTMLElement;
    if (!t.closest('.bc')) return false;
    if (t.closest('[data-bc-free]')) { this._freeOpen = !this._freeOpen; this._redraw(); return true; }
    const person = t.closest<HTMLElement>('[data-bc-person]');
    if (person) {
      const email = person.getAttribute('data-bc-person') || '';
      if (this._open.has(email)) this._open.delete(email); else this._open.add(email);
      this._redraw();
      return true;
    }
    const name = t.closest<HTMLElement>('[data-bc-name]');
    if (name) {
      this._naming = name.getAttribute('data-bc-name') || '';
      this._redraw();
      this._root?.querySelector<HTMLInputElement>('.bc [data-bc-label]')?.focus();
      return true;
    }
    if (t.closest('[data-bc-cancel]')) { this._naming = ''; this._redraw(); return true; }
    if (t.closest('[data-bc-save]')) { this._saveName(); return true; }
    return false;
  }

  /** The two CSV files, chosen together. */
  public onInput(e: Event): boolean {
    const input = e.target as HTMLInputElement;
    if (!input.hasAttribute || !input.closest('.bc')) return false;
    if (input.hasAttribute('data-bc-files') && input.files && input.files.length) this._read(Array.from(input.files));
    return true;
  }

  private _read(files: File[]): void {
    if (this._busy) return;
    this._say('Reading the reports…');
    Promise.all(files.map(f => f.text().then(text => ({ name: f.name, text, date: localDay(f.lastModified) }))))
      .then(read => this._store(readCostFiles(read, this._src.report?.names || {}), 'Report added.'))
      .catch(err => this._say((err as Error).message, true));
  }

  private _saveName(): void {
    const r = this._src.report, id = this._naming;
    const value = (this._root?.querySelector<HTMLInputElement>('.bc [data-bc-label]')?.value || '').trim().slice(0, 100);
    if (!r || !id || this._busy) return;
    const names = { ...r.names };
    if (value) names[id] = value; else delete names[id];
    this._store({ ...r, names }, 'Name saved.').catch(() => undefined);
  }

  private _store(r: ICostReport, done: string): Promise<void> {
    this._busy = true;
    return this._src.save(r).then(() => {
      this._busy = false; this._src.report = r; this._naming = ''; this._say(done);
    }, err => {
      this._busy = false;
      console.warn('Cassin AI Hub costs: could not save', err);
      this._say("Couldn't save to the Copilot Adoption History list. Try again; if it keeps happening, tell Fortify.", true);
    });
  }

  private _say(message: string, error = false): void { this._message = message; this._error = error; this._redraw(); }

  private _redraw(): void {
    const el = this._root?.querySelector<HTMLElement>('.bc');
    if (el) el.outerHTML = this.html();
  }

  private _tool(row: { toolId: string; tool: string; unnamed: boolean }): string {
    if (this._naming === row.toolId) {
      return `<input type="text" data-bc-label aria-label="Name for this tool" maxlength="100" value="${esc(this._src.report?.names[row.toolId] || '')}">
        <button type="button" class="btn" data-bc-save>Save</button> <button type="button" class="btn ghost" data-bc-cancel>Cancel</button>`;
    }
    const named = !!this._src.report?.names[row.toolId];
    return `${esc(row.tool)}${this._src.canWrite && (row.unnamed || named) ? ` <button type="button" class="bc-link" data-bc-name="${esc(row.toolId)}">${named ? 'Rename' : 'Name it'}</button>` : ''}`;
  }

  private _report(r: ICostReport): string {
    const v = buildCosts(r), who = (email: string): string => esc(this._src.nameOf(email) || email || 'Not signed in');
    const line = (x: ICostRow, person: string): string =>
      `<tr><td>${person}</td><td>${this._tool(x)}</td><td>${KIND[x.kind]}</td><td class="n">${n(x.credits)}</td><td class="n">${dollars(x.credits)}</td></tr>`;
    const head = '<thead><tr><th>Person</th><th>Tool</th><th>For</th><th class="n">Credits</th><th class="n">Cost</th></tr></thead>';
    // One line per person; selecting it shows the tools.
    const rows = v.people.map(p => {
      const open = this._open.has(p.email);
      return `<tr class="click" data-bc-person="${esc(p.email)}" aria-expanded="${open}"><td><span class="caret">${open ? '▾' : '▸'}</span> <b>${who(p.email)}</b></td><td class="n">${n(p.credits)}</td><td class="n"><b>${dollars(p.credits)}</b></td></tr>`
        + (open ? p.rows.map(x => `<tr class="bc-tool"><td>${this._tool(x)} <span class="faint">${KIND[x.kind]}</span></td><td class="n">${n(x.credits)}</td><td class="n">${dollars(x.credits)}</td></tr>`).join('') : '');
    }).join('');
    const count = (x: number, one: string, many: string): string => `${x} ${x === 1 ? one : many}`;
    return `<p class="hint">Copilot credits used to build apps and agents, in the ${r.days} days before the report was downloaded on ${longDate(r.through)}. The date picker above doesn't change this section.</p>
      ${r.mismatch ? '<div class="ah-warn">The two reports don\'t add up to the same total, so some figures may be off. Download both again, one right after the other.</div>' : ''}
      <p class="bc-total"><b>${dollars(v.build)}</b> spent on building, by ${count(v.people.length, 'person', 'people')} (${n(v.build)} credits, ${count(v.tools, 'tool', 'tools')})</p>
      ${v.people.length ? `<div class="scroll"><table class="bc-people"><thead><tr><th>Person</th><th class="n">Credits</th><th class="n">Cost</th></tr></thead><tbody>${rows}</tbody></table></div>
        <p class="hint" style="margin-top:8px">Select a person to see their tools.${v.others ? ` ${count(v.others, 'other person', 'other people')} in the report had no build charges.` : ''}</p>` : '<p class="hint">Nobody was charged for building a tool in this period.</p>'}
      <p class="bc-note"><b>Agent Builder work isn't included.</b> Agents built in Microsoft 365's Agent Builder don't have a separate build charge that we know of, so someone who isn't listed may still be building.</p>
      ${v.use.length ? `<h4>Charged for everyday use: ${dollars(v.useTotal)}</h4><div class="scroll"><table>${head}<tbody>${v.use.map(x => line(x, who(x.email))).join('')}</tbody></table></div>` : ''}
      ${v.free.length ? `<h4 class="bc-free" data-bc-free role="button" aria-expanded="${this._freeOpen}"><span class="caret">${this._freeOpen ? '▾' : '▸'}</span> Use that isn't charged (${count(v.free.length, 'tool', 'tools')} · ${n(v.freeTotal)} credits)</h4>
        ${this._freeOpen ? `<p class="hint">Power Platform counted these credits but marked them non-billed, so they aren't in the costs above.</p><div class="scroll"><table><thead><tr><th>Tool</th><th class="n">People</th><th class="n">Credits</th></tr></thead><tbody>${v.free.map(f => `<tr><td>${this._tool(f)}</td><td class="n">${f.people}</td><td class="n">${n(f.credits)}</td></tr>`).join('')}</tbody></table></div>` : ''}` : ''}
      <p class="hint" style="margin-top:12px">Cost is credits × $${CREDIT_PRICE.toFixed(2)}, the pay-as-you-go price (an estimate). Building in Cowork or Copilot Code is billed separately: see the Cowork &amp; credits tab on the Copilot adoption page.</p>`;
  }

  private _upload(again: boolean): string {
    return `<details class="bc-up"${again ? '' : ' open'}><summary>${again ? 'Update this report' : 'Add the first report'}</summary>
      <ol><li>Open the <a href="${PPAC}" target="_blank" rel="noopener noreferrer">Power Platform admin center</a> and go to Licensing → Copilot Studio → Summary → Download report.</li>
      <li>Download the <b>user</b> report and the <b>agent</b> report.</li>
      <li>Choose both files here, together. The new report replaces the last one; names you've given tools are kept.</li></ol>
      <input type="file" accept=".csv" multiple data-bc-files aria-label="User and agent reports (CSV)"></details>`;
  }
}
