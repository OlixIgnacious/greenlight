/**
 * Turning gaps into actions (pure helpers, unit tested):
 *   - notify owners: one Jira comment per affected issue, listing its gaps
 *   - fix tickets: summary and description for a ticket that fixes one gap
 *   - decision write-back: the value stored on the Jira project for pipelines
 *
 * Comments and descriptions use Atlassian Document Format (ADF), which Jira
 * Cloud's REST API v3 requires.
 */
import type { Decision } from '../domain/decision';
import { shipAllowed } from '../domain/governance';
import type { Gap, VerdictLevel } from '../domain/types';

// ---- Minimal ADF builders ----
type Mark = { type: 'link'; attrs: { href: string } } | { type: 'strong' };
export type AdfNode = { type: string; version?: number; text?: string; marks?: Mark[]; attrs?: Record<string, unknown>; content?: AdfNode[] };

const text = (value: string, marks?: Mark[]): AdfNode => (marks ? { type: 'text', text: value, marks } : { type: 'text', text: value });
const link = (value: string, href: string): AdfNode => text(value, [{ type: 'link', attrs: { href } }]);
const strong = (value: string): AdfNode => text(value, [{ type: 'strong' }]);
// ADF rejects empty text nodes, so drop them.
const paragraph = (...content: AdfNode[]): AdfNode => ({ type: 'paragraph', content: content.filter((n) => n.type !== 'text' || !!n.text) });
const bullets = (items: AdfNode[][]): AdfNode => ({
  type: 'bulletList',
  content: items.map((content) => ({ type: 'listItem', content: [paragraph(...content)] })),
});
const mention = (accountId: string): AdfNode => ({ type: 'mention', attrs: { id: accountId } });
/** ADF document root: `version` is a top-level field (not an attr). */
export const doc = (...content: AdfNode[]): AdfNode => ({ type: 'doc', version: 1, content });

const VERDICT_WORD: Record<VerdictLevel, string> = { red: 'RED (not safe to ship)', amber: 'AMBER (ship with care)', green: 'GREEN' };
const SEVERITY_WORD = { blocker: 'Blocker', warning: 'Warning', info: 'Info' } as const;

const ISSUE_KEY = /^[A-Z][A-Z0-9_]{0,19}-\d{1,9}$/;

/**
 * Which issues to comment on, and which gaps each comment covers. An issue is
 * affected when a gap names it in workItemKeys or (for G5) is the blocking
 * issue from another team. Info gaps are skipped: they are not worth a ping.
 */
export function notificationPlan(gaps: Gap[]): Map<string, Gap[]> {
  const plan = new Map<string, Gap[]>();
  const add = (key: string, gap: Gap) => {
    if (!ISSUE_KEY.test(key)) return;
    const list = plan.get(key) ?? [];
    if (!list.some((g) => g.id === gap.id)) list.push(gap);
    plan.set(key, list);
  };
  for (const gap of gaps) {
    if (gap.severity === 'info') continue;
    for (const key of gap.workItemKeys) add(key, gap);
    if (gap.ruleId === 'G5') {
      for (const ref of gap.evidence) if (ref.type === 'workItem' && !gap.workItemKeys.includes(ref.id)) add(ref.id, gap);
    }
  }
  return plan;
}

/** Comment body for one issue: who, which release, which gaps, where to look. */
export function notificationComment(args: {
  issueKey: string;
  gaps: Gap[];
  releaseName: string;
  verdict: VerdictLevel;
  assigneeId?: string;
  pageUrl?: string;
}): AdfNode {
  const { issueKey, gaps, releaseName, verdict, assigneeId, pageUrl } = args;
  const greeting = assigneeId ? [mention(assigneeId), text(' ')] : [];
  const blocking = gaps.some((g) => g.ruleId === 'G5' && !g.workItemKeys.includes(issueKey));
  return doc(
    paragraph(
      ...greeting,
      text(`Greenlight found ${gaps.length === 1 ? 'a gap' : `${gaps.length} gaps`} involving ${issueKey} in release `),
      strong(releaseName),
      text(`, which is currently ${VERDICT_WORD[verdict]}.`),
    ),
    bullets(gaps.map((g) => [strong(`${SEVERITY_WORD[g.severity]} (${g.ruleId}): `), text(g.title)])),
    paragraph(
      text(blocking ? 'Another team’s release is waiting on this issue. ' : ''),
      ...(pageUrl ? [link('Open Greenlight', pageUrl), text(' for the evidence.')] : [text('Open Greenlight in the project for the evidence.')]),
    ),
  );
}

/** Summary for a ticket that fixes a gap (Jira limit 255 characters). */
export function fixSummary(gap: Gap): string {
  const s = `Fix (${gap.ruleId}): ${gap.title}`;
  return s.length > 255 ? `${s.slice(0, 254)}…` : s;
}

export function fixDescription(gap: Gap, releaseName: string): AdfNode {
  const sources = gap.evidence.filter((e) => e.url);
  return doc(
    paragraph(text('Created from a Greenlight gap in release '), strong(releaseName), text('.')),
    paragraph(text(gap.detail)),
    ...(sources.length
      ? [paragraph(strong('Evidence')), bullets(sources.map((e) => [link(e.label, e.url!)]))]
      : []),
    paragraph(text('When this is done, refresh Greenlight: the gap should clear.')),
  );
}

/** The requirement page a G1 fix ticket should link to (so the gap closes). */
export function requirementPage(gap: Gap): { url: string; title: string } | undefined {
  if (gap.ruleId !== 'G1') return undefined;
  const ref = gap.evidence.find((e) => e.type === 'requirementDoc' && e.url);
  return ref ? { url: ref.url!, title: ref.label } : undefined;
}

/** Project property key holding the current decision for a release (read by pipelines). */
export function decisionPropertyKey(releaseId: string): string {
  return `greenlight.decision.${releaseId}`;
}

/** Value stored on the Jira project: small, stable and easy to check in CI. */
export function decisionPropertyValue(d: Decision) {
  return {
    release: d.releaseName,
    releaseId: d.releaseId,
    decision: d.decision,
    // Not while the decision waits for (or was refused) approval.
    shipAllowed: shipAllowed(d),
    approval: d.approval ? d.approval.status : 'not_required',
    verdict: d.verdictAtTime.level,
    againstVerdict: d.contradictedVerdict,
    blockers: d.verdictAtTime.counts.blocker,
    warnings: d.verdictAtTime.counts.warning,
    reason: d.reason,
    decidedBy: d.decidedBy,
    decidedAt: d.decidedAt,
  };
}
