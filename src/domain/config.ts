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
}

export const DEFAULT_CONFIG: RuleConfig = {
  staleDays: 7,
  warningThreshold: 3,
  requirementLabel: 'requirements',
  productionEnvNames: ['production', 'prod'],
  codeItemTypes: ['Story', 'Task', 'Bug'],
  scopeCreepBlockerRatio: 0.25,
};

/** Returns a list of problems; an empty list means the config is valid (FR-10). */
export function validateConfig(config: RuleConfig): string[] {
  const problems: string[] = [];
  if (!Number.isInteger(config.staleDays) || config.staleDays < 1 || config.staleDays > 365) {
    problems.push('staleDays must be a whole number from 1 to 365.');
  }
  if (!Number.isInteger(config.warningThreshold) || config.warningThreshold < 1 || config.warningThreshold > 100) {
    problems.push('warningThreshold must be a whole number from 1 to 100.');
  }
  if (!config.requirementLabel.trim()) {
    problems.push('requirementLabel must not be empty.');
  }
  if (config.productionEnvNames.length === 0 || config.productionEnvNames.some((n) => !n.trim())) {
    problems.push('productionEnvNames must list at least one non-empty name.');
  }
  if (config.codeItemTypes.length === 0 || config.codeItemTypes.some((t) => !t.trim())) {
    problems.push('codeItemTypes must list at least one non-empty issue type.');
  }
  if (!(config.scopeCreepBlockerRatio > 0 && config.scopeCreepBlockerRatio <= 1)) {
    problems.push('scopeCreepBlockerRatio must be greater than 0 and at most 1.');
  }
  return problems;
}
