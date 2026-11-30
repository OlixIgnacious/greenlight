/**
 * Rule configuration (requirements v0.2, section 6). Editable per project on
 * the settings page; these are the defaults.
 */
export interface RuleConfig {
  /** Days without an update before an open item counts as stale (G6) or stuck (G2b). */
  staleDays: number;
  /** Amber when there are no blockers and at least this many warnings. */
  warningThreshold: number;
  /** Confluence label that marks a requirement doc (G1). */
  requirementLabel: string;
  /** Deployment environment names treated as production (used by providers when mapping). */
  productionEnvNames: string[];
  /** Issue types expected to have code (G2, G2b, itemToCodeCoverage). Case-insensitive. */
  codeItemTypes: string[];
  /** G7 becomes a blocker when added items exceed this share of the baseline. */
  scopeCreepBlockerRatio: number;
  /** Days after the release date with no problems before a ship decision counts as good (FR-7). */
  outcomeWindowDays: number;
}

export const DEFAULT_CONFIG: RuleConfig = {
  staleDays: 7,
  warningThreshold: 3,
  requirementLabel: 'requirements',
  productionEnvNames: ['production', 'prod'],
  codeItemTypes: ['Story', 'Task', 'Bug'],
  scopeCreepBlockerRatio: 0.25,
  outcomeWindowDays: 7,
};

/** Returns a list of problems; an empty list means the config is valid (FR-10). */
export function validateConfig(config: RuleConfig): string[] {
  const problems: string[] = [];
  if (!Number.isInteger(config.staleDays) || config.staleDays < 1 || config.staleDays > 365) {
    problems.push('Stale after (days) must be a whole number from 1 to 365.');
  }
  if (!Number.isInteger(config.warningThreshold) || config.warningThreshold < 1 || config.warningThreshold > 100) {
    problems.push('Warnings before Amber must be a whole number from 1 to 100.');
  }
  if (!config.requirementLabel.trim()) {
    problems.push('Requirement page label must not be empty.');
  }
  if (config.productionEnvNames.length === 0 || config.productionEnvNames.some((n) => !n.trim())) {
    problems.push('Production environment names must list at least one name.');
  }
  if (config.codeItemTypes.length === 0 || config.codeItemTypes.some((t) => !t.trim())) {
    problems.push('Issue types that need code must list at least one type.');
  }
  if (!(config.scopeCreepBlockerRatio > 0 && config.scopeCreepBlockerRatio <= 1)) {
    problems.push('Scope creep blocker must be more than 0% and at most 100%.');
  }
  if (!Number.isInteger(config.outcomeWindowDays) || config.outcomeWindowDays < 1 || config.outcomeWindowDays > 90) {
    problems.push('Outcome window (days) must be a whole number from 1 to 90.');
  }
  return problems;
}
