/**
 * Jira REST provider: releases (fix versions), work items and issue links.
 * Jira is the backbone source; the Teamwork Graph has no query by fix version.
 */
import type { Link, Release, StatusCategory, WorkItem } from '../domain/types';
import type { ProviderClient } from './client';

/** Shape of the Jira fields we request (only what we read). */
interface JiraIssue {
  id: string;
  key: string;
  self?: string;
  fields: {
    summary?: string;
    issuetype?: { name?: string };
    status?: { name?: string; statusCategory?: { key?: string } };
    assignee?: { accountId?: string } | null;
    project?: { key?: string };
    created?: string;
    updated?: string;
    statuscategorychangedate?: string;
    issuelinks?: JiraIssueLink[];
  };
}

interface JiraIssueLink {
  type?: { name?: string; inward?: string; outward?: string };
  inwardIssue?: JiraLinkedIssue;
  outwardIssue?: JiraLinkedIssue;
}

interface JiraLinkedIssue {
  key: string;
  self?: string;
  fields?: { status?: { statusCategory?: { key?: string } } };
}

interface JiraVersion {
  id: string;
  name: string;
  released?: boolean;
  archived?: boolean;
  releaseDate?: string;
  projectId?: number;
}

const ISSUE_FIELDS = [
  'summary',
  'issuetype',
  'status',
  'assignee',
  'project',
  'created',
  'updated',
  'statuscategorychangedate',
  'issuelinks',
].join(',');

/** Jira's status category keys -> ours. */
export function mapStatusCategory(key: string | undefined): StatusCategory {
  if (key === 'done') return 'done';
  if (key === 'indeterminate') return 'inprogress';
  return 'todo';
}

/**
 * "https://x.atlassian.net/rest/api/3/issue/10000" -> "https://x.atlassian.net".
 *
 * Requests made through Forge (requestJira, asUser/asApp) go via the API
 * gateway, so `self` is "https://api.atlassian.com/ex/jira/{cloudId}/rest/...".
 * Browse links built on that host do not open in a browser, so gateway URLs
 * give undefined and callers should pass the real site URL instead.
 */
export function siteBaseFromSelf(self: string | undefined): string | undefined {
  if (!self || isGatewayUrl(self)) return undefined;
  const index = self.indexOf('/rest/');
  return index > 0 ? self.slice(0, index) : undefined;
}

/** True for Atlassian API gateway URLs (api.atlassian.com/ex/...), which are not browsable. */
export function isGatewayUrl(url: string): boolean {
  return /^https?:\/\/api\.atlassian\.com\//i.test(url);
}

/** "https://x.atlassian.net/" -> "https://x.atlassian.net"; gateway or empty values give undefined. */
export function normalizeSiteUrl(url: string | undefined): string | undefined {
  if (!url || isGatewayUrl(url)) return undefined;
  return url.replace(/\/+$/, '');
}

/**
 * Turn Jira issue links into our Link type. A "Blocks" link that has an
 * `inwardIssue` means "this issue is blocked by inwardIssue"; one with an
 * `outwardIssue` means "this issue blocks outwardIssue".
 */
export function mapLinks(links: JiraIssueLink[] | undefined, siteBase: string | undefined): Link[] {
  const result: Link[] = [];
  for (const link of links ?? []) {
    const isBlocks = (link.type?.name ?? '').toLowerCase() === 'blocks';
    const other = link.inwardIssue ?? link.outwardIssue;
    if (!other) continue;
    let type: Link['type'] = 'relates';
    if (isBlocks) type = link.inwardIssue ? 'isBlockedBy' : 'blocks';
    result.push({
      type,
      otherKey: other.key,
      otherProjectKey: other.key.split('-')[0] ?? '',
      otherStatusCategory: mapStatusCategory(other.fields?.status?.statusCategory?.key),
      otherUrl: siteBase ? `${siteBase}/browse/${other.key}` : undefined,
    });
  }
  return result;
}

export function mapIssue(issue: JiraIssue, siteUrl?: string): WorkItem & { issueId: string } {
  const f = issue.fields;
  const siteBase = normalizeSiteUrl(siteUrl) ?? siteBaseFromSelf(issue.self);
  return {
    issueId: issue.id,
    key: issue.key,
    summary: f.summary ?? '',
    type: f.issuetype?.name ?? 'Unknown',
    statusCategory: mapStatusCategory(f.status?.statusCategory?.key),
    status: f.status?.name ?? '',
    assigneeId: f.assignee?.accountId,
    projectKey: f.project?.key ?? issue.key.split('-')[0] ?? '',
    createdAt: f.created ?? '',
    updatedAt: f.updated ?? f.created ?? '',
    statusCategoryChangedAt: f.statuscategorychangedate,
    url: siteBase ? `${siteBase}/browse/${issue.key}` : undefined,
    links: mapLinks(f.issuelinks, siteBase),
  };
}

/** All non-archived versions of a project, unreleased first, then newest release date. */
export async function listReleases(client: ProviderClient, projectKey: string): Promise<Release[]> {
  const versions = (await client.jiraGet(
    `/rest/api/3/project/${encodeURIComponent(projectKey)}/versions`,
  )) as JiraVersion[];
  return versions
    .filter((v) => !v.archived)
    .map((v) => ({
      id: v.id,
      projectKey,
      name: v.name,
      releaseDate: v.releaseDate,
      released: !!v.released,
    }))
    .sort((a, b) => Number(a.released) - Number(b.released) || (b.releaseDate ?? '').localeCompare(a.releaseDate ?? ''));
}

/** Open epics in a project, most recently updated first (epic mode). */
export async function listEpics(client: ProviderClient, projectKey: string, max = 50): Promise<Release[]> {
  const jql = encodeURIComponent(
    `project = "${projectKey}" AND issuetype = Epic AND statusCategory != Done ORDER BY updated DESC`,
  );
  const page = (await client.jiraGet(`/rest/api/3/search/jql?jql=${jql}&fields=summary,duedate&maxResults=${max}`)) as {
    issues?: { id: string; key: string; fields?: { summary?: string; duedate?: string } }[];
  };
  return (page.issues ?? []).map((i) => ({
    id: `epic-${i.id}`,
    projectKey,
    name: `${i.key} ${i.fields?.summary ?? ''}`.trim(),
    released: false,
    kind: 'epic' as const,
    epicKey: i.key,
    // An epic's due date stands in for a release date (used by the overview).
    ...(i.fields?.duedate ? { releaseDate: i.fields.duedate } : {}),
  }));
}

/** JQL for the work items in a release: by fix version, or the epic's children in epic mode. */
export function releaseJql(release: Release): string {
  return release.kind === 'epic' && release.epicKey
    ? `parent = ${release.epicKey} ORDER BY key ASC`
    : `fixVersion = ${release.id} ORDER BY key ASC`;
}

/**
 * Every work item in the release, paging through Jira's enhanced search
 * (`nextPageToken`). `maxItems` guards against runaway releases.
 */
/** Greenlight checks at most this many work items per release (keeps loads fast). */
export const MAX_RELEASE_ITEMS = 500;

export async function loadReleaseItems(
  client: ProviderClient,
  release: Release,
  maxItems = MAX_RELEASE_ITEMS,
  siteUrl?: string,
): Promise<(WorkItem & { issueId: string })[]> {
  const jql = encodeURIComponent(releaseJql(release));
  const items: (WorkItem & { issueId: string })[] = [];
  let pageToken: string | undefined;
  do {
    const tokenParam = pageToken ? `&nextPageToken=${encodeURIComponent(pageToken)}` : '';
    const page = (await client.jiraGet(
      `/rest/api/3/search/jql?jql=${jql}&fields=${ISSUE_FIELDS}&maxResults=100${tokenParam}`,
    )) as { issues?: JiraIssue[]; nextPageToken?: string; isLast?: boolean };
    for (const issue of page.issues ?? []) items.push(mapIssue(issue, siteUrl));
    pageToken = page.isLast === false || page.nextPageToken ? page.nextPageToken : undefined;
  } while (pageToken && items.length < maxItems);
  return items;
}
