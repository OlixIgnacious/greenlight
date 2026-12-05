/**
 * Greenlight overview (jira:globalPage): the view for senior stakeholders.
 *
 * Across the projects the viewer can see, grouped by department (Jira project
 * category):
 *   - upcoming releases with their last checked verdict, decision and approval
 *     state, and which other teams are blocking them;
 *   - cross-team dependencies (who is holding up whom);
 *   - decisions waiting for approval (approve or reject in place);
 *   - recently shipped releases and how they turned out;
 *   - how good ship decisions have been, per department and per quarter.
 *
 * Verdicts come from the last time anyone opened the release in Greenlight
 * (stored as counts only). "Check" re-runs the full check in this browser, as
 * the viewer, and stores the new verdict.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { router } from '@forge/bridge';
import { DECISION_LABELS, snapshot, type Decision } from '../../../src/domain/decision';
import { evaluate } from '../../../src/domain/evaluate';
import type { CalibrationRow } from '../../../src/domain/outcome';
import {
  blockingProjects,
  buildPortfolio,
  departmentsOf,
  MIN_SAMPLE,
  type BlockerRef,
  type PortfolioRow,
} from '../../../src/domain/portfolio';
import type { Release } from '../../../src/domain/types';
import { SampleSetup } from './SampleSetup';
import { collectEvidence } from '../../../src/providers/collect';
import { client, getReleaseState, reviewDecision, saveVerdict } from './api';
import { ApprovalPill, UserName } from './DecisionPanel';
import { count, percent, shortTime, VERDICT_TEXT } from './format';
import { inBatches, message, openRelease, useOverviewData } from './overviewData';

/** How many releases "Check all" re-checks in one go. */
const MAX_BULK_CHECK = 15;
const OUTCOME_TEXT = { pending: 'Pending', good: 'Good', bad: 'Bad' } as const;

function due(row: PortfolioRow): string {
  if (row.dueInDays === undefined) return 'No date';
  if (row.dueInDays < 0) return `${-row.dueInDays} d overdue`;
  if (row.dueInDays === 0) return 'Today';
  return `in ${row.dueInDays} d`;
}

/** Success rate with its sample size; small samples are labelled so nobody over-reads them. */
function Rate({ judged, good, pending, shipped }: { judged: number; good: number; pending: number; shipped: number }) {
  if (shipped === 0) return <>—</>;
  if (judged === 0) return <span className="muted">{pending} pending</span>;
  return (
    <>
      {percent(good / judged)} <span className="muted">({judged})</span>
      {judged < MIN_SAMPLE && (
        <span className="pill pill--early" title={`Based on fewer than ${MIN_SAMPLE} judged releases`}>
          early data
        </span>
      )}
    </>
  );
}

const rowRate = (row: CalibrationRow | undefined) =>
  row ? <Rate judged={row.good + row.bad} good={row.good} pending={row.pending} shipped={row.shipped} /> : <>—</>;

function Blocker({ b }: { b: BlockerRef }) {
  return (
    <span className="pill pill--blocked" title={b.department ? `${b.name} · ${b.department}` : 'A project you cannot see'}>
      {b.key}
      {b.department ? ` · ${b.department}` : ''}
    </span>
  );
}

export function Overview() {
  const [includeEpics, setIncludeEpics] = useState(false);
  const { ctx, data, upcoming, shipped, progress, error, updateData } = useOverviewData(includeEpics);
  const [department, setDepartment] = useState('');
  const [horizon, setHorizon] = useState<number | undefined>(90);
  const [checking, setChecking] = useState<Set<string>>(new Set());
  const [checkErrors, setCheckErrors] = useState<Record<string, string>>({});
  const [reviewNote, setReviewNote] = useState<Record<string, string>>({});
  const [reviewProblems, setReviewProblems] = useState<Record<string, string>>({});

  const portfolio = useMemo(
    () =>
      data
        ? buildPortfolio({
            projects: data.projects,
            upcoming,
            shipped,
            verdicts: data.verdicts,
            decisions: data.decisions,
            now: new Date().toISOString(),
            horizonDays: horizon,
            department: department || undefined,
          })
        : null,
    [data, upcoming, shipped, horizon, department],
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
          kind: row.release.kind,
          epicKey: row.release.epicKey,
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
          blockedBy: blockingProjects(evaluation, row.project.key),
        });
        updateData((d) => ({
          ...d,
          verdicts: [...d.verdicts.filter((v) => !(v.projectKey === record.projectKey && v.releaseId === id)), record],
        }));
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
    [ctx, updateData],
  );

  const checkAll = async () => {
    if (!portfolio) return;
    const todo = portfolio.rows.filter((r) => !r.verdict || r.verdict.stale).slice(0, MAX_BULK_CHECK);
    await inBatches(todo, 2, check);
  };

  const open = (projectKey: string, releaseId: string) => openRelease(router, ctx, projectKey, releaseId);

  const decide = async (d: Decision, approve: boolean) => {
    setReviewProblems(({ [d.id]: _drop, ...rest }) => rest);
    try {
      const r = await reviewDecision({ projectKey: d.projectKey, releaseId: d.releaseId, decisionId: d.id, approve, note: reviewNote[d.id] ?? '' });
      if (!r.ok || !r.decision) {
        setReviewProblems((p) => ({ ...p, [d.id]: (r.problems ?? ['The review could not be saved.']).join(' ') }));
        return;
      }
      updateData((x) => ({
        ...x,
        decisions: x.decisions.map((y) => (y.id === d.id ? r.decision! : y)),
        reviewable: x.reviewable.filter((id) => id !== d.id),
      }));
    } catch (e) {
      setReviewProblems((p) => ({ ...p, [d.id]: message(e) }));
    }
  };

  if (error) return <div className="page"><div className="banner banner--error">{error}</div></div>;
  if (!data || !portfolio) return <div className="page"><p className="muted">{progress ?? 'Loading…'}</p></div>;

  const { summary } = portfolio;
  const departments = departmentsOf(data.projects);
  const needsCheck = portfolio.rows.filter((r) => !r.verdict || r.verdict.stale).length;

  const nothingYet = portfolio.rows.length === 0 && data.decisions.length === 0;

  return (
    <div className="page overview">
      {nothingYet && <SampleSetup />}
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
          <label className="row small">
            <input type="checkbox" checked={includeEpics} onChange={(e) => setIncludeEpics(e.target.checked)} />
            Include epics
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
        <div className={`card metric${summary.blockedByOthers > 0 ? ' metric--danger' : ''}`}>
          <div className="muted">Blocked by other teams</div>
          <div className="metric-value">{summary.blockedByOthers}</div>
          <div className="small muted">Upcoming releases waiting on another project</div>
        </div>
        <div className={`card metric${summary.pendingApprovals > 0 ? ' metric--attention' : ''}`}>
          <div className="muted">Waiting for approval</div>
          <div className="metric-value">{summary.pendingApprovals}</div>
          <div className="small muted">Risky decisions that do not count yet</div>
        </div>
        <div className="card metric">
          <div className="muted">Shipped, last 90 days</div>
          <div className="metric-value">{summary.shipped}</div>
          <div className="small muted">
            {summary.shippedBad} went bad · {summary.shippedWithoutDecision} without a decision
          </div>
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
                    <button className="button button--small" onClick={() => open(d.projectKey, d.releaseId)}>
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
                        ? 'You made this decision, so someone else must approve it. On a one-person project, a project admin can turn off "Approvers cannot approve their own decisions" in Space settings → Apps → Greenlight.'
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

      {portfolio.dependencies.length > 0 && (
        <section className="card" aria-labelledby="deps-title">
          <h2 id="deps-title">Cross-team dependencies</h2>
          <p className="small muted">
            Unfinished work in one project that is blocking another project's upcoming release (rule G5), as of each release's last check.
          </p>
          <ul className="plain deps">
            {portfolio.dependencies.map((dep) => (
              <li key={dep.blocker.key}>
                <strong>{dep.blocker.name ? `${dep.blocker.key} · ${dep.blocker.name}` : dep.blocker.key}</strong>
                {dep.blocker.department && <span className="muted"> ({dep.blocker.department})</span>} is blocking{' '}
                {dep.blocked.map((r, i) => (
                  <React.Fragment key={`${r.project.key}:${r.release.releaseId}`}>
                    {i > 0 && ', '}
                    <button className="link-button" onClick={() => open(r.project.key, r.release.releaseId)}>
                      {r.project.key} {r.release.name}
                    </button>{' '}
                    {r.verdict && <span className={`pill pill--verdict-${r.verdict.level}`}>{VERDICT_TEXT[r.verdict.level].label}</span>}
                    <span className="muted small"> ({r.department})</span>
                  </React.Fragment>
                ))}
              </li>
            ))}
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
                    {row.release.kind === 'epic' && <span className="pill pill--epic">Epic</span>}
                    <div className="small muted">{row.project.name}</div>
                    {row.blockedBy.length > 0 && (
                      <div className="small blocked-by">
                        Blocked by{' '}
                        {row.blockedBy.map((b) => (
                          <Blocker key={b.key} b={b} />
                        ))}
                      </div>
                    )}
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
                    <button className="button button--small" onClick={() => open(row.project.key, row.release.releaseId)}>
                      Open
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card" aria-labelledby="recent-title">
        <h2 id="recent-title">Recently shipped (last 90 days)</h2>
        {portfolio.recent.length === 0 ? (
          <p className="muted">No releases shipped in the last 90 days.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Department</th>
                <th>Release</th>
                <th>Shipped</th>
                <th>Decision</th>
                <th>Outcome</th>
              </tr>
            </thead>
            <tbody>
              {portfolio.recent.map((r) => (
                <tr key={`${r.project.key}:${r.release.releaseId}`}>
                  <td>{r.department}</td>
                  <td>
                    <strong>{r.project.key}</strong> {r.release.name}
                    <div className="small muted">{r.project.name}</div>
                  </td>
                  <td>{r.releasedDaysAgo === 0 ? 'Today' : `${r.releasedDaysAgo} d ago`}</td>
                  <td>
                    {r.decision ? (
                      <>
                        <span className={`pill pill--${r.decision.decision}`}>{DECISION_LABELS[r.decision.decision]}</span> on{' '}
                        <span className={`pill pill--verdict-${r.decision.verdictAtTime.level}`}>
                          {VERDICT_TEXT[r.decision.verdictAtTime.level].label}
                        </span>
                        <ApprovalPill decision={r.decision} />
                        {r.decision.seeded && <span className="pill pill--seeded">Seeded demo data</span>}
                      </>
                    ) : (
                      <span className="warn-text small">{r.onlyUnapproved ? 'Decision never approved' : 'Shipped without a Greenlight decision'}</span>
                    )}
                  </td>
                  <td>
                    {r.outcome ? <span className={`pill pill--outcome-${r.outcome}`}>{OUTCOME_TEXT[r.outcome]}</span> : <span className="muted">—</span>}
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
          they were made on. Judged releases in brackets; fewer than {MIN_SAMPLE} is marked as early data. Each release counts once, by its
          latest decision that took effect.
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
              <th>Blocking others</th>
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
                    <td key={l}>{rowRate(dept.calibration.rows.find((r) => r.level === l))}</td>
                  ))}
                  <td>
                    {dept.calibration.overrides.total === 0 ? '—' : `${dept.calibration.overrides.bad} of ${dept.calibration.overrides.total}`}
                  </td>
                  <td>{dept.calibration.noGo}</td>
                  <td className={dept.blocking > 0 ? 'error' : ''}>{dept.blocking > 0 ? count(dept.blocking, 'release') : '—'}</td>
                </tr>
                {dept.projects.map(({ project, calibration }) => (
                  <tr key={project.key} className="project-row">
                    <td>
                      {project.key} <span className="small muted">{project.name}</span>
                    </td>
                    {(['green', 'amber', 'red'] as const).map((l) => (
                      <td key={l}>{rowRate(calibration.rows.find((r) => r.level === l))}</td>
                    ))}
                    <td>{calibration.overrides.total === 0 ? '—' : `${calibration.overrides.bad} of ${calibration.overrides.total}`}</td>
                    <td>{calibration.noGo}</td>
                    <td />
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

      {portfolio.trend.length > 0 && (
        <section className="card" aria-labelledby="trend-title">
          <h2 id="trend-title">Are our ship decisions improving?</h2>
          <p className="small muted">Ship decisions by the quarter they were made in, and how they turned out.</p>
          <table className="table trend">
            <thead>
              <tr>
                <th>Quarter</th>
                <th>Ship decisions</th>
                <th>Went well</th>
                <th>Shipped against Red</th>
                <th aria-label="Share that went well" />
              </tr>
            </thead>
            <tbody>
              {portfolio.trend.map((t) => (
                <tr key={t.quarter}>
                  <td>{t.quarter}</td>
                  <td>
                    {t.shipped}
                    {t.pending > 0 && <span className="muted small"> ({t.pending} pending)</span>}
                  </td>
                  <td>
                    <Rate judged={t.good + t.bad} good={t.good} pending={t.pending} shipped={t.shipped} />
                  </td>
                  <td>{t.overrides === 0 ? '—' : `${t.overrides} (${t.overridesBad} went bad)`}</td>
                  <td className="bar-cell">
                    {t.goodRate !== null && <meter min={0} max={1} low={0.5} high={0.8} optimum={1} value={t.goodRate} aria-label={`${percent(t.goodRate)} went well`} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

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

      {!nothingYet && (
        <details className="small">
          <summary>Sample data</summary>
          <SampleSetup compact />
        </details>
      )}
    </div>
  );
}
