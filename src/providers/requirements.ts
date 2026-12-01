/**
 * Requirement docs for G1 (S5), from Jira only, so no Confluence install is needed:
 *
 *   - A release's requirement docs are its "related work" links (Releases →
 *     version → Related work) whose category matches the configured
 *     requirements category (default "requirements"). Usually Confluence
 *     pages, but any URL works.
 *   - A doc is covered when at least one work item in the release links to
 *     it with an issue web link (remote link), e.g. "Link Confluence page".
 *     Links are matched by Confluence page id when present, else by URL.
 *
 * Epics have no related work, so G1 is skipped in epic mode.
 */
import type { RuleConfig } from '../domain/config';
import type { Release, RequirementDoc, WorkItem } from '../domain/types';
import type { ProviderClient } from './client';

interface RelatedWork {
  relatedWorkId?: string;
  category?: string;
  title?: string;
  url?: string;
}

interface RemoteLink {
  object?: { url?: string; title?: string };
}

export interface RequirementDocsResult {
  /** False when requirement docs can't be determined (epic mode or API failure); G1 is then skipped. */
  ok: boolean;
  docs: RequirementDoc[];
  warning?: string;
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

export async function loadRequirementDocs(
  client: ProviderClient,
  release: Release,
  items: WorkItem[],
  config: RuleConfig,
): Promise<RequirementDocsResult> {
  if (release.kind === 'epic') return { ok: false, docs: [] };

  let related: RelatedWork[];
  try {
    related = (await client.jiraGet(`/rest/api/3/version/${encodeURIComponent(release.id)}/relatedwork`)) as RelatedWork[];
  } catch {
    // Explained by the "checks that could not run" list; no extra banner.
    return { ok: false, docs: [] };
  }
  const category = config.requirementLabel.trim().toLowerCase();
  const docs: RequirementDoc[] = (related ?? [])
    .filter((r) => r.url && (r.category ?? '').trim().toLowerCase() === category)
    .map((r) => ({
      id: docKey(r.url!),
      url: r.url!,
      title: r.title?.trim() || r.url!,
      label: config.requirementLabel,
      linkedWorkItemKeys: [],
    }));
  if (docs.length === 0) return { ok: true, docs: [] };

  // Which release items link to each doc (issue web links). One call per item, 6 at a time.
  const byKey = new Map(docs.map((d) => [d.id, d]));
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
  return { ok: true, docs };
}
