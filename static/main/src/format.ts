/** Display helpers (plain text; color is never the only signal). */
import type { Gap, RuleId, Severity, VerdictLevel } from '../../../src/domain/types';

export const VERDICT_TEXT: Record<VerdictLevel, { title: string; label: string; icon: string }> = {
  red: { title: 'Not safe to ship', label: 'RED', icon: '✕' },
  amber: { title: 'Ship with care', label: 'AMBER', icon: '!' },
  green: { title: 'Ready to ship', label: 'GREEN', icon: '✓' },
};

export const SEVERITY_TEXT: Record<Severity, string> = { blocker: 'Blocker', warning: 'Warning', info: 'Info' };

export const RULE_TITLES: Record<RuleId, string> = {
  G1: 'Requirements without a work item',
  G2: 'Done items without code',
  G2b: 'In-progress items without code',
  G3: 'Merged code not in production',
  G4: 'Done items with an open or declined pull request',
  G5: 'Blocked by another team',
  G6: 'Stale items',
  G7: 'Scope changes after the freeze',
};

export function count(n: number, singular: string, plural = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

export function percent(value: number | null): string {
  return value === null ? 'n/a' : `${Math.round(value * 100)}%`;
}

export function shortTime(iso: string): string {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return sameDay ? `today ${time}` : `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} ${time}`;
}

export function groupByRule(gaps: Gap[]): { ruleId: RuleId; gaps: Gap[] }[] {
  const groups: { ruleId: RuleId; gaps: Gap[] }[] = [];
  for (const gap of gaps) {
    let group = groups.find((g) => g.ruleId === gap.ruleId);
    if (!group) groups.push((group = { ruleId: gap.ruleId, gaps: [] }));
    group.gaps.push(gap);
  }
  return groups;
}

/** Shorten long labels for graph nodes; the full text stays in the title/aria-label. */
export function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
