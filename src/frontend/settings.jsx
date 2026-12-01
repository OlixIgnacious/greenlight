/**
 * Greenlight settings (FR-10): rule configuration per project. Shown in the
 * project's settings (only project admins can open it); the resolver checks
 * the admin permission again before saving and validates every value.
 *
 * Plain controlled fields: UI Kit's useForm has no way to load saved values
 * into the form after it renders.
 */
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  HelperMessage,
  Inline,
  Label,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  Textfield,
  xcss,
} from '@forge/react';
import { invoke, view } from '@forge/bridge';

const toForm = (c) => ({
  staleDays: String(c.staleDays),
  warningThreshold: String(c.warningThreshold),
  codeItemTypes: c.codeItemTypes.join(', '),
  productionEnvNames: c.productionEnvNames.join(', '),
  scopeCreepPercent: String(Math.round(c.scopeCreepBlockerRatio * 100)),
  requirementLabel: c.requirementLabel,
  outcomeWindowDays: String(c.outcomeWindowDays),
});

const list = (s) =>
  String(s)
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

const fromForm = (f) => ({
  staleDays: Number(f.staleDays),
  warningThreshold: Number(f.warningThreshold),
  codeItemTypes: list(f.codeItemTypes),
  productionEnvNames: list(f.productionEnvNames),
  scopeCreepBlockerRatio: Number(f.scopeCreepPercent) / 100,
  requirementLabel: String(f.requirementLabel).trim(),
  outcomeWindowDays: Number(f.outcomeWindowDays),
});

const FIELDS = [
  { name: 'staleDays', label: 'Stale after (days)', help: 'An unfinished item with no update for longer than this is stale (G6); an in-progress item without code is flagged (G2b).' },
  { name: 'warningThreshold', label: 'Warnings before Amber', help: 'With no blockers, this many warnings turn the verdict Amber.' },
  { name: 'codeItemTypes', label: 'Issue types that need code', help: 'Comma-separated. Done items of these types without a pull request are flagged (G2).' },
  { name: 'productionEnvNames', label: 'Production environment names', help: 'Comma-separated. Deployments to these environments count as production (G3).' },
  { name: 'scopeCreepPercent', label: 'Scope creep blocker (%)', help: 'Adding more than this share of the frozen scope makes G7 a blocker instead of a warning.' },
  { name: 'outcomeWindowDays', label: 'Outcome window (days)', help: 'After a release ships, a ship decision counts as good if no new bugs, incidents or failed deployments appear for this many days.' },
  { name: 'requirementLabel', label: 'Requirements category', help: 'Requirement pages for G1 are a release’s Related work links in this category, plus (if Greenlight is installed in Confluence) pages labelled with this category and the release, e.g. requirements + release-2-4-0. Each must be linked from at least one work item in the release.' },
];

const fieldBox = xcss({ maxWidth: '480px' });

const App = () => {
  const [projectKey, setProjectKey] = useState(null);
  const [state, setState] = useState({ status: 'loading' });
  const [form, setForm] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const ctx = await view.getContext();
      const key = ctx.extension?.project?.key;
      setProjectKey(key);
      const result = await invoke('getSettings', { projectKey: key });
      setForm(toForm(result.config));
      setState({ status: 'ready', canEdit: result.canEdit, isDev: ctx.environmentType === 'DEVELOPMENT' });
    })().catch((e) => setState({ status: 'error', message: String(e?.message || e) }));
  }, []);

  // DEMO DATA (development environment only): see src/demo/demoHistory.ts.
  const seedDemo = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const r = await invoke('seedDemoHistory', { projectKey });
      const parts = [
        r.decisionsWritten.length ? `Wrote seeded decisions for ${r.decisionsWritten.join(', ')}.` : 'No new decisions written.',
        r.skipped.length ? `Already seeded: ${r.skipped.join(', ')}.` : '',
        `2.4.0 scope: ${r.baseline}.`,
        `Outcomes updated: ${r.outcomesUpdated}.`,
        r.missingVersions.length ? `Missing versions (run scripts/seed-jira.mjs): ${r.missingVersions.join(', ')}.` : '',
      ];
      setNotice({ ok: r.missingVersions.length === 0, text: parts.filter(Boolean).join(' ') });
    } catch (e) {
      setNotice({ ok: false, text: String(e?.message || e) });
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await invoke('saveSettings', { projectKey, config: fromForm(form) });
      setNotice(
        result.ok
          ? { ok: true, text: 'Settings saved. Refresh Greenlight to apply them.' }
          : { ok: false, text: result.problems.join(' ') },
      );
    } catch (e) {
      setNotice({ ok: false, text: String(e?.message || e) });
    } finally {
      setBusy(false);
    }
  };

  const restore = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await invoke('resetSettings', { projectKey });
      setForm(toForm(result.config));
      setNotice({ ok: true, text: 'Defaults restored.' });
    } catch (e) {
      setNotice({ ok: false, text: String(e?.message || e) });
    } finally {
      setBusy(false);
    }
  };

  if (state.status === 'loading') return <Spinner label="Loading settings" />;
  if (state.status === 'error') {
    return (
      <SectionMessage appearance="error" title="Settings could not load">
        <Text>{state.message}</Text>
      </SectionMessage>
    );
  }

  return (
    <Stack space="space.200">
      <Text>Rules Greenlight uses to judge releases in this project. The verdict is always computed from these rules, never by AI.</Text>
      {!state.canEdit && (
        <SectionMessage appearance="information" title="Read only">
          <Text>Only project administrators can change these settings.</Text>
        </SectionMessage>
      )}
      {notice && (
        <SectionMessage appearance={notice.ok ? 'success' : 'error'}>
          <Text>{notice.text}</Text>
        </SectionMessage>
      )}
      {FIELDS.map((f) => (
        <Box key={f.name} xcss={fieldBox}>
          <Stack space="space.050">
            <Label labelFor={`gl-${f.name}`}>{f.label}</Label>
            <Textfield
              id={`gl-${f.name}`}
              value={form[f.name]}
              isDisabled={!state.canEdit || busy}
              onChange={(e) => setForm({ ...form, [f.name]: e.target.value })}
            />
            <HelperMessage>{f.help}</HelperMessage>
          </Stack>
        </Box>
      ))}
      {state.canEdit && state.isDev && (
        <SectionMessage appearance="discovery" title="Demo data (development environment only)">
          <Stack space="space.100">
            <Text>
              Loads labelled past ship decisions for releases 2.0.0, 2.1.0 and 2.2.0 and a backdated scope freeze for 2.4.0, for the demo.
              Outcomes are then computed from real Jira data. Needs the demo projects from scripts/seed-jira.mjs. Not available in production
              installs.
            </Text>
            <Inline>
              <Button onClick={seedDemo} isDisabled={busy}>
                Load demo history
              </Button>
            </Inline>
          </Stack>
        </SectionMessage>
      )}
      {state.canEdit && (
        <ButtonGroup>
          <Button appearance="primary" onClick={save} isDisabled={busy}>
            Save
          </Button>
          <Button appearance="subtle" onClick={restore} isDisabled={busy}>
            Restore defaults
          </Button>
        </ButtonGroup>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
