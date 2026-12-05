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
import { approvalReason, type Governance } from '../../../src/domain/governance';
import type { EvidenceBundle, Evaluation, Release } from '../../../src/domain/types';
import type { StoredBaseline } from '../../../src/storage/repository';
import { freezeScope, recordDecision, reviewDecision, userName, type Viewer } from './api';
import { count, shortTime, VERDICT_TEXT } from './format';

export function UserName({ accountId }: { accountId: string }) {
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

/** "Waiting for approval" / "Approved" / "Rejected" pill for a decision that needed approval. */
export function ApprovalPill({ decision }: { decision: Pick<Decision, 'approval'> }) {
  if (!decision.approval) return null;
  const text = { pending: 'Waiting for approval', approved: 'Approved', rejected: 'Rejected' }[decision.approval.status];
  return <span className={`pill pill--approval-${decision.approval.status}`}>{text}</span>;
}

/** Who approves: the listed approvers, or project administrators. */
function Approvers({ governance }: { governance: Governance }) {
  if (governance.approvers.length === 0) return <>a project administrator</>;
  return (
    <>
      {governance.approvers.map((id, i) => (
        <React.Fragment key={id}>
          {i > 0 && (i === governance.approvers.length - 1 ? ' or ' : ', ')}
          <UserName accountId={id} />
        </React.Fragment>
      ))}
    </>
  );
}

/**
 * Approve or reject a decision that needs approval. Shown to approvers; the
 * server checks the same rules again (domain/governance.ts).
 */
export function ReviewBox(props: {
  projectKey: string;
  decision: Decision;
  governance: Governance;
  canReview: boolean;
  isOwn: boolean;
  onReviewed: (decision: Decision) => void;
}) {
  const { projectKey, decision, governance, canReview, isOwn, onReviewed } = props;
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);

  const submit = async (approve: boolean) => {
    setBusy(true);
    setProblems([]);
    try {
      const r = await reviewDecision({ projectKey, releaseId: decision.releaseId, decisionId: decision.id, approve, note });
      if (!r.ok || !r.decision) setProblems(r.problems ?? ['The review could not be saved.']);
      else onReviewed(r.decision);
    } catch (e) {
      setProblems([e instanceof Error ? e.message : String(e)]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="approval-box" role="region" aria-label="Approval">
      <p className="small">
        <strong>Waiting for approval.</strong> {decision.approval?.requiredBecause} It does not count, and pipelines will not ship,
        until <Approvers governance={governance} /> approves it.
      </p>
      {canReview ? (
        <>
          <label htmlFor={`note-${decision.id}`} className="small">
            Note (optional)
          </label>
          <textarea id={`note-${decision.id}`} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="row">
            <button className="button button--go" onClick={() => submit(true)} disabled={busy}>
              Approve
            </button>
            <button className="button button--no_go" onClick={() => submit(false)} disabled={busy}>
              Reject
            </button>
          </div>
        </>
      ) : (
        isOwn && governance.separateApprover && (
          <p className="small muted">
            You made this decision, so someone else must approve it. On a project with one person, a project admin can
            turn off &quot;Approvers cannot approve their own decisions&quot; in Space settings → Apps → Greenlight.
          </p>
        )
      )}
      {problems.length > 0 && (
        <ul className="plain error small" role="alert">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function DecisionPanel(props: {
  projectKey: string;
  release: Release;
  evaluation: Evaluation;
  decisions: Decision[];
  governance: Governance;
  viewer: Viewer;
  /** A work item in the release, used to email approvers through Jira. */
  notifyIssueKey?: string;
  onRecorded: (decision: Decision) => void;
  onReviewed: (decision: Decision) => void;
}) {
  const { projectKey, release, evaluation, decisions, governance, viewer, notifyIssueKey, onRecorded, onReviewed } = props;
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
        notifyIssueKey,
      });
      if (!result.ok || !result.decision) {
        setProblems(result.problems ?? ['The decision could not be saved.']);
        return;
      }
      onRecorded(result.decision);
      setSaved(
        result.decision.approval?.status === 'pending'
          ? `${DECISION_LABELS[choice]} recorded. It needs approval before it counts; until then the Jira property says shipping is not allowed.${
              result.emailed
                ? ` Emailed ${result.emailed === 1 ? 'the approver' : `${result.emailed} approvers`}.`
                : result.emailError
                  ? ` Approvers were not emailed: ${result.emailError} They can still see it on the Greenlight overview.`
                  : ''
            }`
          : `${DECISION_LABELS[choice]} recorded${result.writtenToJira ? ' and saved to the Jira project for deploy pipelines (property greenlight.decision.' + release.id + ')' : ''}.`,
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
  const needsApproval = choice ? approvalReason(choice, level, governance) : null;
  const canReview = (d: Decision) => viewer.isApprover && !(governance.separateApprover && d.decidedBy === viewer.accountId);
  return (
    <section className="card decision" aria-labelledby="decision-title">
      <div className="row spread">
        <h2 id="decision-title">Decision</h2>
        {current && (
          <span className="small">
            Current: <span className={`pill pill--${current.decision}`}>{DECISION_LABELS[current.decision]}</span>
            <ApprovalPill decision={current} /> by <UserName accountId={current.decidedBy} />, {shortTime(current.decidedAt)}
          </span>
        )}
      </div>

      {current?.approval?.status === 'pending' && (
        <ReviewBox
          projectKey={projectKey}
          decision={current}
          governance={governance}
          canReview={canReview(current)}
          isOwn={current.decidedBy === viewer.accountId}
          onReviewed={(d) => {
            setSaved(null);
            onReviewed(d);
          }}
        />
      )}
      {current?.approval && current.approval.status !== 'pending' && current.approval.reviewedBy && (
        <p className="small muted">
          {current.approval.status === 'approved' ? 'Approved' : 'Rejected'} by <UserName accountId={current.approval.reviewedBy} />
          {current.approval.reviewedAt ? `, ${shortTime(current.approval.reviewedAt)}` : ''}
          {current.approval.note ? ` — “${current.approval.note}”` : ''}
          {current.approval.status === 'rejected' && '. Record a new decision to move on.'}
        </p>
      )}

      {!viewer.canDecide && (
        <p className="small muted">Only the people listed in this project's Greenlight settings can record decisions.</p>
      )}
      {viewer.canDecide && (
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
      )}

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
          {needsApproval && (
            <p className="small approval-note">
              {needsApproval} After you record it, <Approvers governance={governance} /> must approve it before it counts.
            </p>
          )}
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
                <ApprovalPill decision={d} />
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
