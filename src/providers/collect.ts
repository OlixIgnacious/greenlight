/**
 * Builds the EvidenceBundle for one release from Jira (backbone) and the
 * Teamwork Graph (code data). Never throws for partial data: missing pieces
 * become `capabilities = false` plus a warning the UI shows as a banner.
 */
import type { RuleConfig } from '../domain/config';
import type { Baseline, EvidenceBundle, Release } from '../domain/types';
import type { ProviderClient } from './client';
import { loadDevArtifacts } from './graph';
import { loadReleaseItems } from './jira';
import { loadRequirementDocs } from './requirements';

export interface CollectOptions {
  cloudId: string;
  release: Release;
  config: RuleConfig;
  /** ISO time of collection (injected for tests). */
  now: string;
  baseline?: Baseline;
}

export const NO_CODE_DATA_WARNING =
  'No pull requests or deployments are linked to any work item in this release. If GitHub, Bitbucket or GitLab is not connected to Jira, connect it to enable the code checks (G2–G4). Showing Jira checks only.';

export async function collectEvidence(client: ProviderClient, options: CollectOptions): Promise<EvidenceBundle> {
  const { cloudId, release, config, now, baseline } = options;

  // Jira is required: if this fails, the caller shows an error state.
  const items = await loadReleaseItems(client, release);

  const [dev, requirements] = await Promise.all([
    loadDevArtifacts(
      client,
      cloudId,
      items.map((i) => ({ key: i.key, issueId: i.issueId })),
      config,
    ),
    loadRequirementDocs(client, release, items, config),
  ]);
  const warnings = [...dev.warnings, ...(requirements.warning ? [requirements.warning] : [])];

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
