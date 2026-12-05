/**
 * Requirement docs for G1 (S5), from two sources, merged:
 *
 *   1. Jira (always): the release's "related work" links (Releases → version →
 *      Related work) whose category matches the configured requirements
 *      category (default "requirements"). Any URL works.
 *   2. Confluence (optional extra): pages labelled with the requirements
 *      category ("requirements") AND the release label ("release-gl-2-4-0" for
 *      2.4.0). Used only when Greenlight is also installed in Confluence; if
 *      the Confluence call fails, Jira alone is used.
 *
 * A doc is covered when at least one work item in the release links to it with
 * an issue web link (remote link), e.g. "Link Confluence page". Links match by
 * Confluence page id when present, else by URL, so the same page from both
 * sources counts once.
 *
 * Epics have no related work or release label, so G1 is skipped in epic mode.
 */
import type { RuleConfig } from '../domain/config';
import type { Release, RequirementDoc, WorkItem } from '../domain/types';
import type { ProviderClient } from './client';
import { normalizeSiteUrl } from './jira';

interface RelatedWork {
  relatedWorkId?: string;
  category?: string;
  title?: string;
  url?: string;
}

interface RemoteLink {
  object?: { url?: string; title?: string };
}

interface ConfluenceSearch {
  results?: { content?: { id?: string; title?: string; _links?: { webui?: string } } }[];
  _links?: { base?: string };
}

export interface RequirementDocsResult {
  /** False when requirement docs can't be determined (epic mode or every source failed); G1 is then skipped. */
  ok: boolean;
  docs: RequirementDoc[];
  /** Which sources answered (for the UI note). */
  sources?: ('jira' | 'confluence')[];
}

/**
 * A stable key for a document URL: the Confluence page id when the URL has
 * one (".../pages/123/Title", "?pageId=123"), else the URL without query,
 * fragment or trailing slash, lower-cased.
 */
export function docKey(url: string): string {
  const pageId = url.match(/\/pages\/(\d+)/)?.[1] ?? url.match(/[?&]pageId=(\d+)/)?.[1];
  if (pageId) return `confluence-page:${pageId}`;
  return url.split(/[?#]/)[0]!.replace(/\/+$/, '').toLowerCase();
}

/** Confluence labels allow only letters, digits, "_" and "-", in lower case. */
function slug(text: string): string {
  return text.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
}

/**
 * Confluence label for a release: "release-" + the project key + the release
 * name, each reduced to what a label allows ("." and spaces become "-").
 * Release 2.4.0 of project GL is "release-gl-2-4-0".
 *
 * The project key is part of the label on purpose: two projects can both have a
 * release called "2.4.0", and without it they would share each other's
 * requirement pages (and each other's G1 gaps).
 */
export function releaseLabel(projectKey: string, releaseName: string): string {
  return `release-${slug(projectKey)}-${slug(releaseName)}`;
}

/** Confluence labels are lower-case without spaces; same normalisation for the category label. */
function categoryLabel(category: string): string {
  return category.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
}

async function inBatches<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

async function relatedWorkDocs(client: ProviderClient, release: Release, config: RuleConfig): Promise<RequirementDoc[] | null> {
  try {
    const related = (await client.jiraGet(`/rest/api/3/version/${encodeURIComponent(release.id)}/relatedwork`)) as RelatedWork[];
    const category = config.requirementLabel.trim().toLowerCase();
    return (related ?? [])
      .filter((r) => r.url && (r.category ?? '').trim().toLowerCase() === category)
      .map((r) => ({ id: docKey(r.url!), url: r.url!, title: r.title?.trim() || r.url!, label: config.requirementLabel, linkedWorkItemKeys: [] }));
  } catch {
    return null;
  }
}

async function confluenceDocs(client: ProviderClient, release: Release, config: RuleConfig, siteUrl?: string): Promise<RequirementDoc[] | null> {
  if (!client.confluenceGet) return null;
  const cql = `type = page AND label = "${categoryLabel(config.requirementLabel)}" AND label = "${releaseLabel(release.projectKey, release.name)}"`;
  try {
    const res = (await client.confluenceGet(`/wiki/rest/api/search?cql=${encodeURIComponent(cql)}&limit=50`)) as ConfluenceSearch;
    // Through Forge, `_links.base` can be the API gateway, which a browser cannot open:
    // prefer the site's own URL ("https://x.atlassian.net" + "/wiki").
    const site = normalizeSiteUrl(siteUrl);
    const reported = res._links?.base ?? '';
    const base = site ? `${site}/wiki` : reported;
    return (res.results ?? [])
      .filter((r) => r.content?.id)
      .map((r) => ({
        id: `confluence-page:${r.content!.id}`,
        url: `${base}${r.content!._links?.webui ?? ''}`,
        title: r.content!.title ?? 'Requirement page',
        label: releaseLabel(release.projectKey, release.name),
        linkedWorkItemKeys: [],
      }));
  } catch {
    return null; // Not installed in Confluence (or no access): Jira's related work is used alone.
  }
}

export async function loadRequirementDocs(
  client: ProviderClient,
  release: Release,
  items: WorkItem[],
  config: RuleConfig,
  siteUrl?: string,
): Promise<RequirementDocsResult> {
  if (release.kind === 'epic') return { ok: false, docs: [] };

  const [fromJira, fromConfluence] = await Promise.all([
    relatedWorkDocs(client, release, config),
    confluenceDocs(client, release, config, siteUrl),
  ]);
  if (fromJira === null && fromConfluence === null) return { ok: false, docs: [] };
  const sources = [...(fromJira ? (['jira'] as const) : []), ...(fromConfluence ? (['confluence'] as const) : [])];

  // Merge, keeping the first copy of each page (Jira related work wins for the title).
  const byKey = new Map<string, RequirementDoc>();
  for (const doc of [...(fromJira ?? []), ...(fromConfluence ?? [])]) if (!byKey.has(doc.id)) byKey.set(doc.id, doc);
  const docs = [...byKey.values()];
  if (docs.length === 0) return { ok: true, docs: [], sources };

  // Which release items link to each doc (issue web links). One call per item, 6 at a time.
  await inBatches(items, 6, async (item) => {
    let links: RemoteLink[] = [];
    try {
      links = (await client.jiraGet(`/rest/api/3/issue/${encodeURIComponent(item.key)}/remotelink`)) as RemoteLink[];
    } catch {
      return; // An unreadable item just doesn't count as covering a doc.
    }
    for (const link of links ?? []) {
      const url = link.object?.url;
      const doc = url ? byKey.get(docKey(url)) : undefined;
      if (doc && !doc.linkedWorkItemKeys.includes(item.key)) doc.linkedWorkItemKeys.push(item.key);
    }
  });
  return { ok: true, docs, sources };
}
