/**
 * DEMO DATA, demo projects only.
 *
 * Writes clearly labelled (seeded: true) past ship decisions for the GL demo
 * releases, plus a backdated scope freeze for 2.4.0, so the History and
 * calibration views have something to show in the demo video. Outcomes are NOT
 * seeded: they are computed by the normal outcome check from real Jira data
 * (e.g. the bugs filed against 2.2.0).
 *
 * The resolver that calls this refuses to run unless the project holds issues
 * labelled "greenlight-demo" (which scripts/seed-jira.mjs adds), so a real
 * project can never receive made-up decisions, in any environment.
 * Requires the Jira side from scripts/seed-jira.mjs.
 */
import { buildDecision, type Decision, type DecisionKind, type VerdictSnapshot } from '../domain/decision';
import type { VerdictLevel } from '../domain/types';
import type { Repository, StoredBaseline } from '../storage/repository';

interface DemoDecision {
  version: string;
  decision: DecisionKind;
  level: VerdictLevel;
  counts: VerdictSnapshot['counts'];
  metrics: VerdictSnapshot['metrics'];
  reasons: string[];
  reason: string;
}

const DEMO_DECISIONS: DemoDecision[] = [
  {
    version: '2.0.0',
    decision: 'go',
    level: 'green',
    counts: { blocker: 0, warning: 1, info: 0 },
    metrics: { itemToCodeCoverage: 1, mergedToDeployedCoverage: 1, requirementToItemCoverage: null },
    reasons: ['No blockers; 1 warning (below the limit of 3).'],
    reason: 'All checks green. Shipping on schedule.',
  },
  {
    version: '2.1.0',
    decision: 'go_with_risk',
    level: 'amber',
    counts: { blocker: 0, warning: 3, info: 1 },
    metrics: { itemToCodeCoverage: 0.83, mergedToDeployedCoverage: 1, requirementToItemCoverage: null },
    reasons: ['3 warnings: stale item (G6)'],
    reason: 'The stale items are copy tweaks behind a feature flag. Accepting the risk.',
  },
  {
    version: '2.2.0',
    decision: 'go',
    level: 'red',
    counts: { blocker: 1, warning: 2, info: 0 },
    metrics: { itemToCodeCoverage: 0.83, mergedToDeployedCoverage: 0.8, requirementToItemCoverage: null },
    reasons: ['1 blocker: merged code not in production (G3)', '2 warnings: done item without code (G2)'],
    reason: 'Launch date was announced. Shipping and will hotfix the undeployed change.',
  },
];

/** Seed label of the 2.4.0 items added after the freeze (see scripts/seed-data.mjs LATE_ADDITIONS). */
const LATE_ADDITION_LABELS = ['gl-seed-240-10', 'gl-seed-240-11', 'gl-seed-240-12'];

export interface SeedResult {
  decisionsWritten: string[];
  skipped: string[];
  baseline: string;
  missingVersions: string[];
}

type JiraGet = (path: string) => Promise<unknown>;

export async function seedDemoHistory(args: {
  repo: Repository;
  jiraGet: JiraGet;
  projectKey: string;
  accountId: string;
  now: string;
}): Promise<SeedResult> {
  const { repo, jiraGet, projectKey, accountId, now } = args;
  const versions = (await jiraGet(`/rest/api/3/project/${encodeURIComponent(projectKey)}/versions`)) as {
    id: string;
    name: string;
    releaseDate?: string;
  }[];
  const byName = new Map(versions.map((v) => [v.name, v]));
  const result: SeedResult = { decisionsWritten: [], skipped: [], baseline: 'not needed', missingVersions: [] };

  for (const demo of DEMO_DECISIONS) {
    const version = byName.get(demo.version);
    if (!version) {
      result.missingVersions.push(demo.version);
      continue;
    }
    const existing = await repo.listDecisions(projectKey, version.id);
    if (existing.some((d) => d.seeded)) {
      result.skipped.push(demo.version);
      continue;
    }
    // Decided the afternoon before the release date.
    const releaseDay = version.releaseDate ? Date.parse(`${version.releaseDate}T15:00:00.000Z`) : Date.parse(now);
    const decision: Decision = {
      ...buildDecision({
        input: { decision: demo.decision, reason: demo.reason },
        projectKey,
        releaseId: version.id,
        releaseName: version.name,
        verdictAtTime: { level: demo.level, reasons: demo.reasons, counts: demo.counts, metrics: demo.metrics },
        gapIdsAtTime: [],
        decidedBy: accountId,
        now: new Date(releaseDay - 24 * 60 * 60 * 1000).toISOString(),
      }),
      seeded: true,
    };
    await repo.saveDecision(decision);
    result.decisionsWritten.push(demo.version);
  }

  // Backdated scope freeze for 2.4.0 without the late additions, so G7 fires.
  const v240 = byName.get('2.4.0');
  if (!v240) {
    result.missingVersions.push('2.4.0');
  } else if (await repo.getBaseline(v240.id)) {
    result.baseline = 'already frozen';
  } else {
    const labels = LATE_ADDITION_LABELS.map((l) => `"${l}"`).join(', ');
    const jql = encodeURIComponent(`fixVersion = ${v240.id} AND (labels IS EMPTY OR labels NOT IN (${labels})) ORDER BY key ASC`);
    const page = (await jiraGet(`/rest/api/3/search/jql?jql=${jql}&fields=summary&maxResults=100`)) as { issues?: { key: string }[] };
    const keys = (page.issues ?? []).map((i) => i.key);
    const baseline: StoredBaseline = {
      releaseId: v240.id,
      frozenAt: new Date(Date.parse(now) - 3 * 24 * 60 * 60 * 1000).toISOString(),
      frozenBy: accountId,
      workItemKeys: keys,
      seeded: true,
    };
    await repo.saveBaseline(baseline);
    result.baseline = `frozen with ${keys.length} items`;
  }
  return result;
}
