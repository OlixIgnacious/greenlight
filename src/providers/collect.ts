/**
 * Builds the EvidenceBundle for one release from Jira (backbone) and the
 * Teamwork Graph (code data). Never throws for partial data: missing pieces
 * become `capabilities = false` plus a warning the UI shows as a banner.
 */
import type { RuleConfig } from '../domain/config';
import type { Baseline, EvidenceBundle, Release } from '../domain/types';
import type { ProviderClient } from './client';
import { loadDevArtifacts } from './graph';
import { loadReleaseItems, MAX_RELEASE_ITEMS } from './jira';
import { applyOwnTouches, type OwnTouch } from '../domain/touches';
import { loadRequirementDocs } from './requirements';

export interface CollectOptions {
  cloudId: string;
  release: Release;
  config: RuleConfig;
  /** ISO time of collection (injected for tests). */
  now: string;
  baseline?: Baseline;
  /** Greenlight's own writes per issue key, so they don't reset staleness (see domain/touches.ts). */
  touches?: Record<string, OwnTouch>;
  /**
   * The site's browser URL (e.g. "https://x.atlassian.net"), used to build
   * links to issues and Confluence pages. Forge API responses carry gateway
   * URLs that do not open in a browser, so callers should always pass this.
   */
  siteUrl?: string;
}

export const NO_CODE_DATA_WARNING =
  'No pull requests or deployments are linked to any work item in this release. If GitHub, Bitbucket or GitLab is not connected to Jira, connect it to enable the code checks (G2–G4). Showing Jira checks only.';

export async function collectEvidence(client: ProviderClient, options: CollectOptions): Promise<EvidenceBundle> {
  const { cloudId, release, config, now, baseline, touches, siteUrl } = options;

  // Jira is required: if this fails, the caller shows an error state.
  const items = applyOwnTouches(await loadReleaseItems(client, release, MAX_RELEASE_ITEMS, siteUrl), touches);
  const truncation = items.length >= MAX_RELEASE_ITEMS ? await truncationWarning(client, release) : undefined;

  const [dev, requirements] = await Promise.all([
    loadDevArtifacts(
      client,
      cloudId,
      items.map((i) => ({ key: i.key, issueId: i.issueId })),
      config,
    ),
    loadRequirementDocs(client, release, items, config, siteUrl),
  ]);
  const warnings = [...(truncation ? [truncation] : []), ...dev.warnings];

  // Jira-only mode (M9): when a release has work but the graph knows of no
  // code at all for it, the most likely cause is that no code tool is
  // connected. Treat that as "data unavailable" rather than flagging every
  // done item as having no code.
  const noCodeData = dev.ok && items.length > 0 && dev.pullRequests.length === 0 && dev.deployments.length === 0;
  if (noCodeData) warnings.push(NO_CODE_DATA_WARNING);
  const codeAvailable = dev.ok && !noCodeData;

  return {
    release,
    workItems: items.map(({ issueId: _issueId, ...item }) => item),
    pullRequests: codeAvailable ? dev.pullRequests : [],
    deployments: codeAvailable ? dev.deployments : [],
    requirementDocs: requirements.docs,
    baseline,
    capabilities: {
      pullRequests: codeAvailable,
      deployments: codeAvailable,
      // GitHub for Atlassian data has no PR/deployment -> commit links (see docs/DECISIONS.md).
      commits: false,
      // G1: requirement pages from the release's related work (false in epic mode or on API failure).
      requirementDocs: requirements.ok,
    },
    collectedAt: now,
    source: codeAvailable ? 'mixed' : 'jira-rest',
    warnings,
  };
}

/** Explain a capped release honestly, with the real size when Jira can tell us. */
async function truncationWarning(client: ProviderClient, release: Release): Promise<string> {
  let total = '';
  if (release.kind !== 'epic') {
    try {
      const counts = (await client.jiraGet(`/rest/api/3/version/${encodeURIComponent(release.id)}/relatedIssueCounts`)) as { issuesFixedCount?: number };
      if (typeof counts.issuesFixedCount === 'number') total = ` of about ${counts.issuesFixedCount.toLocaleString('en-US')}`;
    } catch {
      // Count is a nice-to-have.
    }
  }
  return `This release is large: Greenlight checked the first ${MAX_RELEASE_ITEMS}${total} work items (by key). Gaps in the rest are not shown; consider splitting the release or checking it by epic.`;
}
