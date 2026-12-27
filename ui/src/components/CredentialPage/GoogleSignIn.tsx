import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { config, gateFetchInit } from '@/config';

const GoogleMark = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 shrink-0">
    <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.86c2.26-2.08 3.56-5.15 3.56-8.87Z" />
    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.86-3c-1.07.72-2.45 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.29v3.11A12 12 0 0 0 12 24Z" />
    <path fill="#FBBC05" d="M5.27 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.13-1.56.37-2.28V6.61H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.39l3.98-3.11Z" />
    <path fill="#EA4335" d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.61l3.98 3.11c.95-2.85 3.6-4.96 6.73-4.96Z" />
  </svg>
);

export default function GoogleSignIn({ I }: { I: Record<string, any> }) {
  const apiOrigin = config.REACT_APP_API_ORIGIN;
  const [enabled, setEnabled] = useState(false);
  const [ticket, setTicket] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const apiPost = async (path: string, body: Record<string, unknown>) => {
    const url = `${apiOrigin}${path}`;
    const res = await fetch(url, gateFetchInit(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || 'Google sign-in failed. Please try again.');
    return data;
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const incoming = params.get('google_ticket');
    const err = params.get('google_error');
    if (incoming || err) {
      params.delete('google_ticket');
      params.delete('google_error');
      const qs = params.toString();
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`);
    }
    if (err) setError('Google sign-in was cancelled. Try again or use a username and password.');
    const providersUrl = `${apiOrigin}/v3/auth/providers`;
    fetch(providersUrl, gateFetchInit(providersUrl))
      .then(r => (r.ok ? r.json() : null))
      .then(data => { if (data?.google === true) setEnabled(true); })
      .catch(() => {});
    if (!incoming) return;
    setEnabled(true);
    setBusy(true);
    apiPost('/v3/auth/google/inspect', { ticket: incoming })
      .then(async data => {
        if (data.mode === 'login') {
          const done = await apiPost('/v3/auth/google/complete', { ticket: incoming, site: window.location.hostname });
          if (!done.token) throw new Error('Could not finish Google sign-in.');
          I.v3.setToken(done.token);
          I.finishLogin();
          return;
        }
        setTicket(incoming);
        setEmail(data.email || '');
        if (typeof data.email === 'string' && data.email.includes('@')) {
          setUsername(data.email.split('@')[0].toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30));
        }
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiOrigin]);

  const submitUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticket) return;
    setBusy(true);
    setError('');
    try {
      const done = await apiPost('/v3/auth/google/complete', { ticket, username: username.trim().toLowerCase(), site: window.location.hostname });
      if (!done.token) throw new Error('Could not create account.');
      setTicket(null);
      I.v3.setToken(done.token);
      I.finishLogin();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create account.');
    } finally {
      setBusy(false);
    }
  };

  if (ticket) {
    return (
      <form onSubmit={submitUsername} className="mb-6 space-y-3 rounded-lg border border-border bg-elevated/40 p-4" data-testid="google-username-form">
        <div className="text-sm font-medium text-foreground">Choose your username</div>
        {email && <p className="text-xs text-muted-foreground">Signed in with Google as {email}</p>}
        <div className="space-y-1">
          <Label htmlFor="google-username">Username</Label>
          <Input id="google-username" value={username} onChange={e => setUsername(e.target.value)} placeholder="yourname" autoComplete="username" required />
        </div>
        {error && <p className="text-xs text-danger" role="alert">{error}</p>}
        <Button type="submit" variant="brand" className="w-full" disabled={busy}>
          {busy ? 'Creating account…' : 'Create account & continue'}
        </Button>
      </form>
    );
  }
  if (!enabled && !error) return null;
  return (
    <div className="mb-5 space-y-2" data-testid="google-sign-in">
      {enabled && (
        <Button type="button" variant="outline" className="h-11 w-full gap-2 border-border bg-surface text-foreground hover:bg-elevated" disabled={busy}
          onClick={() => { window.location.href = `${apiOrigin}/v3/auth/google/start`; }} data-testid="google-sign-in-button">
          <GoogleMark />Continue with Google
        </Button>
      )}
      {error && <p className="text-xs text-danger" role="alert">{error}</p>}
    </div>
  );
}
