/**
 * The rule engine entry point (requirements v0.2, section 6):
 *   evaluate(bundle, config, now) -> { gaps, verdict, skippedRules }
 *
 * Pure and deterministic: the same inputs always give the same output. `now`
 * is passed in rather than read from the clock so results are reproducible
 * and testable.
 */
import type { RuleConfig } from './config';
import type { EvidenceBundle, Evaluation, Gap, Metrics, RuleId, Severity, Verdict } from './types';
import { mergedPrDeployment, ruleG2, ruleG2b, ruleG3, ruleG4 } from './rules/codeRules';
import { isCodeItem, plural, prsByItem } from './rules/helpers';
import { ruleG1, ruleG5, ruleG6, ruleG7 } from './rules/workRules';

const SEVERITY_ORDER: Record<Severity, number> = { blocker: 0, warning: 1, info: 2 };
const RULE_ORDER: RuleId[] = ['G1', 'G2', 'G2b', 'G3', 'G4', 'G5', 'G6', 'G7'];

/** Plain-language names used in verdict reasons. */
const RULE_NAMES: Record<RuleId, string> = {
  G1: 'requirement without a work item',
  G2: 'done item without code',
  G2b: 'in-progress item without code',
  G3: 'merged code not in production',
  G4: 'done item with an open or declined pull request',
  G5: 'blocked by another team',
  G6: 'stale item',
  G7: 'scope change after freeze',
};

export function evaluate(bundle: EvidenceBundle, config: RuleConfig, now: string): Evaluation {
  const caps = bundle.capabilities;
  const skippedRules: Evaluation['skippedRules'] = [];
  const gaps: Gap[] = [];

  if (caps.requirementDocs) gaps.push(...ruleG1(bundle));
  else skippedRules.push({ ruleId: 'G1', reason: 'Requirement docs are not available.' });

  if (caps.pullRequests) {
    gaps.push(...ruleG2(bundle, config), ...ruleG2b(bundle, config, now), ...ruleG4(bundle));
  } else {
    const reason = 'Pull request data is not available. Connect GitHub or Bitbucket to Jira to enable code checks.';
    skippedRules.push({ ruleId: 'G2', reason }, { ruleId: 'G2b', reason }, { ruleId: 'G4', reason });
  }

  if (caps.pullRequests && caps.deployments) gaps.push(...ruleG3(bundle));
  else skippedRules.push({ ruleId: 'G3', reason: 'Pull request or deployment data is not available.' });

  gaps.push(...ruleG5(bundle), ...ruleG6(bundle, config, now), ...ruleG7(bundle, config));

  gaps.sort(compareGaps);
  const metrics = computeMetrics(bundle, config);
  return { gaps, verdict: computeVerdict(gaps, metrics, config), skippedRules };
}

/** Sort by severity, then rule id, then gap id (FR-3). */
export function compareGaps(a: Gap, b: Gap): number {
  return (
    SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
    RULE_ORDER.indexOf(a.ruleId) - RULE_ORDER.indexOf(b.ruleId) ||
    a.id.localeCompare(b.id)
  );
}

/** Coverage ratio, or null ("n/a") when the denominator is zero or the data is unavailable. */
function ratio(numerator: number, denominator: number, available: boolean): number | null {
  if (!available || denominator === 0) return null;
  return numerator / denominator;
}

export function computeMetrics(bundle: EvidenceBundle, config: RuleConfig): Metrics {
  const caps = bundle.capabilities;

  const byItem = prsByItem(bundle.pullRequests);
  const doneCode = bundle.workItems.filter((i) => i.statusCategory === 'done' && isCodeItem(i, config));
  const doneWithPr = doneCode.filter((i) => (byItem.get(i.key) ?? []).length > 0).length;

  const releaseKeys = new Set(bundle.workItems.map((i) => i.key));
  const releasePrs = bundle.pullRequests.filter((pr) => pr.workItemKeys.some((k) => releaseKeys.has(k)));
  const { merged, fullyDeployed } = mergedPrDeployment(releasePrs, bundle.deployments);

  const docsLinked = bundle.requirementDocs.filter((d) => d.linkedWorkItemKeys.some((k) => releaseKeys.has(k))).length;

  return {
    itemToCodeCoverage: ratio(doneWithPr, doneCode.length, caps.pullRequests),
    mergedToDeployedCoverage: ratio(fullyDeployed, merged, caps.pullRequests && caps.deployments && caps.commits),
    requirementToItemCoverage: ratio(docsLinked, bundle.requirementDocs.length, caps.requirementDocs),
  };
}

/**
 * Verdict:
 * - red if any blocker;
 * - amber if no blockers and (warnings >= warningThreshold or any G7 warning);
 * - green otherwise.
 * Reasons list the rules that drove the level, most severe first, with counts.
 */
export function computeVerdict(gaps: Gap[], metrics: Metrics, config: RuleConfig): Verdict {
  const counts: Record<Severity, number> = { blocker: 0, warning: 0, info: 0 };
  for (const gap of gaps) counts[gap.severity] += 1;

  const hasG7Warning = gaps.some((g) => g.ruleId === 'G7' && g.severity === 'warning');
  let level: Verdict['level'];
  if (counts.blocker > 0) level = 'red';
  else if (counts.warning >= config.warningThreshold || hasG7Warning) level = 'amber';
  else level = 'green';

  const drivingSeverity: Severity | null = level === 'red' ? 'blocker' : level === 'amber' ? 'warning' : null;
  const reasons: string[] = [];
  if (drivingSeverity) {
    const perRule = new Map<RuleId, number>();
    for (const gap of gaps) {
      if (gap.severity === drivingSeverity) perRule.set(gap.ruleId, (perRule.get(gap.ruleId) ?? 0) + 1);
    }
    const ordered = [...perRule.entries()].sort(
      (a, b) => b[1] - a[1] || RULE_ORDER.indexOf(a[0]) - RULE_ORDER.indexOf(b[0]),
    );
    for (const [ruleId, count] of ordered) {
      reasons.push(`${plural(count, drivingSeverity)}: ${RULE_NAMES[ruleId]} (${ruleId})`);
    }
    if (level === 'amber' && counts.warning < config.warningThreshold && hasG7Warning) {
      reasons.push('Scope changed after the freeze, so the verdict is at least amber.');
    }
  } else {
    reasons.push(
      counts.warning > 0
        ? `No blockers; ${plural(counts.warning, 'warning')} (below the limit of ${config.warningThreshold}).`
        : 'No blockers or warnings found.',
    );
  }

  return { level, reasons, counts, metrics };
}
