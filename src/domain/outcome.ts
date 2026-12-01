/**
 * Outcome evaluation and calibration (FR-7, FR-8). Pure.
 *
 * A Go / Go-with-risk decision on a released version is judged by what
 * happened after the release date:
 *   - any signal (new bug, incident, failed or rolled-back production
 *     deployment) -> bad, as soon as it appears;
 *   - no signals once the evaluation window has closed -> good;
 *   - otherwise pending.
 * A No-go decision stays pending until the version ships, then is judged the
 * same way (informational: "would shipping earlier have hurt?").
 */
import type { Decision, OutcomeStatus, Signal } from './decision';
import { isEffective } from './governance';
import type { Release, VerdictLevel } from './types';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Signals are unique by type + ref, so repeated evaluations never duplicate them. */
export function signalKey(s: Signal): string {
  return `${s.type}:${s.ref}`;
}

/** Union of signals, keeping the first copy of each; sorted by time then key for stable output. */
export function mergeSignals(existing: Signal[], incoming: Signal[]): Signal[] {
  const byKey = new Map<string, Signal>();
  for (const s of [...existing, ...incoming]) if (!byKey.has(signalKey(s))) byKey.set(signalKey(s), s);
  return [...byKey.values()].sort((a, b) => a.at.localeCompare(b.at) || signalKey(a).localeCompare(signalKey(b)));
}

/** When the evaluation window starts: the release date, or the decision time if the version has none. */
export function windowStart(decision: Decision, release: Release): string {
  return release.releaseDate ? new Date(`${release.releaseDate}T00:00:00.000Z`).toISOString() : decision.decidedAt;
}

export function evaluateOutcome(
  decision: Decision,
  release: Release,
  signals: Signal[],
  now: string,
  windowDays: number,
): Decision['outcome'] {
  const merged = mergeSignals(decision.outcome.signals, signals);
  if (!release.released) return { status: 'pending', evaluatedAt: now, signals: merged };

  const start = windowStart(decision, release);
  const relevant = merged.filter((s) => Date.parse(s.at) >= Date.parse(start));
  let status: OutcomeStatus;
  if (relevant.length > 0) status = 'bad';
  else if (Date.parse(now) >= Date.parse(start) + windowDays * DAY_MS) status = 'good';
  else status = 'pending';
  return { status, evaluatedAt: now, signals: relevant };
}

/** Whether evaluation would change anything stored (avoids pointless writes). */
export function outcomeChanged(before: Decision['outcome'], after: Decision['outcome']): boolean {
  return (
    before.status !== after.status ||
    before.signals.length !== after.signals.length ||
    before.signals.some((s, i) => signalKey(s) !== signalKey(after.signals[i]!))
  );
}

export interface CalibrationRow {
  level: VerdictLevel;
  /** Ship decisions (Go / Go with risk) made on this verdict. */
  shipped: number;
  good: number;
  bad: number;
  pending: number;
  /** good / (good + bad), or null when nothing has been judged yet. */
  goodRate: number | null;
}

export interface Calibration {
  rows: CalibrationRow[];
  /** Go decisions made against a Red verdict, and how they turned out. */
  overrides: { total: number; good: number; bad: number; pending: number };
  noGo: number;
  total: number;
}

/**
 * Calibration summary: for each verdict level, how ship decisions turned out.
 * Uses each release's current (latest) decision only, so re-deciding a
 * release does not count it twice. Decisions still waiting for approval, or
 * refused it, never took effect, so they are left out.
 */
export function calibrate(decisions: Decision[]): Calibration {
  const latest = new Map<string, Decision>();
  for (const d of decisions.filter(isEffective)) {
    const key = `${d.projectKey}:${d.releaseId}`;
    const current = latest.get(key);
    if (!current || d.decidedAt > current.decidedAt) latest.set(key, d);
  }
  const current = [...latest.values()];
  const shipped = current.filter((d) => d.decision !== 'no_go');

  const rows: CalibrationRow[] = (['green', 'amber', 'red'] as VerdictLevel[]).map((level) => {
    const at = shipped.filter((d) => d.verdictAtTime.level === level);
    const good = at.filter((d) => d.outcome.status === 'good').length;
    const bad = at.filter((d) => d.outcome.status === 'bad').length;
    return { level, shipped: at.length, good, bad, pending: at.length - good - bad, goodRate: good + bad === 0 ? null : good / (good + bad) };
  });

  const overrides = shipped.filter((d) => d.decision === 'go' && d.verdictAtTime.level === 'red');
  return {
    rows,
    overrides: {
      total: overrides.length,
      good: overrides.filter((d) => d.outcome.status === 'good').length,
      bad: overrides.filter((d) => d.outcome.status === 'bad').length,
      pending: overrides.filter((d) => d.outcome.status === 'pending').length,
    },
    noGo: current.length - shipped.length,
    total: current.length,
  };
}
