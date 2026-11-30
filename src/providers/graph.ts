/**
 * Teamwork Graph provider: pull requests and deployments for a set of issues,
 * through the persisted query `greenlight_releaseDevArtifacts`
 * (see docs/GRAPH_QUERIES.md). Always runs as the viewing user.
 */
import type { RuleConfig } from '../domain/config';
import type { Deployment, DeploymentEnvironment, DeploymentState, PullRequest, PullRequestState } from '../domain/types';
import { GRAPH_PAGE_SIZE, GRAPH_QUERIES } from '../graphQueries';
import { errorMessage, type ProviderClient } from './client';

export const RELEASE_DEV_ARTIFACTS_QUERY = `
  query greenlight_releaseDevArtifacts($queryKey: String!, $queryParams: CypherRequestParams, $first: Int) {
    customQuery(queryKey: $queryKey, queryParams: $queryParams, first: $first) {
      edges { node { columns { key value {
        __typename
        ... on CypherQueryResultNode { id data { __typename ... on JiraWorkItem { key } } }
        ... on CypherQueryResultListNode { nodes { __typename ... on CypherQueryResultNode { id data {
          __typename
          ... on ExternalPullRequest { displayId title status url lastUpdatedAt }
          ... on ExternalDeployment { displayName state url lastUpdatedAt createdAt environment { displayName type } }
        } } } }
      } } } }
      pageInfo { hasNextPage endCursor }
    }
  }`;

/** Issues to look up: Jira key plus numeric id (for the ARI). */
export interface IssueRef {
  key: string;
  issueId: string;
}

export interface DevArtifacts {
  /** False when the graph call failed; the rules that need it are then skipped. */
  ok: boolean;
  pullRequests: PullRequest[];
  deployments: Deployment[];
  warnings: string[];
}

// ---- Raw response shapes (only what we read) ----
interface RawNode {
  __typename?: string;
  id?: string;
  data?: Record<string, unknown> & { __typename?: string };
}
interface RawColumn {
  key: string;
  value?: (RawNode & { nodes?: RawNode[] }) | null;
}
interface RawResponse {
  customQuery?: { edges?: { node?: { columns?: RawColumn[] } }[] } | null;
}

export function issueAri(cloudId: string, issueId: string): string {
  return `ari:cloud:jira:${cloudId}:issue/${issueId}`;
}

export function mapPrState(status: unknown): PullRequestState {
  const s = String(status ?? '').toUpperCase();
  if (s === 'MERGED') return 'merged';
  if (s === 'DECLINED' || s === 'REJECTED' || s === 'CLOSED') return 'declined';
  return 'open'; // OPEN, DRAFT, unknown
}

export function mapDeploymentState(state: unknown): DeploymentState {
  const s = String(state ?? '').toUpperCase();
  if (s === 'SUCCESSFUL' || s === 'SUCCESS') return 'success';
  if (s === 'FAILED') return 'failed';
  if (s === 'ROLLED_BACK') return 'rolledback';
  return 'unknown'; // PENDING, IN_PROGRESS, CANCELLED, UNKNOWN
}

export function mapEnvironment(
  env: { displayName?: unknown; type?: unknown } | undefined,
  config: RuleConfig,
): DeploymentEnvironment {
  const type = String(env?.type ?? '').toUpperCase();
  const name = String(env?.displayName ?? '').toLowerCase();
  if (type === 'PRODUCTION' || config.productionEnvNames.some((n) => n.toLowerCase() === name)) return 'production';
  if (type === 'STAGING') return 'staging';
  return 'other';
}

/**
 * Parse one customQuery response into PRs and deployments keyed to issues.
 * The same PR or deployment can appear under several issues; they are merged
 * so each object appears once with all its work item keys.
 */
export function parseDevArtifacts(
  raw: unknown,
  config: RuleConfig,
  prs: Map<string, PullRequest>,
  deployments: Map<string, Deployment>,
): void {
  const edges = (raw as RawResponse)?.customQuery?.edges ?? [];
  for (const edge of edges) {
    const columns = edge.node?.columns ?? [];
    const issueKey = columns.find((c) => c.key === 'issue')?.value?.data?.key;
    if (typeof issueKey !== 'string') continue;

    for (const node of columns.find((c) => c.key === 'pullRequests')?.value?.nodes ?? []) {
      const d = node.data;
      if (!node.id || d?.__typename !== 'ExternalPullRequest') continue;
      const existing = prs.get(node.id);
      if (existing) {
        if (!existing.workItemKeys.includes(issueKey)) existing.workItemKeys.push(issueKey);
        continue;
      }
      prs.set(node.id, {
        id: node.id,
        url: String(d.url ?? ''),
        title: String(d.title ?? ''),
        displayId: d.displayId ? String(d.displayId) : undefined,
        state: mapPrState(d.status),
        lastUpdatedAt: String(d.lastUpdatedAt ?? ''),
        commitIds: [],
        workItemKeys: [issueKey],
      });
    }

    for (const node of columns.find((c) => c.key === 'deployments')?.value?.nodes ?? []) {
      const d = node.data;
      if (!node.id || d?.__typename !== 'ExternalDeployment') continue;
      const existing = deployments.get(node.id);
      if (existing) {
        if (!existing.workItemKeys.includes(issueKey)) existing.workItemKeys.push(issueKey);
        continue;
      }
      deployments.set(node.id, {
        id: node.id,
        url: d.url ? String(d.url) : undefined,
        environment: mapEnvironment(d.environment as { displayName?: unknown; type?: unknown } | undefined, config),
        state: mapDeploymentState(d.state),
        // The deployment time: lastUpdatedAt is when it finished; fall back to createdAt.
        deployedAt: String(d.lastUpdatedAt ?? d.createdAt ?? ''),
        commitIds: [],
        workItemKeys: [issueKey],
      });
    }
  }
}

/** Run `tasks` with at most `limit` in flight. */
async function inBatches<T>(tasks: (() => Promise<T>)[], limit: number): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const index = next++;
      results[index] = await tasks[index]!();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return results;
}

/**
 * Load PRs and deployments for the given issues. Issues are sent in chunks of
 * GRAPH_PAGE_SIZE (one result row per issue), a few chunks at a time.
 * Never throws: failures become `ok: false` plus a warning.
 */
export async function loadDevArtifacts(
  client: ProviderClient,
  cloudId: string,
  issues: IssueRef[],
  config: RuleConfig,
  concurrency = 4,
): Promise<DevArtifacts> {
  const prs = new Map<string, PullRequest>();
  const deployments = new Map<string, Deployment>();
  if (issues.length === 0) return { ok: true, pullRequests: [], deployments: [], warnings: [] };

  const chunks: IssueRef[][] = [];
  for (let i = 0; i < issues.length; i += GRAPH_PAGE_SIZE) chunks.push(issues.slice(i, i + GRAPH_PAGE_SIZE));

  try {
    const responses = await inBatches(
      chunks.map((chunk) => () =>
        client.graph(RELEASE_DEV_ARTIFACTS_QUERY, {
          queryKey: GRAPH_QUERIES.releaseDevArtifacts,
          queryParams: { issueAris: chunk.map((i) => issueAri(cloudId, i.issueId)) },
          first: GRAPH_PAGE_SIZE,
        }),
      ),
      concurrency,
    );
    const errors = responses.flatMap((r) => r.errors ?? []);
    if (errors.length > 0) {
      return {
        ok: false,
        pullRequests: [],
        deployments: [],
        warnings: [`Code data could not be loaded from the Teamwork Graph: ${errors[0]!.message}`],
      };
    }
    for (const response of responses) parseDevArtifacts(response.data, config, prs, deployments);
  } catch (error) {
    return {
      ok: false,
      pullRequests: [],
      deployments: [],
      warnings: [`Code data could not be loaded from the Teamwork Graph: ${errorMessage(error)}`],
    };
  }
  return { ok: true, pullRequests: [...prs.values()], deployments: [...deployments.values()], warnings: [] };
}
