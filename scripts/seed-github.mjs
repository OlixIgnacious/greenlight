#!/usr/bin/env node
/**
 * Seeds the code side of the Greenlight demo in the GitHub repo connected to
 * Jira (default OlixIgnacious/greenlight-demo): one branch + PR per coded
 * issue, using the issue key so GitHub for Atlassian links it.
 *
 *   merged           -> PR merged; the repo's Deploy workflow ships it to production
 *   merged-no-deploy -> PR title has [no-deploy]; merged, never deployed (G3)
 *   open             -> PR left open (G4)
 *
 * Merges happen one at a time, waiting for each deployment to finish, so each
 * deployment carries only that PR's commits. [no-deploy] merges run last, so
 * no later deployment ships their code by accident.
 *
 * Usage: node scripts/seed-github.mjs [owner/repo]
 * Needs: the gh CLI logged in, git, and scripts/.seed-state.json from seed-jira.mjs.
 * Idempotent: skips PRs that already exist for a branch.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ISSUES } from './seed-data.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = process.argv[2] || 'OlixIgnacious/greenlight-demo';
const statePath = join(here, '.seed-state.json');
if (!existsSync(statePath)) {
  console.error('Run scripts/seed-jira.mjs first (it writes scripts/.seed-state.json).');
  process.exit(1);
}
const { keys } = JSON.parse(readFileSync(statePath, 'utf8'));

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

const work = mkdtempSync(join(tmpdir(), 'greenlight-seed-'));
const dir = join(work, 'repo');
run('gh', ['repo', 'clone', repo, dir]);
const git = (...args) => run('git', ['-C', dir, ...args]);

/** Wait until no Deploy workflow run is queued or in progress. */
async function waitForDeploys() {
  for (let i = 0; i < 60; i++) {
    const out = run('gh', ['run', 'list', '--repo', repo, '--workflow', 'Deploy', '--limit', '5', '--json', 'status']);
    if (JSON.parse(out).every((r) => r.status === 'completed')) return;
    await sleep(5000);
  }
  console.warn('Timed out waiting for deployments; continuing.');
}

const coded = ISSUES.filter((s) => s.code);
const order = [
  ...coded.filter((s) => s.code === 'merged'),
  ...coded.filter((s) => s.code === 'open'),
  ...coded.filter((s) => s.code === 'merged-no-deploy'),
];

for (const spec of order) {
  const key = keys[spec.id];
  if (!key) throw new Error(`No Jira key for ${spec.id}; re-run seed-jira.mjs`);
  const branch = `${key}-${slug(spec.summary)}`;
  const title = `${key} ${spec.summary}${spec.code === 'merged-no-deploy' ? ' [no-deploy]' : ''}`;

  const existing = JSON.parse(
    run('gh', ['pr', 'list', '--repo', repo, '--head', branch, '--state', 'all', '--json', 'number,state']),
  );
  if (existing.length > 0) {
    console.log(`skip  ${key} (PR #${existing[0].number} ${existing[0].state.toLowerCase()})`);
    continue;
  }

  git('checkout', '-q', 'main');
  git('pull', '-q');
  git('checkout', '-q', '-b', branch);
  mkdirSync(join(dir, 'src', 'features'), { recursive: true });
  writeFileSync(
    join(dir, 'src', 'features', `${key.toLowerCase()}.js`),
    `// ${key}: ${spec.summary}\nexport const feature = ${JSON.stringify(slug(spec.summary))};\n`,
  );
  git('add', '.');
  git('commit', '-q', '-m', `${key} ${spec.summary}`);
  git('push', '-q', '-u', 'origin', branch);
  const url = run('gh', ['pr', 'create', '--repo', repo, '--head', branch, '--base', 'main', '--title', title, '--body', `Demo change for ${key} (seeded for Greenlight).`]);

  if (spec.code === 'open') {
    console.log(`open  ${key}  ${url}`);
    continue;
  }
  await waitForDeploys();
  run('gh', ['pr', 'merge', url, '--merge', '--subject', title]);
  console.log(`merge ${key}  ${url}${spec.code === 'merged-no-deploy' ? '  (not deployed)' : ''}`);
  await sleep(8000); // let the Deploy run start before the next merge
}
await waitForDeploys();
console.log('\nDone. Jira shows the PRs and deployments a minute or two later.');
