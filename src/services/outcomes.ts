/**
 * Refreshes stored outcomes (FR-7). Shared by the daily scheduled trigger
 * (Jira as the app) and the History page's "Check outcomes now" (as the user).
 * Idempotent: signals merge by key, and unchanged outcomes are not rewritten.
 */
import type { RuleConfig } from '../domain/config';
import type { Decision, Signal } from '../domain/decision';
import { evaluateOutcome, outcomeChanged } from '../domain/outcome';
import type { Release } from '../domain/types';
import type { Repository } from '../storage/repository';
import { jiraSignals, type JiraGet } from './signals';

interface JiraVersion {
  id: string;
  name: string;
  released?: boolean;
  releaseDate?: string;
  projectId?: number;
}

export interface RefreshSummary {
  releases: number;
  decisionsUpdated: number;
  errors: string[];
}

/** Every decision gets its outcome; only the latest decision per release is checked against Jira once. */
export async function refreshOutcomes(args: {
  repo: Repository;
  jiraGet: JiraGet;
  decisions: Decision[];
  settingsFor: (projectKey: string) => Promise<RuleConfig>;
  now: string;
  siteBase?: string;
  /** Extra signals per release id (e.g. failed deployments seen by a user). */
  extraSignals?: Record<string, Signal[]>;
}): Promise<RefreshSummary> {
  const { repo, jiraGet, decisions, settingsFor, now, siteBase, extraSignals = {} } = args;
  const byRelease = new Map<string, Decision[]>();
  for (const d of decisions) byRelease.set(d.releaseId, [...(byRelease.get(d.releaseId) ?? []), d]);

  const summary: RefreshSummary = { releases: byRelease.size, decisionsUpdated: 0, errors: [] };
  for (const [releaseId, list] of byRelease) {
    // Epics have no release date or affects-version, so their outcomes stay pending.
    if (releaseId.startsWith('epic-')) continue;
    try {
      const v = (await jiraGet(`/rest/api/3/version/${encodeURIComponent(releaseId)}`)) as JiraVersion;
      const release: Release = {
        id: v.id,
        projectKey: list[0]!.projectKey,
        name: v.name,
        released: !!v.released,
        releaseDate: v.releaseDate,
      };
      const signals = release.released
        ? [...(await jiraSignals(jiraGet, release, siteBase)), ...(extraSignals[releaseId] ?? [])]
        : [];
      const { outcomeWindowDays } = await settingsFor(release.projectKey);
      for (const d of list) {
        const outcome = evaluateOutcome(d, release, signals, now, outcomeWindowDays);
        if (outcomeChanged(d.outcome, outcome)) {
          await repo.saveDecision({ ...d, outcome });
          summary.decisionsUpdated += 1;
        }
      }
    } catch (error) {
      summary.errors.push(`Release ${releaseId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return summary;
}
