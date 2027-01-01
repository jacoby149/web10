import { useState } from 'react'
import { ArrowLeft, EyeOff, PenLine } from 'lucide-react'
import { formatShortDate } from '../model.ts'
import type { Article, AuthorFace, InkRoute } from '../types.ts'
import { Avatar } from './Avatar.tsx'

interface Props {
  username: string
  face: AuthorFace | null
  articles: Article[]
  loading: boolean
  error: string | null
  isAdmin: boolean
  isAuthorHidden: boolean
  busy: boolean
  onNavigate(route: InkRoute): void
  onRetry(): void
  onHideStory(article: Article): void
  onToggleHideAuthor(username: string): void
}

export function AuthorView({
  username,
  face,
  articles,
  loading,
  error,
  isAdmin,
  isAuthorHidden,
  busy,
  onNavigate,
  onRetry,
  onHideStory,
  onToggleHideAuthor,
}: Props) {
  const [confirmHideAuthor, setConfirmHideAuthor] = useState(false)
  const displayName = face?.displayName ?? username
  return (
    <main className="ink-main ink-author-page" data-testid="ink-author-view">
      <button
        type="button"
        className="ink-back"
        onClick={() => onNavigate({ view: 'feed', tab: 'discover', tag: null, q: '', status: 'all' })}
      >
        <ArrowLeft size={16} aria-hidden="true" />
        <span>Back to stories</span>
      </button>

      <section className="ink-author-hero">
        <Avatar name={displayName} url={face?.avatarUrl} size="lg" />
        <div className="ink-author-meta">
          <h1>{displayName}</h1>
          <p className="ink-author-handle">@{username}</p>
          {face?.bio && <p className="ink-author-bio">{face.bio}</p>}
          {!loading && !error && (
            <p className="ink-author-count">
              {articles.length} {articles.length === 1 ? 'story' : 'stories'} published
            </p>
          )}
          {isAdmin && (
            <div className="ink-mod-author-bar">
              <button
                type="button"
                className={isAuthorHidden ? 'ink-btn ink-btn-secondary ink-btn-sm' : 'ink-btn ink-btn-danger-ghost ink-btn-sm'}
                disabled={busy}
                onClick={() => setConfirmHideAuthor(true)}
                data-testid="ink-author-hide-toggle"
              >
                <EyeOff size={14} aria-hidden="true" />
                <span>{isAuthorHidden ? `Hiding @${username}` : `Hide @${username}`}</span>
              </button>
            </div>
          )}
        </div>
      </section>

      {loading ? (
        <div className="ink-skeleton-list" aria-busy="true">
          {[0, 1].map((i) => (
            <div key={i} className="ink-skeleton-card">
              <div className="ink-skel ink-skel-title" />
              <div className="ink-skel ink-skel-line" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="ink-error" role="alert">
          <h2>Could not load author</h2>
          <p>{error}</p>
          <button type="button" className="ink-btn ink-btn-secondary" onClick={onRetry}>
            Try again
          </button>
        </div>
      ) : articles.length === 0 ? (
        <div className="ink-empty">
          <span className="ink-empty-icon" aria-hidden="true">
            <PenLine size={24} />
          </span>
          <h2>No published stories yet</h2>
          <p>@{username} hasn&apos;t published any stories on web10 Ink yet.</p>
        </div>
      ) : (
        <div className="ink-story-list">
          {articles.map((article) => (
            <article key={article.id} className="ink-story-card" data-testid="ink-story-card">
              <div className="ink-story-copy">
                <div className="ink-byline">
                  <span>{formatShortDate(article.publishedAt || article.updatedAt)}</span>
                  <span className="ink-sep" aria-hidden="true">·</span>
                  <span>{article.readMinutes} min read</span>
                </div>
                <button
                  type="button"
                  className="ink-story-title"
                  onClick={() => onNavigate({ view: 'story', id: article.id, author: article.author })}
                >
                  {article.title}
                </button>
                <p className="ink-story-excerpt">{article.excerpt}</p>
                <div className="ink-card-foot">
                  {article.tags.length > 0 ? (
                    <div className="ink-card-tags">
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
                  ) : <span />}
                  {isAdmin && (
                    <button
                      type="button"
                      className="ink-mod-inline-btn"
                      disabled={busy}
                      onClick={() => onHideStory(article)}
                      data-testid={`ink-hide-story-${article.id}`}
                    >
                      <EyeOff size={13} aria-hidden="true" />
                      <span>Hide</span>
                    </button>
                  )}
                </div>
              </div>
              {article.coverUrl && (
                <button
                  type="button"
                  className="ink-story-thumb"
                  onClick={() => onNavigate({ view: 'story', id: article.id, author: article.author })}
                  aria-label={`Read ${article.title}`}
                >
                  <img src={article.coverUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
                </button>
              )}
            </article>
          ))}
        </div>
      )}

      {isAdmin && confirmHideAuthor && (
        <div className="ink-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ink-hide-author-title">
          <div className="ink-modal">
            <h2 id="ink-hide-author-title">
              {isAuthorHidden ? `Restore @${username} to Discover?` : `Hide @${username} from Discover?`}
            </h2>
            <p>
              {isAuthorHidden
                ? `This removes @${username} from this node's hidden-authors list and restores their Discover items.`
                : `This adds @${username} to this node's hidden-authors list and retroactively hides their existing Discover items. Their own copies stay intact.`}
            </p>
            <div className="ink-modal-actions">
              <button type="button" className="ink-btn ink-btn-secondary" onClick={() => setConfirmHideAuthor(false)}>
                Cancel
              </button>
              <button
                type="button"
                className={isAuthorHidden ? 'ink-btn ink-btn-primary' : 'ink-btn ink-btn-danger'}
                disabled={busy}
                data-testid="ink-confirm-hide-author"
                onClick={() => {
                  setConfirmHideAuthor(false)
                  onToggleHideAuthor(username)
                }}
              >
                {isAuthorHidden ? 'Restore author' : 'Hide author'}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}
