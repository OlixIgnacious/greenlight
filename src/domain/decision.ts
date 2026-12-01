/**
 * Ship decisions (FR-5). Pure: validation and snapshot building only; storage
 * lives in src/storage. A decision is append-only; the newest one for a
 * release is its "current" decision.
 */
import type { Approval } from './governance';
import type { Evaluation, Metrics, Severity, VerdictLevel } from './types';

export type DecisionKind = 'go' | 'go_with_risk' | 'no_go';
export type OutcomeStatus = 'pending' | 'good' | 'bad';

export interface Signal {
  type: 'new_bug' | 'incident' | 'deployment_failed' | 'rollback';
  /** Issue key or deployment id; signals are keyed by this so merges are idempotent. */
  ref: string;
  url?: string;
  at: string;
}

export interface VerdictSnapshot {
  level: VerdictLevel;
  reasons: string[];
  counts: Record<Severity, number>;
  metrics: Metrics;
}

export interface Decision {
  id: string;
  projectKey: string;
  releaseId: string;
  releaseName: string;
  decision: DecisionKind;
  reason: string;
  verdictAtTime: VerdictSnapshot;
  gapIdsAtTime: string[];
  /** True when the decision goes against the verdict (Go on Red, or No-go on Green). */
  contradictedVerdict: boolean;
  decidedBy: string;
  decidedAt: string;
  outcome: { status: OutcomeStatus; evaluatedAt?: string; signals: Signal[] };
  /** True for demo history written by the development-only seeding step; the UI labels it. */
  seeded?: boolean;
  /**
   * Present when the decision needed a second person's approval (see
   * domain/governance.ts). Until approved it does not allow shipping and is
   * left out of calibration.
   */
  approval?: Approval;
  /** A work item in the release, used to send approval emails through Jira (key only). */
  notifyIssueKey?: string;
}

export interface DecisionInput {
  decision: DecisionKind;
  reason: string;
}

export const DECISION_LABELS: Record<DecisionKind, string> = {
  go: 'Go',
  go_with_risk: 'Go with risk',
  no_go: 'No-go',
};

export const MAX_REASON_LENGTH = 2000;

/** Whether a decision goes against the verdict it was made on. */
export function contradicts(decision: DecisionKind, level: VerdictLevel): boolean {
  return (decision === 'go' && level === 'red') || (decision === 'no_go' && level === 'green');
}

/** Whether a reason must be given for this decision on this verdict. */
export function reasonRequired(decision: DecisionKind, level: VerdictLevel): boolean {
  return decision !== 'go' || level === 'red';
}

/** Problems with a decision input; empty means valid. */
export function validateDecision(input: DecisionInput, level: VerdictLevel): string[] {
  const problems: string[] = [];
  if (!(input.decision in DECISION_LABELS)) problems.push('Choose Go, Go with risk or No-go.');
  const reason = (input.reason ?? '').trim();
  if (reasonRequired(input.decision, level) && reason.length === 0) {
    problems.push(
      input.decision === 'go'
        ? 'Explain why you are shipping a release with a Red verdict.'
        : `Give a reason for "${DECISION_LABELS[input.decision] ?? input.decision}".`,
    );
  }
  if (reason.length > MAX_REASON_LENGTH) problems.push(`Keep the reason under ${MAX_REASON_LENGTH} characters.`);
  return problems;
}

/** Snapshot of the verdict and gaps the decision was made on. */
export function snapshot(evaluation: Evaluation): { verdictAtTime: VerdictSnapshot; gapIdsAtTime: string[] } {
  const { level, reasons, counts, metrics } = evaluation.verdict;
  return {
    verdictAtTime: { level, reasons: [...reasons], counts: { ...counts }, metrics: { ...metrics } },
    gapIdsAtTime: evaluation.gaps.map((g) => g.id),
  };
}

export function buildDecision(args: {
  input: DecisionInput;
  projectKey: string;
  releaseId: string;
  releaseName: string;
  verdictAtTime: VerdictSnapshot;
  gapIdsAtTime: string[];
  decidedBy: string;
  now: string;
  approval?: Approval;
}): Decision {
  const { input, verdictAtTime } = args;
  return {
    id: `${args.releaseId}:${args.now}`,
    projectKey: args.projectKey,
    releaseId: args.releaseId,
    releaseName: args.releaseName,
    decision: input.decision,
    reason: input.reason.trim(),
    verdictAtTime,
    gapIdsAtTime: args.gapIdsAtTime,
    contradictedVerdict: contradicts(input.decision, verdictAtTime.level),
    decidedBy: args.decidedBy,
    decidedAt: args.now,
    outcome: { status: 'pending', signals: [] },
    ...(args.approval ? { approval: args.approval } : {}),
  };
}
