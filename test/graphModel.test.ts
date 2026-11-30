import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/domain/config';
import { evaluate } from '../src/domain/evaluate';
import { buildGraph } from '../static/main/src/graphModel';
import { bundle, daysAgo, deployment, item, NOW, pr } from './fixtures';

function scenario() {
  const b = bundle({
    capabilities: { pullRequests: true, deployments: true, commits: false, requirementDocs: false },
    workItems: [
      item('GL-1'),
      item('GL-2'),
      item('GL-3', {
        statusCategory: 'inprogress',
        links: [{ type: 'isBlockedBy', otherKey: 'PAY-1', otherProjectKey: 'PAY', otherStatusCategory: 'inprogress' }],
      }),
    ],
    pullRequests: [
      pr('1', { workItemKeys: ['GL-1'], lastUpdatedAt: daysAgo(5) }),
      pr('2', { workItemKeys: ['GL-2'], lastUpdatedAt: daysAgo(1) }),
    ],
    deployments: [deployment('d1', { workItemKeys: ['GL-1'], deployedAt: daysAgo(4) })],
  });
  const { gaps } = evaluate(b, DEFAULT_CONFIG, NOW);
  return buildGraph(b, gaps);
}

describe('buildGraph', () => {
  it('creates one node per item, PR, deployment and external blocker in the right columns', () => {
    const g = scenario();
    const byId = Object.fromEntries(g.nodes.map((n) => [n.id, n]));
    expect(byId['item:GL-1']).toMatchObject({ kind: 'item', column: 1 });
    expect(byId['item:PAY-1']).toMatchObject({ kind: 'blocker', column: 0 });
    expect(byId['pr:1']).toMatchObject({ kind: 'pr', column: 2, label: 'PR #1' });
    expect(byId['deploy:d1']).toMatchObject({ kind: 'deployment', column: 3, label: 'Production' });
  });

  it('connects deployments to the merged PR they shipped, and blockers to the item they block', () => {
    const edges = scenario().edges.map((e) => `${e.kind}:${e.from}->${e.to}`);
    expect(edges).toContain('deployed:pr:1->deploy:d1');
    expect(edges).toContain('blocks:item:PAY-1->item:GL-3');
    expect(edges).toContain('code:item:GL-2->pr:2');
    expect(edges.filter((e) => e.startsWith('shipped:'))).toEqual([]);
  });

  it('marks nodes with their gaps and worst severity', () => {
    const byId = Object.fromEntries(scenario().nodes.map((n) => [n.id, n]));
    // PR 2 merged after the only deployment -> G3 on the PR and its item.
    expect(byId['pr:2']).toMatchObject({ severity: 'blocker', ruleIds: ['G3'] });
    expect(byId['item:GL-2']).toMatchObject({ severity: 'blocker' });
    expect(byId['item:GL-3']).toMatchObject({ severity: 'blocker', ruleIds: ['G5'] });
    expect(byId['item:PAY-1']).toMatchObject({ severity: 'blocker' });
    expect(byId['item:GL-1']!.severity).toBeUndefined();
  });

  it('puts problem items first and never stacks two nodes in one cell', () => {
    const g = scenario();
    const items = g.nodes.filter((n) => n.kind === 'item').sort((a, b) => a.row - b.row);
    expect(items.map((n) => n.label)).toEqual(['GL-2', 'GL-3', 'GL-1']);
    const cells = g.nodes.map((n) => `${n.column}:${n.row}`);
    expect(new Set(cells).size).toBe(cells.length);
    expect(g.rows).toBe(3);
  });

  it('handles an empty release', () => {
    expect(buildGraph(bundle(), [])).toEqual({ nodes: [], edges: [], rows: 0 });
  });
});
