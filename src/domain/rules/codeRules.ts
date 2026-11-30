/**
 * Rules about the link between work items and code: G2, G2b, G3, G4.
 * All of them need pull request data; G3 also needs deployment data.
 */
import type { RuleConfig } from '../config';
import type { Deployment, EvidenceBundle, Gap, PullRequest } from '../types';
import { daysBetween, isCodeItem, itemRef, prRef, prsByItem } from './helpers';

/** G2: done item of a code type with no linked PR (warning). */
export function ruleG2(bundle: EvidenceBundle, config: RuleConfig): Gap[] {
  const byItem = prsByItem(bundle.pullRequests);
  return bundle.workItems
    .filter((item) => item.statusCategory === 'done' && isCodeItem(item, config))
    .filter((item) => (byItem.get(item.key) ?? []).length === 0)
    .map((item) => ({
      id: `G2:${item.key}`,
      ruleId: 'G2' as const,
      severity: 'warning' as const,
      title: `${item.key} is done but has no linked pull request`,
      detail: `${item.type} "${item.summary}" is in a done status, but no pull request references it. Check that the work shipped through code review, or that the branch or PR name includes ${item.key}.`,
      workItemKeys: [item.key],
      evidence: [itemRef(item)],
    }));
}

/** G2b: in-progress code item stuck longer than staleDays with no linked PR (info). */
export function ruleG2b(bundle: EvidenceBundle, config: RuleConfig, now: string): Gap[] {
  const byItem = prsByItem(bundle.pullRequests);
  return bundle.workItems
    .filter((item) => item.statusCategory === 'inprogress' && isCodeItem(item, config))
    .filter((item) => (byItem.get(item.key) ?? []).length === 0)
    .filter((item) => daysBetween(item.statusCategoryChangedAt ?? item.updatedAt, now) > config.staleDays)
    .map((item) => {
      const days = daysBetween(item.statusCategoryChangedAt ?? item.updatedAt, now);
      return {
        id: `G2b:${item.key}`,
        ruleId: 'G2b' as const,
        severity: 'info' as const,
        title: `${item.key} has been in progress for ${days} days with no pull request`,
        detail: `"${item.summary}" moved to in progress ${days} days ago and no pull request references it yet.`,
        workItemKeys: [item.key],
        evidence: [itemRef(item)],
      };
    });
}

/**
 * G3: merged PR whose code has not reached production (blocker).
 *
 * Exact mode (commit data available): a merged PR is not deployed when at
 * least one of its commits is missing from every successful production
 * deployment.
 *
 * Approximate mode (no commit data): a merged PR is not deployed when no
 * successful production deployment linked to the same work items happened
 * after the PR's last update. The Teamwork Graph has no merge time, so
 * lastUpdatedAt is the closest available timestamp; gaps are marked approximate.
 */
export function ruleG3(bundle: EvidenceBundle): Gap[] {
  const itemsByKey = new Map(bundle.workItems.map((i) => [i.key, i]));
  const gaps: Gap[] = [];
  for (const status of mergedPrStatuses(bundle)) {
    if (status.deployed) continue;
    const { pr, keys, exact, missingCount } = status;
    const items = keys.map((k) => itemsByKey.get(k)).filter((i) => i !== undefined);
    gaps.push({
      id: `G3:${pr.id}`,
      ruleId: 'G3',
      severity: 'blocker',
      title: `Merged pull request ${pr.displayId ?? pr.title} is not in production`,
      detail: exact
        ? `${missingCount} of ${pr.commitIds.length} commits in this merged pull request are not in any successful production deployment. It is linked to ${keys.join(', ')}.`
        : `No successful production deployment for ${keys.join(', ')} happened after this pull request was last updated. (Approximate: commit data is unavailable.)`,
      workItemKeys: keys,
      evidence: [prRef(pr), ...items.map(itemRef)],
      approximate: !exact,
    });
  }
  return gaps;
}

/** G4: done item with a linked PR that is still open or was declined (warning, one per PR). */
export function ruleG4(bundle: EvidenceBundle): Gap[] {
  const byItem = prsByItem(bundle.pullRequests);
  const gaps: Gap[] = [];
  for (const item of bundle.workItems) {
    if (item.statusCategory !== 'done') continue;
    for (const pr of byItem.get(item.key) ?? []) {
      if (pr.state === 'merged') continue;
      const state = pr.state === 'open' ? 'still open' : 'declined';
      gaps.push({
        id: `G4:${item.key}:${pr.id}`,
        ruleId: 'G4',
        severity: 'warning',
        title: `${item.key} is done but its pull request is ${state}`,
        detail: `"${item.summary}" is in a done status, but pull request ${pr.displayId ?? pr.title} is ${state}. The change may not be in the release.`,
        workItemKeys: [item.key],
        evidence: [itemRef(item), prRef(pr)],
      });
    }
  }
  return gaps;
}

export interface MergedPrStatus {
  pr: PullRequest;
  /** Release work item keys the PR is linked to. */
  keys: string[];
  deployed: boolean;
  /** True when decided by commits; false for the issue-level (time-based) check. */
  exact: boolean;
  /** Commits not in any successful production deployment (exact mode only). */
  missingCount: number;
}

/**
 * For every merged PR linked to a release item, whether its code reached
 * production. Shared by G3 and the mergedToDeployedCoverage metric so they
 * always agree.
 */
export function mergedPrStatuses(bundle: EvidenceBundle): MergedPrStatus[] {
  const releaseKeys = new Set(bundle.workItems.map((i) => i.key));
  const prodOk: Deployment[] = bundle.deployments.filter((d) => d.environment === 'production' && d.state === 'success');
  const shippedCommits = new Set(prodOk.flatMap((d) => d.commitIds));

  const statuses: MergedPrStatus[] = [];
  for (const pr of bundle.pullRequests) {
    if (pr.state !== 'merged') continue;
    const keys = pr.workItemKeys.filter((k) => releaseKeys.has(k));
    if (keys.length === 0) continue;

    const exact = bundle.capabilities.commits && pr.commitIds.length > 0;
    if (exact) {
      const missingCount = pr.commitIds.filter((c) => !shippedCommits.has(c)).length;
      statuses.push({ pr, keys, deployed: missingCount === 0, exact, missingCount });
    } else {
      const deployed = prodOk.some(
        (d) =>
          Date.parse(d.deployedAt) >= Date.parse(pr.lastUpdatedAt) && d.workItemKeys.some((k) => keys.includes(k)),
      );
      statuses.push({ pr, keys, deployed, exact, missingCount: 0 });
    }
  }
  return statuses;
}
