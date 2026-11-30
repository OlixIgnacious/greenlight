# Greenlight

Answers "Is this release safe to ship?" from connected context (Jira + Atlassian Teamwork Graph), records the Go / No-go decision, and later checks whether the decision was right.

Built with Atlassian Forge for Codegeist 2026. Requirements: `../GREENLIGHT_REQUIREMENTS.md`. Plan: `../GREENLIGHT_PLAN.md`.

## Layout

```
src/domain/     pure TypeScript: types, rule config, rules G1–G7, verdict, metrics (no Forge imports)
src/frontend/   Forge UI (project page)
src/resolvers/  Forge resolvers (thin)
test/           Vitest unit tests for the domain
docs/           DECISIONS.md, GRAPH_QUERIES.md
```

## Develop

The Forge CLI needs Node 22 or 24.

```bash
npm install
npm run check      # typecheck + lint + tests
forge lint
forge deploy --non-interactive -e development
```

Teamwork Graph queries must be registered once per app; see `docs/GRAPH_QUERIES.md`.

## Demo data

Seeded, not hardcoded: the app code is generic.

```bash
cp .env.example .env              # fill in your site, email and Atlassian API token
node scripts/seed-jira.mjs        # projects GL + PAY, versions 2.2.0/2.3.0/2.4.0, ~29 issues
node scripts/seed-github.mjs      # branches, PRs and production deployments in the demo repo
```

Expected: 2.3.0 is Green; 2.4.0 is Red (done items without code, merged code not deployed, an open PR on a done item, a blocker from the PAY team).
