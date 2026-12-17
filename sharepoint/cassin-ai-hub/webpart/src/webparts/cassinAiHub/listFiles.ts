import type { SPHttpClient } from '@microsoft/sp-http';
import { SPHttpClient as Http } from '@microsoft/sp-http';

// Saves text as the attachment `file` of the item titled `title` in `list` (the item is created
// if it isn't there). The hub keeps saved figures this way: one item per kind, a JSON file each.
export async function saveListFile(http: SPHttpClient, webUrl: string, webRelUrl: string,
                                   list: string, title: string, file: string, text: string): Promise<void> {
  const path = `${webRelUrl.replace(/\/$/, '')}/${list}`.replace(/'/g, "''");
  const api = `${webUrl}/_api/web/GetList('${encodeURIComponent(path)}')`;
  const headers = { Accept: 'application/json;odata=nometadata', 'Content-Type': 'application/json;odata=nometadata' };
  const found = await http.get(`${api}/items?$select=Id&$filter=Title eq '${title}'&$top=1`, Http.configurations.v1, { headers: { Accept: 'application/json;odata=nometadata' } });
  if (!found.ok) throw new Error(`${list}: ${found.status}`);
  let id = ((await found.json()) as { value: Array<{ Id: number }> }).value[0]?.Id;
  if (!id) {
    const res = await http.post(`${api}/items`, Http.configurations.v1, { headers, body: JSON.stringify({ Title: title }) });
    if (!res.ok) throw new Error(`${list}: ${res.status}`);
    id = ((await res.json()) as { Id: number }).Id;
  }
  const files = `${api}/items(${id})/AttachmentFiles`;
  let res = await http.post(`${files}('${file}')/$value`, Http.configurations.v1, { headers: { 'X-HTTP-Method': 'PUT' }, body: text });
  if (!res.ok) res = await http.post(`${files}/add(FileName='${file}')`, Http.configurations.v1, { body: text });
  if (!res.ok) throw new Error(`${list}: ${res.status}`);
}

/** Reads the attachment `file` of the item titled `title`: null when either is missing. A
 *  missing list throws an error with status 404. */
export async function readListFile(http: SPHttpClient, webUrl: string, webRelUrl: string,
                                   list: string, title: string, file: string): Promise<string | null> {
  const path = `${webRelUrl.replace(/\/$/, '')}/${list}`.replace(/'/g, "''");
  const api = `${webUrl}/_api/web/GetList('${encodeURIComponent(path)}')`;
  const res = await http.get(`${api}/items?$select=Id&$filter=Title eq '${title}'&$top=1`, Http.configurations.v1, { headers: { Accept: 'application/json;odata=nometadata' } });
  if (!res.ok) { const e = new Error(`${list}: ${res.status}`) as Error & { status: number }; e.status = res.status; throw e; }
  const item = ((await res.json()) as { value: Array<{ Id: number }> }).value[0];
  if (!item) return null;
  const f = await http.get(`${api}/items(${item.Id})/AttachmentFiles('${file}')/$value`, Http.configurations.v1, { headers: { Accept: 'application/json' } });
  return f.ok ? f.text() : null;
}
