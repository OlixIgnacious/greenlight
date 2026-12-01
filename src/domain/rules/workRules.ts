/**
 * Rules that only need Jira data: G1 (with requirement docs), G5, G6, G7.
 * These keep working in Jira-only mode.
 */
import type { RuleConfig } from '../config';
import type { EvidenceBundle, Gap } from '../types';
import { daysBetween, itemRef, plural } from './helpers';

/** "2026-11-27T19:34:46.755Z" -> "2026-11-27 19:34 UTC" (readable in gap text). */
const readableTime = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? iso : `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
};

/** G1: requirement doc with no linked work item in the release (blocker). */
export function ruleG1(bundle: EvidenceBundle): Gap[] {
  const releaseKeys = new Set(bundle.workItems.map((i) => i.key));
  return bundle.requirementDocs
    .filter((doc) => !doc.linkedWorkItemKeys.some((k) => releaseKeys.has(k)))
    .map((doc) => ({
      id: `G1:${doc.id}`,
      ruleId: 'G1' as const,
      severity: 'blocker' as const,
      title: `Requirement "${doc.title}" has no work item in this release`,
      detail: `This page is listed as a requirement for ${bundle.release.name}, but none of the release’s work items link to it.`,
      workItemKeys: [],
      evidence: [{ type: 'requirementDoc' as const, id: doc.id, label: doc.title, url: doc.url }],
    }));
}

/**
 * G5: release item blocked by an unfinished item owned by another project or
 * team (blocker). Items already done are skipped: a finished item is no longer
 * held up by its blocker.
 */
export function ruleG5(bundle: EvidenceBundle): Gap[] {
  const gaps: Gap[] = [];
  for (const item of bundle.workItems) {
    if (item.statusCategory === 'done') continue;
    for (const link of item.links) {
      if (link.type !== 'isBlockedBy' || link.otherStatusCategory === 'done') continue;
      const otherProject = link.otherProjectKey !== item.projectKey;
      const otherTeam = !!item.teamId && !!link.otherTeamId && item.teamId !== link.otherTeamId;
      if (!otherProject && !otherTeam) continue;
      const owner = otherProject ? `project ${link.otherProjectKey}` : 'another team';
      gaps.push({
        id: `G5:${item.key}:${link.otherKey}`,
        ruleId: 'G5',
        severity: 'blocker',
        title: `${item.key} is blocked by ${link.otherKey} from ${owner}`,
        detail: `${link.otherKey} is not done yet and is owned outside this team, so ${item.key} cannot finish until they ship.`,
        workItemKeys: [item.key],
        evidence: [
          itemRef(item),
          { type: 'workItem', id: link.otherKey, label: link.otherKey, url: link.otherUrl },
        ],
      });
    }
  }
  return gaps;
}

/** G6: unfinished item with no update for more than staleDays (warning). */
export function ruleG6(bundle: EvidenceBundle, config: RuleConfig, now: string): Gap[] {
  return bundle.workItems
    .filter((item) => item.statusCategory !== 'done')
    .filter((item) => daysBetween(item.updatedAt, now) > config.staleDays)
    .map((item) => {
      const days = daysBetween(item.updatedAt, now);
      return {
        id: `G6:${item.key}`,
        ruleId: 'G6' as const,
        severity: 'warning' as const,
        title: `${item.key} has not been updated for ${days} days`,
        detail: `"${item.summary}" is ${item.status} and nobody has touched it for ${days} days (limit: ${config.staleDays}).`,
        workItemKeys: [item.key],
        evidence: [itemRef(item)],
      };
    });
}

/**
 * G7: scope changed after the scope freeze. Added items give a warning, or a
 * blocker when they exceed scopeCreepBlockerRatio of the baseline. Removed
 * items give an info gap. No baseline means no G7.
 */
export function ruleG7(bundle: EvidenceBundle, config: RuleConfig): Gap[] {
  const baseline = bundle.baseline;
  if (!baseline) return [];
  const frozen = new Set(baseline.workItemKeys);
  const current = new Set(bundle.workItems.map((i) => i.key));
  const added = bundle.workItems.filter((i) => !frozen.has(i.key));
  const removed = baseline.workItemKeys.filter((k) => !current.has(k));
  const gaps: Gap[] = [];

  if (added.length > 0) {
    const ratio = baseline.workItemKeys.length === 0 ? Infinity : added.length / baseline.workItemKeys.length;
    const blocker = ratio > config.scopeCreepBlockerRatio;
    const pct = Number.isFinite(ratio) ? `${Math.round(ratio * 100)}%` : 'an empty baseline';
    gaps.push({
      id: `G7:added:${baseline.frozenAt}`,
      ruleId: 'G7',
      severity: blocker ? 'blocker' : 'warning',
      title: `${plural(added.length, 'item')} added after the scope freeze`,
      detail: `Scope was frozen on ${readableTime(baseline.frozenAt)} with ${plural(baseline.workItemKeys.length, 'item')}. ${plural(added.length, 'item')} were added since (${pct} of the frozen scope${blocker ? `, above the ${Math.round(config.scopeCreepBlockerRatio * 100)}% limit` : ''}).`,
      workItemKeys: added.map((i) => i.key),
      evidence: added.map((i) => ({
        ...itemRef(i),
        label: i.fixVersionAddedAt ? `${i.key} ${i.summary} (added ${readableTime(i.fixVersionAddedAt)})` : `${i.key} ${i.summary}`,
      })),
    });
  }
  if (removed.length > 0) {
    gaps.push({
      id: `G7:removed:${baseline.frozenAt}`,
      ruleId: 'G7',
      severity: 'info',
      title: `${plural(removed.length, 'item')} removed after the scope freeze`,
      detail: `${removed.join(', ')} ${removed.length === 1 ? 'was' : 'were'} in the frozen scope but ${removed.length === 1 ? 'is' : 'are'} no longer in ${bundle.release.name}.`,
      workItemKeys: removed,
      evidence: removed.map((k) => ({ type: 'workItem' as const, id: k, label: k })),
    });
  }
  return gaps;
}
