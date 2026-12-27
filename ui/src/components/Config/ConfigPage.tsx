import React from 'react';
import axios from 'axios';
import AppShell from '../shared/AppShell';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { SecretInput } from '@/components/ui/secret-input';
import ContactDelivery from './ContactDelivery';
import BrandingThemeCard from './BrandingThemeCard';
import ProviderSetupLink, { TwilioCredentialHelp } from './ProviderSetupLink';
import { installNodeTheme } from '@/lib/nodeTheme';
import { isGateOrigin } from '../../config';
import { Lock, UserPlus, X, Check, Store, ChevronDown, Trash2 } from 'lucide-react';

function ToggleRow({ label, description, checked, onChange, testId }: {
  label: string; description: string; checked: boolean; onChange: () => void; testId: string;
}) {
  return (
    <div className="flex items-center justify-between border-b border-border py-3 last:border-b-0">
      <div>
        <div className="text-sm font-medium text-foreground">{label}</div>
        <div className="text-xs text-muted-foreground">{description}</div>
      </div>
      <label className="switch">
        <input type="checkbox" aria-label={label} checked={checked} onChange={onChange} data-testid={testId} />
        <span className="slider round"></span>
      </label>
    </div>
  );
}

function Field({ label, description, children }: { label: string; description?: string; children: React.ReactNode }) {
  return (
    <div>
      <Label className="mb-1 block text-muted-foreground">{label}</Label>
      {children}
      {description && <p className="mt-1 text-xs text-muted-foreground">{description}</p>}
    </div>
  );
}

function ConfigShell({ I, children }: { I: Record<string, any>; children: React.ReactNode }) {
  // pages here bring their own padded max-w-2xl containers, so render flush
  return (
    <AppShell I={I} padded={false}>
      {children}
    </AppShell>
  );
}

interface AdminApp {
  url: string;
  approved: boolean;
  name?: string;
  description?: string;
  icon_url?: string;
  registered_at?: string | null;
  review_state?: string;
  rating_average?: number | null;
  rating_count?: number;
}

function ConfigPage({ I }: { I: Record<string, any> }) {
  const [config, setConfig] = React.useState<Record<string, any> | null>(null);
  const [loadedConfig, setLoadedConfig] = React.useState<Record<string, any>>({});
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState(false);

  const [apps, setApps] = React.useState<AdminApp[]>([]);
  const [appsLoading, setAppsLoading] = React.useState(true);
  const [appsError, setAppsError] = React.useState<string | null>(null);
  const [appsMessage, setAppsMessage] = React.useState<string | null>(null);
  const [approvingUrl, setApprovingUrl] = React.useState<string | null>(null);
  const [clearingApps, setClearingApps] = React.useState(false);
  const [confirmClearUnapproved, setConfirmClearUnapproved] = React.useState(false);
  const [appsExpanded, setAppsExpanded] = React.useState(() =>
    new URLSearchParams(window.location.search).get('approvals') === 'open');

  React.useEffect(() => {
    const syncApprovals = () => setAppsExpanded(
      new URLSearchParams(window.location.search).get('approvals') === 'open');
    window.addEventListener('popstate', syncApprovals);
    return () => window.removeEventListener('popstate', syncApprovals);
  }, []);

  const toggleApprovals = () => {
    const expanded = !appsExpanded;
    const url = new URL(window.location.href);
    url.searchParams.set('mode', 'config');
    if (expanded) url.searchParams.set('approvals', 'open');
    else url.searchParams.delete('approvals');
    window.history.pushState(window.history.state, '', url);
    console.log('[auth-ui] App Store approvals disclosure', { expanded });
    setAppsExpanded(expanded);
  };

  const nodePost = async (path: string, body: Record<string, any>) => {
    const token = I.v3.state.token;
    const decoded = I.v3.readToken();
    const provider = decoded.provider;
    const protocol = window.location.protocol;
    // Port-aware: isolated e2e stacks (E2E_HTTP_PORT) serve *.localhost on a
    // non-80 port; the origin must carry the same port (mirrors v3ApiOrigin in
    // Interface.tsx). Empty on :80 — the default CI/dev port.
    const port = window.location.port ? `:${window.location.port}` : '';
    const targetUrl = `${protocol}//${provider}${port}${path}`;
    return axios.post(targetUrl, body, {
      headers: { "Content-Type": "application/json" },
      ...(isGateOrigin(targetUrl) ? { withCredentials: true } : {}),
    });
  };

  // /config/update takes TWO body models — `token: Token` (a nested object
  // carrying the JWT) and `update: ConfigUpdate` (the field changes). FastAPI
  // therefore expects { token: { token }, update: {...} }, NOT a flat
  // { token, ...fields }. This helper builds the correct shape so every save
  // path (main Save + Admins) persists instead of 422ing.
  const configUpdate = (fields: Record<string, any>) =>
    nodePost("/config/update", { token: { token: I.v3.state.token }, update: fields });

  const loadConfig = async () => {
    try {
      const resp = await nodePost("/config", { token: I.v3.state.token });
      setConfig(resp.data);
      setLoadedConfig({ ...resp.data });
    } catch (e: any) {
      setError(e.response?.data?.detail || "Failed to load config. Are you an admin?");
    } finally {
      setLoading(false);
    }
  };

  const loadApps = async () => {
    setAppsLoading(true);
    setAppsError(null);
    try {
      const resp = await nodePost("/v3/apps/admin", { token: I.v3.state.token });
      setApps(resp.data?.apps ?? []);
    } catch (e: any) {
      setAppsError(e.response?.data?.detail || "Failed to load registered apps.");
    } finally {
      setAppsLoading(false);
    }
  };

  React.useEffect(() => {
    if (I.isAdmin) {
      loadConfig();
      loadApps();
    } else {
      setLoading(false);
      setAppsLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [I.isAdmin]);

  const [newAdmin, setNewAdmin] = React.useState("");
  const admins: string[] = config?.admins || [];

  const saveAdmins = async (next: string[]) => {
    setSaving(true);
    setError(null);
    try {
      await configUpdate({ admins: next });
      setConfig(prev => ({ ...prev, admins: next }));
      setLoadedConfig(prev => ({ ...prev, admins: next }));
    } catch (e: any) {
      setError(e.response?.data?.detail || "Failed to update admins");
    } finally {
      setSaving(false);
    }
  };

  const addAdmin = () => {
    const name = newAdmin.trim();
    if (!name || admins.includes(name)) return;
    saveAdmins([...admins, name]);
    setNewAdmin("");
  };

  const removeAdmin = (name: string) => saveAdmins(admins.filter(a => a !== name));

  const updateField = (key: string, value: any) => {
    setConfig(prev => ({ ...prev, [key]: value }));
    setSaved(false);
  };

  // Only send fields that actually changed from the loaded snapshot.
  // Keeps the payload to real edits — unchanged values (including the
  // billing fields this form no longer shows) stay off the wire, so a save
  // can never clobber a field the operator didn't touch.
  const saveConfig = async () => {
    setSaving(true);
    setError(null);
    try {
      const update: Record<string, any> = {};
      for (const key of Object.keys(config || {})) {
        if (key === "admins") continue; // admins saved via the Admins card
        const next = (config as any)[key];
        const prev = loadedConfig[key];
        if (JSON.stringify(next) === JSON.stringify(prev)) continue;
        update[key] = next;
      }
      await configUpdate(update);
      setLoadedConfig({ ...config });
      if (
        'brand_text' in update ||
        'logo_light' in update ||
        'logo_dark' in update ||
        'brand_favicon' in update ||
        'brand_tagline' in update ||
        'brand_banner' in update ||
        'brand_banner_link' in update ||
        'brand_banner_cta' in update ||
        'brand_nav_labels' in update ||
        'theme_light' in update ||
        'theme_dark' in update ||
        'theme_fonts' in update
      ) {
        installNodeTheme(Date.now());
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (e: any) {
      setError(e.response?.data?.detail || "Failed to save config");
    } finally {
      setSaving(false);
    }
  };

  const setApproval = async (url: string, approved: boolean) => {
    setApprovingUrl(url);
    setAppsError(null);
    setAppsMessage(null);
    try {
      await nodePost("/v3/apps/approve", { token: I.v3.state.token, url, approved });
      setApps(prev => prev.map(a => a.url === url ? { ...a, approved } : a));
      setConfirmClearUnapproved(false);
    } catch (e: any) {
      setAppsError(e.response?.data?.detail || "Failed to update approval.");
    } finally {
      setApprovingUrl(null);
    }
  };

  const clearUnapproved = async (targetUrl?: string) => {
    if (targetUrl) {
      setApprovingUrl(targetUrl);
    } else {
      setClearingApps(true);
    }
    setAppsError(null);
    setAppsMessage(null);
    try {
      const payload = targetUrl
        ? { token: I.v3.state.token, url: targetUrl }
        : { token: I.v3.state.token };
      const resp = await nodePost("/v3/apps/clear-unapproved", payload);
      const cleared = Number(resp.data?.cleared ?? (targetUrl ? 1 : pendingCount));
      console.log('[auth-ui] cleared unapproved apps', { scope: targetUrl ? 'single' : 'all', cleared });
      if (targetUrl) {
        setApps(prev => prev.filter(a => a.url !== targetUrl));
        setAppsMessage(cleared > 0 ? "Cleared unapproved request. It will re-request next time the app is used." : "No unapproved request found to clear.");
      } else {
        setApps(prev => prev.filter(a => a.approved));
        setConfirmClearUnapproved(false);
        setAppsMessage(`Cleared ${cleared} unapproved ${cleared === 1 ? "app" : "apps"}. Active apps will re-request next time they are used.`);
      }
    } catch (e: any) {
      setAppsError(e.response?.data?.detail || "Failed to clear unapproved apps.");
    } finally {
      if (targetUrl) {
        setApprovingUrl(null);
      } else {
        setClearingApps(false);
      }
    }
  };

  // Not an admin — a calm, explanatory gate, not a red error.
  if (!I.isAdmin) {
    return (
      <ConfigShell I={I}>
        <div className="mx-auto max-w-2xl p-4 sm:p-6">
          <div
            className="flex flex-col items-center rounded-lg border border-dashed border-border bg-card/40 px-6 py-16 text-center"
            data-testid="config-admins-only"
          >
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-brand-muted">
              <Lock className="h-6 w-6 text-brand-300" strokeWidth={1.5} />
            </div>
            <h2 className="font-display text-lg font-semibold text-foreground">Admins only</h2>
            <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">
              Node Configuration controls the whole node — signing, billing, and
              access policy. Only this node's admins can view or change it. Ask an
              admin to add your account.
            </p>
          </div>
        </div>
      </ConfigShell>
    );
  }

  if (loading) {
    return (
      <ConfigShell I={I}>
        <div className="mx-auto max-w-2xl space-y-4 p-4 sm:p-6" data-testid="config-page-loading">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      </ConfigShell>
    );
  }

  if (error && !config) {
    return (
      <ConfigShell I={I}>
        <div className="mx-auto max-w-2xl p-4 sm:p-6">
          <div
            className="rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground"
            data-testid="config-page-error"
          >
            {error}
          </div>
        </div>
      </ConfigShell>
    );
  }

  const pendingCount = apps.filter(a => !a.approved).length;

  return (
    <ConfigShell I={I}>
      <div className="mx-auto max-w-2xl p-4 sm:p-6" data-testid="config-page">
        <div className="mb-6 flex items-center justify-between">
          <h1 className="font-display text-2xl font-bold text-foreground">Node Configuration</h1>
          <div className="flex items-center gap-3">
            {saved && <span className="text-sm text-success" data-testid="config-saved-indicator">Saved</span>}
            <Button onClick={saveConfig} disabled={saving} data-testid="config-save-button">
              {saving ? "Saving…" : "Save Changes"}
            </Button>
          </div>
        </div>

        {error && (
          <div className="mb-4 rounded bg-danger-muted p-3 text-sm text-danger" data-testid="config-save-error">{error}</div>
        )}

        <div className="space-y-6">
          <Card data-testid="config-admins-card">
            <CardHeader>
              <CardTitle>Admins</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-xs text-muted-foreground">
                Accounts that can view and change this node's configuration.
              </p>
              <div className="space-y-2">
                {admins.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No admins configured.</p>
                ) : (
                  admins.map((name) => (
                    <div
                      key={name}
                      className="flex items-center justify-between rounded-sm border border-border bg-elevated px-3 py-2"
                    >
                      <span className="font-mono text-sm text-foreground">{name}</span>
                      <button
                        type="button"
                        onClick={() => removeAdmin(name)}
                        disabled={saving || admins.length === 1}
                        aria-label={`Remove admin ${name}`}
                        title={admins.length === 1 ? "A node must keep at least one admin" : `Remove ${name}`}
                        className="rounded p-1 text-muted-foreground transition-colors hover:bg-danger-muted hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
                        data-testid={`config-admin-remove-${name}`}
                      >
                        <X className="h-4 w-4" strokeWidth={1.5} />
                      </button>
                    </div>
                  ))
                )}
              </div>
              <div className="flex gap-2">
                <Input
                  value={newAdmin}
                  onChange={(e) => setNewAdmin(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && addAdmin()}
                  placeholder="username to grant admin"
                  aria-label="New admin username"
                  data-testid="config-admin-add-input"
                />
                <Button onClick={addAdmin} disabled={saving || !newAdmin.trim()} data-testid="config-admin-add-button">
                  <UserPlus className="mr-1.5 h-4 w-4" strokeWidth={1.5} />
                  Add
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card data-testid="config-appstore-card">
            <CardHeader>
              <CardTitle>
              <button
                type="button"
                onClick={toggleApprovals}
                aria-expanded={appsExpanded}
                aria-controls="config-appstore-content"
                className="flex min-h-11 w-full items-center gap-2 rounded-sm text-left transition-colors hover:text-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                data-testid="config-appstore-toggle"
              >
                <Store className="h-4 w-4 shrink-0 text-brand-300" strokeWidth={1.5} />
                <span className="min-w-0 flex-1">App Store Approvals</span>
                <ChevronDown aria-hidden="true" className={`h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none ${appsExpanded ? 'rotate-180' : ''}`} strokeWidth={1.5} />
              </button>
              </CardTitle>
              <p className="text-xs text-muted-foreground" role="status">
                {appsLoading ? 'Loading apps…' : appsError ? 'Could not load apps. Expand for details.' : pendingCount > 0 ? (
                  <span className="font-medium text-warning">{pendingCount} pending {pendingCount === 1 ? 'app' : 'apps'}</span>
                ) : 'No pending apps'}
              </p>
            </CardHeader>
            <CardContent id="config-appstore-content" className="space-y-4" hidden={!appsExpanded}>
              <p className="text-xs text-muted-foreground">
                Any app can register on the node — but it stays hidden from the
                public App Store until you approve it. {pendingCount > 0 && (
                  <span className="font-medium text-warning">
                    {pendingCount} pending {pendingCount === 1 ? "app" : "apps"}.
                  </span>
                )}
              </p>

              {appsError && (
                <div className="rounded bg-danger-muted p-3 text-sm text-danger" data-testid="config-apps-error">
                  {appsError}
                </div>
              )}

              {appsMessage && (
                <div className="rounded border border-border bg-elevated p-3 text-xs text-muted-foreground" role="status" data-testid="config-apps-message">
                  {appsMessage}
                </div>
              )}

              {!appsLoading && pendingCount > 0 && (
                <div className="flex flex-col gap-2 rounded-sm border border-border bg-card/60 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                  {confirmClearUnapproved ? (
                    <>
                      <p className="min-w-0 text-xs text-foreground">
                        Clear {pendingCount} unapproved {pendingCount === 1 ? "app" : "apps"}? Approved apps stay, and active apps will re-request next time they are used.
                      </p>
                      <div className="flex shrink-0 items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={clearingApps}
                          onClick={() => setConfirmClearUnapproved(false)}
                          data-testid="config-apps-clear-cancel"
                        >
                          Cancel
                        </Button>
                        <Button
                          variant="destructive"
                          size="sm"
                          disabled={clearingApps}
                          onClick={() => clearUnapproved()}
                          data-testid="config-apps-clear-confirm"
                        >
                          <Trash2 className="mr-1 h-3.5 w-3.5" strokeWidth={1.5} />
                          {clearingApps ? "Clearing…" : `Clear ${pendingCount}`}
                        </Button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="min-w-0 text-xs text-muted-foreground">
                        Remove stale pending requests. Apps re-request automatically next time they are opened.
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={clearingApps || approvingUrl !== null}
                        onClick={() => {
                          setAppsMessage(null);
                          setConfirmClearUnapproved(true);
                        }}
                        data-testid="config-apps-clear-button"
                      >
                        <Trash2 className="mr-1 h-3.5 w-3.5" strokeWidth={1.5} />
                        Clear unapproved ({pendingCount})
                      </Button>
                    </>
                  )}
                </div>
              )}

              {appsLoading ? (
                <Skeleton className="h-20 w-full" />
              ) : apps.length === 0 ? (
                <p className="text-sm text-muted-foreground">No apps registered yet.</p>
              ) : (
                <div className="space-y-2" data-testid="config-apps-list">
                  {apps.map((app) => (
                    <div
                      key={app.url}
                      className="flex flex-col gap-2 rounded-sm border border-border bg-elevated px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
                      data-testid={`config-app-row-${app.url}`}
                    >
                      <div className="min-w-0">
                        <div className="break-all font-mono text-sm text-foreground">
                          {app.name || app.url}
                        </div>
                        {(app.name || app.rating_count) ? (
                          <div className="break-all text-xs text-muted-foreground">
                            {app.name ? app.url : ''}
                            {app.name && app.rating_count ? ' · ' : ''}
                            {app.rating_count ? `${app.rating_average}★ (${app.rating_count})` : ''}
                          </div>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center justify-end gap-2">
                        {app.approved ? (
                          <>
                            <span className="text-xs text-success" data-testid={`config-app-status-${app.url}`}>
                              Approved
                            </span>
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={approvingUrl === app.url || clearingApps}
                              onClick={() => setApproval(app.url, false)}
                              data-testid={`config-app-unapprove-${app.url}`}
                            >
                              Unapprove
                            </Button>
                          </>
                        ) : (
                          <>
                            <span className="text-xs text-warning" data-testid={`config-app-status-${app.url}`}>
                              Pending
                            </span>
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={approvingUrl === app.url || clearingApps}
                              onClick={() => clearUnapproved(app.url)}
                              aria-label={`Clear ${app.url}`}
                              data-testid={`config-app-clear-${app.url}`}
                            >
                              <Trash2 className="mr-1 h-3.5 w-3.5" strokeWidth={1.5} />
                              Clear
                            </Button>
                            <Button
                              variant="brand"
                              size="sm"
                              disabled={approvingUrl === app.url || clearingApps}
                              onClick={() => setApproval(app.url, true)}
                              data-testid={`config-app-approve-${app.url}`}
                            >
                              <Check className="mr-1 h-3.5 w-3.5" strokeWidth={1.5} />
                              Approve
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>


          <Card>
            <CardHeader>
              <CardTitle>Node Identity</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <Field label="Provider Domain">
                <Input value={config?.provider || ""} onChange={e => updateField("provider", e.target.value)} data-testid="config-provider" />
              </Field>
              <Field label="CORS Service Managers" description="Comma-separated list of allowed authenticator domains">
                <Input value={config?.cors_service_managers || ""} onChange={e => updateField("cors_service_managers", e.target.value)} data-testid="config-cors" />
              </Field>
              <Field label="Token Expiry (minutes)">
                <Input type="number" value={config?.token_expire_minutes || 87840} onChange={e => updateField("token_expire_minutes", parseInt(e.target.value) || 0)} data-testid="config-token-expiry" />
              </Field>
            </CardContent>
          </Card>

          <BrandingThemeCard config={config || {}} updateField={updateField} />

          <Card data-testid="config-telemetry-card">
            <CardHeader>
              <CardTitle>Telemetry</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-xs text-muted-foreground">
                PostHog is the only usage analytics vendor. Changes apply on the
                next page load. Account measurement also requires the server's
                separate identity secret; no credentials or content are sent.
                Use only a public project ingest key, never a personal API key.
                Existing content/ad metrics are unchanged.
              </p>
              <ToggleRow label="Use PostHog" description="Off by default. When off or unavailable, no external usage analytics vendor loads." checked={config?.posthog_enabled === true} onChange={() => updateField("posthog_enabled", config?.posthog_enabled !== true)} testId="config-posthog-enabled" />
              <ToggleRow label="Masked replay and heatmaps" description="Optional. Normal UI and public content/images are visible by default (D107). Masks inputs, drafts, DMs, private records/admin and credentials. Signed URLs and audio/video streams are excluded." checked={config?.posthog_replay_enabled === true} onChange={() => updateField("posthog_replay_enabled", config?.posthog_replay_enabled !== true)} testId="config-posthog-replay" />
              <Field label="PostHog project ingest key" description="Starts with phc_. Public identifier; blank or invalid configuration disables collection.">
                <Input value={config?.posthog_project_key || ""} onChange={e => updateField("posthog_project_key", e.target.value)} placeholder="phc_…" data-testid="config-posthog-key" />
                <ProviderSetupLink href={config?.posthog_host === 'https://eu.i.posthog.com' ? 'https://eu.posthog.com/project/settings' : 'https://us.posthog.com/project/settings'} testId="config-posthog-key-link">Get your PostHog project ingest key</ProviderSetupLink>
                <p className="text-xs leading-relaxed text-muted-foreground">Choose your project, copy its public project token and paste it above. Do not create or paste a personal API key; the link follows your selected region.</p>
              </Field>
              <Field label="PostHog region" description="Must match the project region. Custom ingestion hosts are not supported yet.">
                <select className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground" value={config?.posthog_host || "https://us.i.posthog.com"} onChange={e => updateField("posthog_host", e.target.value)} data-testid="config-posthog-host" aria-label="PostHog region">
                  <option value="https://us.i.posthog.com">US</option>
                  <option value="https://eu.i.posthog.com">EU</option>
                </select>
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Database</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <Field label="ClickHouse URL" description="Connection string the node uses at startup. A change here is persisted for reference, but a running node will not reconnect until restarted.">
                <SecretInput label="ClickHouse URL" value={config?.db_url || ""} onChange={e => updateField("db_url", e.target.value)} data-testid="config-db-url" />
              </Field>
              <Field label="Database Name">
                <Input value={config?.db_name || "web10"} onChange={e => updateField("db_name", e.target.value)} data-testid="config-db-name" />
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Access Policy</CardTitle>
            </CardHeader>
            <CardContent>
              <ToggleRow
                label="Beta Code Required"
                description="Users need a valid beta code to sign up"
                checked={config?.beta_required || false}
                onChange={() => updateField("beta_required", !config?.beta_required)}
                testId="config-toggle-beta-required"
              />
              {config?.beta_required && (
                <div className="mb-2 mt-3 pl-5">
                  <Field label="Beta Code">
                    <SecretInput label="Beta Code" value={config?.beta_code || ""} onChange={e => updateField("beta_code", e.target.value)} data-testid="config-beta-code" />
                  </Field>
                </div>
              )}
              <ToggleRow
                label="Email or Phone Required"
                description="Require a contact on signup. Verification codes and password recovery are configured below."
                checked={config?.require_contact || false}
                onChange={() => updateField("require_contact", !config?.require_contact)}
                testId="config-toggle-require-contact"
              />
              <ToggleRow
                label="Payment Required"
                description="Users must subscribe to use the node"
                checked={config?.pay_required || false}
                onChange={() => updateField("pay_required", !config?.pay_required)}
                testId="config-toggle-pay-required"
              />
            </CardContent>
          </Card>

          <ContactDelivery key={I.v3.state.token} I={I} />

          <Card>
            <CardHeader>
              <CardTitle>Free Tier Defaults</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <Field label="Free Credits / Month">
                <Input type="number" step="0.01" value={config?.free_credits || 0.10} onChange={e => updateField("free_credits", parseFloat(e.target.value) || 0)} data-testid="config-free-credits" />
              </Field>
              <Field label="Free Space (MB) / Month">
                <Input type="number" value={config?.free_space || 8} onChange={e => updateField("free_space", parseInt(e.target.value) || 0)} data-testid="config-free-space" />
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Media Storage (S3)</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <Field label="S3 Endpoint">
                <Input value={config?.s3_endpoint || ""} onChange={e => updateField("s3_endpoint", e.target.value)} data-testid="config-s3-endpoint" />
              </Field>
              <Field label="Bucket Name">
                <Input value={config?.s3_bucket || ""} onChange={e => updateField("s3_bucket", e.target.value)} data-testid="config-s3-bucket" />
              </Field>
              <Field label="Access Key">
                <SecretInput label="S3 Access Key" value={config?.s3_access_key || ""} onChange={e => updateField("s3_access_key", e.target.value)} data-testid="config-s3-access-key" />
              </Field>
              <Field label="Secret Key">
                <SecretInput label="S3 Secret Key" value={config?.s3_secret_key || ""} onChange={e => updateField("s3_secret_key", e.target.value)} data-testid="config-s3-secret-key" />
              </Field>
              <Field label="Region">
                <Input value={config?.s3_region || "us-east-1"} onChange={e => updateField("s3_region", e.target.value)} data-testid="config-s3-region" />
              </Field>
              <ToggleRow
                label="Use SSL"
                description="Sign internal S3 requests over TLS"
                checked={config?.s3_use_ssl || false}
                onChange={() => updateField("s3_use_ssl", !config?.s3_use_ssl)}
                testId="config-toggle-s3-ssl"
              />
              <Field label="Max Upload Size (bytes)">
                <Input type="number" value={config?.max_upload_size || 524288000} onChange={e => updateField("max_upload_size", parseInt(e.target.value) || 0)} data-testid="config-max-upload-size" />
              </Field>
            </CardContent>
          </Card>

          <details className="rounded border border-border bg-card p-6">
            <summary className="min-h-11 cursor-pointer text-sm text-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Advanced · Existing Twilio settings</summary>
            <div className="mt-3 space-y-4">
              <p className="text-xs text-muted-foreground">Compatibility configuration for the existing Twilio Verify flow. New Gmail and SendGrid setup is above.</p>
              <TwilioCredentialHelp />
              <Field label="Service SID">
                <Input value={config?.twilio_service || ""} onChange={e => updateField("twilio_service", e.target.value)} data-testid="config-twilio-service" />
              </Field>
              <Field label="Account SID">
                <Input value={config?.twilio_account_sid || ""} onChange={e => updateField("twilio_account_sid", e.target.value)} data-testid="config-twilio-account-sid" />
              </Field>
              <Field label="Auth Token">
                <SecretInput label="Twilio Auth Token" value={config?.twilio_auth_token || ""} onChange={e => updateField("twilio_auth_token", e.target.value)} data-testid="config-twilio-auth-token" />
              </Field>
              <Field label="Phone Number">
                <Input value={config?.twilio_number || ""} onChange={e => updateField("twilio_number", e.target.value)} data-testid="config-twilio-number" />
              </Field>
            </div>
          </details>
        </div>
      </div>
    </ConfigShell>
  );
}

export default ConfigPage;
