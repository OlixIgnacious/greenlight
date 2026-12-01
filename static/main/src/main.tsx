import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { view } from '@forge/bridge';
import { App } from './App';
import { Gadget } from './Gadget';
import { Overview } from './Overview';
import './styles.css';

// Load Atlassian design tokens (light/dark) into this iframe so the page matches Jira.
view.theme.enable().catch(() => undefined);

/** One Custom UI bundle serves three modules: the project page, the overview (global page) and the dashboard gadget. */
function Root() {
  const [moduleKey, setModuleKey] = useState<string | null>(null);
  useEffect(() => {
    view
      .getContext()
      .then((c) => setModuleKey(c.moduleKey))
      .catch(() => setModuleKey('greenlight-project-page'));
  }, []);
  if (!moduleKey) return null;
  if (moduleKey === 'greenlight-overview') return <Overview />;
  if (moduleKey === 'greenlight-gadget') return <Gadget />;
  return <App />;
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
