/**
 * Read-only tools exposed through the `rovo:mcp` module (requirements §9), so
 * Rovo agents and external MCP clients can ask "is this release safe to ship?".
 *
 * They run the same evidence collection and rule engine as the UI, as the
 * calling user (Jira and Teamwork Graph both via api.asUser()), so results
 * respect that user's permissions. Writes (recording decisions) are
 * deliberately NOT exposed: they stay in the UI behind an explicit human action.
 */
import { pickRelease } from './match';
import api, { assumeTrustedRoute } from '@forge/api';
import type { Decision } from '../domain/decision';
import type { OwnTouch } from '../domain/touches';
import { DECISION_LABELS } from '../domain/decision';
import { evaluate } from '../domain/evaluate';
import { calibrate } from '../domain/outcome';
import type { Evaluation, EvidenceBundle, Release, Severity } from '../domain/types';
import type { GraphResponse, ProviderClient } from '../providers/client';
import { collectEvidence } from '../providers/collect';
import { listEpics, listReleases } from '../providers/jira';
import { forgeStore, siteBase } from '../storage/forgeStore';
import { assertKeyPart, Repository } from '../storage/repository';

const repo = new Repository(forgeStore);

/** ProviderClient backed by @forge/api, as the calling user. */
const userClient: ProviderClient = {
  async jiraGet(path) {
    const res = await api.asUser().requestJira(assumeTrustedRoute(path), { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Jira request failed (${res.status}) for ${path.split('?')[0]}`);
    return res.json();
  },
  async graph(query, variables) {
    const res = await api.asUser().requestTeamworkGraph(query, variables);
    return (await res.json()) as GraphResponse;
  },
  async confluenceGet(path) {
    const res = await api.asUser().requestConfluence(assumeTrustedRoute(path), { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Confluence request failed (${res.status})`);
    return res.json();
  },
};

interface ActionPayload {
  projectKey?: string;
  versionName?: string;
  severity?: string;
  context?: { cloudId?: string };
}
interface ActionContext {
  installContext?: string;
  cloudId?: string;
}

/** Site cloud id from the action payload/context ("ari:cloud:jira::site/<cloudId>"). */
function cloudIdOf(payload: ActionPayload, context?: ActionContext): string {
  const fromInstall = context?.installContext?.split('/').pop();
  const id = payload.context?.cloudId ?? context?.cloudId ?? fromInstall;
  if (!id) throw new Error('Could not determine the Jira site for this request.');
  return id;
}

/**
 * Pick the release by name (case-insensitive); default to the first unreleased
 * version. An epic key (e.g. "GL-40") selects epic mode.
 */
async function findRelease(projectKey: string, versionName?: string): Promise<{ release?: Release; available: string[] }> {
  const releases = await listReleases(userClient, projectKey);
  const available = releases.map((r) => r.name);
  if (!versionName) return { release: releases.find((r) => !r.released) ?? releases[0], available };
  const wanted = versionName.trim().toLowerCase();
  // By name, or by release id (the number in a Greenlight page URL).
  const version = pickRelease(releases, wanted);
  if (version || !/^[a-z][a-z0-9_]*-\d+$/.test(wanted)) return { release: version, available };
  const epics = await listEpics(userClient, projectKey, 100);
  return { release: epics.find((e) => e.epicKey?.toLowerCase() === wanted), available: [...available, ...epics.map((e) => e.epicKey!)] };
}

async function readiness(payload: ActionPayload, context?: ActionContext) {
  const projectKey = String(payload.projectKey ?? '').trim().toUpperCase();
  assertKeyPart('project key', projectKey);
  const { release, available } = await findRelease(projectKey, payload.versionName);
  if (!release) {
    return { error: `No release named "${payload.versionName}" in ${projectKey}.`, availableReleases: available };
  }
  const settings = await repo.getSettings(projectKey);
  const baseline = await repo.getBaseline(release.id);
  const touches = (await forgeStore.get<Record<string, OwnTouch>>(`touches:${projectKey}`)) ?? undefined;
  const now = new Date().toISOString();
  const bundle: EvidenceBundle = await collectEvidence(userClient, {
    cloudId: cloudIdOf(payload, context),
    release,
    config: settings,
    now,
    baseline: baseline ?? undefined,
    touches,
    siteUrl: await siteBase('user'),
  });
  return { projectKey, release, bundle, evaluation: evaluate(bundle, settings, now) };
}

const pct = (v: number | null) => (v === null ? 'n/a' : `${Math.round(v * 100)}%`);

function gapSummary(evaluation: Evaluation, severity?: Severity, limit = 50) {
  return evaluation.gaps
    .filter((g) => !severity || g.severity === severity)
    .slice(0, limit)
    .map((g) => ({
      rule: g.ruleId,
      severity: g.severity,
      title: g.title,
      detail: g.detail,
      workItems: g.workItemKeys,
      links: g.evidence.filter((e) => e.url).map((e) => ({ label: e.label, url: e.url })),
    }));
}

/** Tool: verdict, counts, metrics and top gaps for a release. */
export async function getReleaseReadiness(payload: ActionPayload, context?: ActionContext) {
  const r = await readiness(payload, context);
  if ('error' in r) return r;
  const { verdict, skippedRules } = r.evaluation;
  const decisions = await repo.listDecisions(r.projectKey, r.release.id);
  return {
    project: r.projectKey,
    release: r.release.name,
    released: r.release.released,
    verdict: verdict.level.toUpperCase(),
    reasons: verdict.reasons,
    counts: verdict.counts,
    metrics: {
      doneItemsWithCode: pct(verdict.metrics.itemToCodeCoverage),
      mergedCodeInProduction: pct(verdict.metrics.mergedToDeployedCoverage),
      requirementsCovered: pct(verdict.metrics.requirementToItemCoverage),
    },
    topGaps: gapSummary(r.evaluation).slice(0, 5),
    checksNotRun: skippedRules.map((s) => `${s.ruleId}: ${s.reason}`),
    dataSource: r.bundle.source === 'mixed' ? 'Jira + Teamwork Graph' : 'Jira only',
    warnings: r.bundle.warnings,
    currentDecision: decisions[0] ? describeDecision(decisions[0]) : null,
    note: 'The verdict is computed by deterministic rules, not AI. Recording a decision is done in the Greenlight page in Jira.',
  };
}

/** Tool: every gap for a release, optionally filtered by severity. */
export async function listReleaseGaps(payload: ActionPayload, context?: ActionContext) {
  const r = await readiness(payload, context);
  if ('error' in r) return r;
  const severity = ['blocker', 'warning', 'info'].includes(String(payload.severity).toLowerCase())
    ? (String(payload.severity).toLowerCase() as Severity)
    : undefined;
  const gaps = gapSummary(r.evaluation, severity);
  return { project: r.projectKey, release: r.release.name, verdict: r.evaluation.verdict.level.toUpperCase(), severity: severity ?? 'all', count: gaps.length, gaps };
}

function describeDecision(d: Decision) {
  return {
    release: d.releaseName,
    decision: DECISION_LABELS[d.decision],
    verdictAtTheTime: d.verdictAtTime.level.toUpperCase(),
    againstVerdict: d.contradictedVerdict,
    // "not_required", or whether a required approval is pending, approved or rejected.
    approval: d.approval?.status ?? 'not_required',
    reason: d.reason,
    decidedAt: d.decidedAt,
    outcome: d.outcome.status,
    outcomeSignals: d.outcome.signals.map((s) => ({ type: s.type, ref: s.ref, url: s.url, at: s.at })),
    seededDemoData: d.seeded ?? false,
  };
}

/** Tool: recorded decisions with outcomes, plus the calibration summary. */
export async function getDecisionHistory(payload: ActionPayload) {
  const projectKey = String(payload.projectKey ?? '').trim().toUpperCase();
  assertKeyPart('project key', projectKey);
  // Same access rule as the UI: the caller must be able to browse the project.
  await userClient.jiraGet(`/rest/api/3/project/${encodeURIComponent(projectKey)}`);
  let decisions = await repo.listProjectDecisions(projectKey);
  if (payload.versionName) {
    const wanted = payload.versionName.trim().toLowerCase();
    decisions = decisions.filter((d) => d.releaseName.toLowerCase() === wanted || d.releaseId === wanted);
  }
  const calibration = calibrate(decisions);
  return {
    project: projectKey,
    decisions: decisions.slice(0, 50).map(describeDecision),
    calibration: {
      byVerdict: calibration.rows.map((row) => ({
        verdict: row.level.toUpperCase(),
        shipped: row.shipped,
        good: row.good,
        bad: row.bad,
        pending: row.pending,
        goodRate: pct(row.goodRate),
      })),
      overridesOfRed: calibration.overrides,
    },
  };
}
