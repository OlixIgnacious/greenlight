/**
 * Greenlight overview (jira:globalPage): the view for senior stakeholders.
 *
 * Every upcoming release across the projects the viewer can see, grouped by
 * department (Jira project category): its last checked verdict, its current
 * decision and approval state. Plus the decisions waiting for approval, Red
 * overrides in the last 90 days, and how good ship decisions have been per
 * department and project.
 *
 * Verdicts come from the last time anyone opened the release in Greenlight
 * (stored as counts only). "Check" re-runs the full check in this browser, as
 * the viewer, and stores the new verdict.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { router, view } from '@forge/bridge';
import { DECISION_LABELS, snapshot, type Decision } from '../../../src/domain/decision';
import { evaluate } from '../../../src/domain/evaluate';
import { buildPortfolio, departmentsOf, type PortfolioRow, type UpcomingRelease } from '../../../src/domain/portfolio';
import type { CalibrationRow } from '../../../src/domain/outcome';
import type { Release } from '../../../src/domain/types';
import { collectEvidence } from '../../../src/providers/collect';
import { client, getOverview, getReleaseState, reviewDecision, saveVerdict, type OverviewData } from './api';
import { ApprovalPill, UserName } from './DecisionPanel';
import { count, percent, shortTime, VERDICT_TEXT } from './format';

/** Projects whose versions we look up (one Jira call each). */
const MAX_PROJECTS = 60;
/** How many releases "Check all" re-checks in one go. */
const MAX_BULK_CHECK = 15;

type Ctx = { cloudId: string; siteUrl: string; appId?: string; envId?: string };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Run `fn` over items, `limit` at a time. */
async function inBatches<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += limit) await Promise.all(items.slice(i, i + limit).map(fn));
}

/** Unreleased, non-archived versions of a project. */
async function upcomingVersions(projectKey: string): Promise<UpcomingRelease[]> {
  const page = (await client.jiraGet(
    `/rest/api/3/project/${encodeURIComponent(projectKey)}/version?status=unreleased&orderBy=releaseDate&maxResults=50`,
  )) as { values?: { id: string; name: string; releaseDate?: string; released?: boolean; archived?: boolean }[] };
  return (page.values ?? [])
    .filter((v) => !v.released && !v.archived)
    .map((v) => ({ projectKey, releaseId: v.id, name: v.name, releaseDate: v.releaseDate }));
}

function due(row: PortfolioRow): string {
  if (row.dueInDays === undefined) return 'No date';
  if (row.dueInDays < 0) return `${-row.dueInDays} d overdue`;
  if (row.dueInDays === 0) return 'Today';
  return `in ${row.dueInDays} d`;
}

function rate(row: CalibrationRow | undefined): string {
  if (!row || row.shipped === 0) return '—';
  return row.goodRate === null ? `${row.shipped} pending` : `${percent(row.goodRate)} (${row.good + row.bad})`;
}

export function Overview() {
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [data, setData] = useState<OverviewData | null>(null);
  const [upcoming, setUpcoming] = useState<UpcomingRelease[]>([]);
  const [progress, setProgress] = useState<string | null>('Loading projects…');
  const [error, setError] = useState<string | null>(null);
  const [department, setDepartment] = useState('');
  const [horizon, setHorizon] = useState<number | undefined>(90);
  const [checking, setChecking] = useState<Set<string>>(new Set());
  const [checkErrors, setCheckErrors] = useState<Record<string, string>>({});
  const [reviewNote, setReviewNote] = useState<Record<string, string>>({});
  const [reviewProblems, setReviewProblems] = useState<Record<string, string>>({});

  useEffect(() => {
    (async () => {
      const context = await view.getContext();
      const ids = /extension\/([^/]+)\/([^/]+)\//.exec(context.localId ?? '');
      setCtx({ cloudId: context.cloudId!, siteUrl: context.siteUrl, appId: ids?.[1], envId: ids?.[2] });
      const overview = await getOverview();
      setData(overview);
      // Upcoming versions of each visible project (as the viewer).
      const projects = overview.projects.slice(0, MAX_PROJECTS);
      const found: UpcomingRelease[] = [];
      let done = 0;
      await inBatches(projects, 6, async (p) => {
        try {
          found.push(...(await upcomingVersions(p.key)));
        } catch {
          // A project whose versions can't be read is simply left out.
        }
        done += 1;
        setProgress(`Looking at releases in ${done} of ${projects.length} projects…`);
      });
      setUpcoming(found);
      setProgress(
        overview.projects.length > MAX_PROJECTS
          ? `Showing releases from the first ${MAX_PROJECTS} of ${overview.projects.length} projects.`
          : null,
      );
    })().catch((e) => setError(message(e)));
  }, []);

  const portfolio = useMemo(
    () =>
      data
        ? buildPortfolio({
            projects: data.projects,
            upcoming,
            verdicts: data.verdicts,
            decisions: data.decisions,
            now: new Date().toISOString(),
            horizonDays: horizon,
            department: department || undefined,
          })
        : null,
    [data, upcoming, horizon, department],
  );

  /** Re-check one release in this browser and store its verdict. */
  const check = useCallback(
    async (row: PortfolioRow) => {
      if (!ctx) return;
      const id = row.release.releaseId;
      setChecking((s) => new Set(s).add(id));
      setCheckErrors(({ [id]: _drop, ...rest }) => rest);
      try {
        const release: Release = {
          id,
          projectKey: row.project.key,
          name: row.release.name,
          released: false,
          releaseDate: row.release.releaseDate,
        };
        const state = await getReleaseState(row.project.key, id);
        const now = new Date().toISOString();
        const bundle = await collectEvidence(client, {
          cloudId: ctx.cloudId,
          release,
          config: state.settings,
          now,
          touches: state.touches,
          siteUrl: ctx.siteUrl,
        });
        const evaluation = evaluate({ ...bundle, baseline: state.baseline ?? undefined }, state.settings, now);
        const record = await saveVerdict({
          projectKey: row.project.key,
          releaseId: id,
          releaseName: release.name,
          releaseDate: release.releaseDate,
          released: false,
          verdict: snapshot(evaluation).verdictAtTime,
        });
        setData((d) => (d ? { ...d, verdicts: [...d.verdicts.filter((v) => !(v.projectKey === record.projectKey && v.releaseId === id)), record] } : d));
      } catch (e) {
        setCheckErrors((errors) => ({ ...errors, [id]: message(e) }));
      } finally {
        setChecking((s) => {
          const next = new Set(s);
          next.delete(id);
          return next;
        });
      }
    },
    [ctx],
  );

  const checkAll = async () => {
    if (!portfolio) return;
    const todo = portfolio.rows.filter((r) => !r.verdict || r.verdict.stale).slice(0, MAX_BULK_CHECK);
    await inBatches(todo, 2, check);
  };

  const openRelease = (projectKey: string, releaseId: string) => {
    const path = `/release/${releaseId}`;
    router.navigate({ target: 'module', moduleKey: 'greenlight-project-page', projectKey, path }).catch(() => {
      if (ctx?.appId && ctx.envId) {
        router.navigate(`${ctx.siteUrl}/jira/software/projects/${projectKey}/apps/${ctx.appId}/${ctx.envId}${path}`).catch(() => undefined);
      }
    });
  };

  const decide = async (d: Decision, approve: boolean) => {
    setReviewProblems(({ [d.id]: _drop, ...rest }) => rest);
    try {
      const r = await reviewDecision({ projectKey: d.projectKey, releaseId: d.releaseId, decisionId: d.id, approve, note: reviewNote[d.id] ?? '' });
      if (!r.ok || !r.decision) {
        setReviewProblems((p) => ({ ...p, [d.id]: (r.problems ?? ['The review could not be saved.']).join(' ') }));
        return;
      }
      setData((x) => (x ? { ...x, decisions: x.decisions.map((y) => (y.id === d.id ? r.decision! : y)), reviewable: x.reviewable.filter((id) => id !== d.id) } : x));
    } catch (e) {
      setReviewProblems((p) => ({ ...p, [d.id]: message(e) }));
    }
  };

  if (error) return <div className="page"><div className="banner banner--error">{error}</div></div>;
  if (!data || !portfolio) return <div className="page"><p className="muted">{progress ?? 'Loading…'}</p></div>;

  const { summary } = portfolio;
  const departments = departmentsOf(data.projects);
  const needsCheck = portfolio.rows.filter((r) => !r.verdict || r.verdict.stale).length;

  return (
    <div className="page overview">
      <header className="row spread header">
        <p className="muted">Upcoming releases, ship decisions and how they turned out, across the projects you can see.</p>
        <div className="row">
          <label className="row small">
            Department
            <select value={department} onChange={(e) => setDepartment(e.target.value)}>
              <option value="">All departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </label>
          <label className="row small">
            Due within
            <select value={horizon ?? 'all'} onChange={(e) => setHorizon(e.target.value === 'all' ? undefined : Number(e.target.value))}>
              <option value="14">2 weeks</option>
              <option value="30">30 days</option>
              <option value="90">90 days</option>
              <option value="all">Any time</option>
            </select>
          </label>
        </div>
      </header>
      {progress && <div className="banner banner--info">{progress}</div>}

      <section className="metrics" aria-label="Summary">
        <div className="card metric">
          <div className="muted">Upcoming releases</div>
          <div className="metric-value">{summary.releases}</div>
          <div className="small muted">
            {summary.overdue > 0 ? `${summary.overdue} overdue · ` : ''}
            {summary.noDecision} without a decision
          </div>
        </div>
        <div className="card metric">
          <div className="muted">Last verdicts</div>
          <div className="row verdict-counts">
            <span className="pill pill--verdict-red">{summary.red} RED</span>
            <span className="pill pill--verdict-amber">{summary.amber} AMBER</span>
            <span className="pill pill--verdict-green">{summary.green} GREEN</span>
          </div>
          <div className="small muted">{summary.unchecked} not checked yet</div>
        </div>
        <div className={`card metric${summary.pendingApprovals > 0 ? ' metric--attention' : ''}`}>
          <div className="muted">Waiting for approval</div>
          <div className="metric-value">{summary.pendingApprovals}</div>
          <div className="small muted">Risky decisions that do not count yet</div>
        </div>
        <div className="card metric">
          <div className="muted">Red overrides, last 90 days</div>
          <div className="metric-value">{portfolio.recentOverrides.length}</div>
          <div className="small muted">
            {portfolio.calibration.overrides.total > 0
              ? `All time: ${portfolio.calibration.overrides.bad} of ${portfolio.calibration.overrides.total} went bad`
              : 'No overrides recorded'}
          </div>
        </div>
      </section>

      {portfolio.pendingApprovals.length > 0 && (
        <section className="card" aria-labelledby="approvals-title">
          <h2 id="approvals-title">Waiting for approval</h2>
          <ul className="plain approvals">
            {portfolio.pendingApprovals.map((d) => {
              const canReview = data.reviewable.includes(d.id);
              return (
                <li key={d.id} className="approval-item">
                  <div className="row spread">
                    <div>
                      <strong>
                        {d.projectKey} {d.releaseName}
                      </strong>{' '}
                      <span className={`pill pill--${d.decision}`}>{DECISION_LABELS[d.decision]}</span> on{' '}
                      <span className={`pill pill--verdict-${d.verdictAtTime.level}`}>{VERDICT_TEXT[d.verdictAtTime.level].label}</span>{' '}
                      by <UserName accountId={d.decidedBy} />, {shortTime(d.decidedAt)}
                      {d.reason && <div className="small muted">“{d.reason}”</div>}
                    </div>
                    <button className="button button--small" onClick={() => openRelease(d.projectKey, d.releaseId)}>
                      Open release
                    </button>
                  </div>
                  {canReview ? (
                    <div className="row">
                      <input
                        className="note-input"
                        aria-label={`Note for ${d.projectKey} ${d.releaseName}`}
                        placeholder="Note (optional)"
                        maxLength={1000}
                        value={reviewNote[d.id] ?? ''}
                        onChange={(e) => setReviewNote((n) => ({ ...n, [d.id]: e.target.value }))}
                      />
                      <button className="button button--go" onClick={() => decide(d, true)}>
                        Approve
                      </button>
                      <button className="button button--no_go" onClick={() => decide(d, false)}>
                        Reject
                      </button>
                    </div>
                  ) : (
                    <div className="small muted">
                      {d.approval?.requiredBecause}{' '}
                      {d.decidedBy === data.accountId
                        ? 'You made this decision, so someone else must approve it.'
                        : 'You are not an approver for this project.'}
                    </div>
                  )}
                  {reviewProblems[d.id] && <div className="error small">{reviewProblems[d.id]}</div>}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="card" aria-labelledby="releases-title">
        <div className="row spread">
          <h2 id="releases-title">Upcoming releases</h2>
          {needsCheck > 0 && (
            <button className="button" onClick={checkAll} disabled={checking.size > 0}>
              {checking.size > 0 ? 'Checking…' : `Check ${Math.min(needsCheck, MAX_BULK_CHECK)} not checked or out of date`}
            </button>
          )}
        </div>
        {portfolio.rows.length === 0 ? (
          <p className="muted">No unreleased versions due in this period.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Department</th>
                <th>Release</th>
                <th>Due</th>
                <th>Last verdict</th>
                <th>Decision</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {portfolio.rows.map((row) => (
                <tr key={`${row.project.key}:${row.release.releaseId}`}>
                  <td>{row.department}</td>
                  <td>
                    <strong>{row.project.key}</strong> {row.release.name}
                    <div className="small muted">{row.project.name}</div>
                  </td>
                  <td className={row.dueInDays !== undefined && row.dueInDays < 0 ? 'error' : ''}>{due(row)}</td>
                  <td>
                    {row.verdict ? (
                      <>
                        <span className={`pill pill--verdict-${row.verdict.level}`}>{VERDICT_TEXT[row.verdict.level].label}</span>{' '}
                        <span className="small">
                          {count(row.verdict.counts.blocker, 'blocker')}, {count(row.verdict.counts.warning, 'warning')}
                        </span>
                        <div className={`small ${row.verdict.stale ? 'warn-text' : 'muted'}`}>
                          checked {shortTime(row.verdict.checkedAt)}
                          {row.verdict.stale ? ' (out of date)' : ''}
                        </div>
                      </>
                    ) : (
                      <span className="muted small">Not checked yet</span>
                    )}
                    {checkErrors[row.release.releaseId] && <div className="error small">{checkErrors[row.release.releaseId]}</div>}
                  </td>
                  <td>
                    {row.decision ? (
                      <>
                        <span className={`pill pill--${row.decision.kind}`}>{DECISION_LABELS[row.decision.kind]}</span>
                        <ApprovalPill decision={{ approval: row.decision.approval ? { status: row.decision.approval, requiredBecause: '' } : undefined }} />
                        <div className="small muted">{shortTime(row.decision.decidedAt)}</div>
                      </>
                    ) : (
                      <span className="muted small">None yet</span>
                    )}
                  </td>
                  <td className="actions">
                    <button className="button button--small" onClick={() => check(row)} disabled={checking.has(row.release.releaseId)}>
                      {checking.has(row.release.releaseId) ? 'Checking…' : 'Check'}
                    </button>
                    <button className="button button--small" onClick={() => openRelease(row.project.key, row.release.releaseId)}>
                      Open
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card" aria-labelledby="scorecard-title">
        <h2 id="scorecard-title">How good are our ship decisions?</h2>
        <p className="small muted">
          Share of ship decisions that turned out well (no new bugs, incidents or failed deployments in the outcome window), by the verdict
          they were made on. Number of judged releases in brackets. Each release counts once, by its latest decision that took effect.
        </p>
        <table className="table">
          <thead>
            <tr>
              <th>Department / project</th>
              <th>Shipped on Green</th>
              <th>Shipped on Amber</th>
              <th>Shipped on Red</th>
              <th>Red overrides that went bad</th>
              <th>No-go</th>
            </tr>
          </thead>
          <tbody>
            {portfolio.departments.map((dept) => (
              <React.Fragment key={dept.department}>
                <tr className="dept-row">
                  <td>
                    <strong>{dept.department}</strong>
                    <div className="small muted">
                      {count(dept.upcoming, 'upcoming release')}
                      {dept.red > 0 ? `, ${dept.red} Red` : ''}
                    </div>
                  </td>
                  {(['green', 'amber', 'red'] as const).map((l) => (
                    <td key={l}>{rate(dept.calibration.rows.find((r) => r.level === l))}</td>
                  ))}
                  <td>
                    {dept.calibration.overrides.total === 0 ? '—' : `${dept.calibration.overrides.bad} of ${dept.calibration.overrides.total}`}
                  </td>
                  <td>{dept.calibration.noGo}</td>
                </tr>
                {dept.projects.map(({ project, calibration }) => (
                  <tr key={project.key} className="project-row">
                    <td>
                      {project.key} <span className="small muted">{project.name}</span>
                    </td>
                    {(['green', 'amber', 'red'] as const).map((l) => (
                      <td key={l}>{rate(calibration.rows.find((r) => r.level === l))}</td>
                    ))}
                    <td>{calibration.overrides.total === 0 ? '—' : `${calibration.overrides.bad} of ${calibration.overrides.total}`}</td>
                    <td>{calibration.noGo}</td>
                  </tr>
                ))}
              </React.Fragment>
            ))}
          </tbody>
        </table>
        {portfolio.departments.length === 0 && <p className="muted">No decisions recorded yet.</p>}
        {departments.length === 1 && (
          <p className="small muted">
            Departments come from Jira project categories. Set a category on each project (Project settings → Details) to group them here.
          </p>
        )}
      </section>

      {portfolio.recentOverrides.length > 0 && (
        <section className="card" aria-labelledby="overrides-title">
          <h2 id="overrides-title">Shipped against a Red verdict (last 90 days)</h2>
          <ul className="plain small">
            {portfolio.recentOverrides.map((d) => (
              <li key={d.id}>
                <strong>
                  {d.projectKey} {d.releaseName}
                </strong>{' '}
                <span className={`pill pill--${d.decision}`}>{DECISION_LABELS[d.decision]}</span>
                <ApprovalPill decision={d} /> by <UserName accountId={d.decidedBy} />, {shortTime(d.decidedAt)} · outcome{' '}
                <span className={`pill pill--outcome-${d.outcome.status}`}>{d.outcome.status}</span>
                {d.reason && <div className="muted">“{d.reason}”</div>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
