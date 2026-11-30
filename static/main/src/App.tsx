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
import type { Decision } from '../../../src/domain/decision';
import { evaluate } from '../../../src/domain/evaluate';
import type { EvidenceBundle, Release } from '../../../src/domain/types';
import { collectEvidence } from '../../../src/providers/collect';
import { listReleases } from '../../../src/providers/jira';
import type { StoredBaseline } from '../../../src/storage/repository';
import { graphSignals } from '../../../src/services/signals';
import { client, getReleaseState, refreshOutcomes, type ReleaseState } from './api';
import { DecisionPanel, ScopeBar } from './DecisionPanel';
import { EvidenceGraph } from './EvidenceGraph';
import { shortTime } from './format';
import { History } from './History';
import { GapList, Metrics, SourceLine, VerdictBanner } from './Readiness';

const CACHE_TTL_MS = 5 * 60 * 1000;
const evidenceCache = new Map<string, { bundle: EvidenceBundle; at: number }>();
/** Releases whose outcomes this browser already re-checked this session. */
const outcomeChecked = new Set<string>();

type Load =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; bundle: EvidenceBundle; state: ReleaseState };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function App() {
  const [ctx, setCtx] = useState<{ cloudId: string; projectKey: string } | null>(null);
  const [releases, setReleases] = useState<Release[] | null>(null);
  const [releaseId, setReleaseId] = useState<string | null>(null);
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [tab, setTab] = useState<'readiness' | 'history'>('readiness');

  useEffect(() => {
    (async () => {
      const context = await view.getContext();
      const projectKey = (context.extension as { project?: { key?: string } })?.project?.key;
      if (!projectKey) throw new Error('Open Greenlight from a Jira project.');
      setCtx({ cloudId: context.cloudId!, projectKey });
      const list = await listReleases(client, projectKey);
      setReleases(list);
      setReleaseId(list[0]?.id ?? null);
    })().catch((e) => setStartError(message(e)));
  }, []);

  const release = releases?.find((r) => r.id === releaseId);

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

  const setBaseline = (baseline: StoredBaseline) =>
    setLoad((l) => (l.status === 'ready' ? { ...l, state: { ...l.state, baseline } } : l));
  const addDecision = (decision: Decision) =>
    setLoad((l) => (l.status === 'ready' ? { ...l, state: { ...l.state, decisions: [decision, ...l.state.decisions] } } : l));

  if (startError) return <div className="page"><div className="banner banner--error">{startError}</div></div>;
  if (!releases) return <div className="page"><p className="muted">Loading releases…</p></div>;
  if (releases.length === 0) {
    return (
      <div className="page empty">
        <h2>No releases in this project</h2>
        <p className="muted">
          Greenlight checks Jira releases (fix versions). Create a version on this project's Releases page and add work items to it.
        </p>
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
            <select value={releaseId ?? ''} onChange={(e) => setReleaseId(e.target.value)}>
              {releases.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                  {r.released ? ' (released)' : ''}
                </option>
              ))}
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
          <GapList evaluation={evaluation} />
          <DecisionPanel
            projectKey={ctx.projectKey}
            release={release}
            evaluation={evaluation}
            decisions={load.state.decisions}
            onRecorded={addDecision}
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
