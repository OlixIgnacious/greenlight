import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/domain/config';
import { ruleG1, ruleG5, ruleG6, ruleG7 } from '../src/domain/rules/workRules';
import type { Link } from '../src/domain/types';
import { baseline, bundle, daysAgo, doc, item, NOW } from './fixtures';

const cfg = DEFAULT_CONFIG;

function blockedBy(otherKey: string, overrides: Partial<Link> = {}): Link {
  return {
    type: 'isBlockedBy',
    otherKey,
    otherProjectKey: otherKey.split('-')[0]!,
    otherStatusCategory: 'inprogress',
    ...overrides,
  };
}

describe('G1 requirement without work item', () => {
  it('flags docs with no linked item in the release', () => {
    const b = bundle({ workItems: [item('GL-1')], requirementDocs: [doc('p1', ['GL-1']), doc('p2', ['GL-99'])] });
    const gaps = ruleG1(b);
    expect(gaps.map((g) => g.id)).toEqual(['G1:p2']);
    expect(gaps[0]).toMatchObject({ severity: 'blocker' });
    expect(gaps[0]!.evidence[0]).toMatchObject({ type: 'requirementDoc', url: expect.stringContaining('p2') });
  });
});

describe('G5 external blocker', () => {
  it('flags an open item blocked by an unfinished item in another project', () => {
    const b = bundle({ workItems: [item('GL-1', { statusCategory: 'inprogress', links: [blockedBy('PAY-7')] })] });
    const gaps = ruleG5(b);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({ id: 'G5:GL-1:PAY-7', severity: 'blocker' });
    expect(gaps[0]!.title).toContain('project PAY');
  });

  it('flags a blocker in the same project owned by a different team', () => {
    const b = bundle({
      workItems: [
        item('GL-1', { statusCategory: 'todo', teamId: 't1', links: [blockedBy('GL-9', { otherTeamId: 't2' })] }),
      ],
    });
    expect(ruleG5(b)[0]!.title).toContain('another team');
  });

  it('ignores same-team blockers, finished blockers, finished items and non-blocking links', () => {
    const b = bundle({
      workItems: [
        item('GL-1', { statusCategory: 'inprogress', links: [blockedBy('GL-2')] }),
        item('GL-3', { statusCategory: 'inprogress', links: [blockedBy('PAY-1', { otherStatusCategory: 'done' })] }),
        item('GL-4', { statusCategory: 'done', links: [blockedBy('PAY-2')] }),
        item('GL-5', { statusCategory: 'todo', links: [blockedBy('PAY-3', { type: 'relates' })] }),
        item('GL-6', { statusCategory: 'todo', teamId: 't1', links: [blockedBy('GL-7')] }),
      ],
    });
    expect(ruleG5(b)).toEqual([]);
  });
});

describe('G6 stale item', () => {
  it('flags unfinished items not updated for more than staleDays', () => {
    const b = bundle({
      workItems: [
        item('GL-1', { statusCategory: 'todo', updatedAt: daysAgo(8) }),
        item('GL-2', { statusCategory: 'inprogress', updatedAt: daysAgo(7) }),
        item('GL-3', { statusCategory: 'done', updatedAt: daysAgo(30) }),
      ],
    });
    const gaps = ruleG6(b, cfg, NOW);
    expect(gaps.map((g) => g.id)).toEqual(['G6:GL-1']);
    expect(gaps[0]!.title).toContain('8 days');
  });

  it('respects a custom staleDays', () => {
    const b = bundle({ workItems: [item('GL-1', { statusCategory: 'todo', updatedAt: daysAgo(4) })] });
    expect(ruleG6(b, { ...cfg, staleDays: 3 }, NOW)).toHaveLength(1);
  });
});

describe('G7 scope change after freeze', () => {
  const keys = (n: number) => Array.from({ length: n }, (_, i) => `GL-${i + 1}`);

  it('does nothing without a baseline', () => {
    expect(ruleG7(bundle({ workItems: [item('GL-1')] }), cfg)).toEqual([]);
  });

  it('warns when added items are within the ratio (25% of 8 = 2 allowed)', () => {
    const b = bundle({ baseline: baseline(keys(8)), workItems: keys(10).map((k) => item(k)) });
    const gaps = ruleG7(b, cfg);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({ severity: 'warning', workItemKeys: ['GL-9', 'GL-10'] });
  });

  it('becomes a blocker above the ratio', () => {
    const b = bundle({ baseline: baseline(keys(8)), workItems: keys(11).map((k) => item(k)) });
    expect(ruleG7(b, cfg)[0]).toMatchObject({ severity: 'blocker' });
  });

  it('treats any addition to an empty baseline as a blocker', () => {
    const b = bundle({ baseline: baseline([]), workItems: [item('GL-1')] });
    expect(ruleG7(b, cfg)[0]).toMatchObject({ severity: 'blocker' });
  });

  it('reports removed items as info and shows who/when added if known', () => {
    const b = bundle({
      baseline: baseline(['GL-1', 'GL-2']),
      workItems: [item('GL-1'), item('GL-3', { fixVersionAddedAt: daysAgo(2) })],
    });
    const gaps = ruleG7(b, cfg);
    expect(gaps.map((g) => g.severity)).toEqual(['blocker', 'info']);
    expect(gaps[0]!.evidence[0]!.label).toContain('added');
    expect(gaps[1]).toMatchObject({ workItemKeys: ['GL-2'] });
  });
});
