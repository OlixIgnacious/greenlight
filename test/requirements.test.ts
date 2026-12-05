import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/domain/config';
import { evaluate } from '../src/domain/evaluate';
import type { ProviderClient } from '../src/providers/client';
import { docKey, loadRequirementDocs, releaseLabel } from '../src/providers/requirements';
import { bundle, item, NOW } from './fixtures';

const version = { id: '10003', projectKey: 'GL', name: '2.4.0', released: false };
const PAGE_A = 'https://x.atlassian.net/wiki/spaces/GLR/pages/1001/Saved+cards';
const PAGE_B = 'https://x.atlassian.net/wiki/spaces/GLR/pages/1002/Refunds';

function client(routes: Record<string, unknown>): ProviderClient {
  return {
    async jiraGet(path) {
      if (!(path in routes)) throw new Error(`404 ${path}`);
      return routes[path];
    },
    async graph() {
      return {};
    },
  };
}

describe('docKey', () => {
  it('matches Confluence pages by page id whatever the URL form', () => {
    expect(docKey(PAGE_A)).toBe('confluence-page:1001');
    expect(docKey('https://x.atlassian.net/wiki/pages/viewpage.action?pageId=1001')).toBe('confluence-page:1001');
    expect(docKey('https://docs.example.com/spec/?v=2#top')).toBe('https://docs.example.com/spec');
  });
});

describe('loadRequirementDocs (G1)', () => {
  it('takes related work in the requirements category and finds the items that link to each page', async () => {
    const result = await loadRequirementDocs(
      client({
        '/rest/api/3/version/10003/relatedwork': [
          { category: 'Requirements', title: 'Saved cards', url: PAGE_A },
          { category: 'requirements', title: 'Refunds', url: PAGE_B },
          { category: 'Design', title: 'Mockups', url: 'https://figma.com/x' },
        ],
        '/rest/api/3/issue/GL-21/remotelink': [{ object: { url: `${PAGE_A}?focus=1` } }],
        '/rest/api/3/issue/GL-22/remotelink': [],
      }),
      version,
      [item('GL-21'), item('GL-22')],
      DEFAULT_CONFIG,
    );
    expect(result.ok).toBe(true);
    expect(result.docs.map((d) => [d.title, d.linkedWorkItemKeys])).toEqual([
      ['Saved cards', ['GL-21']],
      ['Refunds', []],
    ]);
    const { gaps, verdict } = evaluate(
      bundle({ workItems: [item('GL-21'), item('GL-22')], requirementDocs: result.docs, capabilities: { pullRequests: false, deployments: false, commits: false, requirementDocs: true } }),
      DEFAULT_CONFIG,
      NOW,
    );
    expect(gaps.map((g) => g.id)).toEqual(['G1:confluence-page:1002']);
    expect(verdict.metrics.requirementToItemCoverage).toBe(0.5);
  });

  it('is skipped in epic mode and when related work cannot be read', async () => {
    const epic = { ...version, id: 'epic-1', kind: 'epic' as const, epicKey: 'GL-40' };
    expect(await loadRequirementDocs(client({}), epic, [], DEFAULT_CONFIG)).toEqual({ ok: false, docs: [] });
    expect(await loadRequirementDocs(client({}), version, [], DEFAULT_CONFIG)).toEqual({ ok: false, docs: [] });
  });

  it('runs with no docs when the release has no requirement links', async () => {
    const r = await loadRequirementDocs(client({ '/rest/api/3/version/10003/relatedwork': [] }), version, [item('GL-1')], DEFAULT_CONFIG);
    expect(r).toEqual({ ok: true, docs: [], sources: ['jira'] });
  });
});

describe('Confluence as an optional extra source', () => {
  const cql = encodeURIComponent('type = page AND label = "requirements" AND label = "release-gl-2-4-0"');
  const searchPath = `/wiki/rest/api/search?cql=${cql}&limit=50`;
  const confluenceResult = {
    _links: { base: 'https://x.atlassian.net/wiki' },
    results: [
      { content: { id: '1001', title: 'Saved cards', _links: { webui: '/spaces/GLR/pages/1001/Saved+cards' } } },
      { content: { id: '1003', title: 'Gift cards', _links: { webui: '/spaces/GLR/pages/1003/Gift+cards' } } },
    ],
  };

  it('builds the release label Confluence allows, qualified by project', () => {
    expect(releaseLabel('GL', '2.4.0')).toBe('release-gl-2-4-0');
    expect(releaseLabel('PAY', ' Q4 Launch (EU) ')).toBe('release-pay-q4-launch-eu');
  });

  it('gives two projects with a release of the same name different labels, so they do not share pages', () => {
    expect(releaseLabel('GL', '2.4.0')).not.toBe(releaseLabel('GLS', '2.4.0'));
  });

  it('merges labelled Confluence pages with related work, counting a page in both only once', async () => {
    const c = {
      ...client({
        '/rest/api/3/version/10003/relatedwork': [{ category: 'Requirements', title: 'Saved cards', url: PAGE_A }],
        '/rest/api/3/issue/GL-16/remotelink': [{ object: { url: 'https://x.atlassian.net/wiki/spaces/GLR/pages/1003/Gift+cards' } }],
      }),
      async confluenceGet(path: string) {
        if (path !== searchPath) throw new Error(`unexpected ${path}`);
        return confluenceResult;
      },
    };
    const r = await loadRequirementDocs(c, version, [item('GL-16')], DEFAULT_CONFIG);
    expect(r.sources).toEqual(['jira', 'confluence']);
    expect(r.docs.map((d) => [d.id, d.title, d.linkedWorkItemKeys])).toEqual([
      ['confluence-page:1001', 'Saved cards', []],
      ['confluence-page:1003', 'Gift cards', ['GL-16']],
    ]);
  });

  it('falls back to Jira alone when Confluence is not available', async () => {
    const c = {
      ...client({ '/rest/api/3/version/10003/relatedwork': [] }),
      async confluenceGet() {
        throw new Error('403 app not installed in Confluence');
      },
    };
    expect(await loadRequirementDocs(c, version, [], DEFAULT_CONFIG)).toEqual({ ok: true, docs: [], sources: ['jira'] });
  });

  it('links Confluence pages on the site, not on the API gateway Forge reports', async () => {
    const viaGateway = { ...confluenceResult, _links: { base: 'https://api.atlassian.com/ex/confluence/cloud-1/wiki' } };
    const c = { ...client({}), confluenceGet: async () => viaGateway };
    const withSite = await loadRequirementDocs(c, version, [], DEFAULT_CONFIG, 'https://x.atlassian.net');
    expect(withSite.docs[0]!.url).toBe('https://x.atlassian.net/wiki/spaces/GLR/pages/1001/Saved+cards');
  });

  it('uses Confluence alone when related work cannot be read', async () => {
    const c = { ...client({}), confluenceGet: async () => confluenceResult };
    const r = await loadRequirementDocs(c, version, [], DEFAULT_CONFIG);
    expect(r).toMatchObject({ ok: true, sources: ['confluence'] });
    expect(r.docs).toHaveLength(2);
  });
});
