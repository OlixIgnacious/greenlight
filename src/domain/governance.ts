/**
 * Decision governance: who may record a ship decision, which decisions need a
 * second person's approval, and who may give it. Pure, so the rules are unit
 * tested and shared by the resolvers and the UI.
 *
 * Defaults keep the original behaviour simple and safe:
 *   - anyone who can browse the project may record a decision;
 *   - shipping against a Red verdict needs approval;
 *   - with no approvers listed, project administrators approve;
 *   - nobody approves their own decision.
 * No-go never needs approval: being cautious is always allowed.
 */
import type { Decision, DecisionKind } from './decision';
import type { VerdictLevel } from './types';

/** Which ship decisions need approval before they count. */
export type ApprovalRule = 'none' | 'ship_on_red' | 'ship_not_green';

export interface Governance {
  /** Account ids allowed to record decisions. Empty: anyone who can browse the project. */
  deciders: string[];
  /** Which decisions need approval. */
  approvalRule: ApprovalRule;
  /** Account ids allowed to approve. Empty: project administrators. */
  approvers: string[];
  /** When true, the person who recorded a decision cannot approve it. */
  separateApprover: boolean;
}

export const DEFAULT_GOVERNANCE: Governance = {
  deciders: [],
  approvalRule: 'ship_on_red',
  approvers: [],
  separateApprover: true,
};

export const APPROVAL_RULE_LABELS: Record<ApprovalRule, string> = {
  none: 'Never',
  ship_on_red: 'Shipping against a Red verdict',
  ship_not_green: 'Any ship decision that is not on a Green verdict',
};

export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface Approval {
  status: ApprovalStatus;
  /** Why approval was needed, in plain words (shown to approvers). */
  requiredBecause: string;
  reviewedBy?: string;
  reviewedAt?: string;
  note?: string;
}

const ACCOUNT_ID = /^[A-Za-z0-9:_-]{1,128}$/;
export const MAX_PEOPLE = 50;
export const MAX_NOTE_LENGTH = 1000;

/** Problems with a governance config; empty means valid. */
export function validateGovernance(g: Governance): string[] {
  const problems: string[] = [];
  if (!(g.approvalRule in APPROVAL_RULE_LABELS)) problems.push('Choose when approval is needed.');
  for (const [name, list] of [
    ['Decision makers', g.deciders],
    ['Approvers', g.approvers],
  ] as const) {
    if (!Array.isArray(list) || list.length > MAX_PEOPLE || list.some((id) => typeof id !== 'string' || !ACCOUNT_ID.test(id))) {
      problems.push(`${name} must be a list of up to ${MAX_PEOPLE} people.`);
    }
  }
  if (typeof g.separateApprover !== 'boolean') problems.push('Choose whether approvers must be a different person.');
  return problems;
}

/** Saved governance merged over the defaults, with duplicates removed. */
export function normalizeGovernance(saved: Partial<Governance> | undefined): Governance {
  const g = { ...DEFAULT_GOVERNANCE, ...(saved ?? {}) };
  return { ...g, deciders: [...new Set(g.deciders)], approvers: [...new Set(g.approvers)] };
}

/** Whether this person may record decisions in the project. */
export function canDecide(accountId: string, g: Governance): boolean {
  return g.deciders.length === 0 || g.deciders.includes(accountId);
}

/** Why this decision needs approval, or null when it doesn't. */
export function approvalReason(kind: DecisionKind, level: VerdictLevel, g: Governance): string | null {
  if (kind === 'no_go') return null;
  if (g.approvalRule === 'ship_on_red' && level === 'red') return 'Shipping against a Red verdict needs approval.';
  if (g.approvalRule === 'ship_not_green' && level !== 'green') {
    return `Shipping on ${level === 'red' ? 'a Red' : 'an Amber'} verdict needs approval.`;
  }
  return null;
}

/** The approval record a new decision starts with (undefined when none is needed). */
export function initialApproval(kind: DecisionKind, level: VerdictLevel, g: Governance): Approval | undefined {
  const reason = approvalReason(kind, level, g);
  return reason ? { status: 'pending', requiredBecause: reason } : undefined;
}

/**
 * Whether this person may approve or reject decisions. With no approvers
 * listed, project administrators approve (the caller passes isProjectAdmin).
 */
export function isApprover(accountId: string, g: Governance, isProjectAdmin: boolean): boolean {
  return g.approvers.length > 0 ? g.approvers.includes(accountId) : isProjectAdmin;
}

/** Problems with reviewing this decision; empty means the review may go ahead. */
export function reviewProblems(decision: Decision, reviewerId: string, g: Governance, isProjectAdmin: boolean): string[] {
  if (!decision.approval) return ['This decision does not need approval.'];
  if (decision.approval.status !== 'pending') return [`This decision was already ${decision.approval.status}.`];
  if (!isApprover(reviewerId, g, isProjectAdmin)) {
    return [g.approvers.length > 0 ? 'Only the listed approvers can review this decision.' : 'Only project administrators can review this decision.'];
  }
  if (g.separateApprover && decision.decidedBy === reviewerId) return ['Someone other than the person who made the decision must approve it.'];
  return [];
}

/** The decision after an approve / reject. */
export function review(decision: Decision, approve: boolean, reviewerId: string, note: string, now: string): Decision {
  return {
    ...decision,
    approval: {
      status: approve ? 'approved' : 'rejected',
      requiredBecause: decision.approval?.requiredBecause ?? '',
      reviewedBy: reviewerId,
      reviewedAt: now,
      note: note.trim().slice(0, MAX_NOTE_LENGTH) || undefined,
    },
  };
}

/** A decision counts (for shipping and calibration) unless it is waiting for or was refused approval. */
export function isEffective(d: Pick<Decision, 'approval'>): boolean {
  return !d.approval || d.approval.status === 'approved';
}

/** Whether a deploy pipeline may ship on this decision. */
export function shipAllowed(d: Pick<Decision, 'decision' | 'approval'>): boolean {
  return d.decision !== 'no_go' && isEffective(d);
}
