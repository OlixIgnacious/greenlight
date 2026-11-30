import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, validateConfig } from '../src/domain/config';
import { computeVerdict, evaluate } from '../src/domain/evaluate';
import type { Gap, Metrics } from '../src/domain/types';
import { baseline, bundle, daysAgo, deployment, doc, item, NOW, pr } from './fixtures';

const cfg = DEFAULT_CONFIG;
const noMetrics: Metrics = { itemToCodeCoverage: null, mergedToDeployedCoverage: null, requirementToItemCoverage: null };

function gap(ruleId: Gap['ruleId'], severity: Gap['severity'], id: string): Gap {
  return { id, ruleId, severity, title: id, detail: '', workItemKeys: [], evidence: [] };
}

describe('verdict levels', () => {
  it('is green with no gaps', () => {
    const v = computeVerdict([], noMetrics, cfg);
    expect(v.level).toBe('green');
    expect(v.reasons).toEqual(['No blockers or warnings found.']);
  });

  it('is red with any blocker, and reasons name the blocking rules with counts', () => {
    const v = computeVerdict(
      [gap('G3', 'blocker', 'a'), gap('G5', 'blocker', 'b'), gap('G5', 'blocker', 'c'), gap('G6', 'warning', 'd')],
      noMetrics,
      cfg,
    );
    expect(v.level).toBe('red');
    expect(v.counts).toEqual({ blocker: 3, warning: 1, info: 0 });
    expect(v.reasons[0]).toBe('2 blockers: blocked by another team (G5)');
    expect(v.reasons[1]).toBe('1 blocker: merged code not in production (G3)');
  });

  it('is amber at exactly warningThreshold warnings, green just below', () => {
    const two = [gap('G6', 'warning', 'a'), gap('G6', 'warning', 'b')];
    expect(computeVerdict(two, noMetrics, cfg).level).toBe('green');
    expect(computeVerdict([...two, gap('G2', 'warning', 'c')], noMetrics, cfg).level).toBe('amber');
  });

  it('is amber for any G7 warning, even below the threshold', () => {
    const v = computeVerdict([gap('G7', 'warning', 'a')], noMetrics, cfg);
    expect(v.level).toBe('amber');
    expect(v.reasons.at(-1)).toContain('Scope changed');
  });

  it('ignores info gaps for the level', () => {
    const infos = Array.from({ length: 10 }, (_, i) => gap('G2b', 'info', `i${i}`));
    expect(computeVerdict(infos, noMetrics, cfg).level).toBe('green');
  });

  it('honours a custom warningThreshold', () => {
    expect(computeVerdict([gap('G6', 'warning', 'a')], noMetrics, { ...cfg, warningThreshold: 1 }).level).toBe('amber');
  });
});

describe('evaluate', () => {
  it('returns a clean green for an empty release with n/a metrics', () => {
    const result = evaluate(bundle(), cfg, NOW);
    expect(result.gaps).toEqual([]);
    expect(result.verdict.level).toBe('green');
    expect(result.verdict.metrics).toEqual(noMetrics);
  });

  it('sorts gaps by severity, then rule, then id', () => {
    const b = bundle({
      workItems: [
        item('GL-2', { statusCategory: 'todo', updatedAt: daysAgo(20) }),
        item('GL-1'),
        item('GL-3', {
          statusCategory: 'inprogress',
          links: [{ type: 'isBlockedBy', otherKey: 'PAY-1', otherProjectKey: 'PAY', otherStatusCategory: 'todo' }],
        }),
      ],
    });
    const ids = evaluate(b, cfg, NOW).gaps.map((g) => g.id);
    expect(ids).toEqual(['G5:GL-3:PAY-1', 'G2:GL-1', 'G6:GL-2']);
  });

  it('Jira-only mode: skips code rules instead of reporting false gaps', () => {
    const b = bundle({
      workItems: [item('GL-1')],
      capabilities: { pullRequests: false, deployments: false, commits: false, requirementDocs: false },
    });
    const result = evaluate(b, cfg, NOW);
    expect(result.gaps).toEqual([]);
    expect(result.skippedRules.map((s) => s.ruleId)).toEqual(['G1', 'G2', 'G2b', 'G4', 'G3']);
    expect(result.verdict.metrics.itemToCodeCoverage).toBeNull();
  });

  it('computes the three coverage metrics', () => {
    const b = bundle({
      workItems: [item('GL-1'), item('GL-2'), item('GL-3', { type: 'Epic' })],
      pullRequests: [
        pr('1', { workItemKeys: ['GL-1'], commitIds: ['a'] }),
        pr('2', { workItemKeys: ['GL-1'], commitIds: ['b'] }),
        pr('3', { workItemKeys: ['OTHER-1'], commitIds: ['c'] }),
      ],
      deployments: [deployment('d1', { commitIds: ['a'] })],
      requirementDocs: [doc('p1', ['GL-1']), doc('p2', []), doc('p3', ['GL-2']), doc('p4', [])],
    });
    const m = evaluate(b, cfg, NOW).verdict.metrics;
    expect(m.itemToCodeCoverage).toBe(0.5); // GL-1 of GL-1, GL-2 (Epic excluded)
    expect(m.mergedToDeployedCoverage).toBe(0.5); // PR 1 of PRs 1, 2 (PR 3 not in release)
    expect(m.requirementToItemCoverage).toBe(0.5);
  });

  it('computes merged-to-deployed coverage at issue level when commit data is missing (same logic as G3)', () => {
    const b = bundle({
      capabilities: { pullRequests: true, deployments: true, commits: false, requirementDocs: false },
      workItems: [item('GL-1'), item('GL-2')],
      pullRequests: [
        pr('1', { workItemKeys: ['GL-1'], lastUpdatedAt: daysAgo(5) }),
        pr('2', { workItemKeys: ['GL-2'], lastUpdatedAt: daysAgo(5) }),
      ],
      deployments: [deployment('d1', { workItemKeys: ['GL-1'], deployedAt: daysAgo(4) })],
    });
    const result = evaluate(b, cfg, NOW);
    expect(result.verdict.metrics.mergedToDeployedCoverage).toBe(0.5);
    expect(result.gaps.filter((g) => g.ruleId === 'G3').map((g) => g.id)).toEqual(['G3:2']);
  });

  it('demo scenario 2.4.0 is red with the expected rules', () => {
    const b = bundle({
      baseline: baseline(['GL-1', 'GL-2', 'GL-3', 'GL-4']),
      workItems: [
        item('GL-1'),
        item('GL-2'),
        item('GL-3'),
        item('GL-4', {
          statusCategory: 'inprogress',
          links: [{ type: 'isBlockedBy', otherKey: 'PAY-1', otherProjectKey: 'PAY', otherStatusCategory: 'todo' }],
        }),
        item('GL-5', { statusCategory: 'todo' }),
        item('GL-6', { statusCategory: 'todo' }),
      ],
      pullRequests: [pr('1', { workItemKeys: ['GL-3'], commitIds: ['x'] })],
      deployments: [],
    });
    const { gaps, verdict } = evaluate(b, cfg, NOW);
    expect(verdict.level).toBe('red');
    expect(new Set(gaps.map((g) => g.ruleId))).toEqual(new Set(['G2', 'G3', 'G5', 'G7']));
  });
});

describe('config validation', () => {
  it('accepts the defaults', () => {
    expect(validateConfig(DEFAULT_CONFIG)).toEqual([]);
  });

  it('rejects invalid values with readable messages', () => {
    const problems = validateConfig({
      ...DEFAULT_CONFIG,
      staleDays: 0,
      warningThreshold: 1.5,
      requirementLabel: ' ',
      productionEnvNames: [],
      codeItemTypes: [''],
      scopeCreepBlockerRatio: 0,
      outcomeWindowDays: 0,
    });
    expect(problems).toHaveLength(7);
  });
});
