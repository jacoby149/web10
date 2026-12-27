import { isDurationShortVideo, isTorahProfile } from '@/lib/contentProfile';
import { ReliableImage } from '@web10/discover/image';
// The watch page (watch-page.md) — the YouTube-shaped video destination.
//
// Click a landscape video in the Video wall → /watch/:postId?from=discover&
// knobs=…[&related=…][&t=…]. A big `mode="full"` player + a "What's next"
// queue (the loaded Discover board, re-ranked by the tunable relatedness) +
// comments below + the author overlay (not a navigation). The URL is the
// entire state: no client-side preservation — ?t= is the playback position,
// ?knobs= is the ranking, ?related= is the relatedness. Refresh / back / share
// all rebuild the exact state.
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useActingAuthor, getActingAuthor, matchesActingAuthor } from '@/data/actingIdentity';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { User } from 'lucide-react';
import { VideoPlayer, sourceFromMedia } from '@/components/Feed/VideoPlayer';
import { PostIdentityRow, PostStatsRow, PostActionBar } from '@/components/Feed/PostDetail';
import { ExpandablePostBody } from '@/components/Feed/ExpandablePostBody';
import { CommentThread } from '@/components/Feed/CommentThread';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  readDiscoverFeed,
  readPostById,
  resolveMediaRefs,
  getV3Client,
  getDiscoverGroupId,
  extractUsername,
  toggleReactionKind,
  readRepostCounts,
  readMyRepostedIds,
  readViewCount,
  trackVideoViewport,
  readUserProfile,
  isFollowing,
  followUser,
  unfollowUser,
  saveSettings,
  mediaRefId,
  fromResolvedMediaRef,
  type PostRecord,
  type MediaRecord,
  type ProfileRecord,
  type ResolvedMediaRef,
  type ReactionKind,
} from '@/data';
import { getWapi } from '@/data/wapi';
import { PostMediaRenewal } from '@/components/Feed/PostMediaRenewal';
import { useRepost } from '@/context/RepostContext';
import { useComposer } from '@/context/ComposerContext';
import { defaultKnobState, knobStateToSort, type KnobState, type PowerMeanSortConfig } from '@/lib/powerMean';
import {
  rankWatchQueue,
  RELATEDNESS_PRESETS,
  parseRelatednessParam,
  encodeRelatednessParam,
  type RelatednessId,
} from '@/lib/watchQueue';
import { cn } from '@/lib/utils';
import {
  HoverVideo,
  Avatar,
  AvatarFallback,
  hashToColor,
  timeAgo,
} from '@web10/discover';

const LOG = (...args: unknown[]) => console.log('[social:watch]', ...args);

// The page size for the board read (the "What's next" queue's "load more"
// increment — the same PAGE_SIZE the Video wall + Shorts wall page at).
const PAGE_SIZE = 50;

// ── ?knobs= parsing (the same 5-detent encoding DiscoverScreen uses) ─────────
const KNOB_KEYS: (keyof KnobState)[] = ['recency', 'likes', 'comments', 'halfLife', 'character'];

function parseWatchKnobs(raw: string | null): KnobState {
  if (!raw) return defaultKnobState();
  const parts = raw.split(',');
  if (parts.length !== KNOB_KEYS.length) return defaultKnobState();
  const state = {} as KnobState;
  for (let i = 0; i < KNOB_KEYS.length; i++) {
    const n = Number(parts[i]);
    if (!Number.isInteger(n) || n < 0 || n > 5) return defaultKnobState();
    state[KNOB_KEYS[i]] = n;
  }
  return state;
}

function encodeWatchKnobs(state: KnobState): string {
  return KNOB_KEYS.map((k) => String(state[k])).join(',');
}

// ── Media helpers ────────────────────────────────────────────────────────────

/** The post's first video media (the watch page plays the lead video). */
function firstVideoMedia(media: MediaRecord[]): MediaRecord | undefined {
  return media.find((m) => m.mime_type?.startsWith('video/'));
}

/** The post's lead media (video preferred, else the first) — the queue thumbnail. */
function leadMedia(media: MediaRecord[]): MediaRecord | undefined {
  return firstVideoMedia(media) ?? media[0];
}

/**
 * Build the synchronous inline-media map for a set of posts. The node's read
 * path resolves every post's media inline (presigned thumbnail_url + read_url
 * + dimensions + HLS settings on each media_ref), so the map is built without
 * a round-trip — the wall's first paint carries the thumbnails after ONE read.
 * Returns a post_id → MediaRecord[] map.
 */
function inlineMediaMap(posts: PostRecord[]): Record<string, MediaRecord[]> {
  const inlineMap: Record<string, MediaRecord[]> = {};
  for (const p of posts) {
    const inline = (p.media_refs || []).filter((r): r is ResolvedMediaRef => typeof r !== 'string');
    if (!inline.length) continue;
    const seen = new Set<string>();
    const records: MediaRecord[] = [];
    for (const r of inline) {
      const id = r.doc_id || '';
      if (id && !seen.has(id)) {
        seen.add(id);
        records.push(fromResolvedMediaRef(r));
      }
    }
    if (records.length) inlineMap[p._id || ''] = records;
  }
  return inlineMap;
}

/**
 * The "What's next" queue: the board re-ranked for similarity to the current
 * video (the tunable relatedness), then filtered to LANDSCAPE videos only.
 * The "What's next" is a video queue — the Video wall is landscape-only, so
 * the queue is too. Portrait videos are shorts (the TikTok shape) — they live
 * in the Shorts destination, not the YouTube-shaped watch queue. The
 * aspect-ratio split keeps the two from bleeding into each other. `mediaMap`
 * is the board's inline-media map (the landscape/portrait signal).
 */
function computeQueue(
  board: PostRecord[],
  current: PostRecord,
  mediaMap: Record<string, MediaRecord[]>,
  knobState: KnobState,
  relatedness: RelatednessId,
): PostRecord[] {
  const ranked = rankWatchQueue(board, current, knobState, relatedness);
  const torahMode = isTorahProfile();
  return ranked.filter((q) => {
    const ms = mediaMap[q._id || ''] || [];
    const hasVideo = ms.some((m) => m.mime_type?.startsWith('video/'));
    if (!hasVideo) return false;
    if (torahMode) {
      return !ms.some((m) => isDurationShortVideo(m));
    }
    // Exclude portrait (9:16) shorts — the queue is landscape only.
    const isPortrait = ms.some(
      (m) => m.mime_type?.startsWith('video/') && !!m.width && !!m.height && m.width < m.height,
    );
    return !isPortrait;
  });
}

/**
 * Resolve media for a set of posts, batched by author (the readShortsFeed /
 * DiscoverScreen idiom — one presign round-trip per author, not per post).
 * Returns a post_id → MediaRecord[] map.
 */
async function resolvePostsMedia(posts: PostRecord[]): Promise<Record<string, MediaRecord[]>> {
  const token = getWapi().readToken();
  const withMedia = posts.filter((p) => p.media_refs?.length);
  if (!withMedia.length) return {};

  const byAuthor = new Map<string, { posts: PostRecord[]; refs: (string | ResolvedMediaRef)[] }>();
  for (const p of withMedia) {
    const key = `${p.author_username}@${p.author_provider}`;
    const entry = byAuthor.get(key);
    if (entry) {
      entry.posts.push(p);
      entry.refs.push(...(p.media_refs || []));
    } else {
      byAuthor.set(key, { posts: [p], refs: [...(p.media_refs || [])] });
    }
  }

  const mediaByPost: Record<string, MediaRecord[]> = {};
  for (const [key, entry] of byAuthor) {
    const [username, provider] = key.split('@');
    const isOwn = token && username === token.username && provider === token.provider;
    const seen = new Set<string>();
    const uniqueRefs = entry.refs.filter((r) => {
      const id = mediaRefId(r);
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    if (!uniqueRefs.length) continue;
    try {
      const media = await resolveMediaRefs(uniqueRefs, { username, provider }, isOwn ? 'media' : 'public_media');
      for (const p of entry.posts) {
        const refIds = new Set((p.media_refs || []).map(mediaRefId));
        mediaByPost[p._id || ''] = media.filter((m) => m._id && refIds.has(m._id));
      }
    } catch {
      // Media resolution failed for this author — degrade (no media for them).
    }
  }
  return mediaByPost;
}

// ── The queue card (the "What's next" row — YouTube's right-rail shape) ──────
//
// The card is the `HomeCard` shape, YouTube-scale: a big 16:9 thumbnail that
// fills the rail (the operator: "our whats next, it is quite small thumbnail
// compared to youtube, we could definitely make those whats next thumbnails
// bigger"), the title in the small display step, and the author + a relative
// time. The thumbnail is the shared **`HoverVideo`** — the same component the
// Video wall's `HomeCard` uses: the poster at rest, the clip playing muted on
// hover with the speaker toggle + scrubber, the scroll-dwell analog on touch,
// one preview at a time (the wall's module-level coordinator). The "best of
// both worlds" the wall got in 3.219.1/3.220.0, applied to the queue: instant
// thumbnails, and a live preview before you click.

/** m:ss — the badge's shape (the same format the wall's duration badge uses). */
function formatDurationBadge(seconds?: number): string | null {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return null;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function QueueCard({ post, media, authorName, authorAvatar, onOpen, active }: {
  post: PostRecord;
  media?: MediaRecord;
  authorName: string;
  authorAvatar?: string;
  onOpen: () => void;
  active?: boolean;
}) {
  const isVideo = media?.mime_type?.startsWith('video/');
  const thumb = media?.thumbnail_url || (isVideo ? undefined : media?.url);
  const total = formatDurationBadge(media?.duration_seconds);
  const initial = authorName.charAt(0).toUpperCase() || '?';

  // The hover preview's live position (the time-lapse badge). At rest the
  // badge shows the clip's total length; while the preview plays it counts up
  // the elapsed position (the YouTube home behavior — the badge is a live
  // clock, not a frozen length). `HoverVideo` reports the position as it
  // plays; the badge resets to the total when the pointer leaves.
  const [liveCurrent, setLiveCurrent] = useState(0);
  const [previewPlaying, setPreviewPlaying] = useState(false);

  return (
    <button
      type="button"
      data-testid="watch-queue-card"
      onClick={onOpen}
      className={cn(
        'group flex w-full flex-col rounded-lg p-2 text-left transition-colors',
        'hover:bg-elevated focus-visible:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        active && 'bg-elevated/60',
      )}
    >
      {/* The thumbnail — a 16:9 frame that fills the rail's width (the
          YouTube right-rail scale, up from the old fixed `w-40`). For a video
          it is the hover preview: the poster at rest, the clip playing muted
          on hover (the frame is inert — the button owns the click). */}
      <div className="relative aspect-video w-full overflow-hidden rounded-md bg-elevated">
        {thumb && isVideo && media ? (
          <HoverVideo
            media={media}
            poster={thumb}
            testId="watch-queue-hover-video"
            onTime={(current) => setLiveCurrent(current)}
            onPlayingChange={setPreviewPlaying}
          />
        ) : thumb ? (
          <ReliableImage src={thumb} alt="" className="h-full w-full object-cover" loading="lazy" />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <User className="h-5 w-5 text-muted-foreground/40" />
          </div>
        )}
        {/* The duration badge (bottom-right). At rest it shows the clip's
            total length; while the hover preview plays it is a live
            time-lapse — the elapsed position counting up. */}
        {total && (
          <span
            data-testid="watch-queue-duration"
            className="pointer-events-none absolute bottom-1.5 right-1.5 rounded bg-background/85 px-1.5 py-0.5 text-[0.6875rem] font-medium tabular-nums text-foreground"
          >
            {previewPlaying ? formatDurationBadge(liveCurrent) : total}
          </span>
        )}
      </div>
      <div className="mt-2 flex min-w-0 flex-1 flex-col">
        <p className="line-clamp-2 text-sm font-medium leading-snug text-foreground">{post.title || post.text || 'Untitled'}</p>
        <div className="mt-1.5 flex items-center gap-1.5">
          <Avatar className={cn('h-5 w-5 shrink-0', hashToColor(authorName))}>
            {authorAvatar ? (
              <ReliableImage src={authorAvatar} alt="" className="h-full w-full object-cover" />
            ) : (
              <AvatarFallback className="text-[0.625rem] font-semibold">{initial}</AvatarFallback>
            )}
          </Avatar>
          <span className="min-w-0 truncate text-xs text-muted-foreground">{authorName}</span>
          <span className="shrink-0 text-xs text-muted-foreground">· {timeAgo(post.created_at)}</span>
        </div>
      </div>
    </button>
  );
}

// ── Main screen ──────────────────────────────────────────────────────────────

export default function WatchScreen() {
  const actingIdentity = useActingAuthor();
  const { postId } = useParams<{ postId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const token = getWapi().readToken();
  const isAnon = !token;

  // ── URL state (the entire watch state lives here) ──────────────────────────
  // Derive STABLE primitives (strings) from the URL — never a fresh object.
  // The load effect below is keyed on these; a fresh object (a re-parsed
  // KnobState, the searchParams array, a re-decoded token) in the dep chain
  // would recreate `load` on every render and re-run the effect forever
  // (the "sick spammy loop" — the node 429s under the hammering). `knobState`
  // is parsed inside `load` from `knobsKey` so it never sits in the dep chain.
  const knobsKey = searchParams.get('knobs') ?? '';
  const relatedness: RelatednessId = parseRelatednessParam(searchParams.get('related')) ?? 'mixed';

  // ?t= — captured once per postId (the write-back updates ?t= but must not
  // re-seek the same video).
  const [initialTime, setInitialTime] = useState<number | undefined>(undefined);
  useEffect(() => {
    const t = Number(searchParams.get('t'));
    setInitialTime(Number.isFinite(t) && t > 0 ? t : undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId]);

  // ── Data ───────────────────────────────────────────────────────────────────
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [post, setPost] = useState<PostRecord | null>(null);
  const [mediaMap, setMediaMap] = useState<Record<string, MediaRecord[]>>({});
  const [queue, setQueue] = useState<PostRecord[]>([]);
  // The board read is in flight (the queue's skeleton holds the rail until the
  // board lands — the page itself is already painted, the queue just isn't).
  const [queueLoaded, setQueueLoaded] = useState(false);
  // Infinite scroll (the Shorts wall's pattern): the "What's next" queue pages
  // the board until it's exhausted. `boardRef` is the FULL loaded board (the
  // queue is the board re-ranked + filtered to landscape — paging appends to
  // the board, then re-ranks the whole thing); `hasMore` keys off the board
  // page size (a full page means there may be another); `nextOffsetRef` is the
  // next offset to fetch (a ref so the stable `loadMore` reads the latest
  // without a stale closure); `loadingMore` guards against double-fires.
  const boardRef = useRef<PostRecord[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const nextOffsetRef = useRef(0);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [profile, setProfile] = useState<ProfileRecord | null>(null);
  const [authorAvatarUrl, setAuthorAvatarUrl] = useState<string | undefined>(undefined);
  const [following, setFollowing] = useState(false);

  // Engagement for the current post.
  const [likes, setLikes] = useState(0);
  const [dislikes, setDislikes] = useState(0);
  const [comments, setComments] = useState(0);
  const [reposts, setReposts] = useState(0);
  const [viewsImpressions, setViewsImpressions] = useState(0);
  const [viewsReach, setViewsReach] = useState(0);
  const [liked, setLiked] = useState(false);
  const [disliked, setDisliked] = useState(false);
  const [reposted, setReposted] = useState(false);
  // Watch shows one video. Its thread is open unless this URL opts out.
  const commentsOpen = searchParams.get('comments') !== 'closed';
  // The comment thread's group scope — memoized so its array identity is
  // stable across renders. A fresh `[getDiscoverGroupId()]` literal here would
  // be a new array every render, and the thread's load effect (keyed on the
  // groups) would tear down + refetch on every WatchScreen re-render — the
  // ?t= write-back re-renders every ~5s, so the comments would reload forever.
  const commentGroups = useMemo(() => [getDiscoverGroupId()], []);
  // The share button's "Copied!" state (the clipboard write).
  const [copied, setCopied] = useState(false);

  // The last video whose load painted the page. A knob re-read (same postId)
  // keeps the queue on screen (no skeleton flash per twist); a new video
  // resets the queue to its skeleton (the rail's content is changing).
  const loadedPostIdRef = useRef<string | null>(null);

  const load = useCallback(async () => {
    if (!postId) { setNotFound(true); setLoading(false); return; }
    // A new load attempt always clears the not-found state (a queue video that
    // 404'd must not poison a back-navigation to the previous valid video).
    setNotFound(false);
    // The whole-page skeleton + the queue's skeleton only reset for a NEW
    // video. A knob re-read (same postId) keeps the page + queue on screen
    // (no skeleton flash per twist) and patches the ranking in place. A new
    // video also resets the queue's paging (the board is re-read from page one).
    const isNewVideo = loadedPostIdRef.current !== postId;
    if (isNewVideo) {
      setLoading(true);
      setQueueLoaded(false);
      boardRef.current = [];
      nextOffsetRef.current = 0;
      setHasMore(false);
    }
    // Read the token inside the callback (the ShortsScreen idiom). `readToken()`
    // returns a fresh object every call — capturing it as a `useCallback` dep
    // would recreate `load` on every render and re-run the effect forever.
    const token = getWapi().readToken();
    const knobState = parseWatchKnobs(knobsKey || null);
    LOG('load — post:', postId, 'knobs:', knobsKey || '(default)', 'related:', relatedness);
    try {
      const w = getV3Client();
      const discoverId = getDiscoverGroupId();

      // 1. The post by doc_id (anon-capable — the node's read-by-id is
      //    user_or_anon, so a signed-out visitor lands on a working screen).
      //    The canonical mapper (`fromV3DocToPost`) derives the author from
      //    the doc's `author_key` — the post body carries no author fields
      //    (the write path never puts them there), so a body read renders
      //    "Unknown". It also carries the post's `title` (D82).
      const p = await readPostById(postId, 'watch');
      if (!p) { setNotFound(true); setLoading(false); return; }

      // ── Paint NOW — the one read is render-ready (the Video wall's model,
      //    3.219.1) ─────────────────────────────────────────────────────────
      // The node's read path already resolved the post's media inline
      // (resolve_media_urls_in_docs: presigned thumbnail_url + read_url +
      // dimensions + HLS settings on each media_ref). Building the media map
      // from those inline refs is synchronous — the page's first paint
      // (player + title + author row + action bar + the queue's skeletons)
      // lands after ONE round-trip, instead of waiting on the board read +
      // the per-author profile fan-out + a second media round-trip (the
      // "totally gray" wall the operator flagged: the old screen held the
      // skeleton until EVERYTHING landed). Everything else — the board, the
      // author's face, the media fallback, the engagement tallies — lands in
      // the background below and patches the page in.
      //
      // MERGE (not replace): a knob re-read (same postId) re-runs this with the
      // same post's inline refs; replacing the map here would wipe the board's
      // media (added by step 4 on the previous load) and flash the queue's
      // thumbnails to empty for the window before step 4 re-adds them. Merging
      // keeps the board's media; the post's entry is the same post's media
      // (a new video is a new doc_id, so there is no collision).
      const inlineMap: Record<string, MediaRecord[]> = {};
      const inline = (p.media_refs || []).filter((r): r is ResolvedMediaRef => typeof r !== 'string');
      if (inline.length) {
        const seen = new Set<string>();
        const records: MediaRecord[] = [];
        for (const r of inline) {
          const id = r.doc_id || '';
          if (id && !seen.has(id)) {
            seen.add(id);
            records.push(fromResolvedMediaRef(r));
          }
        }
        if (records.length) inlineMap[p._id || ''] = records;
      }
      setMediaMap((prev) => ({ ...prev, ...inlineMap }));
      setProfile(null);
      setAuthorAvatarUrl(undefined);
      setFollowing(false);
      setPost(p);
      loadedPostIdRef.current = postId;
      setLoading(false);

      // 2. The board (the "What's next" source) — the same read the Video wall
      //    runs, with the ?knobs= ranking. Re-ranked client-side by
      //    relatedness. Lands in the background: the queue's skeleton holds
      //    the rail until it arrives (the thumbnails are inline on the board
      //    read, so the queue paints with them in one patch). PAGE ONE (the
      //    queue pages the board via `loadMore`, the Shorts wall's pattern).
      const sortConfig: PowerMeanSortConfig | null = knobStateToSort(knobState);
      const board = await readDiscoverFeed(sortConfig, PAGE_SIZE, undefined, 0);
      // The board page size (before the landscape filter) — the paging signal.
      // A full page (>= PAGE_SIZE) means there may be another.
      setHasMore(board.length >= PAGE_SIZE);
      nextOffsetRef.current = PAGE_SIZE;

      // 3. The author's face (the row's display name + avatar). The profile
      //    read gives the display name; the avatar is resolved from the
      //    profile's avatar_ref (the profile's own media — a separate
      //    presign, best-effort). Lands in the background: the row falls
      //    back to the author_key username until it arrives.
      const author = p.author_username || '';
      let profile: ProfileRecord | null = null;
      if (author && !p.author_key?.includes('/groups/')) {
        profile = await readUserProfile(author, p.author_provider).catch(() => null);
        setProfile(profile);
        if (profile?.avatar_ref) {
          const isOwnAuthor = token && author === token.username && (p.author_provider || '') === token.provider;
          try {
            const [m] = await resolveMediaRefs([profile.avatar_ref], { username: author, provider: p.author_provider }, isOwnAuthor ? 'media' : 'public_media');
            setAuthorAvatarUrl(m?.[0]?.url);
          } catch {
            setAuthorAvatarUrl(undefined);
          }
        }
      }

      // 4. The board's media — inline on the board read (the node's read path
      //    resolves every post's media inline, same as the post read). Building
      //    the map from those inline refs is synchronous, so the queue paints
      //    with its thumbnails the moment the board lands — no second media
      //    round-trip holding the rail.
      const boardInline = inlineMediaMap(board);
      setMediaMap((prev) => ({ ...prev, ...boardInline }));

      // 5. The queue: the board re-ranked for similarity to the current video,
      //    landscape-only (the "What's next" is a video queue — the Video wall
      //    is landscape-only, so the queue is too; portrait shorts live in the
      //    Shorts destination). The board is kept in `boardRef` so `loadMore`
      //    can append the next page and re-rank the WHOLE board (the queue is a
      //    re-rank, not a filter — a new page can re-order the queue).
      boardRef.current = board;
      const videoQueue = computeQueue(board, p, boardInline, knobState, relatedness);
      setQueue(videoQueue);
      setQueueLoaded(true);

      // 5b. Fallback media: only for board posts whose refs are bare doc_id
      //     strings (write-path reads) — the API read path's refs are already
      //     inline objects and never need it. Lands in the background; the
      //     queue's thumbnails patch in when it resolves.
      void (async () => {
        const withStrings = board.filter((b) =>
          (b.media_refs || []).some((r) => typeof r === 'string'),
        );
        if (!withStrings.length || !token) return;
        try {
          const mMap = await resolvePostsMedia(withStrings);
          if (Object.keys(mMap).length) setMediaMap((prev) => ({ ...prev, ...mMap }));
        } catch (e) {
          LOG('background board media — failed (degrading to inline):', e);
        }
      })();

      // 6. Engagement for the current post (the ref pattern — count the
      //    reactions + comments over the discover group, scoped to this post).
      //    Lands in the background: the stats row + action bar paint with
      //    zero counts and patch in when the tallies arrive.
      try {
        const [reactionDocs, commentDocs, repostCounts, myReposts, viewCount] = await Promise.all([
          w.read('reactions', { groups: [discoverId], limit: 500 }),
          w.read('comments', { groups: [discoverId], limit: 500 }),
          readRepostCounts([postId], [discoverId]),
          readMyRepostedIds(),
          readViewCount(postId, [discoverId]),
        ]);
        let l = 0, d = 0, c = 0, likedMe = false, dislikedMe = false;
        for (const r of reactionDocs) {
          if (r.ref_value !== postId) continue;
          const type = (r.body as Record<string, unknown>)?.type as string | undefined;
          if (type === 'like') { l++; if (token && matchesActingAuthor(r.author_key, token.username, actingIdentity || null)) likedMe = true; }
          else if (type === 'dislike') { d++; if (token && matchesActingAuthor(r.author_key, token.username, actingIdentity || null)) dislikedMe = true; }
        }
        // The TOTAL count (top-level + replies): a reply's `ref_value` is its
        // parent comment (comments.md), so key on `body.post_id`.
        for (const cdoc of commentDocs) {
          const pid = (cdoc.body as Record<string, unknown>)?.post_id as string | undefined;
          if (pid === postId) c++;
        }
        if (getActingAuthor() !== actingIdentity) return;
        setLikes(l); setDislikes(d); setComments(c);
        setLiked(likedMe); setDisliked(dislikedMe);
        setReposts(repostCounts[postId] || 0);
        setReposted(myReposts.has(postId));
        setViewsImpressions(viewCount.impressions);
        setViewsReach(viewCount.reach);
        // The view itself is the delivery — logged server-side by the post read
        // above (readPostById(postId, 'watch') passes the D86 surface, so the
        // node records a delivery impression). No client-side "record a view"
        // write: it would be redundant (the node already recorded the delivery)
        // and gameable.
      } catch (e) {
        LOG('engagement — failed (degrading to zero counts):', e);
      }

      // 7. The following state (the author row's Follow button).
      if (author && token && !p.author_key?.includes('/groups/')) {
        try { setFollowing(await isFollowing(author, p.author_provider)); } catch { setFollowing(false); }
      }
    } catch (e) {
      LOG('load — failed:', e);
      setNotFound(true);
    } finally {
      setLoading(false);
    }
  }, [postId, knobsKey, relatedness, actingIdentity]);

  useEffect(() => { void load(); }, [load]);

  // ── Infinite scroll: the "What's next" queue pages the board ───────────────
  // Append the next board page (the sentinel's IntersectionObserver fires this).
  // A full page means there may be another; a short page is the last one. The
  // page's posts are APPENDED to `boardRef` (deduped by id — offset paging can
  // surface a post twice if the board shifts between page reads), then the
  // WHOLE board is re-ranked (the queue is a re-rank, not a filter — a new page
  // can re-order the queue). The page's inline media is merged into the map so
  // the new cards' thumbnails paint.
  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore || !post) return;
    setLoadingMore(true);
    try {
      const knobState = parseWatchKnobs(knobsKey || null);
      const sortConfig: PowerMeanSortConfig | null = knobStateToSort(knobState);
      const page = await readDiscoverFeed(sortConfig, PAGE_SIZE, undefined, nextOffsetRef.current);
      LOG('loadMore — got', page.length, 'more board posts');
      // Advance by the BOARD page size (not the filtered count) — the queue
      // filters to landscape videos, so advancing by page.length would re-read
      // posts. A full board page (hasMore true) is exactly PAGE_SIZE.
      nextOffsetRef.current += PAGE_SIZE;
      setHasMore(page.length >= PAGE_SIZE);
      // Append (deduped by id) to the board, then re-rank the whole board.
      const seen = new Set(boardRef.current.map((b) => b._id).filter(Boolean));
      boardRef.current = [...boardRef.current, ...page.filter((b) => !b._id || !seen.has(b._id))];
      const pageInline = inlineMediaMap(page);
      if (Object.keys(pageInline).length) setMediaMap((prev) => ({ ...prev, ...pageInline }));
      const allInline = inlineMediaMap(boardRef.current);
      setQueue(computeQueue(boardRef.current, post, allInline, knobState, relatedness));
    } catch (e) {
      LOG('loadMore — failed:', e);
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, hasMore, post, knobsKey, relatedness]);

  // Infinite scroll: a sentinel at the bottom of the queue triggers loadMore
  // when it scrolls into view (rootMargin prefetches a page early). Only active
  // once the queue has painted (queueLoaded) and there's another page.
  useEffect(() => {
    if (!queueLoaded || !hasMore) return;
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) loadMore();
      },
      { rootMargin: '200px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [queueLoaded, hasMore, loadMore, queue.length]);

  // ── ?t= write-back (throttled, replace — no history flood) ─────────────────
  const lastTWrite = useRef(0);
  // D86 viewport tier (watched_ms): the furthest position the reader reached in
  // the CURRENT video (the loop is off here, so max = furthest watched). The
  // ref holds the current post id + duration so the stable `handleTimeUpdate`
  // can accumulate without re-attaching; reported once when the video changes
  // or the page unmounts, gated on the delivery the post read already logged
  // (surface: 'watch'). A sub-500ms flash is dropped.
  const watchedMsRef = useRef(0);
  const watchPostIdRef = useRef<string>('');
  const watchDurationMsRef = useRef<number | undefined>(undefined);
  const reportWatch = useCallback(() => {
    const id = watchPostIdRef.current;
    const ms = watchedMsRef.current;
    if (!id || ms < 500) return;
    trackVideoViewport(id, 'watch', ms, watchDurationMsRef.current);
  }, []);
  // Report the CURRENT video when the post changes (cleanup) or on unmount.
  // Declared BEFORE the reset effect so its cleanup runs first — the report
  // reads the accumulator before the reset clears it.
  useEffect(() => {
    return () => reportWatch();
  }, [postId, reportWatch]);
  // Reset the accumulator when the video changes (a new post is a new watch).
  useEffect(() => {
    watchedMsRef.current = 0;
    watchPostIdRef.current = post?._id || '';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId]);
  // The video's duration lands async (the media resolve) — sync it whenever it
  // becomes available so the reported payload carries duration_ms (watch %).
  useEffect(() => {
    const dur = firstVideoMedia(mediaMap[post?._id || ''] || [])?.duration_seconds;
    if (dur) watchDurationMsRef.current = dur * 1000;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaMap, post?._id]);
  const handleTimeUpdate = useCallback((t: number) => {
    const ms = Math.round(t * 1000);
    if (ms > watchedMsRef.current) watchedMsRef.current = ms;
    const now = Date.now();
    if (now - lastTWrite.current < 5000) return;
    lastTWrite.current = now;
    const params = new URLSearchParams(searchParams);
    params.set('t', String(Math.floor(t)));
    setSearchParams(params, { replace: true });
  }, [searchParams, setSearchParams]);

  // ── Relatedness change (URL > saved > default) ─────────────────────────────
  const handleRelatedness = useCallback((id: RelatednessId) => {
    const params = new URLSearchParams(searchParams);
    const encoded = encodeRelatednessParam(id);
    if (encoded) params.set('related', encoded);
    else params.delete('related');
    setSearchParams(params);
    LOG('relatedness →', id);
    // Persist (URL > saved > default). Best-effort — a failure never blocks.
    if (token) void saveSettings({ watchRelatedness: id });
  }, [searchParams, setSearchParams, token]);

  // ── Reaction toggle (optimistic, the DiscoverScreen pattern) ───────────────
  const handleToggleReaction = useCallback(async (kind: ReactionKind) => {
    if (!token || !post?._id) return;
    const postIdNow = post._id;
    const wasLiked = liked, wasDisliked = disliked;
    const nextLiked = kind === 'like' ? !wasLiked : false;
    const nextDisliked = kind === 'dislike' ? !wasDisliked : false;
    const likeDelta = (nextLiked ? 1 : 0) - (wasLiked ? 1 : 0);
    const dislikeDelta = (nextDisliked ? 1 : 0) - (wasDisliked ? 1 : 0);
    setLiked(nextLiked); setDisliked(nextDisliked);
    setLikes((v) => Math.max(0, v + likeDelta));
    setDislikes((v) => Math.max(0, v + dislikeDelta));
    try {
      await toggleReactionKind(postIdNow, kind, [getDiscoverGroupId()]);
    } catch (e) {
      console.error('Failed to toggle reaction:', e);
      setLiked(wasLiked); setDisliked(wasDisliked);
      setLikes((v) => Math.max(0, v - likeDelta));
      setDislikes((v) => Math.max(0, v - dislikeDelta));
    }
  }, [token, post, liked, disliked]);

  // ── Repost (reposts.md): a repost is a POST, not a reaction toggle. The
  //    repeat icon opens the app-level composer in repost mode (the shared
  //    RepostContext seam) — the New Post sheet pops up in place (no
  //    navigation; the user stays on the watch page). The composer's
  //    createRepost is the single write; the count + fill re-derive on the
  //    next load.
  const { setRepostingTo } = useRepost();
  const { openComposer } = useComposer();
  const handleRepost = useCallback(() => {
    if (!token || !post) return;
    setRepostingTo(post);
    openComposer();
  }, [token, post, setRepostingTo, openComposer]);

  // ── Share (the action bar's Share — a link, not a data write) ───────────────
  const handleShare = useCallback(() => {
    if (!post?._id) return;
    const url = `${window.location.origin}/watch/${post._id}`;
    const share = () => navigator.share({ title: post.title || 'Post on web10', url }).catch(() => copyUrl());
    const copyUrl = () => {
      navigator.clipboard?.writeText(url).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }).catch(() => {});
    };
    if (navigator.share) share();
    else copyUrl();
  }, [post]);

  // ── Follow toggle (the overlay + the author row) ───────────────────────────
  const handleToggleFollow = useCallback(async () => {
    if (!token || !post?.author_username || post.author_key?.includes('/groups/')) return;
    const author = post.author_username;
    const provider = post.author_provider || '';
    const next = !following;
    setFollowing(next);
    try {
      if (next) await followUser(author, provider);
      else await unfollowUser(author, provider);
    } catch (e) {
      console.error('Failed to toggle follow:', e);
      setFollowing(!next);
    }
  }, [token, post, following]);

  // ── Queue navigation (a new history entry — back steps through the queue) ──
  const openQueuePost = useCallback((q: PostRecord) => {
    const params = new URLSearchParams(searchParams);
    // Carry the ranking + relatedness; a new video starts at 0 with comments open.
    params.delete('t');
    params.delete('comments');
    navigate(`/watch/${q._id}?${params.toString()}`);
  }, [searchParams, navigate]);

  // ── Render ─────────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 px-4 py-6 md:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <Skeleton className="aspect-video w-full rounded-lg" />
          <Skeleton className="h-6 w-3/4" />
          <div className="flex items-center gap-3">
            <Skeleton className="h-11 w-11 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-24" />
            </div>
          </div>
          <Skeleton className="h-10 w-full" />
        </div>
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-20 w-full rounded-lg" />
          ))}
        </div>
      </div>
    );
  }

  if (notFound || !post) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="font-display text-xl font-semibold text-foreground">Video not found</p>
        <p className="max-w-sm text-sm text-muted-foreground">
          This video isn't on the board (it may have been removed or is private).
        </p>
        <Button variant="outline" size="sm" onClick={() => navigate(-1)}>Go back</Button>
      </div>
    );
  }

  const media = mediaMap[post._id || ''] || [];
  const video = firstVideoMedia(media);
  const author = post.author_username || '';
  const isGroupAuthor = !!post.author_key?.includes('/groups/');
  const authorName = isGroupAuthor
    ? post.group_identity?.name || post.author_key?.split('/').pop() || 'Group'
    : profile?.display_name || author.replace(/[-_]/g, ' ') || 'Unknown';
  const authorAvatar = isGroupAuthor ? post.avatar_url : authorAvatarUrl;
  // The self case: the video is the viewer's own. You can't follow yourself —
  // the Follow button is hidden (not a "Following" state; you are the author).
  const isOwnAuthor = !!token && author === token.username && (post.author_provider || '') === token.provider;

  return (
    <div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 px-4 py-6 md:grid-cols-[1fr_360px]" data-replay-private={post.visibility !== 'public' ? '' : undefined}>
      {/* ── Left: the video + title + author + engagement + comments ── */}
      <div className="min-w-0 space-y-4">
        {video ? (
          <div className="overflow-hidden rounded-lg bg-black" data-testid="watch-player">
            <PostMediaRenewal postId={post._id}>
            <VideoPlayer
              source={sourceFromMedia(video)}
              mode="full"
              fit="contain"
              loop={false}
              initialTime={initialTime}
              onTimeUpdate={handleTimeUpdate}
              testId="watch-video"
              className="w-full"
            />
            </PostMediaRenewal>
          </div>
        ) : (
          <div className="flex aspect-video items-center justify-center rounded-lg bg-elevated" data-testid="watch-no-video">
            <p className="text-sm text-muted-foreground">No video to play</p>
          </div>
        )}

        {/* The post-detail system (rich-text.md): the identity row, the
            display-font title, the body (full markdown at a reading measure),
            the quiet stats row, and the LABELED action bar — the same layout
            the lightbox and the post permalink share. The player is the hero
            (above), the "What's next" queue is the chrome (right). */}

        {/* Identity row — avatar + name + @handle + · timestamp + privacy,
            with the Follow button (the watch page's author action). */}
        <div data-testid="watch-author-row">
          <PostIdentityRow
            post={post}
            authorName={authorName}
            authorAvatar={authorAvatar}
            onAuthorClick={(username, provider) => navigate(`/u/${username}`, { state: { provider: provider || '' } })}
            action={
              !isAnon && !isOwnAuthor && !isGroupAuthor ? (
                <Button
                  variant={following ? 'outline' : 'brand'}
                  size="sm"
                  data-testid="watch-follow-button"
                  onClick={handleToggleFollow}
                >
                  {following ? 'Following' : 'Follow'}
                </Button>
              ) : undefined
            }
            testId="watch"
          />
        </div>

        {/* Title — Space Grotesk, the h2 step. The anchor (post-render.md rule
            6): the title when present, else the caption (a caption-only post
            uses its text as the anchor — the same string the teaser showed). */}
        {(post.title || post.text) && (
          <h1 className="mt-3 font-display text-2xl font-medium leading-tight tracking-tight text-foreground" data-testid="watch-title">
            {post.title || post.text}
          </h1>
        )}

        {/* Body — full markdown at a reading measure (the "beautiful Notion"
            surface). Shown when there's a title; a caption-only post's caption
            is the anchor above, so it isn't duplicated here. D125: an
            essay-length description clamps to the detail's 12-line budget +
            a "See more" toggle (the fade blends into the page background,
            not the card), so a video's description stops dominating the page;
            a description that fits renders exactly as before. */}
        {post.title && post.text && (
          <div className="mt-2 max-w-prose text-sm leading-relaxed text-foreground" data-testid="watch-caption">
            <ExpandablePostBody text={post.text} density="full" collapsedLines={12} fadeColor="background" testId="watch-caption-see-more" />
          </div>
        )}

        {/* Stats row — a quiet "N views · M people · K likes · L comments" line above the actions. */}
        <PostStatsRow impressions={viewsImpressions} reach={viewsReach} likeCount={likes} commentCount={comments} testId="watch" />

        {/* Action bar — LABELED (icon + text + count), not bare icons. */}
        <PostActionBar
          liked={liked}
          disliked={disliked}
          likeCount={likes}
          dislikeCount={dislikes}
          commentCount={comments}
          reposted={reposted}
          repostCount={reposts}
          commentsOpen={commentsOpen}
          onToggleReaction={(kind) => void handleToggleReaction(kind)}
          onToggleRepost={handleRepost}
          onComment={() => setSearchParams(previous => {
            const params = new URLSearchParams(previous);
            if (commentsOpen) params.set('comments', 'closed');
            else params.delete('comments');
            return params;
          })}
          onShare={handleShare}
          shared={copied}
          testId="watch"
        />

        {/* The shared paged thread is open by default; Comment toggles it. */}
        {commentsOpen && (
          <div className="border-t border-border pt-3" data-testid="watch-comments">
            <CommentThread
              postId={post._id || ''}
              isOpen={commentsOpen}
              count={comments}
              onCountChange={setComments}
              postAuthor={author || undefined}
              groups={commentGroups}
              onAuthorClick={(username, provider) => navigate(`/u/${username}`, { state: { provider: provider || '' } })}
            />
          </div>
        )}
      </div>

      {/* ── Right: the "What's next" queue ── */}
      <aside className="min-w-0" aria-label="What's next">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold uppercase tracking-[0.04em] text-foreground" data-testid="watch-queue-header">
            What's next
          </h2>
        </div>

        {/* The relatedness preset row (the tunable "how much to tilt"). */}
        <div className="mb-3 flex flex-wrap gap-1.5" data-testid="watch-relatedness-row" role="tablist" aria-label="Tune what's next">
          {RELATEDNESS_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={relatedness === p.id}
              data-testid={`watch-relatedness-${p.id}`}
              onClick={() => handleRelatedness(p.id)}
              className={cn(
                'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                relatedness === p.id
                  ? 'border-brand bg-brand-muted text-brand-300'
                  : 'border-border bg-surface text-muted-foreground hover:text-foreground',
              )}
            >
              {p.label}
            </button>
          ))}
        </div>

        {!queueLoaded ? (
          // The board read is in flight — the rail holds a skeleton (the page
          // itself is already painted; only the queue is loading). The
          // skeleton's shape matches the queue card (a 16:9 frame + two text
          // lines) so the rail doesn't shift when the cards land.
          <div className="space-y-2" data-testid="watch-queue-skeleton">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="rounded-lg p-2">
                <Skeleton className="aspect-video w-full rounded-md" />
                <Skeleton className="mt-2 h-4 w-4/5" />
                <Skeleton className="mt-1.5 h-3 w-2/5" />
              </div>
            ))}
          </div>
        ) : queue.length > 0 ? (
          <div className="space-y-1" data-testid="watch-queue">
            {queue.map((q) => {
              const qMedia = leadMedia(mediaMap[q._id || ''] || []);
              const qAuthor = q.author_username || '';
              const qName = q.author_key?.includes('/groups/')
                ? q.group_identity?.name || q.author_key.split('/').pop() || 'Group'
                : q.profile?.display_name || (qAuthor ? qAuthor.replace(/[-_]/g, ' ') : 'Unknown');
              return (
                <QueueCard
                  key={q._id}
                  post={q}
                  media={qMedia}
                  authorName={qName}
                  authorAvatar={q.avatar_url}
                  onOpen={() => openQueuePost(q)}
                  active={q._id === post._id}
                />
              );
            })}
            {/* Infinite scroll sentinel — triggers loadMore when it scrolls into
                view (the Shorts wall's pattern). Only present when there's
                another board page to load. */}
            {hasMore && (
              <div
                ref={sentinelRef}
                data-testid="watch-queue-sentinel"
                className="flex items-center justify-center py-4"
              >
                {loadingMore && (
                  <div className="flex flex-col items-center gap-2">
                    <div className="h-5 w-5 border-2 border-brand border-t-transparent rounded-full animate-spin" />
                    <p className="text-xs text-muted-foreground">Loading more…</p>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <p className="rounded-lg border border-border bg-surface px-4 py-6 text-center text-sm text-muted-foreground" data-testid="watch-queue-empty">
            Nothing else on the board yet.
          </p>
        )}
      </aside>
    </div>
  );
}
