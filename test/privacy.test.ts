import { describe, expect, it } from 'vitest';
import { buildDecision } from '../src/domain/decision';
import { DEFAULT_GOVERNANCE } from '../src/domain/governance';
import { collectAccounts, ERASED_ACCOUNT, MIN_CYCLE_MS, runPersonalDataReport } from '../src/services/privacy';
import { MemoryStore, Repository } from '../src/storage/repository';

const NOW = '2026-12-10T10:00:00.000Z';

async function seededRepo() {
  const repo = new Repository(new MemoryStore());
  const decide = (decidedBy: string, decidedAt: string, reviewedBy?: string) => {
    const d = buildDecision({
      input: { decision: 'go', reason: 'ok' },
      projectKey: 'GL',
      releaseId: '104',
      releaseName: '2.4.0',
      verdictAtTime: { level: 'green', reasons: [], counts: { blocker: 0, warning: 0, info: 0 }, metrics: { itemToCodeCoverage: 1, mergedToDeployedCoverage: 1, requirementToItemCoverage: null } },
      gapIdsAtTime: [],
      decidedBy,
      now: decidedAt,
    });
    if (reviewedBy) d.approval = { status: 'approved', requiredBecause: 'test', reviewedBy, reviewedAt: decidedAt };
    return d;
  };
  await repo.saveDecision(decide('alice', '2026-11-01T00:00:00.000Z', 'bob'));
  await repo.saveDecision(decide('alice', '2026-11-05T00:00:00.000Z'));
  await repo.saveBaseline({ releaseId: '104', frozenAt: '2026-11-03T00:00:00.000Z', frozenBy: 'carol', workItemKeys: [] });
  await repo.saveGovernance('GL', { ...DEFAULT_GOVERNANCE, deciders: ['alice', 'dave'], approvers: ['bob', 'carol'] });
  return repo;
}

describe('personal data reporting', () => {
  it('collects each account once, with the oldest time it was obtained', async () => {
    const repo = await seededRepo();
    const accounts = collectAccounts(await repo.listAllDecisions(), await repo.listBaselines(), await repo.listGovernance(), NOW);
    const byId = Object.fromEntries(accounts.map((a) => [a.accountId, a.updatedAt]));
    expect(Object.keys(byId).sort()).toEqual(['alice', 'bob', 'carol', 'dave']);
    expect(byId.alice).toBe('2026-11-01T00:00:00.000Z');
    expect(byId.carol).toBe('2026-11-03T00:00:00.000Z'); // the freeze, older than "now" from the list
    expect(byId.dave).toBe(NOW); // only in a list: no timestamp, reported as fetched now
  });

  it('skips ids Atlassian says are invalid to report', () => {
    const accounts = collectAccounts([], [], { GL: { ...DEFAULT_GOVERNANCE, deciders: ['unknown', 'bad id!', ERASED_ACCOUNT, 'ok-1'] } }, NOW);
    expect(accounts.map((a) => a.accountId)).toEqual(['ok-1']);
  });

  it('erases closed accounts everywhere and keeps the rest', async () => {
    const repo = await seededRepo();
    const result = await runPersonalDataReport({
      repo,
      now: NOW,
      report: async () => [
        { accountId: 'alice', status: 'closed' },
        { accountId: 'carol', status: 'closed' },
        { accountId: 'bob', status: 'updated' },
      ],
    });
    expect(result).toMatchObject({ skipped: false, reported: 4, closed: 2 });

    const decisions = await repo.listAllDecisions();
    expect(decisions.every((d) => d.decidedBy === ERASED_ACCOUNT)).toBe(true);
    expect(decisions.find((d) => d.approval)?.approval?.reviewedBy).toBe('bob'); // "updated" needs no action
    expect((await repo.listBaselines())[0]!.frozenBy).toBe(ERASED_ACCOUNT);
    const governance = (await repo.listGovernance()).GL!;
    expect(governance.deciders).toEqual(['dave']);
    expect(governance.approvers).toEqual(['bob']);
  });

  it('does not report again within the cycle, and does after it', async () => {
    const repo = await seededRepo();
    let calls = 0;
    const report = async () => {
      calls += 1;
      return [];
    };
    await runPersonalDataReport({ repo, report, now: NOW });
    const soon = new Date(Date.parse(NOW) + MIN_CYCLE_MS - 60_000).toISOString();
    expect((await runPersonalDataReport({ repo, report, now: soon })).skipped).toBe(true);
    const later = new Date(Date.parse(NOW) + MIN_CYCLE_MS + 60_000).toISOString();
    expect((await runPersonalDataReport({ repo, report, now: later })).skipped).toBe(false);
    expect(calls).toBe(2);
  });
});
