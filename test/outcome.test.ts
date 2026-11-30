import { describe, expect, it } from 'vitest';
import type { Decision, DecisionKind, Signal } from '../src/domain/decision';
import { calibrate, evaluateOutcome, mergeSignals, outcomeChanged } from '../src/domain/outcome';
import type { Release, VerdictLevel } from '../src/domain/types';

const released: Release = { id: '1', projectKey: 'GL', name: '2.2.0', released: true, releaseDate: '2026-11-20' };
const unreleased: Release = { ...released, released: false, releaseDate: undefined };

function decision(overrides: Partial<Decision> & { level?: VerdictLevel; kind?: DecisionKind } = {}): Decision {
  const { level = 'green', kind = 'go', ...rest } = overrides;
  return {
    id: 'd',
    projectKey: 'GL',
    releaseId: '1',
    releaseName: '2.2.0',
    decision: kind,
    reason: '',
    verdictAtTime: {
      level,
      reasons: [],
      counts: { blocker: 0, warning: 0, info: 0 },
      metrics: { itemToCodeCoverage: null, mergedToDeployedCoverage: null, requirementToItemCoverage: null },
    },
    gapIdsAtTime: [],
    contradictedVerdict: false,
    decidedBy: 'acc',
    decidedAt: '2026-11-19T10:00:00.000Z',
    outcome: { status: 'pending', signals: [] },
    ...rest,
  };
}

const bug = (ref: string, at: string): Signal => ({ type: 'new_bug', ref, at });

describe('evaluateOutcome (FR-7)', () => {
  it('stays pending while the version is unreleased', () => {
    expect(evaluateOutcome(decision(), unreleased, [bug('GL-7', '2026-11-21T00:00:00Z')], '2026-12-01T00:00:00Z', 7).status).toBe('pending');
  });

  it('is bad as soon as a signal appears after the release date', () => {
    const o = evaluateOutcome(decision(), released, [bug('GL-7', '2026-11-21T00:00:00Z')], '2026-11-22T00:00:00Z', 7);
    expect(o).toMatchObject({ status: 'bad', signals: [{ ref: 'GL-7' }] });
  });

  it('ignores signals from before the release date', () => {
    const o = evaluateOutcome(decision(), released, [bug('GL-1', '2026-11-10T00:00:00Z')], '2026-12-01T00:00:00Z', 7);
    expect(o).toMatchObject({ status: 'good', signals: [] });
  });

  it('is pending inside the window and good once it closes with no signals', () => {
    expect(evaluateOutcome(decision(), released, [], '2026-11-26T23:59:59Z', 7).status).toBe('pending');
    expect(evaluateOutcome(decision(), released, [], '2026-11-27T00:00:00Z', 7).status).toBe('good');
  });

  it('is idempotent: re-running with the same signals changes nothing', () => {
    const first = evaluateOutcome(decision(), released, [bug('GL-7', '2026-11-21T00:00:00Z')], '2026-12-01T00:00:00Z', 7);
    const again = evaluateOutcome(decision({ outcome: first }), released, [bug('GL-7', '2026-11-21T00:00:00Z')], '2026-12-02T00:00:00Z', 7);
    expect(again.signals).toHaveLength(1);
    expect(outcomeChanged(first, again)).toBe(false);
  });

  it('uses the decision time as the window start when the version has no release date', () => {
    const r = { ...released, releaseDate: undefined };
    expect(evaluateOutcome(decision(), r, [bug('GL-7', '2026-11-18T00:00:00Z')], '2026-12-01T00:00:00Z', 7).status).toBe('good');
  });
});

describe('mergeSignals', () => {
  it('dedupes by type and ref and sorts by time', () => {
    const merged = mergeSignals(
      [bug('GL-8', '2026-11-22T00:00:00Z')],
      [bug('GL-7', '2026-11-21T00:00:00Z'), bug('GL-8', '2026-11-25T00:00:00Z'), { type: 'deployment_failed', ref: 'GL-8', at: '2026-11-23T00:00:00Z' }],
    );
    expect(merged.map((s) => `${s.type}:${s.ref}`)).toEqual(['new_bug:GL-7', 'new_bug:GL-8', 'deployment_failed:GL-8']);
  });
});

describe('calibrate (FR-8)', () => {
  it('summarises outcomes per verdict level using each release’s latest decision', () => {
    const c = calibrate([
      decision({ releaseId: '1', level: 'green', outcome: { status: 'good', signals: [] } }),
      decision({ releaseId: '2', level: 'green', outcome: { status: 'bad', signals: [] } }),
      decision({ releaseId: '3', level: 'red', kind: 'go', outcome: { status: 'bad', signals: [] } }),
      // release 4: an old Go superseded by a later No-go
      decision({ releaseId: '4', level: 'amber', kind: 'go', decidedAt: '2026-11-01T00:00:00Z' }),
      decision({ releaseId: '4', level: 'amber', kind: 'no_go', decidedAt: '2026-11-02T00:00:00Z' }),
      decision({ releaseId: '5', level: 'amber', kind: 'go_with_risk' }),
    ]);
    expect(c.total).toBe(5);
    expect(c.noGo).toBe(1);
    expect(c.rows.find((r) => r.level === 'green')).toMatchObject({ shipped: 2, good: 1, bad: 1, goodRate: 0.5 });
    expect(c.rows.find((r) => r.level === 'amber')).toMatchObject({ shipped: 1, pending: 1, goodRate: null });
    expect(c.overrides).toEqual({ total: 1, good: 0, bad: 1, pending: 0 });
  });

  it('handles no decisions', () => {
    expect(calibrate([])).toMatchObject({ total: 0, noGo: 0, overrides: { total: 0 } });
  });
});
