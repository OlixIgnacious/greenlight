import { describe, expect, it } from 'vitest';
import type { Decision, DecisionKind } from '../src/domain/decision';
import { DEFAULT_GOVERNANCE, initialApproval } from '../src/domain/governance';
import { buildPortfolio, departmentsOf, NO_DEPARTMENT, type PortfolioProject, type VerdictRecord } from '../src/domain/portfolio';
import type { VerdictLevel } from '../src/domain/types';

const NOW = '2026-12-01T12:00:00.000Z';

const projects: PortfolioProject[] = [
  { key: 'GL', name: 'Checkout Web', category: 'Commerce' },
  { key: 'PAY', name: 'Payments', category: 'Commerce' },
  { key: 'OPS', name: 'Platform Ops', category: 'Platform' },
  { key: 'MISC', name: 'Misc' },
];

const verdict = (projectKey: string, releaseId: string, level: VerdictLevel, checkedAt = '2026-12-01T09:00:00.000Z'): VerdictRecord => ({
  projectKey,
  releaseId,
  releaseName: releaseId,
  released: false,
  level,
  counts: { blocker: level === 'red' ? 1 : 0, warning: 0, info: 0 },
  metrics: { itemToCodeCoverage: null, mergedToDeployedCoverage: null, requirementToItemCoverage: null },
  checkedAt,
});

function decision(projectKey: string, releaseId: string, kind: DecisionKind, level: VerdictLevel, decidedAt: string, over: Partial<Decision> = {}): Decision {
  return {
    id: `${releaseId}:${decidedAt}`,
    projectKey,
    releaseId,
    releaseName: releaseId,
    decision: kind,
    reason: 'r',
    verdictAtTime: {
      level,
      reasons: [],
      counts: { blocker: 0, warning: 0, info: 0 },
      metrics: { itemToCodeCoverage: null, mergedToDeployedCoverage: null, requirementToItemCoverage: null },
    },
    gapIdsAtTime: [],
    contradictedVerdict: false,
    decidedBy: 'alice',
    decidedAt,
    outcome: { status: 'pending', signals: [] },
    approval: initialApproval(kind, level, DEFAULT_GOVERNANCE),
    ...over,
  };
}

const upcoming = [
  { projectKey: 'GL', releaseId: 'gl-24', name: '2.4.0', releaseDate: '2026-12-05' },
  { projectKey: 'PAY', releaseId: 'pay-1', name: '1.0', releaseDate: '2026-11-28' },
  { projectKey: 'OPS', releaseId: 'ops-9', name: 'Q1', releaseDate: '2027-03-01' },
  { projectKey: 'MISC', releaseId: 'misc-1', name: 'Someday' },
  { projectKey: 'HIDDEN', releaseId: 'h-1', name: 'Secret', releaseDate: '2026-12-02' },
];

const decisions = [
  decision('GL', 'gl-24', 'go', 'red', '2026-11-30T10:00:00.000Z'), // pending approval
  decision('GL', 'gl-22', 'go', 'red', '2026-11-01T10:00:00.000Z', { approval: { status: 'approved', requiredBecause: 'x' }, outcome: { status: 'bad', signals: [] } }),
  decision('PAY', 'pay-0', 'go', 'green', '2026-10-01T10:00:00.000Z', { outcome: { status: 'good', signals: [] } }),
  decision('HIDDEN', 'h-0', 'go', 'green', '2026-10-01T10:00:00.000Z'),
];

const verdicts = [verdict('GL', 'gl-24', 'red'), verdict('PAY', 'pay-1', 'amber', '2026-11-25T09:00:00.000Z'), verdict('HIDDEN', 'h-1', 'red')];

describe('overview portfolio', () => {
  const p = buildPortfolio({ projects, upcoming, verdicts, decisions, now: NOW });

  it('lists upcoming releases the viewer can see, soonest first, undated last', () => {
    expect(p.rows.map((r) => `${r.project.key} ${r.release.name}`)).toEqual(['PAY 1.0', 'GL 2.4.0', 'OPS Q1', 'MISC Someday']);
    expect(p.rows[0]).toMatchObject({ department: 'Commerce', dueInDays: -3 });
    expect(p.rows[3]!.department).toBe(NO_DEPARTMENT);
  });

  it('joins the last verdict (marking old ones) and the newest decision with its approval state', () => {
    const gl = p.rows.find((r) => r.project.key === 'GL')!;
    expect(gl.verdict).toMatchObject({ level: 'red', stale: false });
    expect(gl.decision).toMatchObject({ kind: 'go', approval: 'pending', shipAllowed: false });
    expect(p.rows.find((r) => r.project.key === 'PAY')!.verdict).toMatchObject({ level: 'amber', stale: true });
  });

  it('summarises verdicts, overdue releases, missing decisions and pending approvals', () => {
    expect(p.summary).toEqual({ releases: 4, green: 0, amber: 1, red: 1, unchecked: 2, overdue: 1, noDecision: 3, pendingApprovals: 1 });
    expect(p.pendingApprovals.map((d) => d.releaseId)).toEqual(['gl-24']);
  });

  it('counts only approved Red overrides from the last 90 days', () => {
    expect(p.recentOverrides.map((d) => d.releaseId)).toEqual(['gl-22']);
  });

  it('scores departments and their projects, and never leaks projects the viewer cannot see', () => {
    expect(p.departments.map((d) => d.department)).toEqual(['Commerce', 'Platform', NO_DEPARTMENT]);
    const commerce = p.departments[0]!;
    expect(commerce.projects.map((x) => x.project.key)).toEqual(['GL', 'PAY']);
    expect(commerce.calibration.overrides).toMatchObject({ total: 1, bad: 1 });
    expect(commerce).toMatchObject({ upcoming: 2, red: 1 });
    expect(JSON.stringify(p)).not.toContain('HIDDEN');
  });

  it('filters by department and by how far ahead to look', () => {
    const platform = buildPortfolio({ projects, upcoming, verdicts, decisions, now: NOW, department: 'Platform' });
    expect(platform.rows.map((r) => r.project.key)).toEqual(['OPS']);
    expect(platform.pendingApprovals).toEqual([]);
    const soon = buildPortfolio({ projects, upcoming, verdicts, decisions, now: NOW, horizonDays: 30 });
    expect(soon.rows.map((r) => r.release.name)).toEqual(['1.0', '2.4.0', 'Someday']);
  });

  it('lists departments for the filter, named ones first', () => {
    expect(departmentsOf(projects)).toEqual(['Commerce', 'Platform', NO_DEPARTMENT]);
  });
});
