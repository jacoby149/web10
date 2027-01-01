import { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, ShieldAlert, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { toast, errorMessage } from '@/components/shared/Toast';
import {
  decideReview,
  readReviewQueue,
  type ReviewDecision,
  type ReviewItem,
  type ReviewStatus,
} from '@/data/moderation';

const STATUSES: { id: ReviewStatus; label: string }[] = [
  { id: 'pending', label: 'Pending' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'revoked', label: 'Revoked' },
];

function previewText(item: ReviewItem): string {
  const b = item.body || {};
  const parts = [b.title, b.subtitle, b.text, b.markdown]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
  return parts.join(' — ').slice(0, 240) || '(no text preview)';
}

/**
 * Shared approval-before-publishing queue (D133).
 * Used in Node Settings > Moderation (node-wide, `groupId` omitted) and in
 * Manage Group > Reviews (`groupId` set). Every permission check stays on the
 * node; `item.can_decide === false` disables controls when a node-level hold
 * requires a node admin.
 */
export function ReviewQueueSection({
  groupId,
  service,
  initialStatus = 'pending',
  onStatusChange,
  compact = false,
}: {
  groupId?: string;
  service?: string;
  initialStatus?: ReviewStatus;
  onStatusChange?: (status: ReviewStatus) => void;
  compact?: boolean;
}) {
  const [status, setStatus] = useState<ReviewStatus>(initialStatus);
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    setStatus(initialStatus);
  }, [initialStatus]);

  const load = useCallback(async (targetStatus: ReviewStatus) => {
    setLoading(true);
    setError(null);
    try {
      const page = await readReviewQueue({ group_id: groupId, service, status: targetStatus, limit: 50 });
      setItems(page.items);
    } catch (e) {
      setError(errorMessage(e, 'Failed to load approval queue'));
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [groupId, service]);

  useEffect(() => {
    void load(status);
  }, [load, status]);

  const pickStatus = (next: ReviewStatus) => {
    setStatus(next);
    onStatusChange?.(next);
  };

  const act = async (item: ReviewItem, decision: ReviewDecision) => {
    const key = `${item.group_id}:${item.doc_id}`;
    setBusyKey(key);
    try {
      await decideReview(item.doc_id, [item.group_id], decision, {
        version: decision === 'approve' ? item.version : undefined,
        note: notes[key]?.trim() || undefined,
      });
      setItems((prev) => (prev ? prev.filter((r) => `${r.group_id}:${r.doc_id}` !== key) : prev));
      toast.success(
        decision === 'approve'
          ? 'Approved'
          : decision === 'reject'
            ? 'Rejected'
            : 'Removed from group',
      );
    } catch (e) {
      toast.error(errorMessage(e, 'Could not record review decision'));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className={cn('space-y-3', compact && 'space-y-2.5')} data-testid="review-queue-section">
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Approval status filter">
        {STATUSES.map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={status === s.id}
            onClick={() => pickStatus(s.id)}
            data-testid={`review-queue-tab-${s.id}`}
            className={cn(
              'rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              status === s.id
                ? 'border-brand-300 bg-brand-muted text-foreground'
                : 'border-border bg-elevated text-muted-foreground hover:text-foreground',
            )}
          >
            {s.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-sm border border-border bg-elevated px-3 py-2 text-sm text-danger" role="alert">
          <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={1.5} />
          <span className="truncate">{error}</span>
        </div>
      )}

      {loading ? (
        <Skeleton className="h-20 w-full" />
      ) : !items?.length ? (
        <p className="text-sm text-muted-foreground" data-testid="review-queue-empty">
          No {status} items.
        </p>
      ) : (
        <div className="space-y-2" data-testid="review-queue-list">
          {items.map((item) => {
            const key = `${item.group_id}:${item.doc_id}`;
            const busy = busyKey === key;
            const locked = item.can_decide === false;
            return (
              <div
                key={key}
                className="space-y-2 rounded-sm border border-border bg-elevated p-3"
                data-testid={`review-queue-item-${item.doc_id}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <p className="truncate font-mono text-xs text-muted-foreground">
                      @{item.submitted_by || item.author_key} · {item.service}
                      {item.node ? ' · node rule' : ''}
                    </p>
                    <p className="text-sm text-foreground break-words">{previewText(item)}</p>
                    {item.reasons.length > 0 && (
                      <p className="text-xs text-danger">
                        Flagged: {item.reasons.join(', ')}
                      </p>
                    )}
                    {item.note && status !== 'pending' && (
                      <p className="text-xs text-muted-foreground">Note: {item.note}</p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {status !== 'approved' && (
                      <Button
                        variant="brand"
                        size="sm"
                        disabled={busy || locked}
                        onClick={() => void act(item, 'approve')}
                        data-testid={`review-approve-${item.doc_id}`}
                      >
                        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="mr-1 h-3.5 w-3.5" />}
                        Approve
                      </Button>
                    )}
                    {status === 'pending' && (
                      <Button
                        variant="destructive"
                        size="sm"
                        disabled={busy || locked}
                        onClick={() => void act(item, 'reject')}
                        data-testid={`review-reject-${item.doc_id}`}
                      >
                        <X className="mr-1 h-3.5 w-3.5" />
                        Reject
                      </Button>
                    )}
                    {status === 'approved' && (
                      <Button
                        variant="destructive"
                        size="sm"
                        disabled={busy || locked}
                        onClick={() => void act(item, 'revoke')}
                        data-testid={`review-revoke-${item.doc_id}`}
                      >
                        <X className="mr-1 h-3.5 w-3.5" />
                        Revoke
                      </Button>
                    )}
                  </div>
                </div>
                <Input
                  value={notes[key] ?? ''}
                  onChange={(e) => setNotes((prev) => ({ ...prev, [key]: e.target.value }))}
                  placeholder="Optional note for the author"
                  aria-label="Reviewer note"
                  disabled={busy || locked}
                />
                {locked && (
                  <p className="text-xs text-muted-foreground">
                    Held by a node-wide rule. A node admin must approve this item.
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
