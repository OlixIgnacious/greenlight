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
  const releaseKeys = new Set(bundle.workItems.map((i) => i.key));
  const itemsByKey = new Map(bundle.workItems.map((i) => [i.key, i]));
  const prodOk = bundle.deployments.filter((d) => d.environment === 'production' && d.state === 'success');
  const shippedCommits = new Set(prodOk.flatMap((d) => d.commitIds));

  const gaps: Gap[] = [];
  for (const pr of bundle.pullRequests) {
    if (pr.state !== 'merged') continue;
    const keys = pr.workItemKeys.filter((k) => releaseKeys.has(k));
    if (keys.length === 0) continue;

    const exact = bundle.capabilities.commits && pr.commitIds.length > 0;
    let notDeployed: boolean;
    let missingCount = 0;
    if (exact) {
      const missing = pr.commitIds.filter((c) => !shippedCommits.has(c));
      missingCount = missing.length;
      notDeployed = missing.length > 0;
    } else {
      notDeployed = !prodOk.some(
        (d) =>
          Date.parse(d.deployedAt) >= Date.parse(pr.lastUpdatedAt) && d.workItemKeys.some((k) => keys.includes(k)),
      );
    }
    if (!notDeployed) continue;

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

/** Merged PRs and whether all their code reached production (shared with metrics). */
export function mergedPrDeployment(
  prs: PullRequest[],
  deployments: Deployment[],
): { merged: number; fullyDeployed: number } {
  const shipped = new Set(
    deployments
      .filter((d) => d.environment === 'production' && d.state === 'success')
      .flatMap((d) => d.commitIds),
  );
  const merged = prs.filter((pr) => pr.state === 'merged' && pr.commitIds.length > 0);
  const fullyDeployed = merged.filter((pr) => pr.commitIds.every((c) => shipped.has(c))).length;
  return { merged: merged.length, fullyDeployed };
}
