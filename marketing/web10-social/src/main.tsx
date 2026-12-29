import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, useLocation } from 'react-router-dom';
// Self-hosted fonts (design.md §5) — never Google Fonts CDN.
import '@fontsource-variable/inter/standard.css';
import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/manrope';
import './index.css';
import App from './App';
import { getThemeStore } from './lib/theme';
import { installNodeTheme } from './lib/nodeTheme';
import { installSocialSettingsCache } from './lib/socialSettings';
import { installTelemetry, trackPageview, trackNodePageview, reportNodeError, trackProductSession } from './lib/analytics';
import { configureHlsGateOrigins } from '@web10/discover';
import { GATE_ALLOWED_ORIGINS } from './lib/origins';

// Opt-in same-site cookie gate (DEMO2): empty by default (no-op in prod/dev).
configureHlsGateOrigins(GATE_ALLOWED_ORIGINS);

// D103: PostHog only, enabled through runtime node configuration.
getThemeStore();
installSocialSettingsCache();
installNodeTheme();
installTelemetry();

// D56: first-party beacon to the node (persistent, in ClickHouse). Content-free.
window.addEventListener('error', (e) => reportNodeError(e.message, { source: e.filename, line: e.lineno, column: e.colno }));
window.addEventListener('unhandledrejection', (e) => reportNodeError((e.reason as any)?.message || String(e.reason)));

// D72: the PWA service worker — the keystone that makes the app installable
// (the browser only fires beforeinstallprompt for a functioning SW). Prod
// only: a dev-server SW would cache the app and fight HMR. The SW is the
// app shell only — never user content (pwa.md).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/serviceWorker.js')
      .then((reg) => console.log('[pwa] service worker registered:', reg.scope))
      .catch((err) => console.error('[pwa] service worker registration failed:', err));
  });
}

function AnalyticsTracker() {
  const location = useLocation();
  useEffect(() => {
    trackPageview(location.pathname);
    trackNodePageview(location.pathname);
    trackProductSession();
    const visible = () => trackProductSession();
    document.addEventListener('visibilitychange', visible);
    return () => document.removeEventListener('visibilitychange', visible);
  }, [location.pathname]);
  return null;
}

const root = createRoot(document.getElementById('root')!);
root.render(
  <StrictMode>
    <BrowserRouter>
      <AnalyticsTracker />
      <App />
    </BrowserRouter>
  </StrictMode>,
);
