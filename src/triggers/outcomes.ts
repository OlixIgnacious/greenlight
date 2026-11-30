/**
 * Daily scheduled trigger: re-checks outcomes of every stored decision on the
 * site using Jira signals (new bugs, incidents), read as the app because there
 * is no user. Failed deployments come from the Teamwork Graph, which only
 * allows user calls, so those are merged in when someone opens Greenlight.
 * Logs a one-line summary (counts only, no issue content).
 */
import { refreshOutcomes } from '../services/outcomes';
import { forgeStore, jiraGetter, siteBase } from '../storage/forgeStore';
import { Repository } from '../storage/repository';

export async function run(): Promise<void> {
  const repo = new Repository(forgeStore);
  const decisions = await repo.listAllDecisions();
  const summary = await refreshOutcomes({
    repo,
    jiraGet: jiraGetter('app'),
    decisions,
    settingsFor: (key) => repo.getSettings(key),
    now: new Date().toISOString(),
    siteBase: await siteBase('app'),
  });
  console.log(
    `Greenlight outcomes: ${decisions.length} decisions, ${summary.releases} releases, ${summary.decisionsUpdated} updated, ${summary.errors.length} errors`,
  );
  for (const error of summary.errors) console.warn(`Greenlight outcomes: ${error}`);
}
