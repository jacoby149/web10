import { Bot, FileText, Globe, ShieldX, Trash2 } from 'lucide-react';
import PermissionSummary from '../Consent/PermissionSummary';
import { dataTypeLabel } from '@/lib/consentLanguage';
import AppShell from '../shared/AppShell';
import RecoveryNudgeBanner from '../shared/RecoveryNudgeBanner';
import PermissionListSearch from './PermissionListSearch';
import { Button } from '@/components/ui/button';
import React from 'react';

// ── App contract card (v3: one row per origin, permissions is JSON) ──

function AppContractCard({ I, contract }: { I: Record<string, any>; contract: { allowed_origin: string; client_id?: string; client_name?: string; permissions: Record<string, string[]> } }) {
  const [open, setOpen] = React.useState(false);
  const [revoking, setRevoking] = React.useState(false);
  const [showRevoke, setShowRevoke] = React.useState(false);

  const isOAuth = Boolean(contract.client_id);
  const origin = contract.allowed_origin;
  const perms = contract.permissions || {};
  const services = Object.keys(perms).sort();
  const totalOps = services.reduce((sum, s) => sum + (perms[s] || []).length, 0);

  // Derive a readable label: OAuth clients use their name; browser apps
  // use the origin hostname.
  const label = (() => {
    if (isOAuth) return contract.client_name || (contract.client_id as string);
    if (!origin) return '(no origin)';
    try {
      const url = origin.startsWith('http') ? new URL(origin) : new URL(`https://${origin}`)
      if (url.host && url.host !== '') return url.host;
    } catch { /* fall through to raw origin */ }
    return origin;
  })();

  const handleRevoke = () => {
    setRevoking(true);
    const p = isOAuth
      ? I.revokeV3Contract?.(undefined, contract.client_id)
      : I.revokeV3Contract?.(origin);
    p?.then(() => {
      I.setStatus?.(`Revoked access for ${label}`);
      I.v3ContractsLoad?.();
    }).catch((e: any) => {
      I.setStatus?.('Failed to revoke: ' + (e?.message || String(e)));
    }).finally(() => {
      setRevoking(false);
      setShowRevoke(false);
    });
  };

  return (
    <div className="mb-3 overflow-hidden rounded border border-border bg-card transition-colors hover:border-brand/40">
      {/* Collapsed row — origin/client, service count, expand */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        data-testid="app-contract-toggle"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {isOAuth
              ? <Bot className="h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.5} />
              : <Globe className="h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.5} />}
            <span className="truncate font-medium text-foreground">{label}</span>
            {isOAuth && (
              <span className="rounded-full bg-brand-muted px-2 py-0.5 text-[10px] font-medium text-brand-300">
                OAuth
              </span>
            )}
          </div>
          <div className="mt-0.5 text-xs text-muted-foreground">
            {services.length} {services.length === 1 ? 'data type' : 'data types'} · {totalOps} {totalOps === 1 ? 'permission' : 'permissions'}
          </div>
        </div>
        <span className="shrink-0 text-muted-foreground">
          {open ? <ChevronDownIcon /> : <ChevronRightIcon />}
        </span>
      </button>

      {open && (
        <>
          <div className="border-b border-border" />
          <div className="px-4 py-3">
            <PermissionSummary permissions={perms} />
            <details className="mt-4 text-sm text-muted-foreground">
              <summary className="min-h-11 cursor-pointer rounded py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Technical details</summary>
              <p className="break-all font-mono text-xs">{isOAuth ? contract.client_id : origin}</p>
              <pre className="mt-2 whitespace-pre-wrap break-all text-xs">{JSON.stringify(perms, null, 2)}</pre>
            </details>
          </div>

          <div className="flex flex-wrap gap-2 border-t border-border px-4 py-2.5">
            <Button
              variant="ghost"
              size="sm"
              className="text-danger hover:text-danger"
              onClick={() => setShowRevoke(!showRevoke)}
              data-testid="contract-revoke-toggle"
            >
              <ShieldX className="mr-1.5 h-4 w-4" strokeWidth={1.5} />
              Remove app permissions
            </Button>
          </div>
        </>
      )}

      {/* Revoke confirmation */}
      {showRevoke && (
        <div className="border-t border-border px-4 py-3">
          <p className="text-sm text-danger">
            Revoke access for <strong className="text-foreground">{label}</strong>?
            This app will lose all data access immediately.
          </p>
          <div className="mt-2 flex gap-2">
            <Button
              variant="destructive"
              size="sm"
              onClick={handleRevoke}
              disabled={revoking}
              data-testid="contract-revoke-confirm"
            >
              {revoking ? 'Revoking...' : 'Revoke'}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowRevoke(false)}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function ChevronDownIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M4 6L8 10L12 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ChevronRightIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M6 4L10 8L6 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// ── Empty state ──

function EmptyContracts() {
  return (
    <div
      className="mt-4 flex flex-col items-center rounded-lg border border-dashed border-border bg-card/40 px-6 py-16 text-center"
      data-testid="contracts-empty"
    >
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-brand-muted">
        <FileText className="h-6 w-6 text-brand-300" strokeWidth={1.5} />
      </div>
      <h2 className="font-display text-lg font-semibold text-foreground">No app permissions yet</h2>
      <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">
        When you allow an app to access your data, its permissions appear here.
        You can review or remove that access at any time.
      </p>
    </div>
  );
}

// ── Contracts list ──

function AppContracts({ I }: { I: Record<string, any> }) {
  const contracts = I.v3Contracts || [];
  const [cleaning, setCleaning] = React.useState(false);
  const query = (I.search ?? '').trim().toLowerCase();
  const filtered = query
    ? contracts.filter((c: any) =>
        String(c?.allowed_origin ?? '').toLowerCase().includes(query) ||
        String(c?.client_id ?? '').toLowerCase().includes(query) ||
        Object.keys(c?.permissions ?? {}).some((s) => s.toLowerCase().includes(query) || dataTypeLabel(s).toLowerCase().includes(query)),
      )
    : contracts;

  // Detect stale contracts (allowed_origin is not a URL). OAuth (delegated)
  // contracts have an empty origin by design — they're keyed on client_id, so
  // they're never "stale."
  const staleCount = contracts.filter((c: any) => {
    if (c.client_id) return false;
    const o = c.allowed_origin || '';
    return !o.startsWith('http://') && !o.startsWith('https://');
  }).length;

  const handleCleanup = () => {
    if (!confirm(`Remove permissions for ${staleCount} apps with invalid site addresses?`)) return;
    setCleaning(true);
    I.cleanupV3Contracts?.().then(() => {
      I.setStatus?.(`Removed permissions for ${staleCount} apps with invalid site addresses`);
    }).catch((e: any) => {
      I.setStatus?.('Cleanup failed: ' + (e?.message || String(e)));
    }).finally(() => setCleaning(false));
  };

  return (
    <>
      <div className="mb-8 text-center">
        <h1 className="font-display text-2xl font-bold text-foreground">App permissions</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Choose which apps can access your data and what each app can do.
        </p>
      </div>
      {contracts.length > 0 && <PermissionListSearch I={I} label="Search app permissions" />}
      {contracts.length === 0 ? (
        <EmptyContracts />
      ) : filtered.length === 0 ? (
        <p className="mt-8 text-center text-sm text-muted-foreground" data-testid="contracts-no-match">
          No app permissions match "{I.search}".
        </p>
      ) : (
        <>
          {staleCount > 0 && (
            <div className="mb-4 rounded border border-danger/30 bg-danger/5 px-4 py-3">
              <p className="text-sm text-danger">
                <Trash2 className="mr-1.5 inline h-4 w-4" strokeWidth={1.5} />
                {staleCount} apps have permissions linked to invalid site addresses.
              </p>
              <div className="mt-2">
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={handleCleanup}
                  disabled={cleaning}
                  data-testid="contract-cleanup"
                >
                  {cleaning ? 'Removing...' : 'Remove outdated permissions'}
                </Button>
              </div>
            </div>
          )}
          {filtered.map((c: any, i: number) => (
            <AppContractCard key={i} I={I} contract={c} />
          ))}
        </>
      )}
    </>
  );
}

// ── Page ──

function ContractPage({ I }: { I: Record<string, any> }) {
  const showNudge = I.isAuthenticated?.() && !I.hasRecoveryContact?.();

  return (
    <AppShell I={I} maxWidth="max-w-4xl" testid="contract-page">
      {showNudge && (
        <div className="mb-4">
          <RecoveryNudgeBanner onNavigate={() => I.setMode('settings')} />
        </div>
      )}
      <AppContracts I={I} />
    </AppShell>
  );
}

export default ContractPage;
