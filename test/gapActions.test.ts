import { describe, expect, it } from 'vitest';
import { buildDecision } from '../src/domain/decision';
import type { Gap } from '../src/domain/types';
import {
  decisionPropertyKey,
  decisionPropertyValue,
  fixDescription,
  fixSummary,
  notificationComment,
  notificationPlan,
  requirementPage,
} from '../src/services/gapActions';

function gap(overrides: Partial<Gap>): Gap {
  return { id: 'x', ruleId: 'G2', severity: 'warning', title: 't', detail: 'd', workItemKeys: [], evidence: [], ...overrides };
}

const g3 = gap({ id: 'G3:1', ruleId: 'G3', severity: 'blocker', title: 'Merged PR #19 is not in production', workItemKeys: ['GL-21'] });
const g5 = gap({
  id: 'G5:GL-23:PAY-1',
  ruleId: 'G5',
  severity: 'blocker',
  title: 'GL-23 is blocked by PAY-1',
  workItemKeys: ['GL-23'],
  evidence: [
    { type: 'workItem', id: 'GL-23', label: 'GL-23' },
    { type: 'workItem', id: 'PAY-1', label: 'PAY-1', url: 'https://x/browse/PAY-1' },
  ],
});
const g1 = gap({
  id: 'G1:confluence-page:9',
  ruleId: 'G1',
  severity: 'blocker',
  title: 'Requirement "BNPL" has no work item in this release',
  evidence: [{ type: 'requirementDoc', id: 'confluence-page:9', label: 'REQ: BNPL', url: 'https://x/wiki/pages/9' }],
});
const info = gap({ id: 'G2b:GL-5', ruleId: 'G2b', severity: 'info', workItemKeys: ['GL-5'] });

describe('notificationPlan', () => {
  it('groups gaps per affected issue, includes the other team’s blocker, and skips info gaps', () => {
    const plan = notificationPlan([g3, g5, info, g1]);
    expect([...plan.keys()]).toEqual(['GL-21', 'GL-23', 'PAY-1']);
    expect(plan.get('PAY-1')!.map((g) => g.id)).toEqual(['G5:GL-23:PAY-1']);
  });
});

describe('notificationComment', () => {
  it('mentions the assignee, names the release and verdict, and lists the gaps', () => {
    const adf = notificationComment({ issueKey: 'GL-21', gaps: [g3], releaseName: '2.4.0', verdict: 'red', assigneeId: 'acc-1', pageUrl: 'https://x/gl' });
    const json = JSON.stringify(adf);
    expect(adf).toMatchObject({ type: 'doc', version: 1 });
    expect(adf.attrs).toBeUndefined();
    expect(json).toContain('"type":"mention","attrs":{"id":"acc-1"}');
    expect(json).toContain('RED (not safe to ship)');
    expect(json).toContain('Merged PR #19 is not in production');
    expect(json).toContain('"href":"https://x/gl"');
  });

  it('never emits empty text nodes (Jira rejects them)', () => {
    const json = JSON.stringify(notificationComment({ issueKey: 'GL-21', gaps: [g3], releaseName: '2.4.0', verdict: 'red' }));
    expect(json).not.toContain('"text":""');
  });

  it('tells the other team their issue is blocking a release', () => {
    expect(JSON.stringify(notificationComment({ issueKey: 'PAY-1', gaps: [g5], releaseName: '2.4.0', verdict: 'red' }))).toContain(
      'Another team’s release is waiting on this issue.',
    );
  });
});

describe('fix tickets', () => {
  it('builds a bounded summary and a description with evidence links', () => {
    expect(fixSummary(g3)).toBe('Fix (G3): Merged PR #19 is not in production');
    expect(fixSummary(gap({ title: 'x'.repeat(300) }))).toHaveLength(255);
    expect(JSON.stringify(fixDescription(g1, '2.4.0'))).toContain('"href":"https://x/wiki/pages/9"');
  });

  it('links a G1 fix ticket to its requirement page so the gap closes', () => {
    expect(requirementPage(g1)).toEqual({ url: 'https://x/wiki/pages/9', title: 'REQ: BNPL' });
    expect(requirementPage(g3)).toBeUndefined();
  });
});

describe('decision write-back', () => {
  it('stores a small value pipelines can check', () => {
    const d = buildDecision({
      input: { decision: 'no_go', reason: 'Wait for PAY-1' },
      projectKey: 'GL',
      releaseId: '10003',
      releaseName: '2.4.0',
      verdictAtTime: {
        level: 'red',
        reasons: [],
        counts: { blocker: 4, warning: 3, info: 0 },
        metrics: { itemToCodeCoverage: null, mergedToDeployedCoverage: null, requirementToItemCoverage: null },
      },
      gapIdsAtTime: [],
      decidedBy: 'acc',
      now: '2026-12-02T10:00:00.000Z',
    });
    expect(decisionPropertyKey('10003')).toBe('greenlight.decision.10003');
    expect(decisionPropertyValue(d)).toMatchObject({ release: '2.4.0', decision: 'no_go', shipAllowed: false, verdict: 'red', blockers: 4 });
  });
});
