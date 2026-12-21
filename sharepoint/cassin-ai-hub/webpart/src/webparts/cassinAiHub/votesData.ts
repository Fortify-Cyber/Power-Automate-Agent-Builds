import { SPHttpClient } from '@microsoft/sp-http';
import { isVoteKey, type IVote } from './votesModel';

/** The Hub Votes list (Deploy-CassinAIHub.ps1): one row per vote, Title = what was voted for. */
export const VOTES_LIST = 'Lists/HubVotes';

const JSON_HEADERS = { Accept: 'application/json;odata=nometadata', 'Content-Type': 'application/json;odata=nometadata' };

interface IRow { Id: number; Title: string; AuthorId: number; Created: string }
const toVote = (r: IRow): IVote => ({ id: r.Id, key: String(r.Title || ''), voter: Number(r.AuthorId), at: r.Created });

export class VotesData {
  public constructor(private readonly _http: SPHttpClient, private readonly _webUrl: string,
                     private readonly _webRelUrl: string) {}

  private _api(): string {
    const path = `${this._webRelUrl.replace(/\/$/, '')}/${VOTES_LIST}`.replace(/'/g, "''");
    return `${this._webUrl}/_api/web/GetList('${encodeURIComponent(path)}')`;
  }

  /** Every vote, or null when the list isn't on the site yet (the deploy script adds it):
   *  the pages then show without vote buttons. */
  public async load(): Promise<IVote[] | null> {
    const out: IVote[] = [];
    let url: string | undefined = `${this._api()}/items?$select=Id,Title,AuthorId,Created&$top=5000`;
    // A page of 5,000 at a time; a firm of Cassin's size stays on the first page for years.
    for (let page = 0; url && page < 20; page++) {
      const res = await this._http.get(url, SPHttpClient.configurations.v1, { headers: { Accept: 'application/json;odata=nometadata' } });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`${VOTES_LIST}: HTTP ${res.status}`);
      const body = await res.json() as { value: IRow[]; 'odata.nextLink'?: string };
      body.value.forEach(r => { if (isVoteKey(String(r.Title || ''))) out.push(toVote(r)); });
      url = body['odata.nextLink'];
    }
    return out;
  }

  /** Adds the signed-in person's vote and returns it as saved. */
  public async add(key: string): Promise<IVote> {
    const res = await this._http.post(`${this._api()}/items`, SPHttpClient.configurations.v1,
      { headers: JSON_HEADERS, body: JSON.stringify({ Title: key }) });
    if (!res.ok) throw new Error(`${VOTES_LIST}: HTTP ${res.status}`);
    return toVote(await res.json() as IRow);
  }

  /** Takes a vote back. A vote that's already gone counts as done. */
  public async remove(id: number): Promise<void> {
    const res = await this._http.post(`${this._api()}/items(${id})`, SPHttpClient.configurations.v1,
      { headers: { ...JSON_HEADERS, 'X-HTTP-Method': 'DELETE', 'IF-MATCH': '*' } });
    if (!res.ok && res.status !== 404) throw new Error(`${VOTES_LIST}: HTTP ${res.status}`);
  }
}
