/** Verdict banner, coverage metrics and gap list (FR-2, FR-3). */
import React, { useState } from 'react';
import type { EvidenceBundle, Evaluation, Severity } from '../../../src/domain/types';
import { count, groupByRule, percent, RULE_TITLES, SEVERITY_TEXT, VERDICT_TEXT } from './format';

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

export function GapList({ evaluation }: { evaluation: Evaluation }) {
  const [filter, setFilter] = useState<'all' | Severity>('all');
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const gaps = filter === 'all' ? evaluation.gaps : evaluation.gaps.filter((g) => g.severity === filter);
  const groups = groupByRule(gaps);

  return (
    <section className="card" aria-labelledby="gaps-title">
      <div className="row spread">
        <h2 id="gaps-title">Gaps ({evaluation.gaps.length})</h2>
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
                    <div className="row small">
                      {gap.evidence.map((ref) =>
                        ref.url ? (
                          <a key={`${ref.type}:${ref.id}`} href={ref.url} target="_blank" rel="noreferrer">
                            {ref.label} ↗
                          </a>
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
