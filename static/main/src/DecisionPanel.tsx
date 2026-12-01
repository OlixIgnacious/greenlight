/**
 * Scope freeze (FR-6) and the decision bar (FR-5), plus this release's
 * decision log. Writes go through resolvers, which record the author from the
 * Forge context.
 */
import React, { useEffect, useState } from 'react';
import {
  DECISION_LABELS,
  reasonRequired,
  snapshot,
  validateDecision,
  type Decision,
  type DecisionKind,
} from '../../../src/domain/decision';
import type { EvidenceBundle, Evaluation, Release } from '../../../src/domain/types';
import type { StoredBaseline } from '../../../src/storage/repository';
import { freezeScope, recordDecision, userName } from './api';
import { count, shortTime, VERDICT_TEXT } from './format';

function UserName({ accountId }: { accountId: string }) {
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

export function ScopeBar(props: {
  projectKey: string;
  release: Release;
  bundle: EvidenceBundle;
  baseline: StoredBaseline | null;
  onFrozen: (baseline: StoredBaseline) => void;
}) {
  const { projectKey, release, bundle, baseline, onFrozen } = props;
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const freeze = async () => {
    if (baseline && !confirming) {
      setConfirming(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onFrozen(await freezeScope(projectKey, release.id, bundle.workItems.map((i) => i.key)));
      setConfirming(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card row spread" aria-label="Scope">
      <div>
        <strong>Scope</strong>{' '}
        {baseline ? (
          <span>
            frozen {shortTime(baseline.frozenAt)} by <UserName accountId={baseline.frozenBy} /> with{' '}
            {count(baseline.workItemKeys.length, 'item')}. Changes since then show up as G7.
            {baseline.seeded && <span className="pill pill--seeded">Seeded demo data</span>}
          </span>
        ) : (
          <span className="muted">not frozen. Freeze it when the release scope is agreed, to catch scope creep (G7).</span>
        )}
        {error && <div className="error small">{error}</div>}
      </div>
      <button className="button" onClick={freeze} disabled={busy}>
        {busy ? 'Saving…' : confirming ? `Replace freeze with current ${count(bundle.workItems.length, 'item')}?` : baseline ? 'Re-freeze scope' : 'Freeze scope'}
      </button>
    </section>
  );
}

export function DecisionPanel(props: {
  projectKey: string;
  release: Release;
  evaluation: Evaluation;
  decisions: Decision[];
  onRecorded: (decision: Decision) => void;
}) {
  const { projectKey, release, evaluation, decisions, onRecorded } = props;
  const level = evaluation.verdict.level;
  const [choice, setChoice] = useState<DecisionKind | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [saved, setSaved] = useState<string | null>(null);

  const needsReason = choice ? reasonRequired(choice, level) : false;
  const submit = async () => {
    if (!choice) return;
    const local = validateDecision({ decision: choice, reason }, level);
    setProblems(local);
    if (local.length > 0) return;
    setBusy(true);
    try {
      const result = await recordDecision({
        projectKey,
        releaseId: release.id,
        releaseName: release.name,
        decision: choice,
        reason,
        ...snapshot(evaluation),
      });
      if (!result.ok || !result.decision) {
        setProblems(result.problems ?? ['The decision could not be saved.']);
        return;
      }
      onRecorded(result.decision);
      setSaved(
        `${DECISION_LABELS[choice]} recorded${result.writtenToJira ? ' and saved to the Jira project for deploy pipelines (property greenlight.decision.' + release.id + ')' : ''}.`,
      );
      setChoice(null);
      setReason('');
    } catch (e) {
      setProblems([e instanceof Error ? e.message : String(e)]);
    } finally {
      setBusy(false);
    }
  };

  const current = decisions[0];
  return (
    <section className="card decision" aria-labelledby="decision-title">
      <div className="row spread">
        <h2 id="decision-title">Decision</h2>
        {current && (
          <span className="small">
            Current: <span className={`pill pill--${current.decision}`}>{DECISION_LABELS[current.decision]}</span> by{' '}
            <UserName accountId={current.decidedBy} />, {shortTime(current.decidedAt)}
          </span>
        )}
      </div>

      <div className="row" role="radiogroup" aria-label="Ship decision">
        {(Object.keys(DECISION_LABELS) as DecisionKind[]).map((kind) => (
          <button
            key={kind}
            role="radio"
            aria-checked={choice === kind}
            className={`button button--${kind}${choice === kind ? ' is-active' : ''}`}
            onClick={() => {
              setChoice(kind);
              setSaved(null);
              setProblems([]);
            }}
          >
            {DECISION_LABELS[kind]}
          </button>
        ))}
      </div>

      {choice && (
        <div className="decision-form">
          <label htmlFor="reason" className="small">
            Reason {needsReason ? '(required)' : '(optional)'}
            {choice === 'go' && level === 'red' && ' — the verdict is Red, so explain why it is safe to ship anyway.'}
          </label>
          <textarea
            id="reason"
            rows={3}
            value={reason}
            maxLength={2000}
            onChange={(e) => setReason(e.target.value)}
            placeholder={
              choice === 'no_go' ? 'e.g. Wait for the blocking work to ship and deploy the merged code first' : 'Why is this the right call?'
            }
          />
          {problems.length > 0 && (
            <ul className="plain error small" role="alert">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          <div className="row">
            <button className="button button--primary" onClick={submit} disabled={busy}>
              {busy ? 'Saving…' : `Record ${DECISION_LABELS[choice]}`}
            </button>
            <span className="small muted">
              Saved with the current verdict ({VERDICT_TEXT[level].label}) and {count(evaluation.gaps.length, 'gap')}.
            </span>
          </div>
        </div>
      )}
      {saved && (
        <p className="ok small" role="status">
          {saved}
        </p>
      )}

      {decisions.length > 0 && (
        <details className="log">
          <summary>{count(decisions.length, 'decision')} for {release.name}</summary>
          <ul className="plain small">
            {decisions.map((d) => (
              <li key={d.id}>
                <span className={`pill pill--${d.decision}`}>{DECISION_LABELS[d.decision]}</span> on{' '}
                {VERDICT_TEXT[d.verdictAtTime.level].label}
                {d.contradictedVerdict && <span className="pill pill--warning">Against verdict</span>}
                {d.seeded && <span className="pill pill--seeded">Seeded demo data</span>} by{' '}
                <UserName accountId={d.decidedBy} />, {shortTime(d.decidedAt)}
                {d.reason && <div className="muted">“{d.reason}”</div>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
