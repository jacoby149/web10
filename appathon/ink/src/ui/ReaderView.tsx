import { useState } from 'react'
import { ArrowLeft, Check, Copy, EyeOff, PenLine, Share2, Shield, Trash2 } from 'lucide-react'
import { SOCIAL_ORIGIN } from '../config.ts'
import { formatShortDate, routeSearch, socialComposeUrl } from '../model.ts'
import type { Article, AuthorFace, InkRoute } from '../types.ts'
import { Avatar } from './Avatar.tsx'
import { MarkdownBody } from './MarkdownBody.tsx'

interface Props {
  article: Article | null
  face: AuthorFace | null
  loading: boolean
  error: string | null
  busy: boolean
  isAdmin: boolean
  isAuthorHidden: boolean
  onNavigate(route: InkRoute): void
  onRetry(): void
  onUnpublish(article: Article): void
  onDelete(article: Article): void
  onHideStory(article: Article): void
  onToggleHideAuthor(username: string): void
}

export function ReaderView({
  article,
  face,
  loading,
  error,
  busy,
  isAdmin,
  isAuthorHidden,
  onNavigate,
  onRetry,
  onUnpublish,
  onDelete,
  onHideStory,
  onToggleHideAuthor,
}: Props) {
  const [copied, setCopied] = useState(false)
  const [confirmAction, setConfirmAction] = useState<'unpublish' | 'delete' | 'hide-author' | null>(null)

  if (loading) {
    return (
      <main className="ink-main ink-reader" aria-busy="true" data-testid="ink-reader-view">
        <div className="ink-skel ink-skel-line short" />
        <div className="ink-skel ink-skel-hero-title" />
        <div className="ink-skel ink-skel-line medium" />
        <div className="ink-skel ink-skel-cover" />
        <div className="ink-skel ink-skel-line" />
        <div className="ink-skel ink-skel-line" />
        <div className="ink-skel ink-skel-line medium" />
      </main>
    )
  }

  if (error || !article) {
    return (
      <main className="ink-main ink-reader" data-testid="ink-reader-view">
        <button
          type="button"
          className="ink-back"
          onClick={() => onNavigate({ view: 'feed', tab: 'discover', tag: null, q: '', status: 'all' })}
        >
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Back to stories</span>
        </button>
        <div className="ink-error" role="alert">
          <h2>Story unavailable</h2>
          <p>{error ?? 'This story could not be found.'}</p>
          <button type="button" className="ink-btn ink-btn-secondary" onClick={onRetry}>
            Try again
          </button>
        </div>
      </main>
    )
  }

  const displayName = face?.displayName ?? article.author
  const shareUrl = `${location.origin}${location.pathname}${routeSearch({ view: 'story', id: article.id, author: article.author })}`
  const composeUrl = socialComposeUrl(SOCIAL_ORIGIN, shareUrl)

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      window.prompt('Copy story link:', shareUrl)
    }
  }

  return (
    <main className="ink-main ink-reader" data-testid="ink-reader-view">
      <button
        type="button"
        className="ink-back"
        onClick={() => onNavigate({ view: 'feed', tab: article.status === 'draft' ? 'stories' : 'discover', tag: null, q: '', status: 'all' })}
      >
        <ArrowLeft size={16} aria-hidden="true" />
        <span>{article.status === 'draft' ? 'Back to your stories' : 'Back to stories'}</span>
      </button>

      <article className="ink-article">
        {article.status === 'draft' && (
          <p className="ink-draft-banner">Private draft — only you can see this until you publish it.</p>
        )}
        <h1 className="ink-article-title">{article.title}</h1>
        {article.subtitle && <p className="ink-article-subtitle">{article.subtitle}</p>}

        <div className="ink-article-meta">
          <button
            type="button"
            className="ink-author-block"
            onClick={() => onNavigate({ view: 'author', username: article.author })}
          >
            <Avatar name={displayName} url={face?.avatarUrl} size="md" />
            <span className="ink-author-block-text">
              <strong>{displayName}</strong>
              <span>
                @{article.author} · {formatShortDate(article.publishedAt || article.updatedAt)} · {article.readMinutes} min read
              </span>
            </span>
          </button>

          <div className="ink-article-actions">
            {article.status === 'published' && (
              <>
                <button type="button" className="ink-btn ink-btn-secondary ink-btn-sm" onClick={copyLink}>
                  {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                  <span>{copied ? 'Copied' : 'Copy link'}</span>
                </button>
                <a
                  className="ink-btn ink-btn-secondary ink-btn-sm"
                  href={composeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="ink-post-social"
                >
                  <Share2 size={15} aria-hidden="true" />
                  <span>Post to Social</span>
                </a>
              </>
            )}
            {article.mine && (
              <button
                type="button"
                className="ink-btn ink-btn-secondary ink-btn-sm"
                onClick={() => onNavigate({ view: 'write', id: article.id })}
                data-testid="ink-edit-story"
              >
                <PenLine size={15} aria-hidden="true" />
                <span>Edit</span>
              </button>
            )}
          </div>
        </div>

        {article.coverUrl && (
          <figure className="ink-cover">
            <img src={article.coverUrl} alt="" referrerPolicy="no-referrer" />
          </figure>
        )}

        {article.mine && article.reviewStatus && article.reviewStatus !== 'approved' && (
          <div className="ink-mod-item" role="status" data-testid="ink-review-banner">
            <div className="ink-mod-item-copy">
              <strong>
                {article.reviewStatus === 'pending'
                  ? 'Waiting for approval'
                  : article.reviewStatus === 'rejected'
                    ? 'Not approved for Discover'
                    : 'Removed from Discover'}
              </strong>
              <span>
                {article.reviewNote || (article.reviewStatus === 'pending'
                  ? 'Only you and reviewers can see this until it is approved.'
                  : 'Your private copy is intact. You can edit and submit again.')}
              </span>
            </div>
          </div>
        )}

        <MarkdownBody markdown={article.markdown} />

        {article.tags.length > 0 && (
          <div className="ink-article-tags">
            {article.tags.map((t) => (
              <button
                key={t}
                type="button"
                className="ink-tag"
                onClick={() => onNavigate({ view: 'feed', tab: 'discover', tag: t, q: '', status: 'all' })}
              >
                #{t}
              </button>
            ))}
          </div>
        )}

        {article.mine && (
          <div className="ink-owner-bar">
            {article.status === 'published' && (
              <button
                type="button"
                className="ink-btn ink-btn-quiet ink-btn-sm"
                disabled={busy}
                onClick={() => setConfirmAction('unpublish')}
                data-testid="ink-unpublish-btn"
              >
                <EyeOff size={15} aria-hidden="true" />
                <span>Unpublish</span>
              </button>
            )}
            <button
              type="button"
              className="ink-btn ink-btn-danger-ghost ink-btn-sm"
              disabled={busy}
              onClick={() => setConfirmAction('delete')}
              data-testid="ink-delete-btn"
            >
              <Trash2 size={15} aria-hidden="true" />
              <span>Delete</span>
            </button>
          </div>
        )}
        {isAdmin && article.status === 'published' && (
          <div className="ink-mod-reader-bar" data-testid="ink-reader-mod-bar">
            <span className="ink-mod-reader-label">
              <Shield size={14} aria-hidden="true" />
              Moderation
            </span>
            <div className="ink-mod-item-actions">
              <button
                type="button"
                className="ink-btn ink-btn-danger-ghost ink-btn-sm"
                disabled={busy}
                onClick={() => onHideStory(article)}
                data-testid="ink-reader-hide-story"
              >
                <EyeOff size={14} aria-hidden="true" />
                <span>Hide from Discover</span>
              </button>
              <button
                type="button"
                className={isAuthorHidden ? 'ink-btn ink-btn-secondary ink-btn-sm' : 'ink-btn ink-btn-quiet ink-btn-sm'}
                disabled={busy}
                onClick={() => setConfirmAction('hide-author')}
                data-testid="ink-reader-hide-author"
              >
                <span>{isAuthorHidden ? `Hiding @${article.author}` : `Hide @${article.author}`}</span>
              </button>
            </div>
          </div>
        )}
      </article>

      {confirmAction && (
        <div className="ink-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ink-confirm-title">
          <div className="ink-modal">
            <h2 id="ink-confirm-title">
              {confirmAction === 'unpublish'
                ? 'Unpublish this story?'
                : confirmAction === 'hide-author'
                  ? (isAuthorHidden ? `Restore @${article.author} to Discover?` : `Hide @${article.author} from Discover?`)
                  : 'Delete this story forever?'}
            </h2>
            <p>
              {confirmAction === 'unpublish'
                ? 'It will be removed from Discover and kept as a private draft in your web10 account.'
                : confirmAction === 'hide-author'
                  ? (isAuthorHidden
                    ? `This removes @${article.author} from this node's hidden-authors list and restores their Discover items.`
                    : `This adds @${article.author} to this node's hidden-authors list and retroactively hides their existing Discover items. Their own copies stay intact.`)
                  : 'This permanently deletes the story document from your web10 account. This cannot be undone.'}
            </p>
            <div className="ink-modal-actions">
              <button type="button" className="ink-btn ink-btn-secondary" onClick={() => setConfirmAction(null)}>
                Cancel
              </button>
              <button
                type="button"
                className={
                  confirmAction === 'delete' || (confirmAction === 'hide-author' && !isAuthorHidden)
                    ? 'ink-btn ink-btn-danger'
                    : 'ink-btn ink-btn-primary'
                }
                disabled={busy}
                data-testid="ink-confirm-action"
                onClick={() => {
                  const action = confirmAction
                  setConfirmAction(null)
                  if (action === 'unpublish') onUnpublish(article)
                  else if (action === 'hide-author') onToggleHideAuthor(article.author)
                  else onDelete(article)
                }}
              >
                {confirmAction === 'unpublish'
                  ? 'Unpublish'
                  : confirmAction === 'hide-author'
                    ? (isAuthorHidden ? 'Restore author' : 'Hide author')
                    : 'Delete forever'}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}
