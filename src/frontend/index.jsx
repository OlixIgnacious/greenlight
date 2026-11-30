/**
 * Greenlight project page: the release readiness view (FR-1 to FR-3).
 *
 * Flow: pick a release -> collect evidence (Jira + Teamwork Graph, as the
 * viewing user) -> run the deterministic rule engine -> show the verdict,
 * coverage metrics and the gap list with links to every source.
 *
 * Evidence is cached in memory for 5 minutes per release (it holds issue
 * summaries and PR titles, so it is never written to app storage). Refresh
 * bypasses the cache.
 */
import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  EmptyState,
  Heading,
  Inline,
  Link,
  Lozenge,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Strong,
  Text,
  xcss,
} from '@forge/react';
import { view } from '@forge/bridge';
import { DEFAULT_CONFIG } from '../domain/config';
import { evaluate } from '../domain/evaluate';
import { collectEvidence } from '../providers/collect';
import { listReleases } from '../providers/jira';
import { forgeClient } from './forgeClient';
import { count, groupByRule, percent, RULE_TITLES, SEVERITY_DISPLAY, shortTime, VERDICT_DISPLAY } from './format';

const CACHE_TTL_MS = 5 * 60 * 1000;
const evidenceCache = new Map(); // releaseId -> { bundle, at }

const cardStyle = xcss({
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius',
  padding: 'space.200',
  minWidth: '180px',
});

const SEVERITY_FILTERS = [
  { label: 'All severities', value: 'all' },
  { label: 'Blockers', value: 'blocker' },
  { label: 'Warnings', value: 'warning' },
  { label: 'Info', value: 'info' },
];

const MetricCard = ({ label, value, hint }) => (
  <Box xcss={cardStyle}>
    <Stack space="space.050">
      <Text>{label}</Text>
      <Heading size="large">{percent(value)}</Heading>
      <Text size="small">{value === null ? 'Not enough data' : hint}</Text>
    </Stack>
  </Box>
);

const EvidenceLinks = ({ evidence }) => (
  <Inline space="space.100" shouldWrap>
    {evidence.map((ref) =>
      ref.url ? (
        <Link key={`${ref.type}:${ref.id}`} href={ref.url} openNewTab>
          {ref.label}
        </Link>
      ) : (
        <Text key={`${ref.type}:${ref.id}`}>{ref.label}</Text>
      ),
    )}
  </Inline>
);

const GapGroup = ({ group, initiallyOpen }) => {
  const [open, setOpen] = useState(initiallyOpen);
  const worst = group.gaps[0].severity; // gaps are sorted by severity
  return (
    <Box xcss={cardStyle}>
      <Stack space="space.150">
        <Inline space="space.100" alignBlock="center" spread="space-between">
          <Inline space="space.100" alignBlock="center">
            <Lozenge appearance={SEVERITY_DISPLAY[worst].lozenge}>{SEVERITY_DISPLAY[worst].label}</Lozenge>
            <Heading size="small">
              {RULE_TITLES[group.ruleId]} ({group.gaps.length})
            </Heading>
            <Text size="small">{group.ruleId}</Text>
          </Inline>
          <Button appearance="subtle" onClick={() => setOpen(!open)}>
            {open ? 'Hide' : 'Show'}
          </Button>
        </Inline>
        {open &&
          group.gaps.map((gap) => (
            <Stack key={gap.id} space="space.050">
              <Inline space="space.100" alignBlock="center">
                <Lozenge appearance={SEVERITY_DISPLAY[gap.severity].lozenge}>
                  {SEVERITY_DISPLAY[gap.severity].label}
                </Lozenge>
                <Text>
                  <Strong>{gap.title}</Strong>
                </Text>
                {gap.approximate && <Lozenge>CHECKED BY TIME</Lozenge>}
              </Inline>
              <Text>{gap.detail}</Text>
              <EvidenceLinks evidence={gap.evidence} />
            </Stack>
          ))}
      </Stack>
    </Box>
  );
};

const Readiness = ({ result, bundle, severityFilter, setSeverityFilter, onRefresh, refreshing }) => {
  const { verdict, gaps, skippedRules } = result;
  const display = VERDICT_DISPLAY[verdict.level];
  const shown = severityFilter === 'all' ? gaps : gaps.filter((g) => g.severity === severityFilter);
  const groups = groupByRule(shown);

  return (
    <Stack space="space.300">
      <SectionMessage appearance={display.appearance} title={display.title}>
        <Stack space="space.100">
          {verdict.reasons.map((reason) => (
            <Text key={reason}>{reason}</Text>
          ))}
          <Inline space="space.100">
            <Lozenge appearance="removed">{verdict.counts.blocker} blockers</Lozenge>
            <Lozenge appearance="moved">{verdict.counts.warning} warnings</Lozenge>
            <Lozenge>{verdict.counts.info} info</Lozenge>
          </Inline>
        </Stack>
      </SectionMessage>

      {bundle.warnings.map((warning) => (
        <SectionMessage key={warning} appearance="information" title="Some context is unavailable">
          <Text>{warning}</Text>
        </SectionMessage>
      ))}

      <Inline space="space.200" shouldWrap>
        <MetricCard label="Done items with code" value={verdict.metrics.itemToCodeCoverage} hint="Done stories, tasks and bugs with a linked pull request" />
        <MetricCard label="Merged code in production" value={verdict.metrics.mergedToDeployedCoverage} hint="Merged pull requests fully deployed to production" />
        <MetricCard label="Requirements covered" value={verdict.metrics.requirementToItemCoverage} hint="Requirement pages with a work item in this release" />
      </Inline>

      <Inline space="space.100" alignBlock="center" spread="space-between">
        <Heading size="medium">Gaps ({gaps.length})</Heading>
        <Inline space="space.100" alignBlock="center">
          <Box xcss={xcss({ width: '200px' })}>
            <Select
              label="Filter by severity"
              options={SEVERITY_FILTERS}
              value={SEVERITY_FILTERS.find((o) => o.value === severityFilter)}
              onChange={(option) => setSeverityFilter(option.value)}
            />
          </Box>
          <Button onClick={onRefresh} isDisabled={refreshing}>
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </Button>
        </Inline>
      </Inline>

      {groups.length === 0 ? (
        <EmptyState
          header={gaps.length === 0 ? 'No gaps found' : 'No gaps at this severity'}
          description={gaps.length === 0 ? 'Every check that could run on this release passed.' : 'Change the filter to see other gaps.'}
        />
      ) : (
        groups.map((group, index) => <GapGroup key={group.ruleId} group={group} initiallyOpen={index < 3} />)
      )}

      {skippedRules.length > 0 && (
        <SectionMessage appearance="discovery" title="Checks that could not run">
          <Stack space="space.050">
            {skippedRules.map((s) => (
              <Text key={s.ruleId}>
                {s.ruleId} ({RULE_TITLES[s.ruleId]}): {s.reason}
              </Text>
            ))}
          </Stack>
        </SectionMessage>
      )}

      <Inline space="space.100" alignBlock="center">
        <Lozenge appearance={bundle.source === 'mixed' ? 'success' : 'default'}>
          {bundle.source === 'mixed' ? 'Jira + Teamwork Graph' : 'Jira only'}
        </Lozenge>
        <Text size="small">
          {count(bundle.workItems.length, 'work item')}, {count(bundle.pullRequests.length, 'pull request')},{' '}
          {count(bundle.deployments.length, 'deployment')}. Collected at {shortTime(bundle.collectedAt)}.
        </Text>
      </Inline>
    </Stack>
  );
};

const App = () => {
  const [context, setContext] = useState(null);
  const [releases, setReleases] = useState(null);
  const [releaseId, setReleaseId] = useState(null);
  const [state, setState] = useState({ status: 'idle' });
  const [severityFilter, setSeverityFilter] = useState('all');
  const [error, setError] = useState(null);

  // Load the project context and its releases once.
  useEffect(() => {
    (async () => {
      const ctx = await view.getContext();
      const projectKey = ctx.extension?.project?.key;
      setContext({ cloudId: ctx.cloudId, projectKey });
      const list = await listReleases(forgeClient, projectKey);
      setReleases(list);
      if (list.length > 0) setReleaseId(list[0].id);
    })().catch((e) => setError(String(e?.message || e)));
  }, []);

  const load = useCallback(
    async (force) => {
      if (!context || !releaseId || !releases) return;
      const release = releases.find((r) => r.id === releaseId);
      const cached = evidenceCache.get(releaseId);
      const fresh = cached && Date.now() - cached.at < CACHE_TTL_MS;
      setState((s) => ({ ...s, status: s.result && s.releaseId === releaseId ? 'refreshing' : 'loading' }));
      try {
        const bundle =
          !force && fresh
            ? cached.bundle
            : await collectEvidence(forgeClient, {
                cloudId: context.cloudId,
                release,
                config: DEFAULT_CONFIG,
                now: new Date().toISOString(),
              });
        if (force || !fresh) evidenceCache.set(releaseId, { bundle, at: Date.now() });
        const result = evaluate(bundle, DEFAULT_CONFIG, new Date().toISOString());
        setState({ status: 'ready', releaseId, bundle, result });
      } catch (e) {
        setState({ status: 'error', releaseId, message: String(e?.message || e) });
      }
    },
    [context, releaseId, releases],
  );

  useEffect(() => {
    load(false);
  }, [load]);

  if (error) {
    return (
      <SectionMessage appearance="error" title="Greenlight could not start">
        <Text>{error}</Text>
      </SectionMessage>
    );
  }
  if (!releases) return <Spinner label="Loading releases" />;
  if (releases.length === 0) {
    return (
      <EmptyState
        header="No releases in this project"
        description="Greenlight checks Jira releases (fix versions). Create a version in this project's Releases page and add work items to it."
      />
    );
  }

  const options = releases.map((r) => ({ label: `${r.name}${r.released ? ' (released)' : ''}`, value: r.id }));
  return (
    <Stack space="space.300">
      <Inline space="space.200" alignBlock="center" spread="space-between">
        <Text>Is this release safe to ship? Checks run on live Jira and Teamwork Graph data.</Text>
        <Box xcss={xcss({ width: '280px' })}>
          <Select
            label="Release"
            options={options}
            value={options.find((o) => o.value === releaseId)}
            onChange={(option) => setReleaseId(option.value)}
          />
        </Box>
      </Inline>

      {state.status === 'loading' && <Spinner label="Checking release readiness" />}
      {state.status === 'error' && (
        <SectionMessage appearance="error" title="Could not check this release">
          <Text>{state.message}</Text>
          <Button onClick={() => load(true)}>Try again</Button>
        </SectionMessage>
      )}
      {(state.status === 'ready' || state.status === 'refreshing') && (
        <Readiness
          result={state.result}
          bundle={state.bundle}
          severityFilter={severityFilter}
          setSeverityFilter={setSeverityFilter}
          onRefresh={() => load(true)}
          refreshing={state.status === 'refreshing'}
        />
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
