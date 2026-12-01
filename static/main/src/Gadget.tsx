/**
 * Greenlight dashboard gadget (jira:dashboardGadget): a compact version of the
 * overview for leaders' existing Jira dashboards. The next 30 days across the
 * projects the viewer can see: releases, Red verdicts, cross-team blocks,
 * decisions waiting for approval and recent bad outcomes, plus the soonest
 * releases and a link to the full overview.
 */
import React, { useMemo } from 'react';
import { router } from '@forge/bridge';
import { DECISION_LABELS } from '../../../src/domain/decision';
import { buildPortfolio } from '../../../src/domain/portfolio';
import { VERDICT_TEXT } from './format';
import { openRelease, useOverviewData } from './overviewData';

const HORIZON_DAYS = 30;
const MAX_ROWS = 5;

export function Gadget() {
  const { ctx, data, upcoming, shipped, progress, error } = useOverviewData(false);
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
            horizonDays: HORIZON_DAYS,
          })
        : null,
    [data, upcoming, shipped],
  );

  const openOverview = () => router.navigate({ target: 'module', moduleKey: 'greenlight-overview' }).catch(() => undefined);

  if (error) return <div className="gadget"><div className="banner banner--error">{error}</div></div>;
  if (!portfolio) return <div className="gadget"><p className="muted small">{progress ?? 'Loading…'}</p></div>;
  const s = portfolio.summary;

  return (
    <div className="gadget">
      <div className="gadget-tiles">
        <div className="gadget-tile">
          <div className="gadget-value">{s.releases}</div>
          <div className="small muted">due in {HORIZON_DAYS} days{s.overdue ? ` (${s.overdue} overdue)` : ''}</div>
        </div>
        <div className={`gadget-tile${s.red ? ' gadget-tile--danger' : ''}`}>
          <div className="gadget-value">{s.red}</div>
          <div className="small muted">Red</div>
        </div>
        <div className={`gadget-tile${s.blockedByOthers ? ' gadget-tile--danger' : ''}`}>
          <div className="gadget-value">{s.blockedByOthers}</div>
          <div className="small muted">blocked by other teams</div>
        </div>
        <div className={`gadget-tile${s.pendingApprovals ? ' gadget-tile--attention' : ''}`}>
          <div className="gadget-value">{s.pendingApprovals}</div>
          <div className="small muted">waiting for approval</div>
        </div>
        <div className={`gadget-tile${s.shippedBad ? ' gadget-tile--danger' : ''}`}>
          <div className="gadget-value">{s.shippedBad}</div>
          <div className="small muted">shipped and went bad (90 d)</div>
        </div>
      </div>

      {portfolio.rows.length > 0 ? (
        <ul className="plain gadget-list">
          {portfolio.rows.slice(0, MAX_ROWS).map((r) => (
            <li key={`${r.project.key}:${r.release.releaseId}`} className="row spread">
              <button className="link-button" onClick={() => openRelease(router, ctx, r.project.key, r.release.releaseId)}>
                {r.project.key} {r.release.name}
              </button>
              <span className="small">
                {r.verdict ? (
                  <span className={`pill pill--verdict-${r.verdict.level}`}>{VERDICT_TEXT[r.verdict.level].label}</span>
                ) : (
                  <span className="muted">not checked</span>
                )}{' '}
                {r.blockedBy.length > 0 && <span className="pill pill--blocked">blocked by {r.blockedBy.map((b) => b.key).join(', ')}</span>}{' '}
                {r.decision ? (
                  <span className={`pill pill--${r.decision.kind}`}>
                    {DECISION_LABELS[r.decision.kind]}
                    {r.decision.approval === 'pending' ? ' (awaiting approval)' : ''}
                  </span>
                ) : (
                  <span className="muted">no decision</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">No releases due in the next {HORIZON_DAYS} days.</p>
      )}

      <button className="link-button small" onClick={openOverview}>
        Open the Greenlight overview →
      </button>
    </div>
  );
}
