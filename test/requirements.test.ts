import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/domain/config';
import { evaluate } from '../src/domain/evaluate';
import type { ProviderClient } from '../src/providers/client';
import { docKey, loadRequirementDocs } from '../src/providers/requirements';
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
    expect(r).toEqual({ ok: true, docs: [] });
  });
});
