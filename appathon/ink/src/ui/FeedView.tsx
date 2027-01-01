import { useMemo } from 'react'
import { BookOpen, EyeOff, FileText, PenLine, Search, X } from 'lucide-react'
import { collectTopTags, filterArticlesLocally, formatShortDate } from '../model.ts'
import type { InkModeration } from '../moderation.ts'
import type { Article, AuthorFace, FeedTab, InkRoute, Me, StoryFilter } from '../types.ts'
import { Avatar } from './Avatar.tsx'
import { ModerationView } from './ModerationView.tsx'

interface Props {
  me: Me | null
  isAdmin: boolean
  adminLoading: boolean
  moderation: InkModeration
  tab: FeedTab
  tag: string | null
  q: string
  status: StoryFilter
  articles: Article[]
  faces: Map<string, AuthorFace>
  followedCount: number
  loading: boolean
  error: string | null
  busy: boolean
  onNavigate(route: InkRoute): void
  onRetry(): void
  onSignIn(): void
  onWrite(): void
  onNotify(message: string): void
  onHideStory(article: Article): void
  onModerationChanged(): void
}

export function FeedView({
  me,
  isAdmin,
  adminLoading,
  moderation,
  tab,
  tag,
  q,
  status,
  articles,
  faces,
  followedCount,
  loading,
  error,
  busy,
  onNavigate,
  onRetry,
  onSignIn,
  onWrite,
  onNotify,
  onHideStory,
  onModerationChanged,
}: Props) {
  const topTags = useMemo(() => collectTopTags(articles, 10), [articles])

  const filtered = useMemo(() => {
    const statusFiltered = tab === 'stories' && status !== 'all'
      ? articles.filter((a) => a.status === status)
      : articles
    return filterArticlesLocally(statusFiltered, q, tag)
  }, [articles, tab, status, q, tag])

  const showFeatured = tab === 'discover' && !q && !tag && filtered.length >= 2
  const featured = showFeatured ? filtered[0]! : null
  const list = showFeatured ? filtered.slice(1) : filtered

  const openStory = (a: Article) => {
    if (tab === 'stories' && a.status === 'draft') {
      onNavigate({ view: 'write', id: a.id })
    } else {
      onNavigate({ view: 'story', id: a.id, author: a.author })
    }
  }

  return (
    <main className="ink-main" data-testid="ink-feed-view">
      <section className="ink-feed-hero">
        <div>
          <p className="ink-eyebrow">web10 Ink</p>
          <h1>Stories you own.</h1>
          <p className="ink-hero-sub">
            Long-form writing stored in your own web10 account. Draft in private, publish to your readers, and leave the algorithms behind.
          </p>
        </div>
        <div className="ink-search-wrap">
          <Search size={16} className="ink-search-icon" aria-hidden="true" />
          <input
            type="search"
            className="ink-search"
            aria-label="Search stories"
            placeholder="Search titles, authors, tags…"
            value={q}
            onChange={(e) => onNavigate({ view: 'feed', tab, tag, q: e.target.value, status })}
          />
          {q && (
            <button
              type="button"
              className="ink-search-clear"
              aria-label="Clear search"
              onClick={() => onNavigate({ view: 'feed', tab, tag, q: '', status })}
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </section>

      <nav className="ink-tabs" aria-label="Feed views">
        {([
          ['discover', 'Discover'],
          ['following', 'Following'],
          ['stories', 'Your stories'],
          ...(isAdmin ? [['moderation', 'Moderation'] as const] : []),
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="ink-tab"
            aria-current={tab === id ? 'page' : undefined}
            data-testid={`ink-tab-${id}`}
            onClick={() => onNavigate({ view: 'feed', tab: id, tag: null, q: '', status: 'all' })}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab === 'moderation' ? (
        adminLoading ? (
          <div className="ink-skeleton-list" aria-busy="true" aria-label="Checking permissions">
            <div className="ink-skeleton-card">
              <div className="ink-skel ink-skel-title" />
              <div className="ink-skel ink-skel-line" />
            </div>
          </div>
        ) : !isAdmin ? (
          <div className="ink-empty" data-testid="ink-not-found">
            <h2>Page not found</h2>
            <p>This page doesn&apos;t exist.</p>
            <button
              type="button"
              className="ink-btn ink-btn-secondary"
              onClick={() => onNavigate({ view: 'feed', tab: 'discover', tag: null, q: '', status: 'all' })}
            >
              Browse Discover
            </button>
          </div>
        ) : (
          <ModerationView
            moderation={moderation}
            onNotify={onNotify}
            onNavigate={onNavigate}
            onChanged={onModerationChanged}
          />
        )
      ) : (
      <>
      {tab === 'stories' && me && (
        <div className="ink-subfilters" role="group" aria-label="Story status">
          {([
            ['all', 'All'],
            ['draft', 'Drafts'],
            ['published', 'Published'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="ink-pill"
              aria-pressed={status === id}
              onClick={() => onNavigate({ view: 'feed', tab: 'stories', tag, q, status: id })}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {tab !== 'stories' && (topTags.length > 0 || tag) && (
        <div className="ink-tags-bar" aria-label="Filter by topic">
          <button
            type="button"
            className="ink-pill"
            aria-pressed={!tag}
            onClick={() => onNavigate({ view: 'feed', tab, tag: null, q, status })}
          >
            All topics
          </button>
          {topTags.map((t) => (
            <button
              key={t}
              type="button"
              className="ink-pill"
              aria-pressed={tag === t}
              onClick={() => onNavigate({ view: 'feed', tab, tag: tag === t ? null : t, q, status })}
            >
              #{t}
            </button>
          ))}
        </div>
      )}

      {tab !== 'discover' && !me ? (
        <div className="ink-empty">
          <span className="ink-empty-icon" aria-hidden="true">
            {tab === 'following' ? <BookOpen size={24} /> : <FileText size={24} />}
          </span>
          <h2>{tab === 'following' ? 'Sign in to read people you follow' : 'Sign in to see your stories'}</h2>
          <p>
            {tab === 'following'
              ? 'Your Following feed pulls published stories from the writers you follow on web10.'
              : 'Drafts live privately in your own web10 account until you choose to publish them.'}
          </p>
          <button type="button" className="ink-btn ink-btn-primary" onClick={onSignIn}>
            Sign in with web10
          </button>
        </div>
      ) : loading ? (
        <div className="ink-skeleton-list" aria-busy="true" aria-label="Loading stories">
          {[0, 1, 2].map((i) => (
            <div key={i} className="ink-skeleton-card">
              <div className="ink-skel ink-skel-line short" />
              <div className="ink-skel ink-skel-title" />
              <div className="ink-skel ink-skel-line" />
              <div className="ink-skel ink-skel-line medium" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="ink-error" role="alert">
          <h2>Could not load stories</h2>
          <p>{error}</p>
          <button type="button" className="ink-btn ink-btn-secondary" onClick={onRetry}>
            Try again
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="ink-empty" data-testid="ink-empty">
          <span className="ink-empty-icon" aria-hidden="true">
            <PenLine size={24} />
          </span>
          {q || tag ? (
            <>
              <h2>No matching stories</h2>
              <p>Try another search phrase or clear your active topic filter.</p>
              <button
                type="button"
                className="ink-btn ink-btn-secondary"
                onClick={() => onNavigate({ view: 'feed', tab, tag: null, q: '', status: 'all' })}
              >
                Clear filters
              </button>
            </>
          ) : tab === 'following' ? (
            <>
              <h2>{followedCount === 0 ? 'You are not following anyone yet' : 'Quiet on the shelf'}</h2>
              <p>
                {followedCount === 0
                  ? 'Follow writers on web10 Social and their published stories will appear here automatically.'
                  : 'None of the writers you follow have published a story on web10 Ink yet.'}
              </p>
              <button
                type="button"
                className="ink-btn ink-btn-secondary"
                onClick={() => onNavigate({ view: 'feed', tab: 'discover', tag: null, q: '', status: 'all' })}
              >
                Browse Discover
              </button>
            </>
          ) : tab === 'stories' ? (
            <>
              <h2>Your desk is clear</h2>
              <p>Start a private draft in seconds. Nothing goes public until you press Publish.</p>
              <button type="button" className="ink-btn ink-btn-primary" onClick={onWrite}>
                Write your first story
              </button>
            </>
          ) : (
            <>
              <h2>No stories published yet</h2>
              <p>Be the first to put something worth reading on web10 Ink.</p>
              <button type="button" className="ink-btn ink-btn-primary" onClick={onWrite}>
                Write the first story
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="ink-feed-body">
          {featured && (
            <article className="ink-featured" data-testid="ink-story-card">
              <div className="ink-featured-copy">
                <div className="ink-byline">
                  <button
                    type="button"
                    className="ink-author-link"
                    onClick={() => onNavigate({ view: 'author', username: featured.author })}
                  >
                    <Avatar name={faces.get(featured.author)?.displayName ?? featured.author} url={faces.get(featured.author)?.avatarUrl} />
                    <span>{faces.get(featured.author)?.displayName ?? featured.author}</span>
                  </button>
                  <span className="ink-sep" aria-hidden="true">·</span>
                  <span>{formatShortDate(featured.publishedAt || featured.updatedAt)}</span>
                  <span className="ink-sep" aria-hidden="true">·</span>
                  <span>{featured.readMinutes} min read</span>
                </div>
                <button type="button" className="ink-featured-title" onClick={() => openStory(featured)}>
                  {featured.title}
                </button>
                <p className="ink-featured-excerpt">{featured.excerpt}</p>
                <div className="ink-card-foot">
                  {featured.tags.length > 0 ? (
                    <div className="ink-card-tags">
                      {featured.tags.map((t) => (
                        <button
                          key={t}
                          type="button"
                          className="ink-tag"
                          onClick={() => onNavigate({ view: 'feed', tab, tag: t, q, status })}
                        >
                          #{t}
                        </button>
                      ))}
                    </div>
                  ) : <span />}
                  {isAdmin && tab !== 'stories' && (
                    <button
                      type="button"
                      className="ink-mod-inline-btn"
                      disabled={busy}
                      onClick={() => onHideStory(featured)}
                      data-testid={`ink-hide-story-${featured.id}`}
                    >
                      <EyeOff size={13} aria-hidden="true" />
                      <span>Hide</span>
                    </button>
                  )}
                </div>
              </div>
              {featured.coverUrl && (
                <button
                  type="button"
                  className="ink-featured-cover"
                  onClick={() => openStory(featured)}
                  aria-label={`Read ${featured.title}`}
                >
                  <img src={featured.coverUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
                </button>
              )}
            </article>
          )}

          <div className="ink-story-list">
            {list.map((article) => {
              const face = faces.get(article.author)
              const displayName = face?.displayName ?? article.author
              return (
                <article key={article.id} className="ink-story-card" data-testid="ink-story-card">
                  <div className="ink-story-copy">
                    <div className="ink-byline">
                      <button
                        type="button"
                        className="ink-author-link"
                        onClick={() => onNavigate({ view: 'author', username: article.author })}
                      >
                        <Avatar name={displayName} url={face?.avatarUrl} />
                        <span>{displayName}</span>
                      </button>
                      <span className="ink-sep" aria-hidden="true">·</span>
                      <span>{formatShortDate(article.publishedAt || article.updatedAt)}</span>
                      <span className="ink-sep" aria-hidden="true">·</span>
                      <span>{article.readMinutes} min read</span>
                      {tab === 'stories' && (
                        <span className={`ink-status-badge ink-status-${article.status}`}>
                          {article.status === 'published' ? 'Published' : 'Draft'}
                        </span>
                      )}
                    </div>
                    <button type="button" className="ink-story-title" onClick={() => openStory(article)}>
                      {article.title}
                    </button>
                    <p className="ink-story-excerpt">{article.excerpt}</p>
                    <div className="ink-card-foot">
                      <div className="ink-card-tags">
                        {article.tags.map((t) => (
                          <button
                            key={t}
                            type="button"
                            className="ink-tag"
                            onClick={() => onNavigate({ view: 'feed', tab, tag: t, q, status })}
                          >
                            #{t}
                          </button>
                        ))}
                      </div>
                      {tab === 'stories' ? (
                        <button
                          type="button"
                          className="ink-inline-action"
                          onClick={() => onNavigate({ view: 'write', id: article.id })}
                        >
                          Edit
                        </button>
                      ) : isAdmin ? (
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
                      ) : null}
                    </div>
                  </div>
                  {article.coverUrl && (
                    <button
                      type="button"
                      className="ink-story-thumb"
                      onClick={() => openStory(article)}
                      aria-label={`Read ${article.title}`}
                    >
                      <img src={article.coverUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
                    </button>
                  )}
                </article>
              )
            })}
          </div>
        </div>
      )}
      </>
      )}
    </main>
  )
}
