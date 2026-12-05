# Marketplace listing: Greenlight for Jira

This is the copy and assets for the Atlassian Marketplace listing form. Before submitting, fill in the placeholders in square brackets in all files in this folder:
- `[Vendor name]`
- `[support email]`
- `[security email]`
- `[website]`
- `[governing law]`
- `[effective date]`

Check each field against the character limits shown in the listing form.

## Basics

| Field | Value |
|---|---|
| App name | Greenlight: Release Readiness for Jira |
| Short name | Greenlight |
| Tagline | Know if a release is safe to ship, record the call, and learn if it was right. |
| Products | Jira (Confluence optional, for requirement pages) |
| Hosting | Cloud, Forge, Runs on Atlassian (no egress) |
| Categories | Project management, Software development, Release management |
| Keywords | release readiness, go/no-go, release management, deployment, ship decision, scope creep, dependencies, Teamwork Graph, Rovo |
| Pricing | [Free / paid: decide before submission. Paid needs licensing enabled in the manifest.] |

## Summary

Greenlight turns a Jira release into a Red, Amber or Green verdict from connected evidence: work items, pull requests, production deployments, cross-team blockers, requirement pages and scope changes. Record a Go / No-go decision with its reason, and Greenlight checks after release whether the call was right.

## Highlights

Each highlight has a title, a short summary, a 1840×900 image and a 580×330 cropped image (in `assets/`).

### 1. Know if a release is safe to ship
Image: `assets/highlight-1-1840x900.png`, cropped `assets/highlight-1-580x330.png`

Seven deterministic rules check your release against Jira, code, deployments and requirements and give a Red, Amber or Green verdict. Every claim links to its source, and the evidence graph shows exactly where the risk is.

### 2. Close the gaps before you ship
Image: `assets/highlight-2-1840x900.png`, cropped `assets/highlight-2-580x330.png`

See unimplemented requirements, merged code that never reached production, blockers owned by other teams, and scope added after the freeze. Notify the owners or create a linked fix ticket in one click.

### 3. Learn which ship calls were right
Image: `assets/highlight-3-1840x900.png`, cropped `assets/highlight-3-580x330.png`

Record Go, Go with risk or No-go with a reason. After release, Greenlight watches for new bugs, incidents and failed deployments, and shows how often your decisions on each verdict turned out well.

## Additional screenshots

| Image | Caption |
|---|---|
| `assets/screenshot-issue-panel-1840x900.png` | The release verdict and the gaps that involve this work item, right in the issue view. |
| `assets/screenshot-rovo-agent-1840x900.png` | Ask the Greenlight Rovo agent whether a release or epic is safe to ship. |
| `assets/screenshot-jira-only-1840x900.png` | Useful from day one: with no code tool connected, Greenlight runs its Jira checks and says which checks it skipped. |

## Logo and banner

| Asset | File |
|---|---|
| Logo, 144×144 | `assets/logo-144.png` |
| Banner, 1120×548 | `assets/banner-1120x548.png` |
| Banner, 560×274 | `assets/banner-560x274.png` |

The SVG sources and the image build script are in `assets/src/`. Rebuild the images with `python3 marketplace/assets/src/build_images.py`.

## Description ("More details")

**Every release ends with the same question: can we ship?** The answer usually comes from a go/no-go meeting, a checklist, and an hour of clicking through Jira, your code host, CI and Confluence. Nobody checks afterwards whether the call was right.

Greenlight answers the question from evidence and closes the loop.

**A verdict you can audit.** Seven rules check every release:
- requirement pages that no work item implements
- done work with no pull request
- merged code that is not in production
- pull requests still open on done items
- blockers owned by other teams
- stale work
- scope added after the freeze

The same data always gives the same verdict, and AI never decides it.

**Evidence, not opinions.** Each gap links to its issue, pull request, deployment or requirement page. The evidence graph shows other teams' blockers → work items → pull requests → production deployments.

**Decisions with memory.** Record Go, Go with risk or No-go. Greenlight saves the verdict and gaps at that moment. A reason is required when you overrule a Red verdict.

**Approvals for risky calls.** Choose who may decide. Require a second person to approve shipping against a Red verdict; until then, the decision doesn't count and your pipeline won't ship.

**One page for leadership.** The Greenlight overview, also available as a Jira dashboard gadget, shows every upcoming release across your projects, grouped by department:
- verdicts
- which team is blocking which
- decisions waiting for approval
- what shipped recently and how it went
- whether each department's ship calls are improving quarter by quarter

**Outcomes and calibration.** After release, new bugs, incidents and failed or rolled-back deployments mark a decision bad; a clean outcome window marks it good. The History tab shows how often decisions on each verdict went well.

**Works where you work:**
- a project page
- an issue panel, which also warns when an issue is blocking another team's release
- a Rovo agent and MCP tools
- a decision write-back to Jira, so your deploy pipeline can check the decision before it ships

**Honest about missing data.** No code tool connected? Greenlight runs its Jira checks and tells you which checks it skipped, instead of reporting false gaps.

**Private by design.** Greenlight runs entirely on Atlassian (Forge, no egress, no external AI). It reads data as the viewing user, so it respects their Jira permissions. It stores only ids, keys, timestamps, settings and decision reasons.

## Links

| Field | Value |
|---|---|
| Documentation | https://github.com/OlixIgnacious/greenlight#readme (public only once the repository is public) |
| Privacy policy | https://github.com/OlixIgnacious/greenlight/blob/main/marketplace/privacy-policy.md (public only once the repository is public) |
| End user terms (EULA) | https://github.com/OlixIgnacious/greenlight/blob/main/marketplace/eula.md (public only once the repository is public) |
| Support | https://github.com/OlixIgnacious/greenlight/blob/main/marketplace/support.md or `[support email]` |
| Security contact | `[security email]` |

The repository is currently private, so these links work only after it is made public (or the pages are hosted elsewhere, for example GitHub Pages). Marketplace needs them publicly reachable.

## Privacy and security tab

The answers are in [security-privacy.md](security-privacy.md).

## Before you submit

- [x] Deploy to the production environment and install from it (done 2026-12-05).
- [x] Move `@forge/bridge` and `@forge/react` from `-next` pre-releases to stable versions (7.4.0 and 12.6.0).
- [x] Replace the issue panel's sample icon with the Greenlight logo. (The dashboard gadget thumbnail must be an absolute URL: point it at the hosted logo once the public site exists.)
- [ ] Decide on pricing; for a paid app, enable licensing and check the license in the app.
- [x] Implement personal data reporting for stored account ids (see `security-privacy.md`).
- [ ] Confirm with Atlassian that apps using the Teamwork Graph API (Preview) can be listed.
- [x] Confirm the daily outcome trigger runs (production run on 2026-12-05: 0 errors). Check `forge logs` after the first weekly privacy run too.
- [ ] Fill in all placeholders and host the legal pages publicly.
- [ ] Create the Marketplace partner (vendor) profile.
