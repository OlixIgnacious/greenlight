import { describe, expect, it } from 'vitest';
import type { Decision, DecisionKind } from '../src/domain/decision';
import {
  approvalReason,
  canDecide,
  DEFAULT_GOVERNANCE,
  initialApproval,
  isApprover,
  normalizeGovernance,
  review,
  reviewProblems,
  shipAllowed,
  validateGovernance,
  type Governance,
} from '../src/domain/governance';
import { calibrate } from '../src/domain/outcome';
import { decisionPropertyValue } from '../src/services/gapActions';
import type { VerdictLevel } from '../src/domain/types';

const gov = (over: Partial<Governance> = {}): Governance => ({ ...DEFAULT_GOVERNANCE, ...over });

function decision(kind: DecisionKind, level: VerdictLevel, over: Partial<Decision> = {}): Decision {
  return {
    id: `r1:${over.decidedAt ?? '2026-11-19T10:00:00.000Z'}`,
    projectKey: 'GL',
    releaseId: 'r1',
    releaseName: '2.4.0',
    decision: kind,
    reason: 'because',
    verdictAtTime: {
      level,
      reasons: [],
      counts: { blocker: level === 'red' ? 2 : 0, warning: 0, info: 0 },
      metrics: { itemToCodeCoverage: null, mergedToDeployedCoverage: null, requirementToItemCoverage: null },
    },
    gapIdsAtTime: [],
    contradictedVerdict: kind === 'go' && level === 'red',
    decidedBy: 'alice',
    decidedAt: '2026-11-19T10:00:00.000Z',
    outcome: { status: 'pending', signals: [] },
    approval: initialApproval(kind, level, DEFAULT_GOVERNANCE),
    ...over,
  };
}

describe('who may decide', () => {
  it('lets anyone with project access decide by default, or only the listed people', () => {
    expect(canDecide('bob', gov())).toBe(true);
    expect(canDecide('bob', gov({ deciders: ['alice'] }))).toBe(false);
    expect(canDecide('alice', gov({ deciders: ['alice'] }))).toBe(true);
  });
});

describe('which decisions need approval', () => {
  it('by default, only shipping against a Red verdict', () => {
    expect(approvalReason('go', 'red', gov())).toMatch(/Red verdict/);
    expect(approvalReason('go_with_risk', 'red', gov())).toMatch(/Red verdict/);
    expect(approvalReason('go_with_risk', 'amber', gov())).toBeNull();
    expect(approvalReason('go', 'green', gov())).toBeNull();
  });

  it('never for No-go, whatever the rule', () => {
    for (const rule of ['none', 'ship_on_red', 'ship_not_green'] as const) {
      expect(approvalReason('no_go', 'red', gov({ approvalRule: rule }))).toBeNull();
    }
  });

  it('for Amber and Red with the stricter rule, and never with "none"', () => {
    expect(approvalReason('go_with_risk', 'amber', gov({ approvalRule: 'ship_not_green' }))).toBe('Shipping on an Amber verdict needs approval.');
    expect(approvalReason('go', 'green', gov({ approvalRule: 'ship_not_green' }))).toBeNull();
    expect(approvalReason('go', 'red', gov({ approvalRule: 'none' }))).toBeNull();
  });
});

describe('who may approve', () => {
  it('falls back to project admins when no approvers are listed', () => {
    expect(isApprover('carol', gov(), true)).toBe(true);
    expect(isApprover('carol', gov(), false)).toBe(false);
    expect(isApprover('carol', gov({ approvers: ['dave'] }), true)).toBe(false);
    expect(isApprover('dave', gov({ approvers: ['dave'] }), false)).toBe(true);
  });

  it('stops people approving their own decision unless allowed', () => {
    const d = decision('go', 'red');
    expect(reviewProblems(d, 'alice', gov({ approvers: ['alice'] }), true)).toEqual([
      'Someone other than the person who made the decision must approve it.',
    ]);
    expect(reviewProblems(d, 'alice', gov({ approvers: ['alice'], separateApprover: false }), true)).toEqual([]);
  });

  it('refuses decisions that need no approval or were already reviewed', () => {
    expect(reviewProblems(decision('go', 'green'), 'carol', gov(), true)).toEqual(['This decision does not need approval.']);
    const approved = review(decision('go', 'red'), true, 'carol', '', '2026-11-19T11:00:00.000Z');
    expect(reviewProblems(approved, 'dave', gov(), true)).toEqual(['This decision was already approved.']);
  });
});

describe('effect on shipping and calibration', () => {
  it('blocks shipping until approved, and for good when rejected', () => {
    const pending = decision('go', 'red');
    expect(shipAllowed(pending)).toBe(false);
    expect(decisionPropertyValue(pending)).toMatchObject({ shipAllowed: false, approval: 'pending' });

    const approved = review(pending, true, 'carol', ' Flag is off in prod ', '2026-11-19T11:00:00.000Z');
    expect(approved.approval).toMatchObject({ status: 'approved', reviewedBy: 'carol', note: 'Flag is off in prod' });
    expect(decisionPropertyValue(approved)).toMatchObject({ shipAllowed: true, approval: 'approved' });

    const rejected = review(pending, false, 'carol', '', '2026-11-19T11:00:00.000Z');
    expect(shipAllowed(rejected)).toBe(false);
    expect(decisionPropertyValue(decision('go', 'green'))).toMatchObject({ shipAllowed: true, approval: 'not_required' });
  });

  it('leaves unapproved decisions out of calibration, using the latest decision that took effect', () => {
    const earlierNoGo = decision('no_go', 'red', { decidedAt: '2026-11-18T10:00:00.000Z' });
    const laterPendingGo = decision('go', 'red', { decidedAt: '2026-11-19T10:00:00.000Z' });
    const c = calibrate([earlierNoGo, laterPendingGo]);
    expect(c.total).toBe(1);
    expect(c.noGo).toBe(1);
    expect(c.overrides.total).toBe(0);

    const approvedGo = review(laterPendingGo, true, 'carol', '', '2026-11-19T11:00:00.000Z');
    expect(calibrate([earlierNoGo, approvedGo]).overrides.total).toBe(1);
  });
});

describe('settings', () => {
  it('validates and normalises governance settings', () => {
    expect(validateGovernance(gov())).toEqual([]);
    expect(validateGovernance(gov({ approvalRule: 'always' as never }))).toEqual(['Choose when approval is needed.']);
    expect(validateGovernance(gov({ approvers: ['ok', 'bad id!'] }))).toEqual(['Approvers must be a list of up to 50 people.']);
    expect(normalizeGovernance({ approvers: ['a', 'a', 'b'] })).toEqual({ ...DEFAULT_GOVERNANCE, approvers: ['a', 'b'] });
    expect(normalizeGovernance(undefined)).toEqual(DEFAULT_GOVERNANCE);
  });
});
