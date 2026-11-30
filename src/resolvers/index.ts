/**
 * Backend resolvers: thin wrappers around the Repository (app storage).
 * Evidence collection and rule evaluation run in the frontend as the viewing
 * user; the backend only stores decisions, scope baselines and settings.
 *
 * Every resolver checks the caller's Jira permission on the project first:
 * BROWSE_PROJECTS to read or record, ADMINISTER_PROJECTS to change settings.
 * The decision author is taken from the Forge context, never from the client.
 */
import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs';
import { validateConfig, type RuleConfig } from '../domain/config';
import {
  buildDecision,
  validateDecision,
  type DecisionKind,
  type VerdictSnapshot,
} from '../domain/decision';
import { assertKeyPart, Repository, type KeyValueStore } from '../storage/repository';

/** KeyValueStore backed by Forge KVS. */
const forgeStore: KeyValueStore = {
  get: <T>(key: string) => kvs.get<T>(key),
  set: <T>(key: string, value: T) => kvs.set(key, value),
  delete: (key: string) => kvs.delete(key),
  async list<T>(prefix: string) {
    const rows: { key: string; value: T }[] = [];
    let cursor: string | undefined;
    do {
      let query = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(100);
      if (cursor) query = query.cursor(cursor);
      const page = await query.getMany<T>();
      rows.push(...page.results.map((r) => ({ key: r.key, value: r.value })));
      cursor = page.nextCursor;
    } while (cursor);
    return rows;
  },
};

const repo = new Repository(forgeStore);
const resolver = new Resolver();

type Permission = 'BROWSE_PROJECTS' | 'ADMINISTER_PROJECTS';

/**
 * Whether the calling user has `permission` on the project (checked as the
 * user). Jira admins (global ADMINISTER) can manage every project's settings
 * even without the project-level ADMINISTER_PROJECTS permission, so they count
 * as project admins here.
 */
async function hasPermission(projectKey: string, permission: Permission): Promise<boolean> {
  const wanted = permission === 'ADMINISTER_PROJECTS' ? 'ADMINISTER_PROJECTS,ADMINISTER' : permission;
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/mypermissions?projectKey=${projectKey}&permissions=${wanted}`, {
      headers: { Accept: 'application/json' },
    });
  if (!res.ok) return false;
  const body = (await res.json()) as { permissions?: Record<string, { havePermission?: boolean }> };
  return wanted.split(',').some((p) => body.permissions?.[p]?.havePermission === true);
}

async function requirePermission(projectKey: unknown, permission: Permission): Promise<string> {
  assertKeyPart('project key', projectKey);
  if (!(await hasPermission(projectKey, permission))) {
    throw new Error(
      permission === 'ADMINISTER_PROJECTS'
        ? 'Only project administrators can change Greenlight settings.'
        : 'You do not have access to this project.',
    );
  }
  return projectKey;
}

const ISSUE_KEY = /^[A-Z][A-Z0-9_]{0,19}-\d{1,9}$/;

function stringList(value: unknown, pattern: RegExp, max: number, name: string): string[] {
  if (!Array.isArray(value) || value.length > max || value.some((v) => typeof v !== 'string' || !pattern.test(v))) {
    throw new Error(`Invalid ${name}.`);
  }
  return value as string[];
}

function verdictSnapshot(value: unknown): VerdictSnapshot {
  const v = value as VerdictSnapshot;
  if (!v || !['red', 'amber', 'green'].includes(v.level) || !Array.isArray(v.reasons) || !v.counts || !v.metrics) {
    throw new Error('Invalid verdict snapshot.');
  }
  return {
    level: v.level,
    reasons: v.reasons.filter((r) => typeof r === 'string').slice(0, 20).map((r) => r.slice(0, 300)),
    counts: { blocker: Number(v.counts.blocker) || 0, warning: Number(v.counts.warning) || 0, info: Number(v.counts.info) || 0 },
    metrics: {
      itemToCodeCoverage: v.metrics.itemToCodeCoverage ?? null,
      mergedToDeployedCoverage: v.metrics.mergedToDeployedCoverage ?? null,
      requirementToItemCoverage: v.metrics.requirementToItemCoverage ?? null,
    },
  };
}

/** Settings, scope baseline and decisions for one release. */
resolver.define('getReleaseState', async ({ payload }) => {
  const projectKey = await requirePermission(payload.projectKey, 'BROWSE_PROJECTS');
  assertKeyPart('release id', payload.releaseId);
  const [settings, baseline, decisions] = await Promise.all([
    repo.getSettings(projectKey),
    repo.getBaseline(payload.releaseId),
    repo.listDecisions(projectKey, payload.releaseId),
  ]);
  return { settings, baseline: baseline ?? null, decisions };
});

/** Append a Go / Go with risk / No-go decision (FR-5). */
resolver.define('recordDecision', async ({ payload, context }) => {
  const projectKey = await requirePermission(payload.projectKey, 'BROWSE_PROJECTS');
  assertKeyPart('release id', payload.releaseId);
  const verdictAtTime = verdictSnapshot(payload.verdictAtTime);
  const input = { decision: payload.decision as DecisionKind, reason: String(payload.reason ?? '') };
  const problems = validateDecision(input, verdictAtTime.level);
  if (problems.length > 0) return { ok: false, problems };

  const decision = buildDecision({
    input,
    projectKey,
    releaseId: payload.releaseId,
    releaseName: String(payload.releaseName ?? '').slice(0, 100),
    verdictAtTime,
    gapIdsAtTime: stringList(payload.gapIdsAtTime, /^[A-Za-z0-9:_.\-/]{1,200}$/, 1000, 'gap ids'),
    decidedBy: context.accountId,
    now: new Date().toISOString(),
  });
  await repo.saveDecision(decision);
  return { ok: true, decision };
});

/** Freeze (or re-freeze) the scope of a release (FR-6). */
resolver.define('freezeScope', async ({ payload, context }) => {
  await requirePermission(payload.projectKey, 'BROWSE_PROJECTS');
  assertKeyPart('release id', payload.releaseId);
  const baseline = {
    releaseId: payload.releaseId,
    frozenAt: new Date().toISOString(),
    frozenBy: context.accountId,
    workItemKeys: stringList(payload.workItemKeys, ISSUE_KEY, 2000, 'work item keys'),
  };
  await repo.saveBaseline(baseline);
  return baseline;
});

/** Settings for the settings page, plus whether the caller may edit them. */
resolver.define('getSettings', async ({ payload }) => {
  const projectKey = await requirePermission(payload.projectKey, 'BROWSE_PROJECTS');
  return { config: await repo.getSettings(projectKey), canEdit: await hasPermission(projectKey, 'ADMINISTER_PROJECTS') };
});

resolver.define('saveSettings', async ({ payload }) => {
  const projectKey = await requirePermission(payload.projectKey, 'ADMINISTER_PROJECTS');
  const c = payload.config as RuleConfig;
  const config: RuleConfig = {
    staleDays: Number(c?.staleDays),
    warningThreshold: Number(c?.warningThreshold),
    requirementLabel: String(c?.requirementLabel ?? ''),
    productionEnvNames: Array.isArray(c?.productionEnvNames) ? c.productionEnvNames.map(String) : [],
    codeItemTypes: Array.isArray(c?.codeItemTypes) ? c.codeItemTypes.map(String) : [],
    scopeCreepBlockerRatio: Number(c?.scopeCreepBlockerRatio),
  };
  const problems = validateConfig(config);
  if (problems.length > 0) return { ok: false, problems };
  await repo.saveSettings(projectKey, config);
  return { ok: true, config };
});

resolver.define('resetSettings', async ({ payload }) => {
  const projectKey = await requirePermission(payload.projectKey, 'ADMINISTER_PROJECTS');
  await repo.resetSettings(projectKey);
  return { ok: true, config: await repo.getSettings(projectKey) };
});

export const handler = resolver.getDefinitions();
