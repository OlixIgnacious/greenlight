import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/domain/config';
import { ruleG2, ruleG2b, ruleG3, ruleG4 } from '../src/domain/rules/codeRules';
import { bundle, daysAgo, deployment, item, NOW, pr } from './fixtures';

const cfg = DEFAULT_CONFIG;

describe('G2 done item without code', () => {
  it('flags a done Story with no PR', () => {
    const gaps = ruleG2(bundle({ workItems: [item('GL-1')] }), cfg);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({ id: 'G2:GL-1', severity: 'warning', workItemKeys: ['GL-1'] });
    expect(gaps[0]!.evidence[0]!.url).toContain('GL-1');
  });

  it('passes when any PR references the item, including one PR for several items', () => {
    const b = bundle({
      workItems: [item('GL-1'), item('GL-2')],
      pullRequests: [pr('1', { workItemKeys: ['GL-1', 'GL-2'] })],
    });
    expect(ruleG2(b, cfg)).toEqual([]);
  });

  it('ignores items that are not done and types that need no code', () => {
    const b = bundle({
      workItems: [item('GL-1', { statusCategory: 'inprogress' }), item('GL-2', { type: 'Epic' })],
    });
    expect(ruleG2(b, cfg)).toEqual([]);
  });

  it('matches issue types case-insensitively', () => {
    expect(ruleG2(bundle({ workItems: [item('GL-1', { type: 'bug' })] }), cfg)).toHaveLength(1);
  });
});

describe('G2b in-progress item without code', () => {
  it('flags an item in progress longer than staleDays with no PR', () => {
    const b = bundle({
      workItems: [item('GL-1', { statusCategory: 'inprogress', statusCategoryChangedAt: daysAgo(8) })],
    });
    const gaps = ruleG2b(b, cfg, NOW);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({ severity: 'info', title: expect.stringContaining('8 days') });
  });

  it('does not flag at exactly staleDays (boundary is "more than")', () => {
    const b = bundle({
      workItems: [item('GL-1', { statusCategory: 'inprogress', statusCategoryChangedAt: daysAgo(7) })],
    });
    expect(ruleG2b(b, cfg, NOW)).toEqual([]);
  });

  it('falls back to updatedAt when the status change time is unknown', () => {
    const b = bundle({ workItems: [item('GL-1', { statusCategory: 'inprogress', updatedAt: daysAgo(9) })] });
    expect(ruleG2b(b, cfg, NOW)).toHaveLength(1);
  });

  it('passes when a PR exists', () => {
    const b = bundle({
      workItems: [item('GL-1', { statusCategory: 'inprogress', statusCategoryChangedAt: daysAgo(20) })],
      pullRequests: [pr('1', { state: 'open', workItemKeys: ['GL-1'] })],
    });
    expect(ruleG2b(b, cfg, NOW)).toEqual([]);
  });
});

describe('G3 merged but not deployed (exact, by commits)', () => {
  it('flags a merged PR whose commits are in no successful production deployment', () => {
    const b = bundle({
      workItems: [item('GL-1')],
      pullRequests: [pr('1', { workItemKeys: ['GL-1'], commitIds: ['a', 'b'] })],
      deployments: [deployment('d1', { commitIds: ['a'] })],
    });
    const gaps = ruleG3(b);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({ id: 'G3:1', severity: 'blocker', approximate: false });
    expect(gaps[0]!.detail).toContain('1 of 2 commits');
  });

  it('passes when every commit shipped, even across several deployments', () => {
    const b = bundle({
      workItems: [item('GL-1')],
      pullRequests: [pr('1', { workItemKeys: ['GL-1'], commitIds: ['a', 'b'] })],
      deployments: [deployment('d1', { commitIds: ['a'] }), deployment('d2', { commitIds: ['b'] })],
    });
    expect(ruleG3(b)).toEqual([]);
  });

  it('does not count failed, rolled-back or staging deployments', () => {
    const b = bundle({
      workItems: [item('GL-1')],
      pullRequests: [pr('1', { workItemKeys: ['GL-1'], commitIds: ['a'] })],
      deployments: [
        deployment('d1', { commitIds: ['a'], state: 'failed' }),
        deployment('d2', { commitIds: ['a'], state: 'rolledback' }),
        deployment('d3', { commitIds: ['a'], environment: 'staging' }),
      ],
    });
    expect(ruleG3(b)).toHaveLength(1);
  });

  it('ignores open PRs and PRs not linked to release items', () => {
    const b = bundle({
      workItems: [item('GL-1')],
      pullRequests: [
        pr('1', { state: 'open', workItemKeys: ['GL-1'], commitIds: ['a'] }),
        pr('2', { workItemKeys: ['OTHER-9'], commitIds: ['b'] }),
      ],
    });
    expect(ruleG3(b)).toEqual([]);
  });
});

describe('G3 approximate mode (no commit data)', () => {
  const base = {
    workItems: [item('GL-1')],
    pullRequests: [pr('1', { workItemKeys: ['GL-1'], lastUpdatedAt: daysAgo(5) })],
    capabilities: { pullRequests: true, deployments: true, commits: false, requirementDocs: true },
  };

  it('passes when a production deployment for the item happened after the PR update', () => {
    const b = bundle({ ...base, deployments: [deployment('d1', { workItemKeys: ['GL-1'], deployedAt: daysAgo(3) })] });
    expect(ruleG3(b)).toEqual([]);
  });

  it('flags and marks approximate when the only deployment is older than the PR', () => {
    const b = bundle({ ...base, deployments: [deployment('d1', { workItemKeys: ['GL-1'], deployedAt: daysAgo(9) })] });
    const gaps = ruleG3(b);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({ approximate: true });
  });

  it('compares instants, not strings (different timezone offsets)', () => {
    const b = bundle({
      ...base,
      pullRequests: [pr('1', { workItemKeys: ['GL-1'], lastUpdatedAt: '2026-12-05T10:00:00+05:30' })],
      deployments: [deployment('d1', { workItemKeys: ['GL-1'], deployedAt: '2026-12-05T05:00:00Z' })],
    });
    // 10:00 IST = 04:30 UTC, so the 05:00 UTC deployment is later: no gap.
    expect(ruleG3(b)).toEqual([]);
  });
});

describe('G4 done item with open or declined PR', () => {
  it('flags each open or declined PR on a done item', () => {
    const b = bundle({
      workItems: [item('GL-1')],
      pullRequests: [
        pr('1', { state: 'open', workItemKeys: ['GL-1'] }),
        pr('2', { state: 'declined', workItemKeys: ['GL-1'] }),
        pr('3', { state: 'merged', workItemKeys: ['GL-1'] }),
      ],
    });
    const gaps = ruleG4(b);
    expect(gaps.map((g) => g.id)).toEqual(['G4:GL-1:1', 'G4:GL-1:2']);
    expect(gaps[1]!.title).toContain('declined');
  });

  it('ignores items that are not done', () => {
    const b = bundle({
      workItems: [item('GL-1', { statusCategory: 'inprogress' })],
      pullRequests: [pr('1', { state: 'open', workItemKeys: ['GL-1'] })],
    });
    expect(ruleG4(b)).toEqual([]);
  });
});
