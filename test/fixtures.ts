/** Small builders so each test states only what matters to it. */
import type {
  Baseline,
  Deployment,
  EvidenceBundle,
  PullRequest,
  RequirementDoc,
  WorkItem,
} from '../src/domain/types';

export const NOW = '2026-12-10T12:00:00.000Z';

/** ISO timestamp `days` days before NOW. */
export function daysAgo(days: number): string {
  return new Date(Date.parse(NOW) - days * 24 * 60 * 60 * 1000).toISOString();
}

export function item(key: string, overrides: Partial<WorkItem> = {}): WorkItem {
  return {
    key,
    summary: `Summary of ${key}`,
    type: 'Story',
    statusCategory: 'done',
    status: 'Done',
    projectKey: key.split('-')[0] ?? 'GL',
    createdAt: daysAgo(30),
    updatedAt: daysAgo(1),
    url: `https://example.atlassian.net/browse/${key}`,
    links: [],
    ...overrides,
  };
}

export function pr(id: string, overrides: Partial<PullRequest> = {}): PullRequest {
  return {
    id,
    url: `https://github.com/acme/app/pull/${id}`,
    title: `PR ${id}`,
    displayId: `#${id}`,
    state: 'merged',
    lastUpdatedAt: daysAgo(5),
    commitIds: [],
    workItemKeys: [],
    ...overrides,
  };
}

export function deployment(id: string, overrides: Partial<Deployment> = {}): Deployment {
  return {
    id,
    environment: 'production',
    state: 'success',
    deployedAt: daysAgo(2),
    commitIds: [],
    workItemKeys: [],
    ...overrides,
  };
}

export function doc(id: string, linkedWorkItemKeys: string[]): RequirementDoc {
  return {
    id,
    url: `https://example.atlassian.net/wiki/pages/${id}`,
    title: `Requirement ${id}`,
    label: 'requirements',
    linkedWorkItemKeys,
  };
}

export function baseline(workItemKeys: string[]): Baseline {
  return { releaseId: '10001', frozenAt: daysAgo(10), workItemKeys };
}

export function bundle(overrides: Partial<EvidenceBundle> = {}): EvidenceBundle {
  return {
    release: { id: '10001', projectKey: 'GL', name: '2.4.0', released: false },
    workItems: [],
    pullRequests: [],
    deployments: [],
    requirementDocs: [],
    capabilities: { pullRequests: true, deployments: true, commits: true, requirementDocs: true },
    collectedAt: NOW,
    source: 'mixed',
    warnings: [],
    ...overrides,
  };
}
