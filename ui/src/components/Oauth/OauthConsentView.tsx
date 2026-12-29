import React from 'react';
import { Bot, Check, Shield, X } from 'lucide-react';
import Branding from '../shared/Branding';
import PermissionSummary from '../Consent/PermissionSummary';
import LoginForm from '../CredentialPage/LoginForm';
import { Button } from '@/components/ui/button';

// ── OAuth 2.0 consent screen (D92, O8) ──────────────────────────────────────
// The /oauth/authorize surface: an external app (an AI assistant, a server-side
// connector) asks to act as the signed-in user. `scope` lists what it asks for
// ("posts:create posts:readAll"); approving grants exactly that. The node then
// returns the address that takes the person back to the app with its code. Deny
// goes back with error=access_denied, but only to an address the app registered.

type OauthParams = {
  client_id: string | null;
  redirect_uri: string | null;
  state: string | null;
  scope: string;
  code_challenge: string | null;
  code_challenge_method: string | null;
};

function permissionsOf(scope: string): Record<string, string[]> {
  const permissions: Record<string, string[]> = {};
  for (const item of new Set(scope.split(/\s+/).filter(Boolean))) {
    const [service, operation = ''] = item.split(':');
    (permissions[service.toLowerCase()] ??= []).push(operation);
  }
  return permissions;
}

function parseOauthParams(): OauthParams {
  const q = new URLSearchParams(window.location.search);
  return {
    client_id: q.get('client_id'),
    redirect_uri: q.get('redirect_uri'),
    state: q.get('state'),
    scope: q.get('scope') ?? '',
    code_challenge: q.get('code_challenge'),
    code_challenge_method: q.get('code_challenge_method'),
  };
}

function hostnameOf(uri: string | null): string {
  if (!uri) return '';
  try {
    return new URL(uri).hostname;
  } catch {
    return uri;
  }
}

const leaveTo = (url: string) => window.location.assign(url);

function OauthConsentView({ I, navigate = leaveTo }: { I: Record<string, any>; navigate?: (url: string) => void }) {
  const [params] = React.useState<OauthParams>(parseOauthParams);
  const [clientName, setClientName] = React.useState<string | null>(null);
  const [lookupState, setLookupState] = React.useState<'loading' | 'ok' | 'unknown'>('loading');
  const [canReturn, setCanReturn] = React.useState(false);
  const [approving, setApproving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const authed = I.isAuthenticated?.() ?? false;
  const username = I.username || I.v3?.readToken?.()?.username || '';

  // Look up the client's display name (public fields only — never the secret).
  React.useEffect(() => {
    if (!params.client_id) {
      setLookupState('unknown');
      return;
    }
    if (!authed) return;
    let live = true;
    setLookupState('loading');
    I.oauthClientLookup?.(params.client_id)
      .then((c: any) => {
        if (!live) return;
        setClientName(c?.client_name || params.client_id);
        setCanReturn((c?.redirect_uris ?? []).includes(params.redirect_uri));
        setLookupState('ok');
      })
      .catch(() => {
        if (!live) return;
        setClientName(params.client_id);
        setLookupState('unknown');
      });
    return () => {
      live = false;
    };
  }, [params.client_id, authed]);

  const approve = () => {
    setApproving(true);
    setError(null);
    I.oauthAuthorize?.(params)
      .then((result: { redirect_to: string }) => {
        console.log('[auth-ui] oauth approved; returning to the app');
        navigate(result.redirect_to);
      })
      .catch((e: any) => {
        setApproving(false);
        setError(e?.message || String(e));
      });
  };

  const deny = () => {
    // An unregistered address could be anywhere, or a script; never follow it.
    if (canReturn && params.redirect_uri) {
      const sep = params.redirect_uri.includes('?') ? '&' : '?';
      navigate(`${params.redirect_uri}${sep}error=access_denied${params.state ? `&state=${encodeURIComponent(params.state)}` : ''}`);
      return;
    }
    window.close();
  };

  const permissions = permissionsOf(params.scope);
  const callbackHost = hostnameOf(params.redirect_uri);

  return (
    <div className="relative flex h-screen flex-col items-center justify-center overflow-hidden bg-background px-4 py-8 text-foreground">
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-0 h-72 w-72 -translate-x-1/2 rounded-full bg-brand/20 blur-[120px]" />

      <div className="relative flex w-full max-w-md flex-col" style={{ maxHeight: 'calc(100vh - 4rem)' }}>
        <div className="mb-6 flex shrink-0 justify-center">
          <Branding I={I} size="lg" tagline={false} />
        </div>

        <div className="flex min-h-0 flex-col rounded-lg border border-border bg-card shadow-[0_8px_30px_rgb(0_0_0/0.35)]">
          {!authed ? (
            <div className="min-h-0 flex-1 overflow-y-auto p-6 sm:p-8">
              <div className="mb-6 text-center">
                <h1 className="font-display text-xl font-semibold text-foreground">
                  Log in to connect {clientName ? <span className="text-brand-300">{clientName}</span> : 'an app'}
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  Sign in to your node, then choose whether to let this app act as you.
                </p>
              </div>
              <LoginForm I={I} embedded />
            </div>
          ) : lookupState === 'unknown' ? (
            <div className="p-6 text-center sm:p-8" data-testid="oauth-consent-unknown">
              <h1 className="font-display text-xl font-semibold text-foreground">Unknown app</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                &quot;{params.client_id}&quot; isn&apos;t a registered app on this node. Nothing was shared.
              </p>
              <Button variant="ghost" className="mt-5 w-full" onClick={deny} data-testid="oauth-consent-close">
                Close
              </Button>
            </div>
          ) : (
            <>
              {/* header */}
              <div className="shrink-0 border-b border-border p-5 text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-brand-muted">
                  <Bot className="h-6 w-6 text-brand-300" strokeWidth={1.5} />
                </div>
                <h1 className="font-display text-xl font-semibold text-foreground">
                  Connect <span className="text-brand-300">{clientName}</span>
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  wants to act as <span className="font-medium text-foreground">{username}</span>
                </p>
                {/* Any app can call itself anything; the address is what identifies it. */}
                {callbackHost && (
                  <p className="mt-1 break-all text-xs text-muted-foreground">
                    Returns to: <span className="font-mono text-foreground">{callbackHost}</span>
                  </p>
                )}
              </div>

              {/* what it can do — exactly what approving grants */}
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
                <div className="rounded border border-border bg-elevated/40 px-4 py-3">
                  <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground/70">
                    <Shield className="h-3.5 w-3.5" strokeWidth={2} />
                    What it can do
                  </div>
                  <div className="mt-3">
                    <PermissionSummary permissions={permissions} />
                  </div>
                  <p className="mt-4 text-xs text-muted-foreground">
                    It acts as you. It can&apos;t change your account or node settings. Disconnect it any time from
                    your connected apps.
                  </p>
                </div>
                {(!canReturn || !params.scope.trim()) && (
                  <p className="text-sm text-danger" role="alert" data-testid="oauth-consent-invalid">
                    {canReturn ? 'This app didn’t say what it needs, so it can’t be connected.' : 'This app’s return address isn’t registered, so it can’t be connected.'}
                  </p>
                )}
                {error && (
                  <p className="text-sm text-danger" role="alert" data-testid="oauth-consent-error">
                    {error}
                  </p>
                )}
              </div>

              {/* actions */}
              <div className="shrink-0 space-y-2 border-t border-border p-4">
                <Button variant="brand" className="w-full" onClick={approve} disabled={approving || !canReturn || !params.scope.trim()} data-testid="oauth-consent-approve">
                  {approving ? 'Connecting…' : (<><Check className="mr-1.5 h-4 w-4" strokeWidth={2} />Allow {clientName}</>)}
                </Button>
                <Button
                  variant="ghost"
                  className="w-full text-muted-foreground hover:text-foreground"
                  onClick={deny}
                  data-testid="oauth-consent-deny"
                >
                  <X className="mr-1.5 h-4 w-4" strokeWidth={2} />
                  Deny
                </Button>
              </div>
            </>
          )}
        </div>

        {authed && (
          <p className="mt-4 shrink-0 text-center text-xs text-muted-foreground">
            Signed in as <span className="text-foreground">{username}</span>
            {' · '}
            <button
              type="button"
              onClick={() => I.logout()}
              className="rounded underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              data-testid="oauth-consent-logout"
            >
              Not you? Log out
            </button>
          </p>
        )}
      </div>
    </div>
  );
}

export default OauthConsentView;
