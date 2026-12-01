/** Verdict banner, coverage metrics and gap list (FR-2, FR-3). */
import React, { useState } from 'react';
import type { EvidenceBundle, Evaluation, Gap, Severity } from '../../../src/domain/types';
import { count, groupByRule, percent, RULE_TITLES, SEVERITY_TEXT, VERDICT_TEXT } from './format';
import { ExternalLink } from './ExternalLink';

export function VerdictBanner({ evaluation }: { evaluation: Evaluation }) {
  const { level, reasons, counts } = evaluation.verdict;
  const text = VERDICT_TEXT[level];
  return (
    <section className={`verdict verdict--${level}`} aria-label={`Verdict: ${text.label}, ${text.title}`}>
      <div className="verdict-icon" aria-hidden="true">
        {text.icon}
      </div>
      <div className="verdict-body">
        <div className="verdict-title">
          <span className="verdict-label">{text.label}</span> {text.title}
        </div>
        <ul className="plain">
          {reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
        <div className="row">
          <span className="pill pill--blocker">{count(counts.blocker, 'blocker')}</span>
          <span className="pill pill--warning">{count(counts.warning, 'warning')}</span>
          <span className="pill pill--info">{counts.info} info</span>
        </div>
      </div>
    </section>
  );
}

function Metric({ label, value, hint }: { label: string; value: number | null; hint: string }) {
  return (
    <div className="card metric">
      <div className="muted">{label}</div>
      <div className="metric-value">{percent(value)}</div>
      <div className="small muted">{value === null ? 'Not enough data' : hint}</div>
    </div>
  );
}

export function Metrics({ evaluation }: { evaluation: Evaluation }) {
  const m = evaluation.verdict.metrics;
  return (
    <div className="metrics">
      <Metric label="Done items with code" value={m.itemToCodeCoverage} hint="Done stories, tasks and bugs with a linked pull request" />
      <Metric label="Merged code in production" value={m.mergedToDeployedCoverage} hint="Merged pull requests deployed to production" />
      <Metric label="Requirements covered" value={m.requirementToItemCoverage} hint="Requirement pages with a work item in this release" />
    </div>
  );
}

const FILTERS: ('all' | Severity)[] = ['all', 'blocker', 'warning', 'info'];

/** Optional write actions on gaps (all made as the viewing user). */
export interface GapActions {
  /** Comment on every affected issue; returns a one-line summary. */
  notify(): Promise<string>;
  /** Create a ticket that fixes one gap; returns its key and URL. */
  createFix(gap: Gap): Promise<{ key: string; url?: string; note?: string }>;
}

export function GapList({ evaluation, actions }: { evaluation: Evaluation; actions?: GapActions }) {
  const [filter, setFilter] = useState<'all' | Severity>('all');
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [notifyState, setNotifyState] = useState<'idle' | 'confirm' | 'busy'>('idle');
  const [notice, setNotice] = useState<string | null>(null);
  const [fixes, setFixes] = useState<Record<string, { busy?: boolean; key?: string; url?: string; error?: string }>>({});
  const notifiable = evaluation.gaps.filter((g) => g.severity !== 'info').length;

  const notify = async () => {
    if (!actions) return;
    if (notifyState === 'idle') return setNotifyState('confirm');
    setNotifyState('busy');
    try {
      setNotice(await actions.notify());
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
    } finally {
      setNotifyState('idle');
    }
  };

  const createFix = async (gap: Gap) => {
    if (!actions) return;
    setFixes((f) => ({ ...f, [gap.id]: { busy: true } }));
    try {
      const r = await actions.createFix(gap);
      setFixes((f) => ({ ...f, [gap.id]: { key: r.key, url: r.url, error: r.note } }));
    } catch (e) {
      setFixes((f) => ({ ...f, [gap.id]: { error: e instanceof Error ? e.message : String(e) } }));
    }
  };
  const gaps = filter === 'all' ? evaluation.gaps : evaluation.gaps.filter((g) => g.severity === filter);
  const groups = groupByRule(gaps);

  return (
    <section className="card" aria-labelledby="gaps-title">
      <div className="row spread">
        <h2 id="gaps-title">Gaps ({evaluation.gaps.length})</h2>
        <div className="row">
        {actions && notifiable > 0 && (
          <button className="button" onClick={notify} disabled={notifyState === 'busy'} title="Posts one Jira comment per affected issue, mentioning its assignee">
            {notifyState === 'busy' ? 'Notifying…' : notifyState === 'confirm' ? 'Post comments on the affected issues?' : 'Notify owners'}
          </button>
        )}
        <label className="row small">
          Show
          <select value={filter} onChange={(e) => setFilter(e.target.value as 'all' | Severity)}>
            {FILTERS.map((f) => (
              <option key={f} value={f}>
                {f === 'all' ? 'All severities' : `${SEVERITY_TEXT[f]}s`}
              </option>
            ))}
          </select>
        </label>
        </div>
      </div>
      {notice && (
        <p className="small" role="status">
          {notice}
        </p>
      )}
      {groups.length === 0 && (
        <p className="muted">{evaluation.gaps.length === 0 ? 'Every check that could run on this release passed.' : 'No gaps at this severity.'}</p>
      )}
      {groups.map((group) => {
        const open = !closed.has(group.ruleId);
        const worst = group.gaps[0]!.severity;
        return (
          <div key={group.ruleId} className="gap-group">
            <button
              className="gap-group-head"
              aria-expanded={open}
              onClick={() => {
                const next = new Set(closed);
                if (open) next.add(group.ruleId);
                else next.delete(group.ruleId);
                setClosed(next);
              }}
            >
              <span className={`pill pill--${worst}`}>{SEVERITY_TEXT[worst]}</span>
              <strong>{RULE_TITLES[group.ruleId]}</strong>
              <span className="muted">
                ({group.gaps.length}) · {group.ruleId}
              </span>
              <span className="chevron" aria-hidden="true">
                {open ? '▾' : '▸'}
              </span>
            </button>
            {open && (
              <ul className="plain gap-items">
                {group.gaps.map((gap) => (
                  <li key={gap.id} className="gap">
                    <div>
                      <span className={`pill pill--${gap.severity}`}>{SEVERITY_TEXT[gap.severity]}</span> <strong>{gap.title}</strong>
                      {gap.approximate && <span className="pill pill--info">Checked by time</span>}
                    </div>
                    <div className="small">{gap.detail}</div>
                    {actions && (
                      <div className="row small">
                        {fixes[gap.id]?.key ? (
                          <span className="ok">
                            Fix ticket{' '}
                            {fixes[gap.id]!.url ? (
                              <ExternalLink href={fixes[gap.id]!.url!}>
                                {fixes[gap.id]!.key} ↗
                              </ExternalLink>
                            ) : (
                              fixes[gap.id]!.key
                            )}
                          </span>
                        ) : (
                          <button className="button button--small" onClick={() => createFix(gap)} disabled={fixes[gap.id]?.busy}>
                            {fixes[gap.id]?.busy ? 'Creating…' : 'Create fix ticket'}
                          </button>
                        )}
                        {fixes[gap.id]?.error && <span className="error">{fixes[gap.id]!.error}</span>}
                      </div>
                    )}
                    <div className="row small">
                      {gap.evidence.map((ref) =>
                        ref.url ? (
                          <ExternalLink key={`${ref.type}:${ref.id}`} href={ref.url}>
                            {ref.label} ↗
                          </ExternalLink>
                        ) : (
                          <span key={`${ref.type}:${ref.id}`}>{ref.label}</span>
                        ),
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
      {evaluation.skippedRules.length > 0 && (
        <details className="skipped">
          <summary>{count(evaluation.skippedRules.length, 'check')} could not run</summary>
          <ul className="plain small">
            {evaluation.skippedRules.map((s) => (
              <li key={s.ruleId}>
                {s.ruleId} {RULE_TITLES[s.ruleId]}: {s.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

export function SourceLine({ bundle }: { bundle: EvidenceBundle }) {
  return (
    <p className="small muted source-line">
      <span className={`pill ${bundle.source === 'mixed' ? 'pill--ok' : 'pill--info'}`}>
        {bundle.source === 'mixed' ? 'Jira + Teamwork Graph' : 'Jira only'}
      </span>{' '}
      {count(bundle.workItems.length, 'work item')}, {count(bundle.pullRequests.length, 'pull request')},{' '}
      {count(bundle.deployments.length, 'deployment')}.
    </p>
  );
}
