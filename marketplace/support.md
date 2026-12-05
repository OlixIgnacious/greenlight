# Greenlight support

**Support:** open an issue at https://github.com/OlixIgnacious/greenlight/issues
**Security issues:** open an issue at https://github.com/OlixIgnacious/greenlight/issues asking for a private contact, without any details of the problem (please do not post vulnerability details publicly)
**Documentation:** https://github.com/OlixIgnacious/greenlight#readme

## Getting help

Email us with:
- your Atlassian site URL (for example `your-company.atlassian.net`)
- the project and release you were checking
- what you expected and what you saw, with a screenshot if possible
- any error message shown by the app

**Never send passwords or API tokens.**

We aim to reply within 2 business days. This is a goal, not a guaranteed service level.

## Common questions

**The code checks (G2–G4) are skipped and metrics show "n/a".**
No pull requests or deployments are linked to the release's work items. To enable these checks:
1. Connect GitHub, Bitbucket or GitLab to Jira.
2. Include issue keys in branch names, pull request titles or commit messages.

Production deployments come from your CI's deployment events.

**A requirement page is reported as missing (G1), but it is implemented.**
Add a link to the page (a web link or Confluence link) on a work item in the release. Greenlight counts a requirement as covered when a work item in the release links to it.

**Greenlight's own comment made an issue look recently updated.**
It doesn't. Greenlight records its own updates and ignores them when checking for stale work (G6).

**Who can change the rules?**
Project and Jira administrators, in **Space settings → Apps → Greenlight**.

**Does Greenlight send data outside Atlassian?**
No. See the [privacy policy](privacy-policy.md).

**Large releases.**
Greenlight checks the first 500 work items in a release and shows a banner when there are more.

## Feature requests

Open an issue at https://github.com/OlixIgnacious/greenlight/issues with "Feature request" in the title.
