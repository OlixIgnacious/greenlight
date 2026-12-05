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
import api, { getAppContext, route } from '@forge/api';
import { validateConfig, type RuleConfig } from '../domain/config';
import {
  buildDecision,
  validateDecision,
  type DecisionKind,
  type Signal,
  type VerdictSnapshot,
} from '../domain/decision';
import { seedDemoHistory } from '../demo/demoHistory';
import {
  canDecide,
  initialApproval,
  isApprover,
  MAX_NOTE_LENGTH,
  review,
  reviewProblems,
  validateGovernance,
  type Governance,
} from '../domain/governance';
import type { PortfolioProject, VerdictRecord } from '../domain/portfolio';
import { calibrate } from '../domain/outcome';
import { nextTouch, type OwnTouch } from '../domain/touches';
import type { Decision } from '../domain/decision';
import type { Gap, RuleId, Severity, VerdictLevel } from '../domain/types';
import { refreshOutcomes } from '../services/outcomes';
import { approvalRecipients, approvalRequestEmail, approvalResultEmail, type Email } from '../services/approvalEmails';
import {
  decisionPropertyKey,
  decisionPropertyValue,
  fixDescription,
  fixSummary,
  notificationComment,
  notificationPlan,
  requirementPage,
} from '../services/gapActions';
import { forgeStore, jiraGetter, jiraWriter, siteBase } from '../storage/forgeStore';
import { assertKeyPart, Repository } from '../storage/repository';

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
resolver.define('getReleaseState', async ({ payload, context }) => {
  const projectKey = await requirePermission(payload.projectKey, 'BROWSE_PROJECTS');
  assertKeyPart('release id', payload.releaseId);
  const [settings, baseline, decisions, governance, isAdmin] = await Promise.all([
    repo.getSettings(projectKey),
    repo.getBaseline(payload.releaseId),
    repo.listDecisions(projectKey, payload.releaseId),
    repo.getGovernance(projectKey),
    hasPermission(projectKey, 'ADMINISTER_PROJECTS'),
  ]);
  const touches = (await forgeStore.get<Record<string, OwnTouch>>(`touches:${projectKey}`)) ?? {};
  return { settings, baseline: baseline ?? null, decisions, touches, governance, viewer: viewerOf(context.accountId, governance, isAdmin) };
});

/** What the caller may do with decisions in a project (the server re-checks on every write). */
function viewerOf(accountId: string, governance: Governance, isProjectAdmin: boolean) {
  return { accountId, canDecide: canDecide(accountId, governance), isApprover: isApprover(accountId, governance, isProjectAdmin) };
}

/**
 * Write the current decision to the Jira project so deploy pipelines can check it
 * (GET /rest/api/3/project/<key>/properties/greenlight.decision.<releaseId>).
 * As the app: the caller was authorised already; best effort, never fails the save.
 */
async function writeBack(decision: Decision): Promise<boolean> {
  try {
    await jiraWriter('app')(
      'PUT',
      `/rest/api/3/project/${decision.projectKey}/properties/${decisionPropertyKey(decision.releaseId)}`,
      decisionPropertyValue(decision),
    );
    return true;
  } catch (error) {
    console.warn(`Greenlight: decision write-back failed: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}

/** Link to a release on its project's Greenlight page (for emails). */
async function releaseUrl(projectKey: string, releaseId: string): Promise<string | undefined> {
  const site = await siteBase('app');
  const ctx = getAppContext();
  if (!site) return undefined;
  return `${site.replace(/\/+$/, '')}/jira/software/projects/${projectKey}/apps/${ctx.appAri.appId}/${ctx.environmentAri.environmentId}/release/${releaseId}`;
}

async function displayName(accountId: string): Promise<string> {
  try {
    const u = (await jiraGetter('user')(`/rest/api/3/user?accountId=${encodeURIComponent(accountId)}`)) as { displayName?: string };
    return u.displayName ?? 'Someone';
  } catch {
    return 'Someone';
  }
}

/**
 * Send an email through Jira's issue "notify" (as the calling user) to the
 * given people only. Best effort: returns how many were emailed, never throws.
 */
async function sendEmail(issueKey: string | undefined, email: Email, accountIds: string[]): Promise<{ sent: number; error?: string }> {
  if (!issueKey || accountIds.length === 0) return { sent: 0 };
  try {
    await jiraWriter('user')('POST', `/rest/api/3/issue/${issueKey}/notify`, {
      subject: email.subject,
      textBody: email.textBody,
      htmlBody: email.htmlBody,
      to: { reporter: false, assignee: false, watchers: false, voters: false, users: accountIds.map((accountId) => ({ accountId })) },
    });
    return { sent: accountIds.length };
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    console.warn(`Greenlight: approval email failed: ${text}`);
    // Jira's own reason (e.g. "Outgoing emails disabled.") is the useful part.
    const reason = /"errorMessages":\["([^"]+)"/.exec(text)?.[1] ?? 'Jira could not send the email.';
    return { sent: 0, error: reason };
  }
}

/** Append a Go / Go with risk / No-go decision (FR-5). */
resolver.define('recordDecision', async ({ payload, context }) => {
  const projectKey = await requirePermission(payload.projectKey, 'BROWSE_PROJECTS');
  assertKeyPart('release id', payload.releaseId);
  const governance = await repo.getGovernance(projectKey);
  if (!canDecide(context.accountId, governance)) {
    return { ok: false, problems: ['Only the people listed in Greenlight settings can record decisions for this project.'] };
  }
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
    approval: initialApproval(input.decision, verdictAtTime.level, governance),
  });
  // A work item in this project's release, to send approval emails through Jira.
  if (typeof payload.notifyIssueKey === 'string' && ISSUE_KEY.test(payload.notifyIssueKey) && payload.notifyIssueKey.startsWith(`${projectKey}-`)) {
    decision.notifyIssueKey = payload.notifyIssueKey;
  }
  await repo.saveDecision(decision);
  // While it waits for approval, the property says shipping is not allowed.
  const writtenToJira = await writeBack(decision);

  // Ask the approvers by email (best effort; the decision is saved either way).
  let emailed = 0;
  let emailError: string | undefined;
  if (decision.approval?.status === 'pending') {
    let lead: string | undefined;
    if (governance.approvers.length === 0) {
      lead = ((await jiraGetter('user')(`/rest/api/3/project/${projectKey}`).catch(() => ({}))) as { lead?: { accountId?: string } }).lead?.accountId;
    }
    const to = approvalRecipients(decision, governance, lead);
    const email = approvalRequestEmail(decision, await displayName(context.accountId), await releaseUrl(projectKey, decision.releaseId));
    if (to.length === 0) {
      emailError = 'No approver to email (no approvers listed and no project lead other than you).';
    } else if (!decision.notifyIssueKey) {
      emailError = 'No work item in this release to send the email through.';
    } else {
      const result = await sendEmail(decision.notifyIssueKey, email, to);
      emailed = result.sent;
      emailError = result.error;
    }
  }
  return { ok: true, decision, writtenToJira, emailed, emailError };
});

/**
 * Approve or reject a decision that needs approval. The rules (who may review,
 * not your own decision) live in domain/governance.ts and are checked here,
 * on the server, as the calling user.
 */
resolver.define('reviewDecision', async ({ payload, context }) => {
  const projectKey = await requirePermission(payload.projectKey, 'BROWSE_PROJECTS');
  assertKeyPart('release id', payload.releaseId);
  if (typeof payload.decisionId !== 'string' || typeof payload.approve !== 'boolean') throw new Error('Invalid review.');
  const note = String(payload.note ?? '').slice(0, MAX_NOTE_LENGTH);

  const [decisions, governance, isAdmin] = await Promise.all([
    repo.listDecisions(projectKey, payload.releaseId),
    repo.getGovernance(projectKey),
    hasPermission(projectKey, 'ADMINISTER_PROJECTS'),
  ]);
  const decision = decisions.find((d) => d.id === payload.decisionId);
  if (!decision) return { ok: false, problems: ['That decision no longer exists.'] };
  const problems = reviewProblems(decision, context.accountId, governance, isAdmin);
  if (problems.length > 0) return { ok: false, problems };

  const updated = review(decision, payload.approve, context.accountId, note, new Date().toISOString());
  await repo.saveDecision(updated); // same key: replaces the pending record
  // Only the release's newest decision is what pipelines read.
  const writtenToJira = decisions[0]?.id === updated.id ? await writeBack(updated) : false;

  // Tell the person who made the decision (best effort).
  let emailed = 0;
  if (updated.decidedBy !== context.accountId) {
    const email = approvalResultEmail(updated, await displayName(context.accountId), await releaseUrl(projectKey, updated.releaseId));
    emailed = (await sendEmail(updated.notifyIssueKey, email, [updated.decidedBy])).sent;
  }
  return { ok: true, decision: updated, writtenToJira, emailed };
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

/**
 * Label that scripts/seed-jira.mjs puts on every issue it creates. A project
 * carrying it is a demo project; nothing else may receive demo history.
 */
const DEMO_LABEL = 'greenlight-demo';

/** True when the project holds at least one issue labelled as demo data. */
async function isDemoProject(projectKey: string): Promise<boolean> {
  try {
    const jql = encodeURIComponent(`project = "${projectKey}" AND labels = "${DEMO_LABEL}"`);
    const page = (await jiraGetter('user')(`/rest/api/3/search/jql?jql=${jql}&fields=summary&maxResults=1`)) as { issues?: unknown[] };
    return (page.issues ?? []).length > 0;
  } catch {
    return false; // when in doubt, treat the project as real and offer no demo tools
  }
}

/** Settings for the settings page, plus whether the caller may edit them. */
resolver.define('getSettings', async ({ payload }) => {
  const projectKey = await requirePermission(payload.projectKey, 'BROWSE_PROJECTS');
  const [config, governance, canEdit] = await Promise.all([
    repo.getSettings(projectKey),
    repo.getGovernance(projectKey),
    hasPermission(projectKey, 'ADMINISTER_PROJECTS'),
  ]);
  // Only admins are offered the demo tools, and only on demo projects.
  const demoAvailable = canEdit && (await isDemoProject(projectKey));
  return { config, governance, canEdit, demoAvailable };
});

/** Who may record and approve decisions (project or Jira admins only). */
resolver.define('saveGovernance', async ({ payload }) => {
  const projectKey = await requirePermission(payload.projectKey, 'ADMINISTER_PROJECTS');
  const g = payload.governance as Governance;
  const governance: Governance = {
    deciders: Array.isArray(g?.deciders) ? g.deciders : [],
    approvalRule: g?.approvalRule,
    approvers: Array.isArray(g?.approvers) ? g.approvers : [],
    separateApprover: g?.separateApprover,
  };
  const problems = validateGovernance(governance);
  if (problems.length > 0) return { ok: false, problems };
  await repo.saveGovernance(projectKey, governance);
  return { ok: true, governance: await repo.getGovernance(projectKey) };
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
    outcomeWindowDays: Number(c?.outcomeWindowDays),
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

/** All decisions in the project with their outcomes, plus the calibration summary (FR-8). */
resolver.define('getHistory', async ({ payload }) => {
  const projectKey = await requirePermission(payload.projectKey, 'BROWSE_PROJECTS');
  const decisions = await repo.listProjectDecisions(projectKey);
  return { decisions, calibration: calibrate(decisions) };
});

const SIGNAL_TYPES = new Set<Signal['type']>(['new_bug', 'incident', 'deployment_failed', 'rollback']);

function signalList(value: unknown): Signal[] {
  if (!Array.isArray(value) || value.length > 200) throw new Error('Invalid signals.');
  return value.map((v) => {
    const s = v as Signal;
    if (!SIGNAL_TYPES.has(s?.type) || typeof s.ref !== 'string' || s.ref.length > 300 || Number.isNaN(Date.parse(s.at))) {
      throw new Error('Invalid signal.');
    }
    const url = typeof s.url === 'string' && /^https:\/\//.test(s.url) ? s.url.slice(0, 500) : undefined;
    return { type: s.type, ref: s.ref, url, at: new Date(s.at).toISOString() };
  });
}

/**
 * Re-check outcomes for the project's decisions now, as the user (FR-7).
 * `graphSignals` optionally carries failed/rolled-back production deployments
 * the user's browser saw for one release (the graph can't be read as the app).
 */
resolver.define('refreshOutcomes', async ({ payload }) => {
  const projectKey = await requirePermission(payload.projectKey, 'BROWSE_PROJECTS');
  let extraSignals: Record<string, Signal[]> | undefined;
  if (payload.releaseId !== undefined) {
    assertKeyPart('release id', payload.releaseId);
    extraSignals = { [payload.releaseId]: signalList(payload.graphSignals ?? []) };
  }
  const all = await repo.listProjectDecisions(projectKey);
  const decisions = payload.releaseId ? all.filter((d) => d.releaseId === payload.releaseId) : all;
  const summary = await refreshOutcomes({
    repo,
    jiraGet: jiraGetter('user'),
    decisions,
    settingsFor: (key) => repo.getSettings(key),
    now: new Date().toISOString(),
    siteBase: await siteBase('user'),
    extraSignals,
  });
  const updated = await repo.listProjectDecisions(projectKey);
  return { summary, decisions: updated, calibration: calibrate(updated) };
});

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const PROJECT_KEY = /^[A-Z][A-Z0-9_]{0,19}$/;

/**
 * Remember the verdict the caller just saw for a release, so the overview page
 * can show every release without re-checking each one. Only counts and
 * metrics are kept, never issue content.
 */
resolver.define('saveVerdict', async ({ payload }) => {
  const projectKey = await requirePermission(payload.projectKey, 'BROWSE_PROJECTS');
  assertKeyPart('release id', payload.releaseId);
  const v = verdictSnapshot(payload.verdict);
  const record: VerdictRecord = {
    projectKey,
    releaseId: payload.releaseId,
    releaseName: String(payload.releaseName ?? '').slice(0, 100),
    releaseDate: typeof payload.releaseDate === 'string' && ISO_DATE.test(payload.releaseDate) ? payload.releaseDate : undefined,
    released: payload.released === true,
    level: v.level,
    counts: v.counts,
    metrics: v.metrics,
    checkedAt: new Date().toISOString(),
    // Other projects blocking this release (G5): project keys only.
    blockedBy: Array.isArray(payload.blockedBy)
      ? [...new Set((payload.blockedBy as unknown[]).filter((k): k is string => typeof k === 'string' && PROJECT_KEY.test(k)))].slice(0, 20)
      : [],
  };
  await repo.saveVerdict(record);
  return record;
});

/** Projects the caller can browse, with their category ("department"). Up to 500. */
async function visibleProjects(): Promise<PortfolioProject[]> {
  const projects: PortfolioProject[] = [];
  for (let startAt = 0; startAt < 500; startAt += 50) {
    const page = (await jiraGetter('user')(`/rest/api/3/project/search?startAt=${startAt}&maxResults=50&orderBy=key`)) as {
      values?: { key: string; name: string; projectCategory?: { name?: string } }[];
      isLast?: boolean;
    };
    for (const p of page.values ?? []) projects.push({ key: p.key, name: p.name, category: p.projectCategory?.name });
    if (page.isLast !== false) break;
  }
  return projects;
}

/**
 * Data for the overview page: projects the caller can see, the last verdict
 * and every decision for those projects, and which pending decisions the
 * caller may approve. Nothing from projects the caller cannot browse.
 */
resolver.define('getOverview', async ({ context }) => {
  const projects = await visibleProjects();
  const keys = new Set(projects.map((p) => p.key));
  const [verdicts, decisions, governance] = await Promise.all([repo.listVerdicts(), repo.listAllDecisions(), repo.listGovernance()]);
  const mine = decisions.filter((d) => keys.has(d.projectKey));

  // Which pending approvals the caller could review (admin check only where needed).
  const pendingProjects = [...new Set(mine.filter((d) => d.approval?.status === 'pending').map((d) => d.projectKey))];
  const reviewable: string[] = [];
  for (const key of pendingProjects) {
    const g = governance[key] ?? (await repo.getGovernance(key));
    const admin = g.approvers.length === 0 ? await hasPermission(key, 'ADMINISTER_PROJECTS') : false;
    for (const d of mine.filter((x) => x.projectKey === key && x.approval?.status === 'pending')) {
      if (reviewProblems(d, context.accountId, g, admin).length === 0) reviewable.push(d.id);
    }
  }
  return {
    projects,
    verdicts: verdicts.filter((v) => keys.has(v.projectKey)),
    decisions: mine,
    reviewable,
    accountId: context.accountId,
  };
});

/**
 * DEMO DATA: write labelled past decisions and a backdated scope freeze for the
 * GL demo (see src/demo/demoHistory.ts), then compute their outcomes from real
 * Jira data. Project admins only, and only in a project that holds issues
 * labelled as demo data, so a real project can never receive made-up decisions
 * (in any environment).
 */
resolver.define('seedDemoHistory', async ({ payload, context }) => {
  const projectKey = await requirePermission(payload.projectKey, 'ADMINISTER_PROJECTS');
  if (!(await isDemoProject(projectKey))) {
    throw new Error(`Demo history can only be loaded in a demo project (one with issues labelled "${DEMO_LABEL}").`);
  }
  const jiraGet = jiraGetter('user');
  const result = await seedDemoHistory({ repo, jiraGet, projectKey, accountId: context.accountId, now: new Date().toISOString() });
  const decisions = (await repo.listProjectDecisions(projectKey)).filter((d) => d.seeded);
  const summary = await refreshOutcomes({
    repo,
    jiraGet,
    decisions,
    settingsFor: (key) => repo.getSettings(key),
    now: new Date().toISOString(),
    siteBase: await siteBase('user'),
  });
  return { ...result, outcomesUpdated: summary.decisionsUpdated, outcomeErrors: summary.errors };
});

/**
 * DEMO DATA: wipe a demo project's recorded decisions, scope freezes and last
 * verdicts, plus the decision properties that pipelines read, so the demo can
 * start again from "no decision yet". Project admins and demo projects only.
 */
resolver.define('resetDemoData', async ({ payload }) => {
  const projectKey = await requirePermission(payload.projectKey, 'ADMINISTER_PROJECTS');
  if (!(await isDemoProject(projectKey))) {
    throw new Error(`Demo data can only be reset in a demo project (one with issues labelled "${DEMO_LABEL}").`);
  }
  const versions = (await jiraGetter('user')(`/rest/api/3/project/${encodeURIComponent(projectKey)}/versions`)) as { id: string }[];
  const releaseIds = versions.map((v) => String(v.id));
  const decisionsRemoved = await repo.clearReleaseState(projectKey, releaseIds);
  let propertiesRemoved = 0;
  const propertyErrors: string[] = [];
  for (const releaseId of releaseIds) {
    try {
      // Overwrite instead of delete: deleting a project property needs another
      // scope, and Greenlight keeps its scopes minimal. Pipelines read "cleared"
      // as "no decision" (scripts/check-ship.mjs). Only releases that have a
      // property are touched, so a project that never decided stays untouched.
      const key = decisionPropertyKey(releaseId);
      const existing = await jiraGetter('app')(`/rest/api/3/project/${projectKey}/properties/${key}`).catch(() => undefined);
      if (!existing) continue;
      await jiraWriter('app')('PUT', `/rest/api/3/project/${projectKey}/properties/${key}`, { cleared: true, clearedAt: new Date().toISOString() });
      propertiesRemoved += 1;
    } catch (error) {
      propertyErrors.push(error instanceof Error ? error.message : String(error));
    }
  }
  if (propertyErrors.length > 0) console.warn(`Greenlight: could not remove ${propertyErrors.length} decision properties: ${propertyErrors[0]}`);
  return { decisionsRemoved, propertiesRemoved, propertyErrors: propertyErrors.slice(0, 3) };
});

// ---- Acting on gaps ----

const TOUCH_TTL_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * Record an issue's "updated" time just before Greenlight writes to it, so the
 * write doesn't reset staleness (G6). Stored per project; old entries pruned.
 */
async function recordTouch(issueKey: string): Promise<void> {
  const projectKey = issueKey.split('-')[0]!;
  const storeKey = `touches:${projectKey}`;
  try {
    const issue = (await jiraGetter('user')(`/rest/api/3/issue/${issueKey}?fields=updated`)) as { fields?: { updated?: string } };
    const updated = issue.fields?.updated;
    if (!updated) return;
    const now = new Date().toISOString();
    const map = (await forgeStore.get<Record<string, OwnTouch>>(storeKey)) ?? {};
    map[issueKey] = nextTouch(map[issueKey], new Date(updated).toISOString(), now);
    for (const [key, t] of Object.entries(map)) if (Date.parse(now) - Date.parse(t.at) > TOUCH_TTL_MS) delete map[key];
    await forgeStore.set(storeKey, map);
  } catch {
    // Best effort: worst case, the issue looks fresh until the next real change.
  }
}

const RULE_IDS = new Set<RuleId>(['G1', 'G2', 'G2b', 'G3', 'G4', 'G5', 'G6', 'G7']);
const SEVERITIES = new Set<Severity>(['blocker', 'warning', 'info']);

/** Shape-check gaps sent by the page (they come from the same rule engine, but never trust input blindly). */
function gapList(value: unknown, max = 200): Gap[] {
  if (!Array.isArray(value) || value.length > max) throw new Error('Invalid gaps.');
  return value.map((v) => {
    const g = v as Gap;
    if (!g || typeof g.id !== 'string' || !RULE_IDS.has(g.ruleId) || !SEVERITIES.has(g.severity)) throw new Error('Invalid gap.');
    return {
      id: g.id.slice(0, 200),
      ruleId: g.ruleId,
      severity: g.severity,
      title: String(g.title ?? '').slice(0, 300),
      detail: String(g.detail ?? '').slice(0, 1000),
      workItemKeys: stringList(g.workItemKeys ?? [], ISSUE_KEY, 100, 'work item keys'),
      evidence: (Array.isArray(g.evidence) ? g.evidence : []).slice(0, 30).map((e) => ({
        type: e.type,
        id: String(e.id ?? '').slice(0, 200),
        label: String(e.label ?? '').slice(0, 300),
        url: typeof e.url === 'string' && /^https:\/\//.test(e.url) ? e.url.slice(0, 500) : undefined,
      })),
      approximate: g.approximate === true,
    };
  });
}

/** KVS-safe form of a gap id (gap ids can contain "/" from URLs). */
const kvsSafe = (s: string) => s.replace(/[^A-Za-z0-9:._-]/g, '_').slice(0, 150);

/**
 * Post one Jira comment per affected issue (as the clicking user), listing the
 * gaps on it and @-mentioning its assignee. Each issue+gap is notified once.
 */
resolver.define('notifyGapOwners', async ({ payload }) => {
  await requirePermission(payload.projectKey, 'BROWSE_PROJECTS');
  assertKeyPart('release id', payload.releaseId);
  const verdict = payload.verdict as VerdictLevel;
  if (!['red', 'amber', 'green'].includes(verdict)) throw new Error('Invalid verdict.');
  const gaps = gapList(payload.gaps);
  const assignees = (payload.assignees ?? {}) as Record<string, string>;
  const pageUrl = typeof payload.pageUrl === 'string' && /^https:\/\//.test(payload.pageUrl) ? payload.pageUrl : undefined;

  const doneKey = `notified:${payload.releaseId}`;
  const done = new Set((await forgeStore.get<string[]>(doneKey)) ?? []);
  const plan = notificationPlan(gaps);
  const post = jiraWriter('user');
  const result = { commented: [] as string[], alreadyNotified: [] as string[], failed: [] as string[] };

  for (const [issueKey, issueGaps] of [...plan.entries()].slice(0, 50)) {
    const fresh = issueGaps.filter((g) => !done.has(`${issueKey}|${g.id}`));
    if (fresh.length === 0) {
      result.alreadyNotified.push(issueKey);
      continue;
    }
    try {
      await recordTouch(issueKey);
      const assigneeId = typeof assignees[issueKey] === 'string' ? assignees[issueKey] : undefined;
      await post('POST', `/rest/api/3/issue/${issueKey}/comment`, {
        body: notificationComment({ issueKey, gaps: fresh, releaseName: String(payload.releaseName ?? '').slice(0, 100), verdict, assigneeId, pageUrl }),
      });
      for (const g of fresh) done.add(`${issueKey}|${g.id}`);
      result.commented.push(issueKey);
    } catch {
      result.failed.push(issueKey);
    }
  }
  await forgeStore.set(doneKey, [...done]);
  return result;
});

/**
 * Create a ticket that fixes one gap (as the clicking user): a task in the
 * project, in the release (for versions), linked to the affected issues, and
 * for G1 linked to the requirement page so the gap closes. Idempotent per gap.
 */
resolver.define('createFixTicket', async ({ payload }) => {
  const projectKey = await requirePermission(payload.projectKey, 'BROWSE_PROJECTS');
  assertKeyPart('release id', payload.releaseId);
  const [gap] = gapList([payload.gap], 1);
  if (!gap) throw new Error('Invalid gap.');
  const isVersion = !String(payload.releaseId).startsWith('epic-');

  const memoKey = `fix:${payload.releaseId}:${kvsSafe(gap.id)}`;
  const existing = await forgeStore.get<string>(memoKey);
  if (existing) return { key: existing, created: false };

  const get = jiraGetter('user');
  const write = jiraWriter('user');
  const meta = (await get(`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`)) as {
    issueTypes?: { id: string; name: string; subtask?: boolean }[];
    values?: { id: string; name: string; subtask?: boolean }[];
  };
  const types = (meta.issueTypes ?? meta.values ?? []).filter((t) => !t.subtask);
  const type = types.find((t) => t.name.toLowerCase() === 'task') ?? types[0];
  if (!type) throw new Error('No issue type available to create a fix ticket in this project.');

  const created = (await write('POST', '/rest/api/3/issue', {
    fields: {
      project: { key: projectKey },
      issuetype: { id: type.id },
      summary: fixSummary(gap),
      description: fixDescription(gap, String(payload.releaseName ?? '').slice(0, 100)),
      labels: ['greenlight-fix'],
      ...(isVersion ? { fixVersions: [{ id: payload.releaseId }] } : {}),
    },
  })) as { key: string };

  const warnings: string[] = [];
  for (const key of gap.workItemKeys.slice(0, 10)) {
    try {
      await recordTouch(key);
      await write('POST', '/rest/api/3/issueLink', { type: { name: 'Relates' }, inwardIssue: { key: created.key }, outwardIssue: { key } });
    } catch {
      warnings.push(`Could not link ${key}.`);
    }
  }
  const page = requirementPage(gap);
  if (page) {
    try {
      await write('POST', `/rest/api/3/issue/${created.key}/remotelink`, { globalId: `greenlight-req:${page.url}`, object: { url: page.url, title: page.title } });
    } catch {
      warnings.push('Could not link the requirement page.');
    }
  }
  await forgeStore.set(memoKey, created.key);
  return { key: created.key, created: true, warnings };
});

export const handler = resolver.getDefinitions();
