/**
 * Emails about approvals. Forge apps cannot send email themselves, so
 * Greenlight uses Jira's own "notify" email (POST /rest/api/3/issue/{key}/notify)
 * on a work item in the release. Jira sends it from its usual address, to the
 * chosen people only (not watchers or the assignee).
 *
 * Pure builders here; the resolver does the sending.
 */
import { DECISION_LABELS, type Decision } from '../domain/decision';
import type { Governance } from '../domain/governance';

export interface Email {
  subject: string;
  textBody: string;
  htmlBody: string;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * Who to ask for approval: the listed approvers, or the project lead when no
 * approvers are listed (Jira has no "all project admins" recipient). Never the
 * person who made the decision when approvers must be someone else.
 */
export function approvalRecipients(decision: Decision, governance: Governance, projectLeadId?: string): string[] {
  const candidates = governance.approvers.length > 0 ? governance.approvers : projectLeadId ? [projectLeadId] : [];
  return [...new Set(candidates)].filter((id) => !(governance.separateApprover && id === decision.decidedBy));
}

function summaryLine(d: Decision): string {
  const v = d.verdictAtTime;
  return `${DECISION_LABELS[d.decision]} on a ${v.level.toUpperCase()} verdict (${v.counts.blocker} blockers, ${v.counts.warning} warnings)`;
}

export function approvalRequestEmail(d: Decision, deciderName: string, releaseUrl?: string): Email {
  const subject = `[Greenlight] ${d.projectKey} ${d.releaseName}: ${DECISION_LABELS[d.decision]} needs your approval`;
  const lines = [
    `${deciderName} recorded ${summaryLine(d)} for ${d.projectKey} ${d.releaseName}.`,
    d.approval?.requiredBecause ?? '',
    d.reason ? `Reason: "${d.reason}"` : '',
    'It does not count, and deploy pipelines using Greenlight will not ship, until it is approved.',
    releaseUrl ? `Review it: ${releaseUrl}` : 'Review it on the Greenlight page or the Greenlight overview in Jira.',
  ].filter(Boolean);
  const html = [
    `<p><strong>${escapeHtml(deciderName)}</strong> recorded <strong>${escapeHtml(summaryLine(d))}</strong> for ${escapeHtml(d.projectKey)} ${escapeHtml(d.releaseName)}.</p>`,
    d.approval?.requiredBecause ? `<p>${escapeHtml(d.approval.requiredBecause)}</p>` : '',
    d.reason ? `<p>Reason: <em>${escapeHtml(d.reason)}</em></p>` : '',
    '<p>It does not count, and deploy pipelines using Greenlight will not ship, until it is approved.</p>',
    releaseUrl ? `<p><a href="${escapeHtml(releaseUrl)}">Review it in Greenlight</a></p>` : '',
  ].join('');
  return { subject, textBody: lines.join('\n\n'), htmlBody: html };
}

export function approvalResultEmail(d: Decision, reviewerName: string, releaseUrl?: string): Email {
  const approved = d.approval?.status === 'approved';
  const verb = approved ? 'approved' : 'rejected';
  const subject = `[Greenlight] ${d.projectKey} ${d.releaseName}: your ${DECISION_LABELS[d.decision]} was ${verb}`;
  const next = approved
    ? 'The decision now counts, and deploy pipelines using Greenlight may ship.'
    : 'The decision does not count. Record a new decision when you are ready.';
  const lines = [
    `${reviewerName} ${verb} your ${summaryLine(d)} for ${d.projectKey} ${d.releaseName}.`,
    d.approval?.note ? `Note: "${d.approval.note}"` : '',
    next,
    releaseUrl ? `Open the release: ${releaseUrl}` : '',
  ].filter(Boolean);
  const html = [
    `<p><strong>${escapeHtml(reviewerName)}</strong> ${verb} your <strong>${escapeHtml(summaryLine(d))}</strong> for ${escapeHtml(d.projectKey)} ${escapeHtml(d.releaseName)}.</p>`,
    d.approval?.note ? `<p>Note: <em>${escapeHtml(d.approval.note)}</em></p>` : '',
    `<p>${next}</p>`,
    releaseUrl ? `<p><a href="${escapeHtml(releaseUrl)}">Open the release in Greenlight</a></p>` : '',
  ].join('');
  return { subject, textBody: lines.join('\n\n'), htmlBody: html };
}
