/**
 * History and calibration (FR-8): every recorded decision with its outcome,
 * and how often ship decisions turned out well for each verdict level.
 */
import React, { useEffect, useState } from 'react';
import { DECISION_LABELS, type Decision, type Signal } from '../../../src/domain/decision';
import type { CalibrationRow } from '../../../src/domain/outcome';
import { getHistory, refreshOutcomes, userName, type History as HistoryData } from './api';
import { count, percent, shortTime, VERDICT_TEXT } from './format';
import { ExternalLink } from './ExternalLink';

const OUTCOME_TEXT = { pending: 'Pending', good: 'Good', bad: 'Bad' } as const;
const SIGNAL_TEXT: Record<Signal['type'], string> = {
  new_bug: 'New bug',
  incident: 'Incident',
  deployment_failed: 'Failed deployment',
  rollback: 'Rollback',
};

function Name({ accountId }: { accountId: string }) {
  const [name, setName] = useState('…');
  useEffect(() => {
    let live = true;
    userName(accountId).then((n) => live && setName(n));
    return () => {
      live = false;
    };
  }, [accountId]);
  return <>{name}</>;
}

function CalibrationCard({ row }: { row: CalibrationRow }) {
  const text = VERDICT_TEXT[row.level];
  return (
    <div className={`card metric calib calib--${row.level}`}>
      <div className="muted">
        Shipped on <strong>{text.label}</strong>
      </div>
      <div className="metric-value">{row.goodRate === null ? '—' : percent(row.goodRate)}</div>
      <div className="small muted">
        {row.shipped === 0
          ? 'No ship decisions yet'
          : `${count(row.shipped, 'release')}: ${row.good} good, ${row.bad} bad, ${row.pending} pending`}
      </div>
    </div>
  );
}

function OutcomeCell({ d }: { d: Decision }) {
  return (
    <div>
      <span className={`pill pill--outcome-${d.outcome.status}`}>{OUTCOME_TEXT[d.outcome.status]}</span>
      {d.outcome.signals.length > 0 && (
        <ul className="plain small">
          {d.outcome.signals.map((s) => (
            <li key={`${s.type}:${s.ref}`}>
              {SIGNAL_TEXT[s.type]}:{' '}
              {s.url ? (
                <ExternalLink href={s.url}>
                  {s.type.startsWith('deploy') || s.type === 'rollback' ? 'deployment' : s.ref} ↗
                </ExternalLink>
              ) : (
                s.ref
              )}
            </li>
          ))}
        </ul>
      )}
      {d.decision === 'no_go' && d.outcome.status !== 'pending' && <div className="small muted">Informational: shipped after a No-go</div>}
    </div>
  );
}

export function History({ projectKey }: { projectKey: string }) {
  const [data, setData] = useState<HistoryData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    getHistory(projectKey)
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [projectKey]);

  const check = async () => {
    setChecking(true);
    setNote(null);
    try {
      const result = await refreshOutcomes(projectKey);
      setData(result);
      const { releases, decisionsUpdated, errors } = result.summary;
      setNote(
        `Checked ${count(releases, 'release')}; ${count(decisionsUpdated, 'decision')} updated.` +
          (errors.length ? ` ${count(errors.length, 'release')} could not be checked.` : ''),
      );
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setChecking(false);
    }
  };

  if (error) return <div className="banner banner--error">{error}</div>;
  if (!data) return <p className="muted">Loading history…</p>;
  const { decisions, calibration } = data;

  return (
    <div className="page-section">
      <section className="card" aria-labelledby="calib-title">
        <div className="row spread">
          <h2 id="calib-title">How good are our ship decisions?</h2>
          <button className="button" onClick={check} disabled={checking}>
            {checking ? 'Checking…' : 'Check outcomes now'}
          </button>
        </div>
        <p className="small muted">
          After a release ships, Greenlight watches for new bugs and incidents filed against it and for failed or rolled-back production
          deployments. No problems within the outcome window means the decision was good. Each release counts once, by its latest decision.
        </p>
        {note && (
          <p className="small" role="status">
            {note}
          </p>
        )}
        <div className="metrics">
          {calibration.rows.map((row) => (
            <CalibrationCard key={row.level} row={row} />
          ))}
        </div>
        {calibration.overrides.total > 0 && (
          <div className="banner banner--warning">
            <strong>Overrides:</strong> {count(calibration.overrides.total, 'release')} shipped against a RED verdict:{' '}
            {calibration.overrides.bad} bad, {calibration.overrides.good} good, {calibration.overrides.pending} pending.
          </div>
        )}
      </section>

      <section className="card" aria-labelledby="log-title">
        <h2 id="log-title">Decisions ({decisions.length})</h2>
        {decisions.length === 0 ? (
          <p className="muted">No decisions yet. Record one from the Readiness tab once you have reviewed a release.</p>
        ) : (
          <table className="table">
            <caption className="sr-only">Ship decisions with the verdict at the time and the outcome</caption>
            <thead>
              <tr>
                <th scope="col">Release</th>
                <th scope="col">Decided</th>
                <th scope="col">Verdict then</th>
                <th scope="col">Decision</th>
                <th scope="col">Outcome</th>
              </tr>
            </thead>
            <tbody>
              {decisions.map((d) => (
                <tr key={d.id}>
                  <td>
                    <strong>{d.releaseName}</strong>
                    {d.seeded && <div className="pill pill--seeded">Seeded demo data</div>}
                  </td>
                  <td>
                    {shortTime(d.decidedAt)}
                    <div className="small muted">
                      by <Name accountId={d.decidedBy} />
                    </div>
                  </td>
                  <td>
                    <span className={`pill pill--verdict-${d.verdictAtTime.level}`}>{VERDICT_TEXT[d.verdictAtTime.level].label}</span>
                    <div className="small muted">
                      {d.verdictAtTime.counts.blocker} blockers, {d.verdictAtTime.counts.warning} warnings
                    </div>
                  </td>
                  <td>
                    <span className={`pill pill--${d.decision}`}>{DECISION_LABELS[d.decision]}</span>
                    {d.contradictedVerdict && <span className="pill pill--warning">Against verdict</span>}
                    {d.reason && <div className="small muted">“{d.reason}”</div>}
                  </td>
                  <td>
                    <OutcomeCell d={d} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
