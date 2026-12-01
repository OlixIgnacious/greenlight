import { describe, expect, it } from 'vitest';
import type { Decision } from '../src/domain/decision';
import { DEFAULT_GOVERNANCE, review } from '../src/domain/governance';
import { approvalRecipients, approvalRequestEmail, approvalResultEmail } from '../src/services/approvalEmails';

const decision: Decision = {
  id: 'r1:2026-12-01T10:00:00.000Z',
  projectKey: 'GL',
  releaseId: 'r1',
  releaseName: '2.4.0',
  decision: 'go',
  reason: 'Launch date <fixed> & announced',
  verdictAtTime: {
    level: 'red',
    reasons: [],
    counts: { blocker: 4, warning: 3, info: 0 },
    metrics: { itemToCodeCoverage: null, mergedToDeployedCoverage: null, requirementToItemCoverage: null },
  },
  gapIdsAtTime: [],
  contradictedVerdict: true,
  decidedBy: 'alice',
  decidedAt: '2026-12-01T10:00:00.000Z',
  outcome: { status: 'pending', signals: [] },
  approval: { status: 'pending', requiredBecause: 'Shipping against a Red verdict needs approval.' },
  notifyIssueKey: 'GL-23',
};

describe('approval emails', () => {
  it('asks the listed approvers, or the project lead, but never the decider when approvers must be someone else', () => {
    expect(approvalRecipients(decision, { ...DEFAULT_GOVERNANCE, approvers: ['bob', 'alice', 'bob'] })).toEqual(['bob']);
    expect(approvalRecipients(decision, DEFAULT_GOVERNANCE, 'lead')).toEqual(['lead']);
    expect(approvalRecipients(decision, DEFAULT_GOVERNANCE, 'alice')).toEqual([]);
    expect(approvalRecipients(decision, { ...DEFAULT_GOVERNANCE, separateApprover: false }, 'alice')).toEqual(['alice']);
    expect(approvalRecipients(decision, DEFAULT_GOVERNANCE)).toEqual([]);
  });

  it('explains the request, links to the release, and escapes what people typed', () => {
    const email = approvalRequestEmail(decision, 'Alice <Admin>', 'https://x.atlassian.net/jira/release/r1');
    expect(email.subject).toBe('[Greenlight] GL 2.4.0: Go needs your approval');
    expect(email.textBody).toContain('Alice <Admin> recorded Go on a RED verdict (4 blockers, 3 warnings) for GL 2.4.0.');
    expect(email.textBody).toContain('Review it: https://x.atlassian.net/jira/release/r1');
    expect(email.htmlBody).toContain('Alice &lt;Admin&gt;');
    expect(email.htmlBody).toContain('Launch date &lt;fixed&gt; &amp; announced');
    expect(email.htmlBody).not.toContain('<fixed>');
  });

  it('tells the decider the result', () => {
    const approved = review(decision, true, 'bob', 'Flag stays off', '2026-12-01T11:00:00.000Z');
    const email = approvalResultEmail(approved, 'Bob');
    expect(email.subject).toBe('[Greenlight] GL 2.4.0: your Go was approved');
    expect(email.textBody).toContain('Note: "Flag stays off"');
    expect(email.textBody).toContain('may ship');
    const rejected = approvalResultEmail(review(decision, false, 'bob', '', '2026-12-01T11:00:00.000Z'), 'Bob');
    expect(rejected.subject).toContain('was rejected');
    expect(rejected.textBody).toContain('does not count');
  });
});
