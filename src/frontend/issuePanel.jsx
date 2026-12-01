/**
 * Greenlight issue panel (FR-9): on a work item, the verdict of its release
 * (fix version), the gaps that involve this item, the current ship decision,
 * and a link to the full Greenlight page.
 *
 * Runs the same collection and rule engine as the project page, as the
 * viewing user. When the item has several fix versions, the first unreleased
 * one is used.
 */
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
} from '@forge/react';
import { invoke, requestConfluence, requestJira, requestTeamworkGraph, router, view } from '@forge/bridge';
import { evaluate } from '../domain/evaluate';
import { collectEvidence } from '../providers/collect';

const client = {
  async jiraGet(path) {
    const res = await requestJira(path, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Jira request failed (${res.status})`);
    return res.json();
  },
  graph: (query, variables) => requestTeamworkGraph(query, variables),
  async confluenceGet(path) {
    const res = await requestConfluence(path, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Confluence request failed (${res.status})`);
    return res.json();
  },
};

const VERDICT = {
  red: { appearance: 'removed', label: 'RED', text: 'Not safe to ship' },
  amber: { appearance: 'moved', label: 'AMBER', text: 'Ship with care' },
  green: { appearance: 'success', label: 'GREEN', text: 'Ready to ship' },
};
const SEVERITY = {
  blocker: { appearance: 'removed', label: 'BLOCKER' },
  warning: { appearance: 'moved', label: 'WARNING' },
  info: { appearance: 'default', label: 'INFO' },
};
const DECISION = { go: 'Go', go_with_risk: 'Go with risk', no_go: 'No-go' };

/** "ari:cloud:ecosystem::extension/{appId}/{envId}/static/{module}" -> app and environment ids. */
function appIds(localId) {
  const m = /extension\/([^/]+)\/([^/]+)\//.exec(localId || '');
  return m ? { appId: m[1], envId: m[2] } : null;
}

const App = () => {
  const [state, setState] = useState({ status: 'loading' });

  useEffect(() => {
    (async () => {
      const ctx = await view.getContext();
      const issue = ctx.extension?.issue;
      const projectKey = ctx.extension?.project?.key;
      const data = await client.jiraGet(`/rest/api/3/issue/${encodeURIComponent(issue.key)}?fields=fixVersions`);
      const versions = data.fields?.fixVersions || [];
      if (versions.length === 0) {
        setState({ status: 'none' });
        return;
      }
      const v = versions.find((x) => !x.released) || versions[0];
      const release = { id: v.id, projectKey, name: v.name, released: !!v.released, releaseDate: v.releaseDate };
      const releaseState = await invoke('getReleaseState', { projectKey, releaseId: release.id });
      const now = new Date().toISOString();
      const bundle = await collectEvidence(client, { cloudId: ctx.cloudId, release, config: releaseState.settings, now });
      const result = evaluate({ ...bundle, baseline: releaseState.baseline || undefined }, releaseState.settings, now);
      const ids = appIds(ctx.localId);
      setState({
        status: 'ready',
        issueKey: issue.key,
        projectKey,
        release,
        verdict: result.verdict,
        gaps: result.gaps.filter((g) => g.workItemKeys.includes(issue.key)),
        decision: releaseState.decisions[0],
        pageUrl: ids ? `/jira/software/projects/${projectKey}/apps/${ids.appId}/${ids.envId}` : null,
        codeData: bundle.capabilities.pullRequests,
      });
    })().catch((e) => setState({ status: 'error', message: String(e?.message || e) }));
  }, []);

  if (state.status === 'loading') return <Spinner label="Checking the release" />;
  if (state.status === 'error') {
    return (
      <SectionMessage appearance="error" title="Greenlight could not check this release">
        <Text>{state.message}</Text>
      </SectionMessage>
    );
  }
  if (state.status === 'none') {
    return <Text>Not in a release. Add a fix version to see whether its release is safe to ship.</Text>;
  }

  const v = VERDICT[state.verdict.level];
  return (
    <Stack space="space.150">
      <Inline space="space.100" alignBlock="center">
        <Text>
          Release <Strong>{state.release.name}</Strong>
        </Text>
        <Lozenge appearance={v.appearance} isBold>
          {v.label}
        </Lozenge>
        <Text>{v.text}</Text>
      </Inline>
      <Text>
        {state.verdict.counts.blocker} blockers and {state.verdict.counts.warning} warnings across the release.
        {state.decision ? ` Current decision: ${DECISION[state.decision.decision]}.` : ' No decision recorded yet.'}
      </Text>

      {state.gaps.length === 0 ? (
        <Text>
          No gaps involve {state.issueKey}.{!state.codeData && ' (Code checks are off: no pull requests or deployments are linked in this release.)'}
        </Text>
      ) : (
        <Stack space="space.100">
          <Text>
            <Strong>Gaps involving {state.issueKey}</Strong>
          </Text>
          {state.gaps.map((g) => (
            <Stack key={g.id} space="space.025">
              <Inline space="space.100" alignBlock="center">
                <Lozenge appearance={SEVERITY[g.severity].appearance}>{SEVERITY[g.severity].label}</Lozenge>
                <Text>{g.title}</Text>
              </Inline>
              <Text size="small">{g.detail}</Text>
            </Stack>
          ))}
        </Stack>
      )}

      <Inline>
        <Button
          appearance="link"
          onClick={() =>
            // Opens the Greenlight project page on this release (deep link: /release/<id>).
            router
              .navigate({ target: 'module', moduleKey: 'greenlight-project-page', projectKey: state.projectKey, path: `/release/${state.release.id}` })
              .catch(() => state.pageUrl && router.navigate(state.pageUrl))
          }
        >
          Open {state.release.name} in Greenlight
        </Button>
      </Inline>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
