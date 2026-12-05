#!/usr/bin/env node
/**
 * Deploy-pipeline gate: exits 0 when the release's current Greenlight
 * decision allows shipping (Go or Go with risk, approved if approval was
 * needed), 1 otherwise (No-go, waiting for or refused approval, or no
 * decision recorded yet). Greenlight writes the decision to the Jira project
 * property `greenlight.decision.<versionId>` whenever someone records one.
 *
 * Usage:  node scripts/check-ship.mjs <PROJECT_KEY> <VERSION_NAME>
 *   e.g.  node scripts/check-ship.mjs GL 2.4.0
 * Env:    JIRA_SITE, JIRA_EMAIL, JIRA_API_TOKEN (or greenlight/.env)
 *         In GitHub Actions, put them in repository secrets.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const envFile = join(dirname(fileURLToPath(import.meta.url)), '..', '.env');
for (const line of existsSync(envFile) ? readFileSync(envFile, 'utf8').split('\n') : []) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, '');
}
const [projectKey, versionName] = process.argv.slice(2);
const { JIRA_SITE, JIRA_EMAIL, JIRA_API_TOKEN } = process.env;
if (!projectKey || !versionName || !JIRA_SITE || !JIRA_EMAIL || !JIRA_API_TOKEN) {
  console.error('Usage: node scripts/check-ship.mjs <PROJECT_KEY> <VERSION_NAME>  (needs JIRA_SITE, JIRA_EMAIL, JIRA_API_TOKEN)');
  process.exit(2);
}
const base = JIRA_SITE.replace(/\/$/, '');
const headers = { Authorization: 'Basic ' + Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64'), Accept: 'application/json' };

const versionsRes = await fetch(`${base}/rest/api/3/project/${encodeURIComponent(projectKey)}/versions`, { headers });
if (!versionsRes.ok) {
  console.error(`Could not read versions of ${projectKey} (${versionsRes.status}).`);
  process.exit(2);
}
const version = (await versionsRes.json()).find((v) => v.name === versionName);
if (!version) {
  console.error(`No version "${versionName}" in ${projectKey}.`);
  process.exit(2);
}

const propRes = await fetch(`${base}/rest/api/3/project/${encodeURIComponent(projectKey)}/properties/greenlight.decision.${version.id}`, { headers });
if (propRes.status === 404) {
  console.log(`✗ ${projectKey} ${versionName}: no Greenlight decision recorded. Record Go / No-go on the Greenlight page first.`);
  process.exit(1);
}
if (!propRes.ok) {
  console.error(`Could not read the Greenlight decision (${propRes.status}).`);
  process.exit(2);
}
const d = (await propRes.json()).value;
// A demo reset leaves a "cleared" marker (the app cannot delete properties without an extra scope):
// treat it, or any value without a decision, like a missing property.
if (!d || d.cleared || !d.decision) {
  console.log(`✗ ${projectKey} ${versionName}: no Greenlight decision recorded. Record Go / No-go on the Greenlight page first.`);
  process.exit(1);
}
const label = { go: 'Go', go_with_risk: 'Go with risk', no_go: 'No-go' }[d.decision] ?? d.decision;
const approval = { pending: ', waiting for approval', approved: ', approved', rejected: ', approval rejected' }[d.approval] ?? '';
const line = `${projectKey} ${versionName}: ${label}${approval} (verdict ${d.verdict.toUpperCase()}, ${d.blockers} blockers, ${d.warnings} warnings), decided ${d.decidedAt}${d.reason ? ` — "${d.reason}"` : ''}`;
if (d.shipAllowed) {
  console.log(`✓ ${line}`);
  process.exit(0);
}
console.log(`✗ ${line}`);
process.exit(1);
