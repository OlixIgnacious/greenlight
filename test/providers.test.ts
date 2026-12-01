import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/domain/config';
import { evaluate } from '../src/domain/evaluate';
import type { GraphResponse, ProviderClient } from '../src/providers/client';
import { collectEvidence, NO_CODE_DATA_WARNING } from '../src/providers/collect';
import { issueAri, loadDevArtifacts, mapEnvironment } from '../src/providers/graph';
import { listEpics, listReleases, loadReleaseItems, mapIssue, releaseJql } from '../src/providers/jira';
import { NOW } from './fixtures';

const SITE = 'https://example.atlassian.net';
const CLOUD = 'cloud-1';
const release = { id: '10001', projectKey: 'GL', name: '2.4.0', released: false };

/** A Jira search result issue in the shape the enhanced search API returns. */
function jiraIssue(key: string, id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    key,
    self: `${SITE}/rest/api/3/issue/${id}`,
    fields: {
      summary: `Summary ${key}`,
      issuetype: { name: 'Story' },
      status: { name: 'Done', statusCategory: { key: 'done' } },
      project: { key: key.split('-')[0] },
      created: '2026-11-01T10:00:00.000+0000',
      updated: '2026-12-09T10:00:00.000+0000',
      issuelinks: [],
      ...extra,
    },
  };
}

/** One customQuery row, as recorded from the real API on 30 Nov. */
function graphRow(key: string, prs: object[], deployments: object[]) {
  return {
    node: {
      columns: [
        { key: 'issue', value: { __typename: 'CypherQueryResultNode', id: 'x', data: { __typename: 'JiraWorkItem', key } } },
        { key: 'pullRequests', value: { __typename: 'CypherQueryResultListNode', nodes: prs } },
        { key: 'deployments', value: { __typename: 'CypherQueryResultListNode', nodes: deployments } },
      ],
    },
  };
}

const PR1 = {
  __typename: 'CypherQueryResultNode',
  id: 'ari:pr/1',
  data: {
    __typename: 'ExternalPullRequest',
    displayId: '#1',
    title: 'KAN-1 Greenlight graph test',
    status: 'MERGED',
    url: 'https://github.com/o/r/pull/1',
    lastUpdatedAt: '2026-11-30T18:05:14.000Z',
  },
};
const DEPLOY1 = {
  __typename: 'CypherQueryResultNode',
  id: 'ari:deploy/1',
  data: {
    __typename: 'ExternalDeployment',
    displayName: 'Merge pull request #1',
    state: 'SUCCESSFUL',
    url: 'https://github.com/o/r/actions/runs/1',
    lastUpdatedAt: '2026-11-30T18:05:25.000Z',
    createdAt: '2026-11-30T18:05:25.000Z',
    environment: { displayName: 'production', type: 'PRODUCTION' },
  },
};

function fakeClient(opts: {
  jira?: Record<string, unknown>;
  graph?: (variables: Record<string, unknown>) => GraphResponse | Promise<GraphResponse>;
}): ProviderClient & { graphCalls: Record<string, unknown>[] } {
  const graphCalls: Record<string, unknown>[] = [];
  return {
    graphCalls,
    async jiraGet(path) {
      const match = Object.keys(opts.jira ?? {}).find((prefix) => path.startsWith(prefix));
      if (!match) throw new Error(`Unexpected Jira path ${path}`);
      return opts.jira![match];
    },
    async graph(_query, variables = {}) {
      graphCalls.push(variables);
      return opts.graph ? opts.graph(variables) : { data: { customQuery: { edges: [] } } };
    },
  };
}

describe('Jira provider', () => {
  it('maps an issue, its status category, URL and blocking links', () => {
    const item = mapIssue(
      jiraIssue('GL-1', '100', {
        status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
        issuelinks: [
          {
            type: { name: 'Blocks' },
            inwardIssue: { key: 'PAY-7', fields: { status: { statusCategory: { key: 'new' } } } },
          },
          { type: { name: 'Blocks' }, outwardIssue: { key: 'GL-9' } },
          { type: { name: 'Relates' }, outwardIssue: { key: 'GL-3' } },
        ],
      }) as never,
    );
    expect(item).toMatchObject({ key: 'GL-1', issueId: '100', statusCategory: 'inprogress', url: `${SITE}/browse/GL-1` });
    expect(item.links).toEqual([
      { type: 'isBlockedBy', otherKey: 'PAY-7', otherProjectKey: 'PAY', otherStatusCategory: 'todo', otherUrl: `${SITE}/browse/PAY-7` },
      { type: 'blocks', otherKey: 'GL-9', otherProjectKey: 'GL', otherStatusCategory: 'todo', otherUrl: `${SITE}/browse/GL-9` },
      { type: 'relates', otherKey: 'GL-3', otherProjectKey: 'GL', otherStatusCategory: 'todo', otherUrl: `${SITE}/browse/GL-3` },
    ]);
  });

  it('builds browsable links from the site URL when Forge returns gateway "self" URLs', () => {
    // Through requestJira / asUser, `self` points at the API gateway, which a browser cannot open.
    const gateway = `https://api.atlassian.com/ex/jira/${CLOUD}`;
    const raw = jiraIssue('GL-19', '119', {
      issuelinks: [{ type: { name: 'Blocks' }, inwardIssue: { key: 'PAY-1', fields: { status: { statusCategory: { key: 'new' } } } } }],
    });
    const viaGateway = { ...raw, self: `${gateway}/rest/api/3/issue/119` };

    const withSite = mapIssue(viaGateway as never, `${SITE}/`);
    expect(withSite.url).toBe(`${SITE}/browse/GL-19`);
    expect(withSite.links[0]!.otherUrl).toBe(`${SITE}/browse/PAY-1`);

    // Without a site URL there is no link at all, rather than a broken gateway link.
    const withoutSite = mapIssue(viaGateway as never);
    expect(withoutSite.url).toBeUndefined();
    expect(withoutSite.links[0]!.otherUrl).toBeUndefined();
  });

  it('lists non-archived releases, unreleased first', async () => {
    const client = fakeClient({
      jira: {
        '/rest/api/3/project/GL/versions': [
          { id: '1', name: '2.2.0', released: true, releaseDate: '2026-10-01' },
          { id: '2', name: '2.4.0', released: false },
          { id: '3', name: 'old', released: true, archived: true },
        ],
      },
    });
    expect((await listReleases(client, 'GL')).map((r) => r.name)).toEqual(['2.4.0', '2.2.0']);
  });

  it('pages through search results with nextPageToken', async () => {
    const calls: string[] = [];
    const client: ProviderClient = {
      async jiraGet(path) {
        calls.push(path);
        return path.includes('nextPageToken=t2')
          ? { issues: [jiraIssue('GL-2', '2')], isLast: true }
          : { issues: [jiraIssue('GL-1', '1')], nextPageToken: 't2', isLast: false };
      },
      async graph() {
        return {};
      },
    };
    const items = await loadReleaseItems(client, release);
    expect(items.map((i) => i.key)).toEqual(['GL-1', 'GL-2']);
    expect(calls[0]).toContain(encodeURIComponent('fixVersion = 10001'));
  });
});

describe('Graph provider', () => {
  it('maps environments by type or configured name', () => {
    expect(mapEnvironment({ type: 'PRODUCTION' }, DEFAULT_CONFIG)).toBe('production');
    expect(mapEnvironment({ displayName: 'Prod', type: 'UNMAPPED' }, DEFAULT_CONFIG)).toBe('production');
    expect(mapEnvironment({ type: 'STAGING' }, DEFAULT_CONFIG)).toBe('staging');
    expect(mapEnvironment(undefined, DEFAULT_CONFIG)).toBe('other');
  });

  it('parses PRs and deployments and merges objects shared by several issues', async () => {
    const client = fakeClient({
      graph: () => ({
        data: { customQuery: { edges: [graphRow('GL-1', [PR1], [DEPLOY1]), graphRow('GL-2', [PR1], [])] } },
      }),
    });
    const result = await loadDevArtifacts(
      client,
      CLOUD,
      [
        { key: 'GL-1', issueId: '1' },
        { key: 'GL-2', issueId: '2' },
      ],
      DEFAULT_CONFIG,
    );
    expect(result.ok).toBe(true);
    expect(result.pullRequests).toEqual([
      expect.objectContaining({ id: 'ari:pr/1', state: 'merged', displayId: '#1', workItemKeys: ['GL-1', 'GL-2'] }),
    ]);
    expect(result.deployments).toEqual([
      expect.objectContaining({ environment: 'production', state: 'success', deployedAt: '2026-11-30T18:05:25.000Z' }),
    ]);
    expect(client.graphCalls[0]).toMatchObject({ queryParams: { issueAris: [issueAri(CLOUD, '1'), issueAri(CLOUD, '2')] } });
  });

  it('sends issues in chunks of 25', async () => {
    const client = fakeClient({});
    const issues = Array.from({ length: 60 }, (_, i) => ({ key: `GL-${i}`, issueId: String(i) }));
    await loadDevArtifacts(client, CLOUD, issues, DEFAULT_CONFIG);
    expect(client.graphCalls.map((c) => (c.queryParams as { issueAris: string[] }).issueAris.length)).toEqual([25, 25, 10]);
  });

  it('turns GraphQL errors and thrown errors into ok:false with a warning', async () => {
    const withErrors = fakeClient({ graph: () => ({ errors: [{ message: 'QUERY_NOT_FOUND' }] }) });
    const r1 = await loadDevArtifacts(withErrors, CLOUD, [{ key: 'GL-1', issueId: '1' }], DEFAULT_CONFIG);
    expect(r1).toMatchObject({ ok: false, warnings: [expect.stringContaining('QUERY_NOT_FOUND')] });

    const throwing = fakeClient({ graph: () => Promise.reject(new Error('Status: 500')) });
    const r2 = await loadDevArtifacts(throwing, CLOUD, [{ key: 'GL-1', issueId: '1' }], DEFAULT_CONFIG);
    expect(r2).toMatchObject({ ok: false, warnings: [expect.stringContaining('Status: 500')] });
  });
});

describe('collectEvidence', () => {
  const jira = {
    '/rest/api/3/search/jql': {
      issues: [jiraIssue('GL-1', '1'), jiraIssue('GL-2', '2')],
      isLast: true,
    },
  };

  it('builds a mixed bundle that the rule engine can evaluate', async () => {
    const client = fakeClient({
      jira,
      graph: () => ({ data: { customQuery: { edges: [graphRow('GL-1', [PR1], [DEPLOY1])] } } }),
    });
    const bundle = await collectEvidence(client, { cloudId: CLOUD, release, config: DEFAULT_CONFIG, now: NOW });
    expect(bundle).toMatchObject({ source: 'mixed', warnings: [] });
    expect(bundle.capabilities).toEqual({ pullRequests: true, deployments: true, commits: false, requirementDocs: false });
    expect(bundle.workItems[0]).not.toHaveProperty('issueId');

    // GL-2 is done with no PR (G2). PR #1 was updated before its deployment, so no G3.
    const result = evaluate(bundle, DEFAULT_CONFIG, NOW);
    expect(result.gaps.map((g) => g.id)).toEqual(['G2:GL-2']);
  });

  it('switches to Jira-only mode when the release has no code data at all', async () => {
    const client = fakeClient({ jira });
    const bundle = await collectEvidence(client, { cloudId: CLOUD, release, config: DEFAULT_CONFIG, now: NOW });
    expect(bundle).toMatchObject({ source: 'jira-rest', warnings: [NO_CODE_DATA_WARNING] });
    expect(bundle.capabilities.pullRequests).toBe(false);
    expect(evaluate(bundle, DEFAULT_CONFIG, NOW).gaps).toEqual([]);
  });

  it('keeps Jira results when the graph fails', async () => {
    const client = fakeClient({ jira, graph: () => Promise.reject(new Error('boom')) });
    const bundle = await collectEvidence(client, { cloudId: CLOUD, release, config: DEFAULT_CONFIG, now: NOW });
    expect(bundle.workItems).toHaveLength(2);
    expect(bundle.capabilities.pullRequests).toBe(false);
    expect(bundle.warnings[0]).toContain('boom');
  });
});

describe('Epic mode (S4)', () => {
  it('lists open epics with prefixed ids so they never collide with version ids', async () => {
    const client = fakeClient({
      jira: { '/rest/api/3/search/jql': { issues: [{ id: '10040', key: 'GL-40', fields: { summary: 'Checkout v3' } }] } },
    });
    const epics = await listEpics(client, 'GL');
    expect(epics).toEqual([
      { id: 'epic-10040', projectKey: 'GL', name: 'GL-40 Checkout v3', released: false, kind: 'epic', epicKey: 'GL-40' },
    ]);
  });

  it('loads an epic’s children by parent and a version’s items by fix version', () => {
    expect(releaseJql({ id: 'epic-1', projectKey: 'GL', name: 'x', released: false, kind: 'epic', epicKey: 'GL-40' })).toBe(
      'parent = GL-40 ORDER BY key ASC',
    );
    expect(releaseJql(release)).toBe('fixVersion = 10001 ORDER BY key ASC');
  });
});
