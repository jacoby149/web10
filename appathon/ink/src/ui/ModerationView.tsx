import { useCallback, useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, Eye, EyeOff, Loader2, Plus, Shield, ShieldAlert, X } from 'lucide-react'
import { formatShortDate } from '../model.ts'
import {
  formatFlagReason,
  hiddenStoryMarkdown,
  hiddenStoryTitle,
  type HiddenStory,
  type InkModeration,
  type InkReviewItem,
  type ModerationFlag,
  type ReviewDecision,
  type ReviewStatus,
} from '../moderation.ts'
import type { InkRoute } from '../types.ts'
import { MarkdownBody } from './MarkdownBody.tsx'

interface Props {
  moderation: InkModeration
  onNotify(message: string): void
  onNavigate(route: InkRoute): void
  onChanged(): void
}

export function ModerationView({ moderation, onNotify, onNavigate, onChanged }: Props) {
  const [enabled, setEnabled] = useState(true)
  const [autoModerate, setAutoModerate] = useState(true)
  const [words, setWords] = useState<string[]>([])
  const [hiddenUsers, setHiddenUsers] = useState<string[]>([])
  const [newWord, setNewWord] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [flags, setFlags] = useState<ModerationFlag[]>([])
  const [flagsLoading, setFlagsLoading] = useState(true)
  const [flagsError, setFlagsError] = useState<string | null>(null)

  const [hiddenStories, setHiddenStories] = useState<HiddenStory[]>([])
  const [hiddenLoading, setHiddenLoading] = useState(true)
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const [busyDocId, setBusyDocId] = useState<string | null>(null)
  const [busyUser, setBusyUser] = useState<string | null>(null)
  const [reviewStatus, setReviewStatus] = useState<ReviewStatus>('pending')
  const [reviews, setReviews] = useState<InkReviewItem[]>([])
  const [reviewsLoading, setReviewsLoading] = useState(true)
  const [reviewNote, setReviewNote] = useState<Record<string, string>>({})
  const [busyReviewId, setBusyReviewId] = useState<string | null>(null)

  const loadSettings = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const cfg = await moderation.getSettings()
      setEnabled(cfg.moderation_enabled)
      setAutoModerate(cfg.auto_moderate)
      setWords(cfg.sensitive_words)
      setHiddenUsers(cfg.auto_hide_users)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load moderation settings.')
    } finally {
      setLoading(false)
    }
  }, [moderation])

  const loadFlags = useCallback(async () => {
    setFlagsLoading(true)
    setFlagsError(null)
    try {
      setFlags(await moderation.readFlags())
    } catch (err) {
      setFlagsError(err instanceof Error ? err.message : 'Failed to load flagged stories.')
    } finally {
      setFlagsLoading(false)
    }
  }, [moderation])

  const loadHidden = useCallback(async () => {
    setHiddenLoading(true)
    try {
      setHiddenStories(await moderation.readHiddenStories())
    } catch {
      setHiddenStories([])
    } finally {
      setHiddenLoading(false)
    }
  }, [moderation])

  const loadReviews = useCallback(async (status: ReviewStatus = reviewStatus) => {
    setReviewsLoading(true)
    try {
      setReviews(await moderation.readReviewQueue(status))
    } catch {
      setReviews([])
    } finally {
      setReviewsLoading(false)
    }
  }, [moderation, reviewStatus])

  const handleDecision = async (item: InkReviewItem, decision: ReviewDecision) => {
    setBusyReviewId(item.doc_id)
    try {
      await moderation.decideReview(item.doc_id, decision, {
        version: decision === 'approve' ? item.version : undefined,
        note: reviewNote[item.doc_id]?.trim() || undefined,
      })
      setReviews((prev) => prev.filter((r) => r.doc_id !== item.doc_id))
      onNotify(decision === 'approve' ? 'Story approved.' : decision === 'reject' ? 'Story rejected.' : 'Story removed from Discover.')
      onChanged()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not record decision.')
    } finally {
      setBusyReviewId(null)
    }
  }

  useEffect(() => {
    void loadSettings()
    void loadFlags()
    void loadHidden()
  }, [loadSettings, loadFlags, loadHidden])

  useEffect(() => {
    void loadReviews(reviewStatus)
  }, [loadReviews, reviewStatus])

  const saveConfig = async (update: {
    moderation_enabled?: boolean
    auto_moderate?: boolean
    sensitive_words?: string[]
  }) => {
    setSaving(true)
    try {
      await moderation.saveSettings(update)
      onNotify('Moderation settings saved.')
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save moderation settings.')
    } finally {
      setSaving(false)
    }
  }

  const toggleEnabled = () => {
    const next = !enabled
    setEnabled(next)
    void saveConfig({ moderation_enabled: next })
  }

  const toggleAutoModerate = () => {
    const next = !autoModerate
    setAutoModerate(next)
    void saveConfig({ auto_moderate: next })
  }

  const addWord = () => {
    const word = newWord.trim().toLowerCase()
    if (!word || words.includes(word)) return
    const next = [...words, word]
    setWords(next)
    setNewWord('')
    void saveConfig({ sensitive_words: next })
  }

  const removeWord = (word: string) => {
    const next = words.filter((w) => w !== word)
    setWords(next)
    void saveConfig({ sensitive_words: next })
  }

  const toggleAutoHide = async (username: string) => {
    const hide = !hiddenUsers.includes(username)
    setBusyUser(username)
    try {
      const next = await moderation.setUserAutoHidden(username, hide)
      setHiddenUsers(next)
      onNotify(hide ? `Hiding @${username} from Discover.` : `Restored @${username} to Discover.`)
      await loadHidden()
      onChanged()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update hidden authors.')
    } finally {
      setBusyUser(null)
    }
  }

  const hideStory = async (docId: string) => {
    setBusyDocId(docId)
    try {
      await moderation.hideStory(docId)
      onNotify('Story hidden from Discover.')
      await loadHidden()
      onChanged()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to hide story.')
    } finally {
      setBusyDocId(null)
    }
  }

  const unhideStory = async (docId: string) => {
    setBusyDocId(docId)
    try {
      await moderation.unhideStory(docId)
      setHiddenStories((prev) => prev.filter((s) => s.doc_id !== docId))
      onNotify('Story restored to Discover.')
      onChanged()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to restore story.')
    } finally {
      setBusyDocId(null)
    }
  }

  const hiddenIdSet = new Set(hiddenStories.map((s) => s.doc_id))

  if (loading) {
    return (
      <section className="ink-mod" aria-busy="true" data-testid="ink-moderation-loading">
        <div className="ink-skel ink-skel-title" />
        <div className="ink-skel ink-skel-line" />
        <div className="ink-skel ink-skel-line medium" />
        <div className="ink-skel ink-skel-line" />
      </section>
    )
  }

  if (error) {
    return (
      <section className="ink-error" role="alert" data-testid="ink-moderation-error">
        <h2>Could not load moderation</h2>
        <p>{error}</p>
        <button type="button" className="ink-btn ink-btn-secondary" onClick={() => void loadSettings()}>
          Try again
        </button>
      </section>
    )
  }

  return (
    <section className="ink-mod" data-testid="ink-moderation-view">
      <div className="ink-mod-intro">
        <div className="ink-mod-heading">
          <Shield size={18} aria-hidden="true" />
          <h2>Ink Moderation</h2>
        </div>
        <p>
          Node-admin curation for Ink&apos;s Discover feed. Uses this node&apos;s shared sensitive-words settings with Social.
          Hidden stories are never deleted — each author&apos;s own copy stays intact. Node-level bans stay in node settings.
        </p>
      </div>

      {/* Node-level detection switches */}
      <div className="ink-mod-card ink-mod-switches">
        <SwitchRow
          label="Moderation enabled"
          description="Master switch for this node. Off stops sensitive-words detection."
          checked={enabled}
          disabled={saving}
          onToggle={toggleEnabled}
          testId="ink-mod-enabled"
        />
        <SwitchRow
          label="Auto-hide on match"
          description="When on, matching Ink stories are hidden from Discover on publish. When off, they are only flagged for review."
          checked={autoModerate}
          disabled={saving}
          onToggle={toggleAutoModerate}
          testId="ink-mod-auto"
        />
      </div>

      {/* Sensitive-words blocklist */}
      <div className="ink-mod-section">
        <h3>Sensitive words</h3>
        <p className="ink-mod-help">
          Whole-word, case-insensitive. Shared with Social on this node. An empty list turns detection off.
        </p>
        <div className="ink-mod-add-row">
          <input
            type="text"
            className="ink-mod-input"
            value={newWord}
            onChange={(e) => setNewWord(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addWord()}
            placeholder="Add a word"
            aria-label="Add a word to the blocklist"
            data-testid="ink-mod-word-input"
          />
          <button
            type="button"
            className="ink-btn ink-btn-secondary ink-btn-sm"
            disabled={saving || !newWord.trim()}
            onClick={addWord}
            data-testid="ink-mod-word-add"
          >
            <Plus size={15} aria-hidden="true" />
            <span>Add</span>
          </button>
        </div>
        {words.length === 0 ? (
          <p className="ink-mod-empty" data-testid="ink-mod-words-empty">
            Blocklist is empty — detection is off.
          </p>
        ) : (
          <div className="ink-mod-chips" data-testid="ink-mod-words">
            {words.map((word) => (
              <span key={word} className="ink-mod-chip" data-testid={`ink-mod-word-${word}`}>
                <span>{word}</span>
                <button
                  type="button"
                  className="ink-mod-chip-x"
                  aria-label={`Remove ${word}`}
                  onClick={() => removeWord(word)}
                  data-testid={`ink-mod-word-remove-${word}`}
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Hidden authors (auto_hide_users) */}
      {hiddenUsers.length > 0 && (
        <div className="ink-mod-section">
          <h3>Hidden authors</h3>
          <p className="ink-mod-help">
            These authors&apos; Discover items are hidden retroactively. Removing an author restores their Discover visibility.
          </p>
          <div className="ink-mod-chips" data-testid="ink-mod-hidden-users">
            {hiddenUsers.map((username) => (
              <span key={username} className="ink-mod-chip" data-testid={`ink-mod-hidden-user-${username}`}>
                <span>@{username}</span>
                <button
                  type="button"
                  className="ink-mod-chip-x"
                  aria-label={`Unhide @${username}`}
                  disabled={busyUser === username}
                  onClick={() => void toggleAutoHide(username)}
                  data-testid={`ink-mod-unhide-user-${username}`}
                >
                  {busyUser === username ? (
                    <Loader2 size={12} className="ink-spin" aria-hidden="true" />
                  ) : (
                    <X size={12} aria-hidden="true" />
                  )}
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Approval queue (D133) */}
      <div className="ink-mod-section" data-testid="ink-mod-reviews">
        <h3>Approval queue</h3>
        <p className="ink-mod-help">
          Stories held before publishing to Discover. Approve to make a story public, reject with a note, or revoke an approved story.
        </p>
        <div className="ink-mod-chips" role="tablist" aria-label="Approval status filter">
          {(['pending', 'approved', 'rejected', 'revoked'] as ReviewStatus[]).map((st) => (
            <button
              key={st}
              type="button"
              role="tab"
              aria-selected={reviewStatus === st}
              className={`ink-btn ink-btn-sm ${reviewStatus === st ? 'ink-btn-secondary' : 'ink-btn-quiet'}`}
              onClick={() => setReviewStatus(st)}
              data-testid={`ink-mod-review-tab-${st}`}
            >
              {st[0]!.toUpperCase() + st.slice(1)}
            </button>
          ))}
        </div>
        {reviewsLoading ? (
          <div className="ink-skel ink-skel-line" />
        ) : reviews.length === 0 ? (
          <p className="ink-mod-empty" data-testid="ink-mod-reviews-empty">
            No {reviewStatus} Ink stories.
          </p>
        ) : (
          <div className="ink-mod-list" data-testid="ink-mod-reviews-list">
            {reviews.map((item) => {
              const title = typeof item.body?.title === 'string' && item.body.title.trim() ? item.body.title.trim() : 'Untitled story'
              const markdown = typeof item.body?.markdown === 'string' ? item.body.markdown : ''
              const isExpanded = expandedId === `rev-${item.doc_id}`
              const busy = busyReviewId === item.doc_id
              return (
                <div key={item.doc_id} className="ink-mod-item" data-testid={`ink-mod-review-${item.doc_id}`}>
                  <div className="ink-mod-item-row">
                    <div className="ink-mod-item-copy">
                      <strong>{title}</strong>
                      <span>
                        @{item.submitted_by || item.author_key} · {formatShortDate(item.submitted_at)}
                        {item.reasons.length > 0 ? ` · ${formatFlagReason(item.reasons)}` : ''}
                      </span>
                    </div>
                    <div className="ink-mod-item-actions">
                      <button
                        type="button"
                        className="ink-btn ink-btn-quiet ink-btn-sm"
                        onClick={() => setExpandedId(isExpanded ? null : `rev-${item.doc_id}`)}
                      >
                        {isExpanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
                        <span>{isExpanded ? 'Hide' : 'Preview'}</span>
                      </button>
                      {reviewStatus !== 'approved' && (
                        <button
                          type="button"
                          className="ink-btn ink-btn-secondary ink-btn-sm"
                          disabled={busy || item.can_decide === false}
                          onClick={() => void handleDecision(item, 'approve')}
                          data-testid={`ink-mod-review-approve-${item.doc_id}`}
                        >
                          Approve
                        </button>
                      )}
                      {reviewStatus === 'pending' && (
                        <button
                          type="button"
                          className="ink-btn ink-btn-danger-ghost ink-btn-sm"
                          disabled={busy || item.can_decide === false}
                          onClick={() => void handleDecision(item, 'reject')}
                          data-testid={`ink-mod-review-reject-${item.doc_id}`}
                        >
                          Reject
                        </button>
                      )}
                      {reviewStatus === 'approved' && (
                        <button
                          type="button"
                          className="ink-btn ink-btn-danger-ghost ink-btn-sm"
                          disabled={busy || item.can_decide === false}
                          onClick={() => void handleDecision(item, 'revoke')}
                          data-testid={`ink-mod-review-revoke-${item.doc_id}`}
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="ink-mod-add-row">
                    <input
                      type="text"
                      className="ink-mod-input"
                      value={reviewNote[item.doc_id] ?? ''}
                      onChange={(e) => setReviewNote((prev) => ({ ...prev, [item.doc_id]: e.target.value }))}
                      placeholder="Optional note for the author"
                      aria-label={`Reviewer note for ${title}`}
                    />
                  </div>
                  {isExpanded && markdown && (
                    <div className="ink-mod-preview">
                      <MarkdownBody markdown={markdown} />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Hidden Ink stories restore list */}
      <div className="ink-mod-section">
        <h3>Hidden stories</h3>
        <p className="ink-mod-help">
          Ink stories currently hidden from Discover. Restore one to return it to the Discover feed.
        </p>
        {hiddenLoading ? (
          <div className="ink-skel ink-skel-line" />
        ) : hiddenStories.length === 0 ? (
          <p className="ink-mod-empty" data-testid="ink-mod-hidden-empty">
            No hidden Ink stories.
          </p>
        ) : (
          <div className="ink-mod-list" data-testid="ink-mod-hidden-list">
            {hiddenStories.map((story) => {
              const title = hiddenStoryTitle(story)
              const markdown = hiddenStoryMarkdown(story)
              const isExpanded = expandedId === story.doc_id
              return (
                <div
                  key={story.doc_id}
                  className="ink-mod-item"
                  data-testid={`ink-mod-hidden-${story.doc_id}`}
                >
                  <div className="ink-mod-item-row">
                    <div className="ink-mod-item-copy">
                      <strong>{title}</strong>
                      <span>
                        @{story.author_key || 'unknown'}
                        {story.hidden_at ? ` · Hidden ${formatShortDate(story.hidden_at)}` : ''}
                      </span>
                    </div>
                    <div className="ink-mod-item-actions">
                      {markdown && (
                        <button
                          type="button"
                          className="ink-btn ink-btn-quiet ink-btn-sm"
                          onClick={() => setExpandedId(isExpanded ? null : story.doc_id)}
                        >
                          {isExpanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
                          <span>{isExpanded ? 'Hide text' : 'Preview'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="ink-btn ink-btn-secondary ink-btn-sm"
                        disabled={busyDocId === story.doc_id}
                        onClick={() => void unhideStory(story.doc_id)}
                        data-testid={`ink-mod-unhide-${story.doc_id}`}
                      >
                        {busyDocId === story.doc_id ? (
                          <Loader2 size={14} className="ink-spin" aria-hidden="true" />
                        ) : (
                          <Eye size={14} aria-hidden="true" />
                        )}
                        <span>Unhide</span>
                      </button>
                    </div>
                  </div>
                  {isExpanded && markdown && (
                    <div className="ink-mod-preview">
                      <MarkdownBody markdown={markdown} />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Review queue (flagged Ink stories) */}
      <div className="ink-mod-section">
        <div className="ink-mod-heading">
          <ShieldAlert size={16} aria-hidden="true" />
          <h3>Review queue</h3>
        </div>
        <p className="ink-mod-help">
          Authors with Ink stories flagged by the sensitive-words filter or hidden-author list.
        </p>
        {flagsError && (
          <div className="ink-error ink-mod-inline-error" role="alert" data-testid="ink-mod-queue-error">
            <p>{flagsError}</p>
          </div>
        )}
        {flagsLoading ? (
          <div className="ink-skel ink-skel-line" />
        ) : flags.length === 0 ? (
          <p className="ink-mod-empty" data-testid="ink-mod-queue-empty">
            No flagged Ink stories.
          </p>
        ) : (
          <div className="ink-mod-list" data-testid="ink-mod-queue">
            {flags.map((flag) => {
              const isHiddenAuthor = hiddenUsers.includes(flag.username)
              return (
                <div
                  key={flag.username}
                  className="ink-mod-item"
                  data-testid={`ink-mod-flag-${flag.username}`}
                >
                  <div className="ink-mod-item-row">
                    <div className="ink-mod-item-copy">
                      <button
                        type="button"
                        className="ink-mod-author-btn"
                        onClick={() => onNavigate({ view: 'author', username: flag.username })}
                      >
                        @{flag.username}
                      </button>
                      <span>
                        {flag.flag_count} {flag.flag_count === 1 ? 'flag' : 'flags'} · Reason: {formatFlagReason(flag.matched_words)}
                      </span>
                    </div>
                    <div className="ink-mod-item-actions">
                      <button
                        type="button"
                        className={isHiddenAuthor ? 'ink-btn ink-btn-secondary ink-btn-sm' : 'ink-btn ink-btn-primary ink-btn-sm'}
                        disabled={busyUser === flag.username}
                        onClick={() => void toggleAutoHide(flag.username)}
                        data-testid={`ink-mod-flag-toggle-${flag.username}`}
                      >
                        {busyUser === flag.username ? (
                          <Loader2 size={14} className="ink-spin" aria-hidden="true" />
                        ) : (
                          <EyeOff size={14} aria-hidden="true" />
                        )}
                        <span>{isHiddenAuthor ? 'Hiding author' : 'Hide author'}</span>
                      </button>
                    </div>
                  </div>
                  {flag.doc_ids.length > 0 && (
                    <div className="ink-mod-flag-docs">
                      {flag.doc_ids.map((docId) => {
                        const alreadyHidden = hiddenIdSet.has(docId)
                        return (
                          <div key={docId} className="ink-mod-flag-doc">
                            <span className="ink-mod-doc-id">{docId}</span>
                            <div className="ink-mod-item-actions">
                              {!alreadyHidden && (
                                <button
                                  type="button"
                                  className="ink-btn ink-btn-quiet ink-btn-sm"
                                  onClick={() => onNavigate({ view: 'story', id: docId, author: flag.username })}
                                >
                                  Open
                                </button>
                              )}
                              {alreadyHidden ? (
                                <button
                                  type="button"
                                  className="ink-btn ink-btn-secondary ink-btn-sm"
                                  disabled={busyDocId === docId}
                                  onClick={() => void unhideStory(docId)}
                                  data-testid={`ink-mod-flag-unhide-${docId}`}
                                >
                                  <Eye size={14} aria-hidden="true" />
                                  <span>Unhide</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="ink-btn ink-btn-danger-ghost ink-btn-sm"
                                  disabled={busyDocId === docId}
                                  onClick={() => void hideStory(docId)}
                                  data-testid={`ink-mod-flag-hide-${docId}`}
                                >
                                  <EyeOff size={14} aria-hidden="true" />
                                  <span>Hide</span>
                                </button>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}

function SwitchRow({
  label,
  description,
  checked,
  disabled,
  onToggle,
  testId,
}: {
  label: string
  description: string
  checked: boolean
  disabled: boolean
  onToggle(): void
  testId: string
}) {
  return (
    <div className="ink-mod-switch-row">
      <div className="ink-mod-switch-copy">
        <strong>{label}</strong>
        <span>{description}</span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={onToggle}
        data-testid={testId}
        className={`ink-switch ${checked ? 'is-on' : ''}`}
      >
        <span className="ink-switch-thumb" />
      </button>
    </div>
  )
}
