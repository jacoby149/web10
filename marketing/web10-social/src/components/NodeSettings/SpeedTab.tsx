import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, RefreshCw, Zap } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage, toast } from '@/components/shared/Toast';
import {
  declareSocialIndexes,
  isSpeedStatusBuilding,
  readSocialSpeedStatus,
  type SocialSpeedStatus,
} from '@/data/indexed';

const BUILTIN_LABELS: Record<string, string> = {
  builtin: 'Newest, tags and links',
  memberships: 'Group memberships',
  event_totals: 'View and reach totals',
  group_sizes: 'Member counts',
};

const BLOCK_TABLES = [
  { key: 'documents', label: 'Documents' },
  { key: 'doc_groups', label: 'Group links' },
] as const;

const APPLY_COMMAND = 'python -m app.v3.services.table_blocks --apply';
const FINISH_COMMAND = 'python -m app.v3.services.table_blocks --finish';
const POLL_MS = 5000;

function stateBadge(state: string) {
  const cls = 'shrink-0 whitespace-nowrap';
  switch (state) {
    case 'ready':
    case 'done':
      return <Badge variant="success" className={cls}>{state === 'done' ? 'Done' : 'Ready'}</Badge>;
    case 'building':
    case 'copying':
    case 'pending':
      return <Badge variant="warning" className={cls}>{state === 'copying' ? 'Copying' : state === 'pending' ? 'Queued' : 'Building'}</Badge>;
    case 'swapped':
      return <Badge variant="warning" className={cls}>Swapped</Badge>;
    case 'old':
      return <Badge variant="outline" className={cls}>Needs rebuild</Badge>;
    case 'missing':
      return <Badge variant="outline" className={cls}>Not set up</Badge>;
    case 'error':
      return <Badge variant="danger" className={cls}>Error</Badge>;
    default:
      return <Badge variant="outline" className={cls}>Unavailable</Badge>;
  }
}

/**
 * Speed tab — shows whether the node's fast lists and smaller read blocks are
 * ready, lets the admin trigger setup if the automatic step failed, and shows
 * the server command for the optional read-block rebuild.
 */
export function SpeedTab() {
  const [status, setStatus] = useState<SocialSpeedStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [settingUp, setSettingUp] = useState(false);
  const [setupErrors, setSetupErrors] = useState<string[]>([]);
  const [copiedCommand, setCopiedCommand] = useState<string | null>(null);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setRefreshing(true);
    try {
      const next = await readSocialSpeedStatus();
      setStatus(next);
      setLoadError(null);
    } catch (error) {
      console.error('[social:speed] status load failed', error);
      if (!quiet) setLoadError(errorMessage(error, 'Speed status could not be loaded.'));
    } finally {
      if (!quiet) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  useEffect(() => {
    if (!status || !isSpeedStatusBuilding(status)) return;
    const timer = window.setInterval(() => {
      void load(true);
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [status, load]);

  async function handleSetup() {
    setSettingUp(true);
    setSetupErrors([]);
    try {
      const result = await declareSocialIndexes({ force: true });
      if (result.ok) {
        toast.success('Fast lists requested. They build in the background.');
      } else {
        setSetupErrors(result.errors);
        toast.error('Some lists could not be set up.');
      }
      await load(false);
    } catch (error) {
      console.error('[social:speed] setup failed', error);
      toast.error(errorMessage(error, 'Could not start setup.'));
    } finally {
      setSettingUp(false);
    }
  }

  async function handleCopy(command: string) {
    try {
      await navigator.clipboard.writeText(command);
      setCopiedCommand(command);
      toast.success('Command copied.');
      window.setTimeout(() => {
        setCopiedCommand((current) => (current === command ? null : current));
      }, 2000);
    } catch (error) {
      console.error('[social:speed] copy failed', error);
      toast.error('Could not copy the command.');
    }
  }

  if (loadError && !status) {
    return (
      <div
        role="alert"
        className="rounded-lg border border-border bg-card p-6 text-sm text-foreground"
        data-testid="speed-error"
      >
        <p>{loadError}</p>
        <Button variant="outline" className="mt-3 min-h-11" onClick={() => void load(false)}>
          Try again
        </Button>
      </div>
    );
  }

  if (!status) {
    return (
      <div className="space-y-4" aria-label="Loading speed settings" data-testid="speed-loading">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-36 w-full" />
      </div>
    );
  }

  const missingOrFailed = status.lists.some((item) => item.status === 'missing' || item.status === 'error');
  const building = isSpeedStatusBuilding(status);
  const allReady = !missingOrFailed && !building && (!status.node || (
    status.node.enabled && Object.values(status.node.tables).every((value) => value === 'ready')
  ));

  const blockEntries = status.node
    ? BLOCK_TABLES.map((item) => ({
        ...item,
        state: status.node?.blocks[item.key]?.status ?? 'unknown',
        rows: status.node?.blocks[item.key]?.rows_per_block ?? 0,
      }))
    : [];
  const needsRebuild = blockEntries.some((item) => item.state === 'old' || item.state === 'copying');
  const needsFinish = !needsRebuild && blockEntries.some((item) => item.state === 'swapped');
  const command = needsRebuild ? APPLY_COMMAND : needsFinish ? FINISH_COMMAND : null;

  return (
    <div className="space-y-6" data-testid="node-speed-settings">
      <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="speed-summary-title">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="speed-summary-title" className="text-base font-semibold text-foreground">
                Fast lists
              </h2>
              {allReady && <Badge variant="success" data-testid="speed-summary-badge">All ready</Badge>}
              {building && !missingOrFailed && <Badge variant="warning" data-testid="speed-summary-badge">Building</Badge>}
              {missingOrFailed && <Badge variant="outline" data-testid="speed-summary-badge">Setup needed</Badge>}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {missingOrFailed && building
                ? 'Some lists are not set up yet, and others are building in the background. Click Set up to start the missing ones.'
                : building
                  ? 'Lists are building in the background. Pages keep working while they finish.'
                  : missingOrFailed
                    ? 'Some lists are not set up yet. Click Set up to start them in the background.'
                    : 'All lists are ready. Setting up again is safe and changes nothing.'}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-11"
              aria-label="Refresh speed status"
              disabled={refreshing || settingUp}
              onClick={() => void load(false)}
              data-testid="speed-refresh"
            >
              <RefreshCw className={`size-4 ${refreshing ? 'animate-spin' : ''}`} strokeWidth={1.75} />
            </Button>
            <Button
              type="button"
              variant={missingOrFailed ? 'default' : 'outline'}
              className="min-h-11 gap-2"
              disabled={settingUp}
              onClick={() => void handleSetup()}
              data-testid="speed-setup"
            >
              <Zap className="size-4" strokeWidth={1.75} />
              {settingUp ? 'Starting…' : setupErrors.length > 0 ? 'Try again' : 'Set up'}
            </Button>
          </div>
        </div>

        {setupErrors.length > 0 && (
          <div
            role="alert"
            className="mt-3 rounded-md border border-danger/40 bg-danger-muted px-3 py-2 text-xs text-danger"
            data-testid="speed-setup-errors"
          >
            <p className="font-medium">Could not finish setup:</p>
            <ul className="mt-1 list-disc pl-4 space-y-0.5">
              {setupErrors.map((err) => (
                <li key={err}>{err}</li>
              ))}
            </ul>
          </div>
        )}

        {status.node && !status.node.enabled && (
          <p className="mt-3 text-xs text-muted-foreground" data-testid="speed-disabled-note">
            Fast lists are turned off on this node.
          </p>
        )}
      </section>

      <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="speed-lists-title">
        <h2 id="speed-lists-title" className="text-base font-semibold text-foreground">
          List status
        </h2>
        <div className="mt-3 divide-y divide-border">
          {status.node &&
            Object.entries(BUILTIN_LABELS).map(([key, label]) => (
              <div
                key={key}
                className="flex items-center justify-between gap-3 py-2.5"
                data-testid={`speed-builtin-${key}`}
              >
                <div className="min-w-0">
                  <p className="text-sm text-foreground">{label}</p>
                  <p className="text-xs text-muted-foreground">Built into the node</p>
                </div>
                {stateBadge(status.node?.tables[key] ?? 'unavailable')}
              </div>
            ))}

          {status.lists.map((item) => (
            <div
              key={`${item.service}.${item.name}`}
              className="flex items-center justify-between gap-3 py-2.5"
              data-testid={`speed-list-${item.service}-${item.name}`}
            >
              <div className="min-w-0">
                <p className="text-sm text-foreground">{item.label}</p>
                <p className="text-xs font-mono text-muted-foreground">
                  {item.service}.{item.name}
                </p>
              </div>
              {stateBadge(item.status)}
            </div>
          ))}
        </div>

        {!status.node && (
          <p className="mt-3 border-t border-border pt-3 text-xs text-muted-foreground" data-testid="speed-older-node">
            Built-in table and read-block details need a newer node version.
          </p>
        )}
      </section>

      {status.node && (
        <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="speed-blocks-title">
          <h2 id="speed-blocks-title" className="text-base font-semibold text-foreground">
            Read blocks
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Smaller 256-row blocks let pages fetch fewer rows. New nodes use them automatically.
          </p>
          <div className="mt-3 divide-y divide-border">
            {blockEntries.map((item) => (
              <div
                key={item.key}
                className="flex items-center justify-between gap-3 py-2.5"
                data-testid={`speed-block-${item.key}`}
              >
                <div className="min-w-0">
                  <p className="text-sm text-foreground">{item.label}</p>
                  <p className="text-xs text-muted-foreground">
                    <span className="font-mono">{item.key}</span>
                    {item.rows > 0 ? ` · ${item.rows.toLocaleString()} rows per block` : ''}
                  </p>
                </div>
                {stateBadge(item.state)}
              </div>
            ))}
          </div>

          {command && (
            <div className="mt-3 border-t border-border pt-3" data-testid="speed-block-command">
              <p className="text-xs text-muted-foreground">
                {needsRebuild
                  ? 'Run this once in the API container on the server. It copies both tables while the node keeps serving, briefly slows feeds, and can be undone until you finish.'
                  : 'The new tables are live and the old copy is still kept. Delete the old copy once everything looks right, or run with --undo to go back.'}
              </p>
              <div className="mt-2 flex items-center gap-2 rounded-md border border-border bg-elevated px-3 py-2">
                <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap text-xs font-mono text-foreground">
                  {command}
                </code>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-9 shrink-0"
                  aria-label="Copy command"
                  onClick={() => void handleCopy(command)}
                  data-testid="speed-copy-command"
                >
                  {copiedCommand === command ? (
                    <Check className="size-4 text-success" strokeWidth={1.75} />
                  ) : (
                    <Copy className="size-4" strokeWidth={1.75} />
                  )}
                </Button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
