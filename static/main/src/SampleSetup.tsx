/**
 * "Try Greenlight with sample data": one button that creates two small sample
 * Jira projects (see src/sample/createSample.ts), loads their past ship
 * decisions, and opens the Red release so a new user sees Greenlight working
 * in a couple of minutes.
 *
 * It runs here, in the browser, as the signed-in person: creating projects needs
 * Jira administrator permission, which Jira checks, not us. Doing it in the
 * browser also avoids the 25 second limit on Forge resolvers.
 */
import React, { useState } from 'react';
import { invoke, requestJira, router } from '@forge/bridge';
import { createSampleProjects, type JiraCall } from '../../../src/sample/createSample';

/** Jira calls as the signed-in user, in the shape createSampleProjects expects. */
const jira: JiraCall = async (method, path, body) => {
  const response = await requestJira(path, {
    method,
    headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 404 && method === 'GET') return null;
  const text = await response.text();
  if (!response.ok) {
    const detail = `Jira answered ${response.status} for ${method} ${path.split('?')[0]}: ${text.slice(0, 200)}`;
    if (response.status === 401 || response.status === 403) {
      throw new Error(`Creating sample projects needs Jira administrator permission, and the app permission to manage projects. ${detail}`);
    }
    throw new Error(detail);
  }
  return text ? JSON.parse(text) : null;
};

export function SampleSetup({ compact = false }: { compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await createSampleProjects({ jira, onProgress: setProgress });
      setProgress('Loading past ship decisions…');
      // Past decisions and the scope freeze, labelled as sample data (allowed only in sample projects).
      await invoke('seedDemoHistory', { projectKey: result.projectKey });
      setProgress('Opening release 2.4.0…');
      await router.navigate({ target: 'module', moduleKey: 'greenlight-project-page', projectKey: result.projectKey, path: `/release/${result.releaseId}` });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setProgress(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={compact ? 'sample sample--compact' : 'card sample'} aria-labelledby="sample-title">
      <h2 id="sample-title">{compact ? 'Try Greenlight with sample data' : 'New here? Try Greenlight with sample data'}</h2>
      <p className="muted">
        Creates two small sample projects (a checkout team and the payments team that blocks it) with five releases. Release 2.4.0 comes out Red, so you can see
        the evidence, the gaps, the approval flow and the history. Needs Jira administrator permission. Safe to press twice; delete the projects GLS and GLP when
        you are done. Code checks need GitHub, Bitbucket or GitLab connected to Jira, so the sample runs in Jira-only mode.
      </p>
      <div className="row">
        <button className="button button--primary" onClick={run} disabled={busy}>
          {busy ? 'Creating…' : 'Create sample projects'}
        </button>
        {progress && <span className="muted" role="status">{progress}</span>}
      </div>
      {error && <div className="banner banner--error" role="alert">{error}</div>}
    </section>
  );
}
