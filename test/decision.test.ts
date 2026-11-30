import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/domain/config';
import { buildDecision, contradicts, reasonRequired, snapshot, validateDecision } from '../src/domain/decision';
import { evaluate } from '../src/domain/evaluate';
import { MemoryStore, Repository } from '../src/storage/repository';
import { bundle, item, NOW } from './fixtures';

describe('decision validation (FR-5)', () => {
  it('requires a reason for Go with risk and No-go on any verdict', () => {
    for (const level of ['green', 'amber', 'red'] as const) {
      expect(reasonRequired('go_with_risk', level)).toBe(true);
      expect(reasonRequired('no_go', level)).toBe(true);
    }
  });

  it('requires a reason for Go only on a Red verdict', () => {
    expect(validateDecision({ decision: 'go', reason: '' }, 'green')).toEqual([]);
    expect(validateDecision({ decision: 'go', reason: '' }, 'amber')).toEqual([]);
    expect(validateDecision({ decision: 'go', reason: '  ' }, 'red')).toEqual([
      'Explain why you are shipping a release with a Red verdict.',
    ]);
    expect(validateDecision({ decision: 'go', reason: 'Hotfix needed today' }, 'red')).toEqual([]);
  });

  it('rejects unknown decisions and over-long reasons', () => {
    expect(validateDecision({ decision: 'maybe' as never, reason: 'x' }, 'green')).toHaveLength(1);
    expect(validateDecision({ decision: 'no_go', reason: 'x'.repeat(2001) }, 'green')).toEqual([
      'Keep the reason under 2000 characters.',
    ]);
  });

  it('marks Go on Red and No-go on Green as contradicting the verdict', () => {
    expect(contradicts('go', 'red')).toBe(true);
    expect(contradicts('no_go', 'green')).toBe(true);
    expect(contradicts('go_with_risk', 'red')).toBe(false);
    expect(contradicts('go', 'amber')).toBe(false);
  });
});

describe('buildDecision', () => {
  it('snapshots the verdict and gap ids and starts with a pending outcome', () => {
    const evaluation = evaluate(bundle({ workItems: [item('GL-1')] }), DEFAULT_CONFIG, NOW);
    const d = buildDecision({
      input: { decision: 'go', reason: '  ok  ' },
      projectKey: 'GL',
      releaseId: '10001',
      releaseName: '2.4.0',
      ...snapshot(evaluation),
      decidedBy: 'acc-1',
      now: NOW,
    });
    expect(d).toMatchObject({
      id: `10001:${NOW}`,
      reason: 'ok',
      gapIdsAtTime: ['G2:GL-1'],
      contradictedVerdict: false,
      outcome: { status: 'pending', signals: [] },
    });
    expect(d.verdictAtTime.level).toBe('green');
  });
});

describe('Repository', () => {
  const decision = (releaseId: string, decidedAt: string) =>
    buildDecision({
      input: { decision: 'no_go', reason: 'r' },
      projectKey: 'GL',
      releaseId,
      releaseName: 'x',
      verdictAtTime: {
        level: 'red',
        reasons: [],
        counts: { blocker: 1, warning: 0, info: 0 },
        metrics: { itemToCodeCoverage: null, mergedToDeployedCoverage: null, requirementToItemCoverage: null },
      },
      gapIdsAtTime: [],
      decidedBy: 'acc',
      now: decidedAt,
    });

  it('lists decisions per release and per project, newest first', async () => {
    const repo = new Repository(new MemoryStore());
    await repo.saveDecision(decision('1', '2026-12-01T10:00:00.000Z'));
    await repo.saveDecision(decision('1', '2026-12-02T10:00:00.000Z'));
    await repo.saveDecision(decision('2', '2026-12-03T10:00:00.000Z'));
    expect((await repo.listDecisions('GL', '1')).map((d) => d.decidedAt)).toEqual([
      '2026-12-02T10:00:00.000Z',
      '2026-12-01T10:00:00.000Z',
    ]);
    expect(await repo.listProjectDecisions('GL')).toHaveLength(3);
  });

  it('does not mix up release 1 with release 10 (prefix boundary)', async () => {
    const repo = new Repository(new MemoryStore());
    await repo.saveDecision(decision('10', '2026-12-01T10:00:00.000Z'));
    expect(await repo.listDecisions('GL', '1')).toEqual([]);
  });

  it('merges saved settings over defaults and can reset them', async () => {
    const repo = new Repository(new MemoryStore());
    expect(await repo.getSettings('GL')).toEqual(DEFAULT_CONFIG);
    await repo.saveSettings('GL', { ...DEFAULT_CONFIG, staleDays: 3 });
    expect((await repo.getSettings('GL')).staleDays).toBe(3);
    await repo.resetSettings('GL');
    expect(await repo.getSettings('GL')).toEqual(DEFAULT_CONFIG);
  });

  it('rejects keys that could break the key schema', async () => {
    const repo = new Repository(new MemoryStore());
    await expect(repo.listDecisions('GL:other', '1')).rejects.toThrow('Invalid project key');
    await expect(repo.getBaseline('1/2')).rejects.toThrow('Invalid release id');
  });
});
