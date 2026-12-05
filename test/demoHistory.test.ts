import { describe, expect, it } from 'vitest';
import { seedDemoHistory } from '../src/demo/demoHistory';
import { MemoryStore, Repository } from '../src/storage/repository';

const NOW = '2026-12-01T12:00:00.000Z';

function fakeJira(versionNames: string[]) {
  const versions = versionNames.map((name, i) => ({ id: String(100 + i), name, releaseDate: '2026-11-20' }));
  const searches: string[] = [];
  const jiraGet = async (path: string) => {
    if (path.includes('/versions')) return versions;
    searches.push(decodeURIComponent(path));
    return { issues: [{ key: 'GL-15' }, { key: 'GL-16' }] };
  };
  return { jiraGet, searches };
}

describe('seedDemoHistory (demo-project data)', () => {
  it('writes labelled, backdated decisions and a seeded freeze, once', async () => {
    const repo = new Repository(new MemoryStore());
    const { jiraGet, searches } = fakeJira(['2.0.0', '2.1.0', '2.2.0', '2.4.0']);
    const args = { repo, jiraGet, projectKey: 'GL', accountId: 'acc', now: NOW };

    const first = await seedDemoHistory(args);
    expect(first).toMatchObject({ decisionsWritten: ['2.0.0', '2.1.0', '2.2.0'], baseline: 'frozen with 2 items', missingVersions: [] });
    const decisions = await repo.listProjectDecisions('GL');
    expect(decisions.every((d) => d.seeded && d.decidedAt === '2026-11-19T15:00:00.000Z')).toBe(true);
    expect(decisions.find((d) => d.releaseName === '2.2.0')).toMatchObject({ decision: 'go', contradictedVerdict: true });
    expect(searches[0]).toContain('NOT IN ("gl-seed-240-10", "gl-seed-240-11", "gl-seed-240-12")');
    expect(await repo.getBaseline('103')).toMatchObject({ seeded: true, workItemKeys: ['GL-15', 'GL-16'] });

    const second = await seedDemoHistory(args);
    expect(second).toMatchObject({ decisionsWritten: [], skipped: ['2.0.0', '2.1.0', '2.2.0'], baseline: 'already frozen' });
    expect(await repo.listProjectDecisions('GL')).toHaveLength(3);
  });

  it('reports versions that are missing (seed-jira not run)', async () => {
    const repo = new Repository(new MemoryStore());
    const { jiraGet } = fakeJira(['2.2.0']);
    const result = await seedDemoHistory({ repo, jiraGet, projectKey: 'GL', accountId: 'acc', now: NOW });
    expect(result.missingVersions).toEqual(['2.0.0', '2.1.0', '2.4.0']);
  });
});

describe('clearReleaseState', () => {
  it('removes seeded decisions, freezes and verdicts, and keeps settings', async () => {
    const repo = new Repository(new MemoryStore());
    const { jiraGet } = fakeJira(['2.0.0', '2.1.0', '2.2.0', '2.3.0', '2.4.0']);
    await seedDemoHistory({ repo, jiraGet, projectKey: 'GL', accountId: 'acc-1', now: NOW });
    await repo.saveSettings('GL', { ...(await repo.getSettings('GL')), staleDays: 3 });
    await repo.saveVerdict({ projectKey: 'GL', releaseId: '104' } as never);
    expect(await repo.listProjectDecisions('GL')).toHaveLength(3);
    expect(await repo.getBaseline('104')).toBeDefined();

    const removed = await repo.clearReleaseState('GL', ['100', '101', '102', '103', '104']);

    expect(removed).toBe(3);
    expect(await repo.listProjectDecisions('GL')).toHaveLength(0);
    expect(await repo.getBaseline('104')).toBeUndefined();
    expect(await repo.listVerdicts()).toHaveLength(0);
    expect((await repo.getSettings('GL')).staleDays).toBe(3);
  });
});
