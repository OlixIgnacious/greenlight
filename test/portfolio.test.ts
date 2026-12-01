import { describe, expect, it } from 'vitest';
import type { Decision, DecisionKind } from '../src/domain/decision';
import { DEFAULT_GOVERNANCE, initialApproval } from '../src/domain/governance';
import {
  blockingProjects,
  buildPortfolio,
  departmentsOf,
  NO_DEPARTMENT,
  quarterlyTrend,
  type PortfolioProject,
  type VerdictRecord,
} from '../src/domain/portfolio';
import type { Gap } from '../src/domain/types';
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
    expect(p.summary).toMatchObject({ releases: 4, green: 0, amber: 1, red: 1, unchecked: 2, overdue: 1, noDecision: 3, pendingApprovals: 1 });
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

describe('cross-department blockers', () => {
  const g5 = (item: string, other: string): Gap => ({
    id: `G5:${item}:${other}`,
    ruleId: 'G5',
    severity: 'blocker',
    title: '',
    detail: '',
    workItemKeys: [item],
    evidence: [
      { type: 'workItem', id: item, label: item },
      { type: 'workItem', id: other, label: other },
    ],
  });

  it('takes blocking project keys from G5 gaps, ignoring the release\'s own project', () => {
    expect(blockingProjects({ gaps: [g5('GL-23', 'PAY-1'), g5('GL-24', 'PAY-7'), g5('GL-25', 'OPS-2'), g5('GL-26', 'GL-9')] }, 'GL')).toEqual([
      'OPS',
      'PAY',
    ]);
  });

  const blocked = [{ ...verdict('GL', 'gl-24', 'red'), blockedBy: ['PAY', 'SECRET'] }];

  it('shows who blocks each release and groups dependencies by the blocking project', () => {
    const p = buildPortfolio({ projects, upcoming, verdicts: blocked, decisions: [], now: NOW });
    const gl = p.rows.find((r) => r.project.key === 'GL')!;
    expect(gl.blockedBy).toEqual([
      { key: 'PAY', name: 'Payments', department: 'Commerce' },
      { key: 'SECRET' }, // not visible to the viewer: key only, no name or department
    ]);
    expect(p.dependencies.map((d) => [d.blocker.key, d.blocked.map((r) => r.release.name)])).toEqual([
      ['PAY', ['2.4.0']],
      ['SECRET', ['2.4.0']],
    ]);
    expect(p.summary.blockedByOthers).toBe(1);
    expect(p.departments.find((d) => d.department === 'Commerce')!.blocking).toBe(1);
  });

  it('keeps a dependency when either side is in the selected department, and lists the blocking department', () => {
    const projects2: PortfolioProject[] = [...projects.filter((x) => x.key !== 'PAY'), { key: 'PAY', name: 'Payments', category: 'Payments' }];
    const p = buildPortfolio({ projects: projects2, upcoming, verdicts: blocked, decisions: [], now: NOW, department: 'Payments' });
    expect(p.rows.map((r) => r.project.key)).toEqual(['PAY']);
    expect(p.dependencies.map((d) => d.blocker.key)).toEqual(['PAY']);
    expect(p.departments.map((d) => [d.department, d.blocking])).toEqual([['Payments', 1]]);
  });
});

describe('recently shipped', () => {
  const shipped = [
    { projectKey: 'GL', releaseId: 'gl-22', name: '2.2.0', releaseDate: '2026-11-20' },
    { projectKey: 'GL', releaseId: 'gl-21', name: '2.1.0', releaseDate: '2026-11-01' },
    { projectKey: 'PAY', releaseId: 'pay-0', name: '0.9', releaseDate: '2026-10-01' },
    { projectKey: 'OPS', releaseId: 'ops-1', name: 'old', releaseDate: '2026-01-01' },
    { projectKey: 'HIDDEN', releaseId: 'h-0', name: 'x', releaseDate: '2026-11-25' },
  ];

  it('lists releases shipped in the window, newest first, with the decision that took effect and its outcome', () => {
    const p = buildPortfolio({ projects, upcoming: [], shipped, verdicts: [], decisions, now: NOW });
    expect(p.recent.map((r) => [r.project.key, r.release.name, r.releasedDaysAgo, r.decision?.decision ?? null, r.outcome ?? null])).toEqual([
      ['GL', '2.2.0', 11, 'go', 'bad'],
      ['GL', '2.1.0', 30, null, null],
      ['PAY', '0.9', 61, 'go', 'good'],
    ]);
    expect(p.summary).toMatchObject({ shipped: 3, shippedWithoutDecision: 1, shippedBad: 1 });
  });

  it('flags a release whose only decision never took effect', () => {
    const pendingOnly = [decision('GL', 'gl-21', 'go', 'red', '2026-10-30T10:00:00.000Z')];
    const p = buildPortfolio({ projects, upcoming: [], shipped, verdicts: [], decisions: pendingOnly, now: NOW });
    expect(p.recent.find((r) => r.release.name === '2.1.0')).toMatchObject({ onlyUnapproved: true });
  });
});

describe('quarterly trend', () => {
  it('scores ship decisions per quarter by their latest effective decision', () => {
    const ds = [
      decision('GL', 'a', 'go', 'green', '2026-08-01T10:00:00.000Z', { outcome: { status: 'good', signals: [] } }),
      decision('GL', 'b', 'go', 'red', '2026-11-01T10:00:00.000Z', {
        approval: { status: 'approved', requiredBecause: 'x' },
        outcome: { status: 'bad', signals: [] },
      }),
      decision('GL', 'c', 'go_with_risk', 'amber', '2026-11-10T10:00:00.000Z', { outcome: { status: 'good', signals: [] } }),
      decision('GL', 'd', 'go', 'red', '2026-11-12T10:00:00.000Z'), // pending approval: never took effect
      decision('GL', 'e', 'no_go', 'red', '2026-11-13T10:00:00.000Z'),
    ];
    expect(quarterlyTrend(ds)).toEqual([
      { quarter: '2026 Q3', shipped: 1, good: 1, bad: 0, pending: 0, goodRate: 1, overrides: 0, overridesBad: 0 },
      { quarter: '2026 Q4', shipped: 2, good: 1, bad: 1, pending: 0, goodRate: 0.5, overrides: 1, overridesBad: 1 },
    ]);
  });
});
