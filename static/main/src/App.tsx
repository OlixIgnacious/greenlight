/**
 * Greenlight project page (Custom UI).
 *
 * Flow: pick a release -> load its stored state (settings, scope baseline,
 * decisions) -> collect evidence from Jira + Teamwork Graph as the viewing
 * user -> run the rule engine -> show verdict, metrics, evidence graph, gaps,
 * scope and the decision bar.
 *
 * Evidence is cached in memory for 5 minutes per release (it holds issue
 * summaries and PR titles, so it never goes to app storage). Refresh bypasses
 * the cache. Baseline and settings changes re-evaluate without re-collecting.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { view } from '@forge/bridge';
import { snapshot, type Decision } from '../../../src/domain/decision';
import { evaluate } from '../../../src/domain/evaluate';
import { blockingProjects } from '../../../src/domain/portfolio';
import type { EvidenceBundle, Release } from '../../../src/domain/types';
import { collectEvidence } from '../../../src/providers/collect';
import { listEpics, listReleases } from '../../../src/providers/jira';
import type { StoredBaseline } from '../../../src/storage/repository';
import { graphSignals } from '../../../src/services/signals';
import { client, createFixTicket, getReleaseState, notifyGapOwners, refreshOutcomes, saveVerdict, type ReleaseState } from './api';
import { DecisionPanel, ScopeBar } from './DecisionPanel';
import { SampleSetup } from './SampleSetup';
import { EvidenceGraph } from './EvidenceGraph';
import { shortTime } from './format';
import { History } from './History';
import { GapList, Metrics, SourceLine, VerdictBanner } from './Readiness';

const CACHE_TTL_MS = 5 * 60 * 1000;
const evidenceCache = new Map<string, { bundle: EvidenceBundle; at: number }>();
/** Releases whose outcomes this browser already re-checked this session. */
const outcomeChecked = new Set<string>();
/** Verdicts already saved for the overview page this session ("release:level:counts"), to avoid repeat writes. */
const verdictSaved = new Set<string>();

type Load =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; bundle: EvidenceBundle; state: ReleaseState };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function App() {
  const [ctx, setCtx] = useState<{ cloudId: string; projectKey: string; siteUrl: string; pageBase?: string } | null>(null);
  const [releases, setReleases] = useState<Release[] | null>(null);
  const [releaseId, setReleaseId] = useState<string | null>(null);
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [tab, setTab] = useState<'readiness' | 'history'>('readiness');

  const [history, setHistory] = useState<Awaited<ReturnType<typeof view.createHistory>> | null>(null);

  useEffect(() => {
    (async () => {
      const context = await view.getContext();
      const projectKey = (context.extension as { project?: { key?: string } })?.project?.key;
      if (!projectKey) throw new Error('Open Greenlight from a Jira project.');
      // App and environment ids (from localId) build links back to this page, e.g. in notification comments.
      const ids = /extension\/([^/]+)\/([^/]+)\//.exec(context.localId ?? '');
      const pageBase = ids ? `${context.siteUrl}/jira/software/projects/${projectKey}/apps/${ids[1]}/${ids[2]}` : undefined;
      setCtx({ cloudId: context.cloudId!, projectKey, siteUrl: context.siteUrl, pageBase });
      // Versions first, then open epics (epic mode). Epics are optional: a failure there never blocks the page.
      const [versions, epics] = await Promise.all([
        listReleases(client, projectKey),
        listEpics(client, projectKey).catch(() => [] as Release[]),
      ]);
      const list = [...versions, ...epics];
      setReleases(list);
      // Deep link: /release/<id> under the app URL (used by the issue panel's "Open Greenlight").
      const h = await view.createHistory().catch(() => null);
      setHistory(h);
      const linked = h?.location.pathname.match(/\/release\/([A-Za-z0-9_-]+)/)?.[1];
      setReleaseId(list.find((r) => r.id === linked)?.id ?? list[0]?.id ?? null);
    })().catch((e) => setStartError(message(e)));
  }, []);

  const release = releases?.find((r) => r.id === releaseId);

  const selectRelease = (id: string) => {
    setReleaseId(id);
    history?.replace(`/release/${id}`);
  };

  const run = useCallback(
    async (force: boolean) => {
      if (!ctx || !release) return;
      const cached = evidenceCache.get(release.id);
      const fresh = !force && cached && Date.now() - cached.at < CACHE_TTL_MS;
      try {
        const state = await getReleaseState(ctx.projectKey, release.id);
        const bundle = fresh
          ? cached.bundle
          : await collectEvidence(client, {
              cloudId: ctx.cloudId,
              release,
              config: state.settings,
              now: new Date().toISOString(),
              touches: state.touches,
              siteUrl: ctx.siteUrl,
            });
        if (!fresh) evidenceCache.set(release.id, { bundle, at: Date.now() });
        setLoad({ status: 'ready', bundle, state });
      } catch (e) {
        setLoad({ status: 'error', message: message(e) });
      }
    },
    [ctx, release],
  );

  useEffect(() => {
    setLoad({ status: 'loading' });
    run(false);
  }, [run]);

  const refresh = async () => {
    setRefreshing(true);
    await run(true);
    setRefreshing(false);
  };

  const evaluation = useMemo(() => {
    if (load.status !== 'ready') return null;
    const bundle = { ...load.bundle, baseline: load.state.baseline ?? undefined };
    return evaluate(bundle, load.state.settings, new Date().toISOString());
  }, [load]);

  // Outcome signals from the graph (failed/rolled-back production deployments) can only be read as a
  // user, so when someone views a released version that has decisions, pass what this browser saw.
  useEffect(() => {
    if (load.status !== 'ready' || !ctx || !release?.released || load.state.decisions.length === 0) return;
    if (outcomeChecked.has(release.id)) return;
    outcomeChecked.add(release.id);
    refreshOutcomes(ctx.projectKey, release.id, graphSignals(load.bundle))
      .then((result) => {
        const decisions = result.decisions.filter((d) => d.releaseId === release.id);
        setLoad((l) => (l.status === 'ready' ? { ...l, state: { ...l.state, decisions } } : l));
      })
      .catch(() => outcomeChecked.delete(release.id));
  }, [load, ctx, release]);

  // Remember the verdict (counts and blocking projects only) for the overview page.
  useEffect(() => {
    if (!evaluation || !ctx || !release) return;
    const { verdictAtTime } = snapshot(evaluation);
    const blockedBy = blockingProjects(evaluation, ctx.projectKey);
    const key = `${release.id}:${verdictAtTime.level}:${JSON.stringify(verdictAtTime.counts)}:${blockedBy.join(',')}`;
    if (verdictSaved.has(key)) return;
    verdictSaved.add(key);
    saveVerdict({
      projectKey: ctx.projectKey,
      releaseId: release.id,
      releaseName: release.name,
      releaseDate: release.releaseDate,
      released: release.released,
      verdict: verdictAtTime,
      blockedBy,
    }).catch(() => verdictSaved.delete(key));
  }, [evaluation, ctx, release]);

  const setBaseline = (baseline: StoredBaseline) =>
    setLoad((l) => (l.status === 'ready' ? { ...l, state: { ...l.state, baseline } } : l));
  const addDecision = (decision: Decision) =>
    setLoad((l) => (l.status === 'ready' ? { ...l, state: { ...l.state, decisions: [decision, ...l.state.decisions] } } : l));
  const replaceDecision = (decision: Decision) =>
    setLoad((l) =>
      l.status === 'ready'
        ? { ...l, state: { ...l.state, decisions: l.state.decisions.map((d) => (d.id === decision.id ? decision : d)) } }
        : l,
    );

  if (startError) return <div className="page"><div className="banner banner--error">{startError}</div></div>;
  if (!releases) return <div className="page"><p className="muted">Loading releases…</p></div>;
  if (releases.length === 0) {
    return (
      <div className="page empty">
        <h2>No releases or open epics in this project</h2>
        <p className="muted">
          Greenlight checks Jira releases (fix versions). Create a version on this project's Releases page and add work items to it.
        </p>
        <SampleSetup />
      </div>
    );
  }

  const readiness = (
    <>
      <header className="row spread header">
        <p className="muted">Is this release safe to ship? Checked on live Jira and Teamwork Graph data.</p>
        <div className="row">
          <label className="row small">
            Release
            <select value={releaseId ?? ''} onChange={(e) => selectRelease(e.target.value)}>
              <optgroup label="Releases">
                {releases
                  .filter((r) => r.kind !== 'epic')
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                      {r.released ? ' (released)' : ''}
                    </option>
                  ))}
              </optgroup>
              {releases.some((r) => r.kind === 'epic') && (
                <optgroup label="Epics">
                  {releases
                    .filter((r) => r.kind === 'epic')
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name.length > 50 ? `${r.name.slice(0, 49)}…` : r.name}
                      </option>
                    ))}
                </optgroup>
              )}
            </select>
          </label>
          <button className="button" onClick={refresh} disabled={refreshing || load.status === 'loading'}>
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </header>

      {load.status === 'loading' && (
        <div className="skeleton" aria-busy="true" aria-label="Checking release readiness">
          <div className="skeleton-bar" />
          <div className="skeleton-bar short" />
        </div>
      )}
      {load.status === 'error' && (
        <div className="banner banner--error" role="alert">
          Could not check this release: {load.message}{' '}
          <button className="button" onClick={refresh}>
            Try again
          </button>
        </div>
      )}
      {load.status === 'ready' && evaluation && release && ctx && (
        <>
          <VerdictBanner evaluation={evaluation} />
          {load.bundle.warnings.map((w) => (
            <div key={w} className="banner banner--info">
              {w}
            </div>
          ))}
          <Metrics evaluation={evaluation} />
          <EvidenceGraph bundle={load.bundle} gaps={evaluation.gaps} />
          <GapList
            evaluation={evaluation}
            actions={{
              async notify() {
                const assignees = Object.fromEntries(
                  load.bundle.workItems.filter((i) => i.assigneeId).map((i) => [i.key, i.assigneeId!]),
                );
                const r = await notifyGapOwners({
                  projectKey: ctx.projectKey,
                  releaseId: release.id,
                  releaseName: release.name,
                  verdict: evaluation.verdict.level,
                  gaps: evaluation.gaps,
                  assignees,
                  pageUrl: ctx.pageBase ? `${ctx.pageBase}/release/${release.id}` : undefined,
                });
                const parts = [
                  r.commented.length ? `Commented on ${r.commented.join(', ')}.` : 'No new comments needed.',
                  r.alreadyNotified.length ? `Already notified: ${r.alreadyNotified.join(', ')}.` : '',
                  r.failed.length ? `Could not comment on ${r.failed.join(', ')} (no permission?).` : '',
                ];
                return parts.filter(Boolean).join(' ');
              },
              async createFix(gap) {
                const r = await createFixTicket({ projectKey: ctx.projectKey, releaseId: release.id, releaseName: release.name, gap });
                return { key: r.key, url: `${ctx.siteUrl}/browse/${r.key}`, note: r.warnings?.join(' ') || undefined };
              },
            }}
          />
          <DecisionPanel
            projectKey={ctx.projectKey}
            release={release}
            evaluation={evaluation}
            decisions={load.state.decisions}
            governance={load.state.governance}
            viewer={load.state.viewer}
            notifyIssueKey={
              // Prefer an item a gap is about (most relevant to approvers), else any item in the release.
              evaluation.gaps.flatMap((g) => g.workItemKeys).find((k) => k.startsWith(`${ctx.projectKey}-`)) ??
              load.bundle.workItems.find((i) => i.key.startsWith(`${ctx.projectKey}-`))?.key
            }
            onRecorded={addDecision}
            onReviewed={replaceDecision}
          />
          <ScopeBar
            projectKey={ctx.projectKey}
            release={release}
            bundle={load.bundle}
            baseline={load.state.baseline}
            onFrozen={setBaseline}
          />
          <div className="row small muted">
            <SourceLine bundle={load.bundle} />
            <span>Collected {shortTime(load.bundle.collectedAt)}.</span>
          </div>
        </>
      )}
    </>
  );

  return (
    <div className="page">
      <nav className="tabs" role="tablist" aria-label="Greenlight views">
        {(['readiness', 'history'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={`tab${tab === t ? ' is-active' : ''}`} onClick={() => setTab(t)}>
            {t === 'readiness' ? 'Readiness' : 'History'}
          </button>
        ))}
      </nav>
      {tab === 'history' && ctx ? <History projectKey={ctx.projectKey} /> : readiness}
    </div>
  );
}
