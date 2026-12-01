/**
 * Greenlight domain types (requirements v0.2, section 5).
 *
 * This folder must stay free of Forge imports so everything here can be unit
 * tested in plain Node and shared by the frontend and the backend.
 * All timestamps are ISO-8601 strings in UTC.
 */

export type StatusCategory = 'todo' | 'inprogress' | 'done';

/**
 * What Greenlight checks: a Jira fix version, or an epic and its children
 * (epic mode, S4). Epic ids are prefixed ("epic-10040") so they can never
 * collide with version ids in app storage.
 */
export interface Release {
  id: string;
  projectKey: string;
  name: string;
  releaseDate?: string;
  released: boolean;
  url?: string;
  kind?: 'version' | 'epic';
  /** Issue key of the epic, for epic mode. */
  epicKey?: string;
}

export interface Link {
  type: 'blocks' | 'isBlockedBy' | 'relates';
  otherKey: string;
  otherProjectKey: string;
  otherStatusCategory: StatusCategory;
  otherTeamId?: string;
  otherUrl?: string;
}

export interface WorkItem {
  key: string;
  summary: string;
  /** Issue type name as shown in Jira, e.g. "Story", "Bug". */
  type: string;
  statusCategory: StatusCategory;
  status: string;
  assigneeId?: string;
  projectKey: string;
  teamId?: string;
  createdAt: string;
  updatedAt: string;
  /** When the item last moved into its current status category (Jira `statuscategorychangedate`). */
  statusCategoryChangedAt?: string;
  /** When the release's fix version was added to this item (from the changelog), if known. */
  fixVersionAddedAt?: string;
  fixVersionAddedBy?: string;
  url?: string;
  links: Link[];
}

export type PullRequestState = 'open' | 'merged' | 'declined';

export interface PullRequest {
  id: string;
  url: string;
  title: string;
  /** Display id such as "#12", when the provider gives one. */
  displayId?: string;
  state: PullRequestState;
  /** The Teamwork Graph has no merge time, so this is the best available timestamp. */
  lastUpdatedAt: string;
  /** Commit ids in this PR. Empty when commit data is unavailable. */
  commitIds: string[];
  workItemKeys: string[];
  repo?: string;
}

export type DeploymentEnvironment = 'production' | 'staging' | 'other';
export type DeploymentState = 'success' | 'failed' | 'rolledback' | 'unknown';

export interface Deployment {
  id: string;
  url?: string;
  environment: DeploymentEnvironment;
  state: DeploymentState;
  deployedAt: string;
  /** Commit ids shipped by this deployment. Empty when commit data is unavailable. */
  commitIds: string[];
  workItemKeys: string[];
}

export interface RequirementDoc {
  id: string;
  url: string;
  title: string;
  label: string;
  linkedWorkItemKeys: string[];
}

export interface Baseline {
  releaseId: string;
  frozenAt: string;
  workItemKeys: string[];
}

/**
 * Which kinds of data the providers could actually load. When a capability is
 * false, the rules that depend on it are skipped and their metrics are null
 * ("n/a"), instead of reporting false gaps. This is what makes Jira-only mode
 * (requirement M9) honest.
 */
export interface Capabilities {
  pullRequests: boolean;
  deployments: boolean;
  /** PR and deployment commit ids are known, so G3 can be exact. */
  commits: boolean;
  requirementDocs: boolean;
}

export interface EvidenceBundle {
  release: Release;
  workItems: WorkItem[];
  pullRequests: PullRequest[];
  deployments: Deployment[];
  requirementDocs: RequirementDoc[];
  baseline?: Baseline;
  capabilities: Capabilities;
  collectedAt: string;
  source: 'teamwork-graph' | 'jira-rest' | 'mixed';
  warnings: string[];
}

export type RuleId = 'G1' | 'G2' | 'G2b' | 'G3' | 'G4' | 'G5' | 'G6' | 'G7';
export type Severity = 'blocker' | 'warning' | 'info';

export interface EvidenceRef {
  type: 'workItem' | 'pullRequest' | 'deployment' | 'requirementDoc' | 'release';
  /** Issue key, PR id, deployment id, page id or release id. */
  id: string;
  label: string;
  url?: string;
}

export interface Gap {
  /** Stable id: same inputs always give the same id (used to snapshot decisions). */
  id: string;
  ruleId: RuleId;
  severity: Severity;
  title: string;
  detail: string;
  /** Work item keys this gap is about (used by the issue panel, FR-9). */
  workItemKeys: string[];
  evidence: EvidenceRef[];
  /** True when the rule had to fall back to an approximation (e.g. G3 without commit data). */
  approximate?: boolean;
}

export type VerdictLevel = 'red' | 'amber' | 'green';

export interface Metrics {
  /** Done code items with at least one PR / done code items. null = n/a. */
  itemToCodeCoverage: number | null;
  /** Merged PRs fully shipped to production / merged PRs. null = n/a. */
  mergedToDeployedCoverage: number | null;
  /** Requirement docs with at least one linked release item / requirement docs. null = n/a. */
  requirementToItemCoverage: number | null;
}

export interface Verdict {
  level: VerdictLevel;
  reasons: string[];
  counts: Record<Severity, number>;
  metrics: Metrics;
}

export interface Evaluation {
  gaps: Gap[];
  verdict: Verdict;
  /** Rules that were skipped because their data was unavailable, with the reason. */
  skippedRules: { ruleId: RuleId; reason: string }[];
}
