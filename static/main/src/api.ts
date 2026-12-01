/**
 * Bridge-backed calls for the Custom UI. Jira and Teamwork Graph requests run
 * as the viewing user; `invoke` calls the app's own resolvers (storage).
 */
import { invoke, requestConfluence, requestJira, requestTeamworkGraph } from '@forge/bridge';
import type { RuleConfig } from '../../../src/domain/config';
import type { Decision, DecisionKind, Signal, VerdictSnapshot } from '../../../src/domain/decision';
import type { Governance } from '../../../src/domain/governance';
import type { Calibration } from '../../../src/domain/outcome';
import type { PortfolioProject, VerdictRecord } from '../../../src/domain/portfolio';
import type { OwnTouch } from '../../../src/domain/touches';
import type { Gap, VerdictLevel } from '../../../src/domain/types';
import type { ProviderClient } from '../../../src/providers/client';
import type { StoredBaseline } from '../../../src/storage/repository';

export const client: ProviderClient = {
  async jiraGet(path) {
    const response = await requestJira(path, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`Jira request failed (${response.status}) for ${path.split('?')[0]}`);
    return response.json();
  },
  async graph(query, variables) {
    return (await requestTeamworkGraph(query, variables)) as Awaited<ReturnType<ProviderClient['graph']>>;
  },
  // Works only when Greenlight is also installed in Confluence; otherwise the provider falls back to Jira.
  async confluenceGet(path) {
    const response = await requestConfluence(path, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`Confluence request failed (${response.status})`);
    return response.json();
  },
};

export interface ReleaseState {
  settings: RuleConfig;
  baseline: StoredBaseline | null;
  decisions: Decision[];
  /** Greenlight's own writes per issue key (so they don't reset staleness). */
  touches?: Record<string, OwnTouch>;
  /** Who may decide and approve in this project. */
  governance: Governance;
  /** What the viewer may do (the server re-checks every write). */
  viewer: Viewer;
}

export interface Viewer {
  accountId: string;
  canDecide: boolean;
  isApprover: boolean;
}

/** `invoke` typed as returning exactly what our resolver returns. */
async function call<T>(name: string, payload: Record<string, unknown>): Promise<T> {
  return (await invoke(name, payload)) as T;
}

export const getReleaseState = (projectKey: string, releaseId: string) =>
  call<ReleaseState>('getReleaseState', { projectKey, releaseId });

export const recordDecision = (payload: {
  projectKey: string;
  releaseId: string;
  releaseName: string;
  decision: DecisionKind;
  reason: string;
  verdictAtTime: VerdictSnapshot;
  gapIdsAtTime: string[];
  /** A work item in the release, used to email approvers through Jira. */
  notifyIssueKey?: string;
}) => call<{ ok: boolean; problems?: string[]; decision?: Decision; writtenToJira?: boolean; emailed?: number; emailError?: string }>(
  'recordDecision',
  payload,
);

export const reviewDecision = (payload: { projectKey: string; releaseId: string; decisionId: string; approve: boolean; note: string }) =>
  call<{ ok: boolean; problems?: string[]; decision?: Decision; writtenToJira?: boolean }>('reviewDecision', payload);

/** Remember the verdict just shown, for the overview page (counts and metrics only). */
export const saveVerdict = (payload: {
  projectKey: string;
  releaseId: string;
  releaseName: string;
  releaseDate?: string;
  released: boolean;
  verdict: VerdictSnapshot;
  /** Other projects blocking this release (from G5 gaps), keys only. */
  blockedBy: string[];
}) => call<VerdictRecord>('saveVerdict', payload);

export interface OverviewData {
  projects: PortfolioProject[];
  verdicts: VerdictRecord[];
  decisions: Decision[];
  /** Ids of pending decisions the viewer may approve or reject. */
  reviewable: string[];
  accountId: string;
}

export const getOverview = () => call<OverviewData>('getOverview', {});

export const notifyGapOwners = (payload: {
  projectKey: string;
  releaseId: string;
  releaseName: string;
  verdict: VerdictLevel;
  gaps: Gap[];
  assignees: Record<string, string>;
  pageUrl?: string;
}) => call<{ commented: string[]; alreadyNotified: string[]; failed: string[] }>('notifyGapOwners', payload);

export const createFixTicket = (payload: { projectKey: string; releaseId: string; releaseName: string; gap: Gap }) =>
  call<{ key: string; created: boolean; warnings?: string[] }>('createFixTicket', payload);

export const freezeScope = (projectKey: string, releaseId: string, workItemKeys: string[]) =>
  call<StoredBaseline>('freezeScope', { projectKey, releaseId, workItemKeys });

export interface History {
  decisions: Decision[];
  calibration: Calibration;
}

export const getHistory = (projectKey: string) => call<History>('getHistory', { projectKey });

/** Re-check outcomes now. With releaseId + graphSignals, only that release, adding what this browser saw. */
export const refreshOutcomes = (projectKey: string, releaseId?: string, graphSignals?: Signal[]) =>
  call<History & { summary: { releases: number; decisionsUpdated: number; errors: string[] } }>('refreshOutcomes', {
    projectKey,
    releaseId,
    graphSignals,
  });

/** Display names for account ids, cached for the session. */
const names = new Map<string, Promise<string>>();
export function userName(accountId: string): Promise<string> {
  if (!names.has(accountId)) {
    names.set(
      accountId,
      client
        .jiraGet(`/rest/api/3/user?accountId=${encodeURIComponent(accountId)}`)
        .then((u) => (u as { displayName?: string }).displayName ?? 'Unknown user')
        .catch(() => 'Unknown user'),
    );
  }
  return names.get(accountId)!;
}
