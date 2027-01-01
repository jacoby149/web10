import { useCallback, useEffect, useMemo, useState } from 'react'
import { currentUser, getClient, listenForSignIn, signIn, signOut } from './auth.ts'
import { parseRoute, routeSearch } from './model.ts'
import { InkModeration } from './moderation.ts'
import { InkStore, errorText, needsApproval } from './store.ts'
import type { Article, ArticleDraftInput, AuthorFace, InkRoute, Me } from './types.ts'
import { ArticleEditor } from './ui/ArticleEditor.tsx'
import { AuthorView } from './ui/AuthorView.tsx'
import { FeedView } from './ui/FeedView.tsx'
import { Header } from './ui/Header.tsx'
import { ReaderView } from './ui/ReaderView.tsx'

export function App() {
  const [me, setMe] = useState<Me | null>(() => currentUser())
  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    document.documentElement.dataset.theme === 'light' ? 'light' : 'dark',
  )
  const [route, setRoute] = useState<InkRoute>(() => parseRoute(location.search))
  const [articles, setArticles] = useState<Article[]>([])
  const [activeArticle, setActiveArticle] = useState<Article | null>(null)
  const [faces, setFaces] = useState<Map<string, AuthorFace>>(() => new Map())
  const [followedCount, setFollowedCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)
  const [isAdmin, setIsAdmin] = useState(false)
  const [adminLoading, setAdminLoading] = useState(() => Boolean(currentUser()))
  const [hiddenUsers, setHiddenUsers] = useState<string[]>([])

  const store = useMemo(
    () => new InkStore(me ? getClient() : null, me),
    [me?.provider, me?.username],
  )

  const moderation = useMemo(
    () => new InkModeration({ provider: store.provider }),
    [store.provider],
  )

  // Node-admin gate: matches Social's useNodeAdmin (`POST /am_admin`).
  useEffect(() => {
    let cancelled = false
    if (!me) {
      setIsAdmin(false)
      setAdminLoading(false)
      setHiddenUsers([])
      return
    }
    setAdminLoading(true)
    void moderation.checkAdmin().then(async (admin) => {
      if (cancelled) return
      setIsAdmin(admin)
      if (admin) {
        try {
          const cfg = await moderation.getSettings()
          if (!cancelled) setHiddenUsers(cfg.auto_hide_users)
        } catch {
          if (!cancelled) setHiddenUsers([])
        }
      } else {
        setHiddenUsers([])
      }
    }).finally(() => {
      if (!cancelled) setAdminLoading(false)
    })
    return () => { cancelled = true }
  }, [me?.username, me?.provider, moderation, reloadTick])

  const notify = useCallback((message: string) => {
    setToast(message)
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev))
    }, 3200)
  }, [])

  const navigate = useCallback((next: InkRoute, replace = false) => {
    const search = routeSearch(next)
    const target = `${location.pathname}${search}`
    if (replace) history.replaceState(null, '', target)
    else history.pushState(null, '', target)
    setRoute(next)
    setError(null)
  }, [])

  useEffect(() => {
    const onPop = () => {
      setRoute(parseRoute(location.search))
      setError(null)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => {
    return listenForSignIn(() => {
      setMe(currentUser())
      setReloadTick((t) => t + 1)
    })
  }, [])

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark'
      document.documentElement.dataset.theme = next
      localStorage.setItem('ink-theme', next)
      return next
    })
  }, [])

  const handleSignIn = useCallback(async () => {
    try {
      const user = await signIn()
      setMe(user)
      setReloadTick((t) => t + 1)
      notify(`Signed in as ${user.username}`)
    } catch (err) {
      notify(errorText(err))
    }
  }, [notify])

  const handleSignOut = useCallback(() => {
    signOut()
    setMe(null)
    setReloadTick((t) => t + 1)
    notify('Signed out')
  }, [notify])

  const handleWrite = useCallback(() => {
    if (!me) {
      void handleSignIn().then(() => navigate({ view: 'write', id: null }))
      return
    }
    navigate({ view: 'write', id: null })
  }, [me, handleSignIn, navigate])

  // Load route data whenever the view, tab, tag, auth identity, or reload tick changes.
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      setError(null)
      if (route.view === 'feed') {
        if (route.tab === 'moderation') {
          setLoading(false)
          return
        }
        if (route.tab !== 'discover' && !me) {
          setArticles([])
          setLoading(false)
          return
        }
        setLoading(true)
        try {
          if (route.tab === 'discover') {
            const list = await store.fetchDiscover({ tag: route.tag })
            if (cancelled) return
            setArticles(list)
            const faceMap = await store.fetchFaces(list.map((a) => a.author))
            if (!cancelled) setFaces(faceMap)
          } else if (route.tab === 'following') {
            const res = await store.fetchFollowing()
            if (cancelled) return
            setArticles(res.articles)
            setFollowedCount(res.followedCount)
            const faceMap = await store.fetchFaces(res.articles.map((a) => a.author))
            if (!cancelled) setFaces(faceMap)
          } else {
            const mine = await store.listMine()
            if (cancelled) return
            setArticles(mine)
            const faceMap = await store.fetchFaces(me ? [me.username] : [])
            if (!cancelled) setFaces(faceMap)
          }
        } catch (err) {
          if (cancelled) return
          if (needsApproval(err)) {
            setError('Approve web10 Ink in the sign-in window to load your stories.')
          } else {
            setError(errorText(err))
          }
        } finally {
          if (!cancelled) setLoading(false)
        }
        return
      }

      if (route.view === 'author') {
        setLoading(true)
        try {
          const [list, faceMap] = await Promise.all([
            store.fetchAuthorArticles(route.username),
            store.fetchFaces([route.username]),
          ])
          if (cancelled) return
          setArticles(list)
          setFaces(faceMap)
        } catch (err) {
          if (!cancelled) setError(errorText(err))
        } finally {
          if (!cancelled) setLoading(false)
        }
        return
      }

      if (route.view === 'story') {
        setLoading(true)
        setActiveArticle(null)
        try {
          const story = await store.fetchStory(route.id)
          if (cancelled) return
          setActiveArticle(story)
          const faceMap = await store.fetchFaces([story.author])
          if (!cancelled) setFaces(faceMap)
        } catch (err) {
          if (!cancelled) setError(errorText(err))
        } finally {
          if (!cancelled) setLoading(false)
        }
        return
      }

      if (route.view === 'write') {
        if (!route.id || !me) {
          setActiveArticle(null)
          setLoading(false)
          return
        }
        setLoading(true)
        try {
          const story = await store.fetchStory(route.id)
          if (cancelled) return
          setActiveArticle(story)
        } catch (err) {
          if (!cancelled) setError(errorText(err))
        } finally {
          if (!cancelled) setLoading(false)
        }
      }
    }

    void load()
    return () => { cancelled = true }
  }, [
    route.view,
    route.view === 'feed' ? route.tab : '',
    route.view === 'feed' ? route.tag : '',
    route.view === 'author' ? route.username : '',
    route.view === 'story' ? route.id : '',
    route.view === 'write' ? route.id : '',
    me?.username,
    me?.provider,
    store,
    reloadTick,
  ])

  const handleSaveDraft = useCallback(async (existing: Article | null, input: ArticleDraftInput) => {
    setBusy(true)
    setError(null)
    try {
      const saved = await store.saveDraft(existing, input)
      setActiveArticle(saved)
      if (!existing) navigate({ view: 'write', id: saved.id }, true)
      notify(saved.status === 'published' ? 'Changes saved.' : 'Draft saved to your web10.')
    } catch (err) {
      setError(needsApproval(err) ? 'Sign in and approve web10 Ink permissions first.' : errorText(err))
    } finally {
      setBusy(false)
    }
  }, [store, navigate, notify])

  const handlePublish = useCallback(async (existing: Article | null, input: ArticleDraftInput) => {
    setBusy(true)
    setError(null)
    try {
      const published = await store.publish(existing, input)
      setActiveArticle(published)
      navigate({ view: 'story', id: published.id, author: published.author })
      notify(
        published.reviewStatus === 'pending'
          ? 'Submitted — waiting for approval before appearing on Discover.'
          : 'Published to Discover.',
      )
    } catch (err) {
      setError(needsApproval(err) ? 'Sign in and approve web10 Ink permissions first.' : errorText(err))
    } finally {
      setBusy(false)
    }
  }, [store, navigate, notify])

  const handleUnpublish = useCallback(async (article: Article) => {
    setBusy(true)
    try {
      const draft = await store.unpublish(article)
      setActiveArticle(draft)
      notify('Moved back to private drafts.')
    } catch (err) {
      notify(errorText(err))
    } finally {
      setBusy(false)
    }
  }, [store, notify])

  const handleDelete = useCallback(async (article: Article) => {
    setBusy(true)
    try {
      await store.remove(article)
      setActiveArticle(null)
      navigate({ view: 'feed', tab: 'stories', tag: null, q: '', status: 'all' })
      notify('Story deleted.')
    } catch (err) {
      notify(errorText(err))
    } finally {
      setBusy(false)
    }
  }, [store, navigate, notify])

  const handleHideStory = useCallback(async (article: Article) => {
    setBusy(true)
    try {
      await moderation.hideStory(article.id)
      setArticles((prev) => prev.filter((a) => a.id !== article.id))
      if (route.view === 'story' && route.id === article.id) {
        setActiveArticle(null)
        navigate({ view: 'feed', tab: 'discover', tag: null, q: '', status: 'all' })
      }
      notify('Story hidden from Discover.')
    } catch (err) {
      notify(errorText(err))
    } finally {
      setBusy(false)
    }
  }, [moderation, route, navigate, notify])

  const handleToggleHideAuthor = useCallback(async (username: string) => {
    const hide = !hiddenUsers.includes(username)
    setBusy(true)
    try {
      const next = await moderation.setUserAutoHidden(username, hide)
      setHiddenUsers(next)
      if (hide) {
        setArticles((prev) => prev.filter((a) => a.author !== username))
      }
      notify(hide ? `Hiding @${username} from Discover.` : `Restored @${username} to Discover.`)
      setReloadTick((t) => t + 1)
    } catch (err) {
      notify(errorText(err))
    } finally {
      setBusy(false)
    }
  }, [moderation, hiddenUsers, notify])

  const retry = useCallback(() => setReloadTick((t) => t + 1), [])

  return (
    <div className="ink-shell">
      <Header
        me={me}
        theme={theme}
        route={route}
        onNavigate={navigate}
        onWrite={handleWrite}
        onToggleTheme={toggleTheme}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
      />

      {route.view === 'feed' && (
        <FeedView
          me={me}
          isAdmin={isAdmin}
          adminLoading={adminLoading}
          moderation={moderation}
          tab={route.tab}
          tag={route.tag}
          q={route.q}
          status={route.status}
          articles={articles}
          faces={faces}
          followedCount={followedCount}
          loading={loading}
          error={error}
          busy={busy}
          onNavigate={navigate}
          onRetry={retry}
          onSignIn={handleSignIn}
          onWrite={handleWrite}
          onNotify={notify}
          onHideStory={handleHideStory}
          onModerationChanged={() => setReloadTick((t) => t + 1)}
        />
      )}

      {route.view === 'author' && (
        <AuthorView
          username={route.username}
          face={faces.get(route.username) ?? null}
          articles={articles}
          loading={loading}
          error={error}
          isAdmin={isAdmin}
          isAuthorHidden={hiddenUsers.includes(route.username)}
          busy={busy}
          onNavigate={navigate}
          onRetry={retry}
          onHideStory={handleHideStory}
          onToggleHideAuthor={handleToggleHideAuthor}
        />
      )}

      {route.view === 'story' && (
        <ReaderView
          article={activeArticle}
          face={activeArticle ? (faces.get(activeArticle.author) ?? null) : null}
          loading={loading}
          error={error}
          busy={busy}
          isAdmin={isAdmin}
          isAuthorHidden={Boolean(activeArticle && hiddenUsers.includes(activeArticle.author))}
          onNavigate={navigate}
          onRetry={retry}
          onUnpublish={handleUnpublish}
          onDelete={handleDelete}
          onHideStory={handleHideStory}
          onToggleHideAuthor={handleToggleHideAuthor}
        />
      )}

      {route.view === 'write' && (
        <ArticleEditor
          me={me}
          initial={activeArticle}
          loading={loading}
          saving={busy}
          error={error}
          onNavigate={navigate}
          onSignIn={handleSignIn}
          onSaveDraft={handleSaveDraft}
          onPublish={handlePublish}
        />
      )}

      <footer className="ink-footer">
        <span>web10 Ink · Stories stored on your own web10 node</span>
        <span>
          <a href="assistant-contract.json" target="_blank" rel="noopener noreferrer">Contract</a>
        </span>
      </footer>

      {toast && (
        <div className="ink-toast" role="status" aria-live="polite" data-testid="ink-toast">
          {toast}
        </div>
      )}
    </div>
  )
}
