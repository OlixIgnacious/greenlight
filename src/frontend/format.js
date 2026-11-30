/** Small display helpers for the readiness page (no Forge imports). */

export const VERDICT_DISPLAY = {
  red: { appearance: 'error', title: 'Red: not safe to ship', lozenge: 'removed', label: 'RED' },
  amber: { appearance: 'warning', title: 'Amber: ship with care', lozenge: 'moved', label: 'AMBER' },
  green: { appearance: 'success', title: 'Green: ready to ship', lozenge: 'success', label: 'GREEN' },
};

export const SEVERITY_DISPLAY = {
  blocker: { lozenge: 'removed', label: 'BLOCKER' },
  warning: { lozenge: 'moved', label: 'WARNING' },
  info: { lozenge: 'default', label: 'INFO' },
};

export const RULE_TITLES = {
  G1: 'Requirements without a work item',
  G2: 'Done items without code',
  G2b: 'In-progress items without code',
  G3: 'Merged code not in production',
  G4: 'Done items with an open or declined pull request',
  G5: 'Blocked by another team',
  G6: 'Stale items',
  G7: 'Scope changes after the freeze',
};

/** count(1, 'item') -> "1 item", count(2, 'item') -> "2 items". */
export function count(n, singular) {
  return `${n} ${n === 1 ? singular : `${singular}s`}`;
}

/** 0.5 -> "50%", null -> "n/a". */
export function percent(value) {
  return value === null || value === undefined ? 'n/a' : `${Math.round(value * 100)}%`;
}

/** ISO time -> "14:05" (today) or "1 Dec, 14:05". */
export function shortTime(iso) {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return sameDay ? time : `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${time}`;
}

/** Group gaps by rule, keeping the evaluation's sort order. */
export function groupByRule(gaps) {
  const groups = [];
  for (const gap of gaps) {
    let group = groups.find((g) => g.ruleId === gap.ruleId);
    if (!group) {
      group = { ruleId: gap.ruleId, gaps: [] };
      groups.push(group);
    }
    group.gaps.push(gap);
  }
  return groups;
}
