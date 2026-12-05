/**
 * Weekly scheduled trigger: reports the Atlassian account ids Greenlight stores
 * to Atlassian's personal data reporting API, and erases the ones Atlassian says
 * are closed (see services/privacy.ts for what is stored and what is erased).
 *
 * Runs as the app (there is no user). Logs counts only, never account ids.
 */
import { privacy } from '@forge/api';
import { runPersonalDataReport } from '../services/privacy';
import { forgeStore } from '../storage/forgeStore';
import { Repository } from '../storage/repository';

export async function run(): Promise<void> {
  const repo = new Repository(forgeStore);
  const result = await runPersonalDataReport({
    repo,
    report: (accounts) => privacy.reportPersonalData(accounts),
    now: new Date().toISOString(),
  });
  if (result.skipped) {
    console.log('Greenlight privacy: reported recently, nothing to do.');
    return;
  }
  console.log(
    `Greenlight privacy: reported ${result.reported} accounts, ${result.closed} closed; erased from ${result.erased.decisions} decisions, ${result.erased.freezes} scope freezes, ${result.erased.governance} governance lists.`,
  );
}
