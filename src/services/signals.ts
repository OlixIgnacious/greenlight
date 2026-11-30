/**
 * Outcome signals (FR-7).
 *
 * Jira signals come from REST and work as the app (daily scheduled job) or as
 * a user (the "Check outcomes now" button):
 *   - new_bug:  Bug issues with affects version = the release, created on or after the release date
 *   - incident: Incident issues with affects version = the release (only if the project has that type)
 *
 * Graph signals (failed or rolled-back production deployments) can only be
 * read as a user, so they come from the evidence bundle the readiness page
 * already collected.
 */
import type { Signal } from '../domain/decision';
import type { EvidenceBundle, Release } from '../domain/types';

export type JiraGet = (path: string) => Promise<unknown>;

interface SearchPage {
  issues?: { key: string; fields?: { created?: string } }[];
  nextPageToken?: string;
}

async function searchKeys(jiraGet: JiraGet, jql: string, max = 200): Promise<{ key: string; created: string }[]> {
  const out: { key: string; created: string }[] = [];
  let token: string | undefined;
  do {
    const t = token ? `&nextPageToken=${encodeURIComponent(token)}` : '';
    const page = (await jiraGet(`/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&fields=created&maxResults=100${t}`)) as SearchPage;
    for (const i of page.issues ?? []) out.push({ key: i.key, created: i.fields?.created ?? '' });
    token = page.nextPageToken;
  } while (token && out.length < max);
  return out;
}

const toIso = (jiraTime: string) => new Date(jiraTime).toISOString();

export async function jiraSignals(jiraGet: JiraGet, release: Release, siteBase?: string): Promise<Signal[]> {
  const since = release.releaseDate ? ` AND created >= "${release.releaseDate}"` : '';
  const signals: Signal[] = [];
  const url = (key: string) => (siteBase ? `${siteBase}/browse/${key}` : undefined);

  const bugs = await searchKeys(jiraGet, `affectedVersion = ${release.id} AND issuetype = Bug${since} ORDER BY created ASC`);
  for (const b of bugs) signals.push({ type: 'new_bug', ref: b.key, url: url(b.key), at: toIso(b.created) });

  try {
    const incidents = await searchKeys(jiraGet, `affectedVersion = ${release.id} AND issuetype = Incident${since} ORDER BY created ASC`);
    for (const i of incidents) signals.push({ type: 'incident', ref: i.key, url: url(i.key), at: toIso(i.created) });
  } catch {
    // Projects without an "Incident" issue type reject the query; there are simply no incidents to count.
  }
  return signals;
}

/** Failed or rolled-back production deployments of release items, from an already collected bundle. */
export function graphSignals(bundle: EvidenceBundle): Signal[] {
  return bundle.deployments
    .filter((d) => d.environment === 'production' && (d.state === 'failed' || d.state === 'rolledback'))
    .map((d) => ({
      type: d.state === 'failed' ? ('deployment_failed' as const) : ('rollback' as const),
      ref: d.id,
      url: d.url,
      at: d.deployedAt,
    }));
}
