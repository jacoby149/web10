import { ReliableImage } from '@web10/discover/image';
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  readUserProfile,
  readProfile,
  saveProfile,
  readMyPosts,
  resolveMediaRefs,
  uploadMedia,
  refreshMediaUrls,
  followUser,
  unfollowUser,
  readFollow,
  countFollows,
  countFollowers,
  countUserFollowingReal,
  readUserPublicProfile,
  getMyCollections,
  readUserPublicCollections,
  createPost,
  readPinnedPosts,
  savePinnedPostIds,
  orderPinnedPosts,
  togglePinnedPostIds,
  MAX_PROFILE_PINS,
} from '@/data';
import { getWapi } from '@/data/wapi';
import type { ProfileRecord, PostRecord, MediaRecord, FollowRecord } from '@/data/types';
import type { CollectionRecord } from '@/data/saved';
import { mediaRefId, fromResolvedMediaRef } from '@/data/types';
import { MapPin, Globe, Link, Users, UserPlus, UserCheck, Loader2, ArrowLeft, MessageSquare, Play, Camera, Edit3, Check, X, ImagePlus, LayoutGrid, Clapperboard, Music, User, Bookmark, Store, Pin } from 'lucide-react';
import { PostLightbox } from './PostLightbox';
import { ProfileFeed } from './ProfileFeed';
import { ProfileAffiliationFields, ProfileAffiliationRows } from './ProfileAffiliations';
import { PostBodyInline } from '@/components/Feed/PostBody';
import { ProfileViewToggle, type ProfileViewMode } from './ProfileViewToggle';
import { ProfileMediaLightbox, type ProfileMediaOption, type FaceCropResult } from './ProfileMediaLightbox';
import { SavedCollectionsGrid } from './SavedCollectionsGrid';
import { textTileColor } from './textTileColor';
import { toast, errorMessage } from '@/components/shared/Toast';
import { cn } from '@/lib/utils';
import { resolveSocialProvider } from '@/lib/socialProvider';
import { requestInstallPrompt, isMobile } from '@/lib/pwa';
import { useNavigate, useSearchParams } from 'react-router-dom';

function UserProfileSkeleton() {
  return (
    <div data-testid="user-profile-skeleton">
      <Skeleton className="h-32 sm:h-44 w-full rounded-none" />
      <div className="px-4 pt-4">
        <Skeleton className="h-20 w-20 rounded-full -mt-14 border-4 border-background" />
        <Skeleton className="h-5 w-40 mt-4" />
        <Skeleton className="h-4 w-64 mt-2" />
      </div>
      <div className="grid grid-cols-3 gap-1 p-1 mt-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="aspect-square rounded-none" />
        ))}
      </div>
    </div>
  );
}

interface UserProfileScreenProps {
  username: string;
  provider: string;
  onBack?: () => void;
}

// ── Saved collections (D88) — the profile's Saved tab ───────────────────────
// The playlists, YouTube-channel-shaped: a grid of collection cards
// (name + "N items"). Tapping a card navigates to the collection's deep-
// linkable detail view, /u/:username/saved/:collectionId (the "address bar is
// part of the product" rule) — the owner's per-item remove + the visibility
// toggle live there (SavedCollectionScreen). On the owner's profile the tab
// is always present (even when empty — the empty state); on a visitor's
// profile it shows only when the owner has ≥1 PUBLIC collection (the node's
// D80 by-user read returns only membership_visibility='public' groups, so a
// private collection never surfaces) and the cards open read-only.

interface SavedTabProps {
  username: string;
  collections: CollectionRecord[];
  onOpenCollection: (groupId: string) => void;
}

// The profile's Saved tab — the shared collections card grid (one card shape,
// two surfaces: the profile + the group page). `username` is unused by the
// grid (kept in the props for the call site's shape).
function SavedTab({ collections, onOpenCollection }: SavedTabProps) {
  return <SavedCollectionsGrid collections={collections} onOpenCollection={onOpenCollection} />;
}

function formatTimeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  return new Date(dateStr).toLocaleDateString();
}

/** A media record that is a video (the wall's 9:16 tiles are video-first). */
function isVideo(m: MediaRecord | undefined | null): boolean {
  return !!m?.mime_type?.startsWith('video/');
}

/**
 * The text-tile palette (design.md §13) — the deep, brand-tinted backgrounds a
 * text-only post renders on. A text-only post picks one **deterministically**
 * (hash of the post id → the same `hashToColor` idiom the avatar fallbacks
 * use), so a given post always gets the same color (stable across renders /
 * devices) and the wall reads as a designed set of cards, not a wall of empty
 * black boxes. The CSS var (not a raw hex) keeps it token-based.
 */
interface WallTileProps {
  media: MediaRecord;
  testId: string;
  /** The post's headline (D82) — the text-only tile's display-font heading. */
  title?: string;
  /** The post's caption (D82) — the smaller line under the title. */
  caption?: string;
  /** The post's doc_id — seeds the deterministic text-tile background color. */
  postId?: string;
  multiCount?: number;
  /** Pinned to the top of the profile's Posts tab (profile-pins.md) — the
   *  tile's pin badge (top-left, stacking above the multi-media count). */
  pinned?: boolean;
  replayPrivate?: boolean;
  onClick: () => void;
}

/**
 * A 9:16 vertical video tile for the profile + Shorts walls (the "wall of
 * video" — the new-Instagram / TikTok shape). The tile is a portrait frame
 * (`aspect-[9/16]`) that fills its grid cell; a video renders a `<video>`
 * (poster + muted preload) with a play badge, an image renders a cover-cropped
 * `<img>`. The grid is responsive — 4 across on desktop (the Instagram
 * shape), fewer as the width shrinks (explicit breakpoints).
 */
export function WallTile({ media, testId, title, caption, postId, multiCount, pinned = false, replayPrivate = true, onClick }: WallTileProps) {
  const video = isVideo(media);
  const audio = !!media.mime_type?.startsWith('audio/');
  // The text-only tile's heading: the title (D82) when present, else the
  // caption. `ariaLabel` keeps the accessible name stable.
  const heading = title || caption;
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={heading ? `View ${heading}` : 'View post'}
      data-testid={testId}
      data-replay-private={replayPrivate ? '' : undefined}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      className={cn(
        'relative aspect-[9/16] w-full bg-elevated overflow-hidden group cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
        'rounded-none sm:rounded-lg',
      )}
    >
      {video ? (
        <ReliableImage
          src={media.thumbnail_url}
          alt=""
          className="w-full h-full object-cover transition-transform duration-150 group-hover:scale-105"
        />
      ) : audio ? (
        <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-brand-muted p-3" data-testid={`${testId}-audio`}>
          {media.thumbnail_url ? (
            <ReliableImage src={media.thumbnail_url} alt="" className="w-full aspect-square object-cover rounded-lg" loading="lazy" />
          ) : (
            <Music className="w-10 h-10 text-brand-300" aria-hidden="true" />
          )}
          <p className="text-sm font-medium text-foreground text-center line-clamp-3">{title || caption || 'Audio'}</p>
        </div>
      ) : media.url ? (
        <ReliableImage
          src={media.url}
          alt={media.alt_text || ''}
          className="w-full h-full object-cover transition-transform duration-150 group-hover:scale-105"
          loading="lazy"
        />
      ) : (
        // A post with no media (text-only) — a designed "quote card": a solid
        // brand-tinted background (deterministic per post, design.md §13), a
        // soft light glow in the top-left for depth, and the title set in the
        // display face (Space Grotesk) with the caption under it. Vertically
        // centered, not corner-dumped — it reads as a card, not an empty box.
        <div
          className="media-theme relative w-full h-full flex flex-col justify-center p-3 sm:p-5"
          style={{ backgroundColor: textTileColor(postId) }}
          data-testid={`${testId}-text`}
        >
          {/* The ambient glow — a soft light source in the top-left + a gentle
              vignette at the base (social glow, design.md §4). */}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(120% 85% at 22% 12%, rgba(255,255,255,0.28), rgba(255,255,255,0.05) 42%, transparent 62%), radial-gradient(120% 60% at 50% 118%, rgba(0,0,0,0.28), transparent 60%)',
            }}
            aria-hidden="true"
          />
          <div className="relative">
            {title ? (
              <p
                className="font-display font-semibold text-foreground leading-tight break-words line-clamp-5 text-lg sm:text-2xl"
                data-testid={`${testId}-text-title`}
              >
                {title}
              </p>
            ) : (
              <p
                className="font-medium text-foreground leading-snug break-words line-clamp-7 text-base sm:text-xl"
                data-testid={`${testId}-text-title`}
              >
                <PostBodyInline text={caption} />
              </p>
            )}
            {title && caption && (
              <p className="mt-1.5 sm:mt-2.5 text-xs sm:text-sm text-foreground/80 leading-snug break-words line-clamp-4" data-testid={`${testId}-text-caption`}>
                <PostBodyInline text={caption} />
              </p>
            )}
          </div>
        </div>
      )}
      {/* The play badge (the video affordance, top-right — the Instagram/TikTok
          position). */}
      {video && (
        <div className="absolute top-2 right-2 flex items-center justify-center w-6 h-6 rounded-md bg-black/50 backdrop-blur-sm" aria-hidden="true">
          <Play className="w-3.5 h-3.5 text-white ml-px" fill="currentColor" strokeWidth={0} />
        </div>
      )}
      {/* The tile's top-left chips (stacked, 4px rhythm): the pin badge
          (profile-pins.md — the post is held up at the top of the Posts tab)
          over the multi-media count. Both absolute — nothing shifts. */}
      {(pinned || (typeof multiCount === 'number' && multiCount > 1)) && (
        <div className="absolute top-2 left-2 flex flex-col items-start gap-1">
          {pinned && (
            <div
              className="flex items-center gap-1 bg-black/50 text-white text-xs px-1.5 py-0.5 rounded-md backdrop-blur-sm"
              data-testid={`${testId}-pin`}
              title="Pinned to profile"
              aria-label="Pinned to profile"
            >
              <Pin className="w-3 h-3" fill="currentColor" strokeWidth={0} />
            </div>
          )}
          {typeof multiCount === 'number' && multiCount > 1 && (
            <div className="flex items-center gap-1 bg-black/50 text-white text-xs px-1.5 py-0.5 rounded-md backdrop-blur-sm">
              <ImagePlus className="w-3 h-3" />
              {multiCount}
            </div>
          )}
        </div>
      )}
      {/* The caption (the post text, the Instagram/TikTok overlay) — media tiles
          only; a text tile already renders its text as the card face. */}
      {caption && media.url && (
        <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/70 via-black/30 to-transparent pointer-events-none">
          <p className="text-xs text-white line-clamp-2 leading-snug"><PostBodyInline text={caption} /></p>
        </div>
      )}
    </div>
  );
}

export default function UserProfileScreen({ username, provider: requestedProvider, onBack }: UserProfileScreenProps) {
  const provider = resolveSocialProvider(requestedProvider, getWapi().readToken()?.provider);
  const [profile, setProfile] = useState<ProfileRecord | null>(null);
  const [posts, setPosts] = useState<PostRecord[]>([]);
  const [postsError, setPostsError] = useState(false);
  const loadGeneration = useRef(0);
  const [mediaMap, setMediaMap] = useState<Record<string, MediaRecord>>({});
  const [loading, setLoading] = useState(true);
  const [followRecord, setFollowRecord] = useState<FollowRecord | null>(null);
  const [following, setFollowing] = useState(false);
  const [isOwnProfile, setIsOwnProfile] = useState(false);
  const [followerCount, setFollowerCount] = useState<number | null>(null);
  const [followingCount, setFollowingCount] = useState<number | null>(null);
  const [followLoading, setFollowLoading] = useState(false);
  const [followError, setFollowError] = useState<string | null>(null);
  const [followingCountError, setFollowingCountError] = useState(false);
  const [lightboxPost, setLightboxPost] = useState<PostRecord | null>(null);
  // The profile face lightbox (avatar/banner): enlarged view for everyone,
  // pick-from-your-posts for the owner (the Facebook-like "your profile picture
  // is a post you selected"). `field` drives which face is open.
  const [faceLightbox, setFaceLightbox] = useState<'avatar' | 'banner' | null>(null);
  const [faceSaving, setFaceSaving] = useState(false);
  // Owner-edit state
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<Partial<ProfileRecord>>({});
  // Saved collections (D88) — the playlists on the profile's Saved tab.
  // Owner: all of their collections (getMyCollections). Visitor: only the
  // owner's PUBLIC collections (readUserPublicCollections — the node's D80
  // by-user read returns only membership_visibility='public' groups, so a
  // private collection never surfaces). null = not loaded (the tab is absent).
  const [collections, setCollections] = useState<CollectionRecord[] | null>(null);
  // Profile pins (profile-pins.md): the owner's held-up post ids, in pin order
  // (index 0 = the top slot). Loaded from the face doc (both paths — the
  // visitor reads the public face, the owner reads their own). The Posts tab
  // renders the pinned posts first; the pin menu (card ⋯ + lightbox ⋯) is the
  // owner's write surface.
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);
  const navigate = useNavigate();
  // Deep-link: the active tab from ?tab= (refresh-safe, shareable) — the
  // address bar holds the screen state (the deep-link rule).
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<'posts' | 'media' | 'saved'>(
    () => {
      const t = searchParams.get('tab');
      return t === 'music' || t === 'media' ? 'media' : t === 'saved' ? 'saved' : 'posts';
    },
  );
  // The posts tab's view lens (the "view lenses" idea — rendering only, never
  // ranking): the insta-shaped grid (the default) or the facebook-shaped feed
  // of full cards. Screen state, so the URL holds it (?view=feed — refresh
  // restores it, a shared link carries it; the default grid is the bare URL).
  const [viewMode, setViewMode] = useState<ProfileViewMode>(
    () => (searchParams.get('view') === 'feed' ? 'feed' : 'grid'),
  );

  const selectTab = useCallback((tab: 'posts' | 'media' | 'saved') => {
    setActiveTab(tab);
    const params = new URLSearchParams(searchParams);
    if (tab === 'posts') {
      params.delete('tab');
    } else {
      params.set('tab', tab);
    }
    setSearchParams(params, { replace: true });
  }, [searchParams, setSearchParams]);

  const selectView = useCallback((mode: ProfileViewMode) => {
    setViewMode(mode);
    const params = new URLSearchParams(searchParams);
    if (mode === 'feed') {
      params.set('view', 'feed');
    } else {
      params.delete('view');
    }
    setSearchParams(params, { replace: true });
  }, [searchParams, setSearchParams]);

  // Open a collection — navigate to its deep-linkable detail view
  // (/u/:username/saved/:collectionId, the collectionId = the group_id,
  // URL-encoded — the group-detail idiom). The URL holds which collection is
  // open (the "address bar is part of the product" rule).
  const openCollection = useCallback((groupId: string) => {
    navigate(`/u/${username}/saved/${encodeURIComponent(groupId)}`);
  }, [navigate, username]);

  // Sync activeTab + viewMode with the URL (back/forward + a shared link
  // landing on a tab/view).
  useEffect(() => {
    const t = searchParams.get('tab');
    if (t === 'music') {
      const params = new URLSearchParams(searchParams);
      params.set('tab', 'media');
      console.log('[social] profile tab — redirecting legacy Music link to Media');
      setSearchParams(params, { replace: true });
    }
    const current = t === 'music' || t === 'media' ? 'media' : t === 'saved' ? 'saved' : 'posts';
    if (activeTab !== current) setActiveTab(current);
    const currentView = searchParams.get('view') === 'feed' ? 'feed' : 'grid';
    if (viewMode !== currentView) setViewMode(currentView);
  }, [searchParams, activeTab, viewMode, setSearchParams]);

  useEffect(() => {
    loadData();
    return () => { loadGeneration.current++; };
  }, [username, provider]);

  const loadData = useCallback(async () => {
    const generation = ++loadGeneration.current;
    const current = () => generation === loadGeneration.current;
    let postsFailed = false;
    setLoading(true);
    setPostsError(false);
    setFollowingCountError(false);
    try {
      const token = getWapi().readToken();
      // v3 ownership is by username alone: a post's/author's `author_key` is
      // the bare username (the node's provider is implicit — every local user
      // shares it), so a profile reached via a post author carries the v2
      // `'web10'` fallback provider in `location.state`, never the token's
      // real provider. Comparing `token.provider === provider` hid the owner
      // affordances (Edit profile / camera / banner) on the user's OWN profile
      // whenever they arrived via a feed/discover author click — the same class
      // as the feed's `isOwnPost` fix (3.79.3) + the reactions fix (3.87.2).
      const isOwn = token && token.username === username;
      setIsOwnProfile(!!isOwn);

      let profile: ProfileRecord | null = null;
      let postsData: PostRecord[] = [];
      // Pinned posts fetched by exact doc_id (the main read's gap — profile-pins.md).
      let pinnedExtra: PostRecord[] = [];
      let finalPins: string[] = [];
      let fc = 0;

      // The pinned gap read + the owner's self-heal (profile-pins.md): the
      // pinned ids the main read didn't load get fetched by exact doc_id —
      // the bounded D73 prepare read, I3 still gating each one (a pinned post
      // THIS reader cannot read simply doesn't come back; nothing is fetched
      // through a new path). The owner's dead pins (the read succeeded, the
      // rows didn't) get cleaned off the face doc best-effort — the 5.16.0
      // stale-cover precedent: the owner's read heals the doc, the write never
      // blocks the screen. A visitor never writes: a missing pin may be the
      // owner's private post, and the owner's next read heals it.
      const loadPinnedGap = async (face: ProfileRecord | null, loaded: PostRecord[]) => {
        const pinIds = face?.pinned_post_ids ?? [];
        if (!pinIds.length) return { pins: pinIds, extra: [] as PostRecord[] };
        const haveIds = new Set(loaded.map((x) => x._id).filter(Boolean));
        const missingIds = pinIds.filter((id) => !haveIds.has(id));
        let extra: PostRecord[] = [];
        let pins = pinIds;
        if (missingIds.length) {
          const res = await readPinnedPosts({ username, provider, docIds: missingIds, isOwn });
          if (res !== null) {
            extra = res;
            if (isOwn && res.length < missingIds.length) {
              const alive = new Set(res.map((x) => x._id).filter(Boolean));
              const healed = pinIds.filter((id) => haveIds.has(id) || alive.has(id));
              if (healed.length !== pinIds.length) {
                console.log('[social] loadData — pin self-heal:', pinIds.length, 'pin(s) →', healed.length);
                pins = healed;
                savePinnedPostIds(face, healed).catch((e) => {
                  console.warn('[social] loadData — pin self-heal persist failed (in-session only):', e);
                });
              }
            }
          }
        }
        return { pins, extra };
      };
      // null = count not loaded (hide the tile); 0 is a REAL count (render it) —
      // `0 || null` here hid the Followers tile for every zero-follower profile
      // (gauntlet step-3 regression, #434).
      let fCount: number | null = null;

      if (isOwn) {
        // Owner path: read from own collections (same as ProfileScreen).
        // PER-READ ISOLATION (the feed's 3.25.x pattern): one bad read
        // (a 403/401 from a broken node state — e.g. the followers group
        // predating the 3.28.1 membership heal) degrades that tile, it
        // never blanks the whole screen. A single Promise.all here meant
        // one members/list 401 killed the profile, the posts, and the
        // counts together ("Failed to load user profile" with a half-dead
        // screen).
        const [p, postsRes, fC, fCnt] = await Promise.all([
          readProfile().catch((e) => {
            console.error('[social] loadData — readProfile failed:', e);
            return null;
          }),
          readMyPosts({ surface: 'profile' }).catch((e) => {
            console.error('[social] loadData — readMyPosts failed:', e);
            postsFailed = true;
            return [];
          }),
          countFollows().catch((e) => {
            console.error('[social] loadData — countFollows failed:', e);
            return null;
          }),
          countFollowers(token.username, token.provider).catch((e) => {
            console.error('[social] loadData — countFollowers failed:', e);
            return null;
          }),
        ]);
        if (!current()) return;
        profile = p;
        postsData = postsRes || [];
        // The pinned gap (the owner's own pins, incl. ones older than the
        // first-50 page): fetch by doc_id + self-heal dead ids.
        const pinGap = await loadPinnedGap(profile, postsData);
        if (!current()) return;
        pinnedExtra = pinGap.extra;
        finalPins = pinGap.pins;
        if (fC === null) {
          setFollowingCountError(true);
        } else {
          fc = fC;
          setFollowingCountError(false);
        }
        fCount = fCnt; // null = ledger unavailable → hide the tile
        // Saved collections (D88) — the owner's playlists for the Saved tab.
        // Isolated: a failure degrades the tab to empty, never the profile.
        const loadedCollections = await getMyCollections().catch((e) => {
          console.error('[social] loadData — getMyCollections failed:', e);
          return [] as CollectionRecord[];
        });
        if (!current()) return;
        setCollections(loadedCollections);
      } else {
        // Viewer path (anon or a signed-in non-owner): read the author's
        // PUBLIC profile through the D73 query engine (readUserPublicProfile).
        // The old path read the author's posts from their followers group +
        // resolved the face via listMedia — both are wrong for a non-owner
        // (the followers group's `anyone` grant is `profile`-only, and
        // listMedia is owner-scoped), so anon + non-followers saw no posts and
        // no profile picture. The query engine is anon-capable, author-scoped,
        // and returns the posts with media resolved inline + the face URLs.
        // None of these needs the others, so they all start now.
        const collectionsRead = readUserPublicCollections(username, provider).catch((e) => {
          console.error('[social] loadData — readUserPublicCollections failed:', e);
          return null;
        });
        const followersRead = countFollowers(username, provider).catch(() => null);
        const followingRead = countUserFollowingReal(username, provider).catch(() => null);
        const [p, fr, pub] = await Promise.all([
          readUserProfile(username, provider).catch(() => null),
          readFollow(username, provider).catch(() => null),
          readUserPublicProfile(username, provider, 50, 'profile').catch((e) => {
            console.error('[social] loadData — readUserPublicProfile failed:', e);
            postsFailed = true;
            return { posts: [] as PostRecord[], avatarUrl: undefined, bannerUrl: undefined };
          }),
        ]);
        if (!current()) return;
        profile = p;
        setFollowRecord(fr);
        setFollowing(fr?.status === 'active' || false);
        postsData = pub.posts;
        // A visitor's profile shows the owner's PUBLIC collections on the
        // Saved tab (D88) — the node's D80 by-user read returns only
        // membership_visibility='public' groups, so a private collection never
        // surfaces. Isolated: a failure degrades the tab to absent, never the
        // profile.
        const loadedCollections = await collectionsRead;
        if (!current()) return;
        setCollections(loadedCollections);
        // The pinned gap (profile-pins.md): the owner's public pins not on the
        // main read (followers + discover scope). I3-gated — a pin pointing at
        // a post THIS reader cannot read (e.g. the owner's private post on a
        // public profile) simply doesn't come back and renders nowhere.
        const pinGap = await loadPinnedGap(profile, postsData);
        if (!current()) return;
        pinnedExtra = pinGap.extra;
        finalPins = pinGap.pins;
        // The face (avatar / banner) — presigned URLs the query engine minted
        // (author-scoped, so they render for any viewer, not just the owner).
        // Build the media map from the posts' inline-resolved media + the face
        // records (the grid / banner look up mediaMap by the media doc_id).
        // The extra pinned posts' media is inline-resolved too (the prepare
        // pass) — the pinned tiles render like the rest of the wall.
        const mediaMapInit: Record<string, MediaRecord> = {};
        for (const post of [...pub.posts, ...pinnedExtra]) {
          for (const ref of post.media_refs || []) {
            if (typeof ref === 'string') continue; // unresolved — nothing to render
            const id = mediaRefId(ref);
            if (id && !mediaMapInit[id]) mediaMapInit[id] = fromResolvedMediaRef(ref);
          }
        }
        if (profile?.avatar_ref && pub.avatarUrl) {
          mediaMapInit[profile.avatar_ref] = { _id: profile.avatar_ref, url: pub.avatarUrl, created_at: '' };
        }
        if (profile?.banner_ref && pub.bannerUrl) {
          mediaMapInit[profile.banner_ref] = { _id: profile.banner_ref, url: pub.bannerUrl, created_at: '' };
        }
        setMediaMap(mediaMapInit);

        // Follower count from the public ledger (per-user, never the viewer's)
        fCount = await followersRead; // null = ledger unavailable → hide the tile
        if (!current()) return;

        // Following count from the public ledger (per-user, never the viewer's).
        // D80: the REAL following read (who X follows) — the old
        // `countUserFollowing` miscounted X's followers, not who X follows.
        const followed = await followingRead;
        if (followed !== null) fc = followed;
        else if (current()) setFollowingCountError(true);
      }

      if (!current()) return;
      setPostsError(postsFailed);
      setProfile(profile);
      if (isOwn) {
        setDraft(profile || {});
      }
      // The loaded set: the main read's posts + the extra pinned ones (deduped
      // by _id — a pinned post on the main page is not added twice). The
      // pinned ORDER is applied at render time (the orderPinnedPosts memo), so
      // this state stays the plain loaded set the Media tab / face picker /
      // stats count all read from.
      const seenPostIds = new Set<string>();
      const mergedPosts = [...pinnedExtra, ...postsData].filter((p) => {
        const id = p._id;
        if (!id || seenPostIds.has(id)) return false;
        seenPostIds.add(id);
        return true;
      });
      setPosts(mergedPosts);
      setPinnedIds(finalPins);
      setFollowingCount(fc);
      setFollowerCount(fCount);

      // Resolve media refs (owner path only — the viewer path built its media
      // map from the query engine's inline-resolved media above). Isolated: a
      // media-read failure degrades the images, never the profile/posts/counts
      // already set.
      if (isOwn) {
        // The merged set — the extra pinned posts' media refs included (their
        // inline-resolved refs + the string refs both ride resolveMediaRefs).
        const allRefs = mergedPosts.flatMap((post) => post.media_refs || []);
        if (profile?.avatar_ref) allRefs.push(profile.avatar_ref);
        if (profile?.banner_ref) allRefs.push(profile.banner_ref);
        const mediaMapInit: Record<string, MediaRecord> = {};
        if (allRefs.length) {
          try {
            const media = await resolveMediaRefs([...new Set(allRefs)]);
            media.forEach((m) => {
              if (m._id) mediaMapInit[m._id] = m;
            });
          } catch (e) {
            console.error('[social] loadData — media resolution failed (degraded):', e);
          }
        }
        if (current()) setMediaMap(mediaMapInit);
      }
    } catch (e) {
      console.error('Failed to load user profile:', e);
    }
    if (current()) setLoading(false);
  }, [username, provider]);

  // The app-level New Post sheet fires `post-created` (NewPostSheet) when a
  // post lands — reload the profile so the fresh post shows up (the seam
  // that replaces the old inline composer's onPostCreated callback).
  useEffect(() => {
    const onPostCreated = () => loadData();
    window.addEventListener('post-created', onPostCreated);
    return () => window.removeEventListener('post-created', onPostCreated);
  }, [loadData]);

  async function handleFollow() {
    if (followLoading) return;
    setFollowLoading(true);
    setFollowError(null);
    console.log('[social] handleFollow — toggling follow for', username, '— currently following:', following);
    try {
      if (following) {
        await unfollowUser(username, provider);
        setFollowing(false);
        setFollowRecord(null);
        console.log('[social] handleFollow — no longer following', username);
      } else {
        const rec = await followUser(username, provider);
        setFollowRecord({ ...rec, provider, username });
        setFollowing(true);
        console.log('[social] handleFollow — now following', username);
        // D72: following is the strongest "this is my place" signal — the
        // install prompt fires here (mobile only; dismissal remembered).
        if (isMobile()) requestInstallPrompt('engagement');
      }
    } catch (e) {
      console.error('Failed to toggle follow:', e);
      setFollowError(errorMessage(e, 'Failed to follow. Please try again.'));
      // Revert optimistic state on failure
      if (following) {
        // unfollow failed — stay following
      } else {
        setFollowing(false);
      }
    } finally {
      setFollowLoading(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    try {
      const saved = await saveProfile(draft);
      setProfile(saved);
      setEditing(false);
    } catch (e) {
      console.error('Failed to save profile:', e);
      toast.error(errorMessage(e, 'Could not save your profile.'));
    } finally {
      setSaving(false);
    }
  }

  // The owner's pick-from-your-posts source (the Facebook-like "your profile
  // picture is a post you selected"): every resolved media ref across the
  // owner's own posts. The ref is the resolved object — it carries the url the
  // lightbox renders AND the doc_id saveProfile persists as avatar/banner_ref.
  // (A hook — must run before the `if (loading) return` early return.)
  const faceOptions = useMemo<ProfileMediaOption[]>(() => {
    const out: ProfileMediaOption[] = [];
    const seen = new Set<string>();
    for (const post of posts) {
      for (const ref of post.media_refs || []) {
        const id = mediaRefId(ref);
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const m = mediaMap[id];
        if (!m) continue; // unresolvable — nothing to render or set
        // Store a ResolvedMediaRef (doc_id + read url) — NOT the MediaRecord
        // (keyed by _id, no doc_id). mediaRefId reads doc_id, and saveProfile
        // persists the doc_id as avatar/banner_ref.
        out.push({ post, ref: { doc_id: id, read_url: m.url, mime_type: m.mime_type } });
      }
    }
    return out;
  }, [posts, mediaMap]);

  // The Posts tab's display list: the pinned posts first (in pin order — only
  // those the reader actually has; a dead / unreadable pinned id renders
  // nowhere), the rest in the loaded order. Presentation only: the raw
  // `posts` state is untouched (the Media tab, the face picker and the stats
  // count read it), and the lightbox's Instagram-style post nav walks THIS
  // order (pinned posts reachable in the pinned sequence).
  const orderedPosts = useMemo(() => orderPinnedPosts(posts, pinnedIds), [posts, pinnedIds]);
  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);

  // The owner's pin toggle (profile-pins.md): optimistic (the wall re-orders
  // on the same tick), persisted through the face doc's update-in-place path,
  // rolled back + toasted on failure. The data layer caps the slots at
  // MAX_PROFILE_PINS — the UI hides the pin item at the cap, this is the
  // backstop.
  async function handleTogglePin(postId: string, wantPin: boolean) {
    if (!postId) return;
    const before = pinnedIds;
    let next: string[];
    try {
      next = togglePinnedPostIds(before, postId, wantPin);
    } catch (e) {
      console.error('[social] handleTogglePin — toggle rejected:', e);
      toast.error(errorMessage(e, 'Could not update your pinned posts.'));
      return;
    }
    setPinnedIds(next);
    try {
      const saved = await savePinnedPostIds(profile, next);
      setProfile(saved);
      setDraft(saved); // the draft round-trips the pins (the Bio editor's save)
    } catch (e) {
      console.error('[social] handleTogglePin — persist failed, rolling back:', e);
      setPinnedIds(before);
      toast.error(errorMessage(e, wantPin ? 'Could not pin the post to your profile.' : 'Could not unpin the post.'));
    }
  }

  if (loading) {
    return <UserProfileSkeleton />;
  }

  const mediaPosts = posts.filter((p) => p.media_refs?.length);
  const bannerMedia = profile?.banner_ref ? mediaMap[profile.banner_ref] : undefined;
  const avatarMedia = profile?.avatar_ref ? mediaMap[profile.avatar_ref] : undefined;

  // The owner confirmed a crop in the face lightbox → make it the face.
  // The crop is a client-side re-encode of a post's media (the Facebook-like
  // "your profile picture is a photo you picked, framed how it displays"), so
  // it ships as a NEW media doc (the same upload path as the file picker) and
  // the profile points at that doc — the face IS the crop, every surface
  // shows the framed image. Then the lightbox closes.
  async function handleFaceCrop(field: 'avatar' | 'banner', result: FaceCropResult) {
    setFaceSaving(true);
    try {
      const ext = result.mimeType === 'image/png' ? 'png' : 'jpg';
      const file = new File([result.blob], `face-crop-${Date.now()}.${ext}`, { type: result.mimeType });
      console.log('[social] handleFaceCrop — uploading crop for', field, result.width, 'x', result.height, result.blob.size, 'bytes');
      const media = await uploadMedia({ file, service: 'public_media', width: result.width, height: result.height });
      console.log('[social] handleFaceCrop — uploaded, media _id:', media._id);
      // The crop ships as a NEW media doc — patch the mediaMap with its fresh
      // presigned URL so the face renders immediately (the profile points at
      // this doc; without the map entry the avatar/banner would fall back to
      // the letter/gradient until a reload).
      if (media._id) {
        const [presigned] = await refreshMediaUrls([media]);
        setMediaMap((prev) => ({ ...prev, [media._id!]: presigned }));
      }
      const updated = { ...(profile || {}), [field === 'avatar' ? 'avatar_ref' : 'banner_ref']: media._id || '' };
      const saved = await saveProfile(updated);
      setProfile(saved);
      setDraft(saved);
      setFaceLightbox(null);
    } catch (e) {
      console.error('Failed to set profile picture/banner:', e);
      toast.error(errorMessage(e, 'Could not update your profile picture.'));
    } finally {
      setFaceSaving(false);
    }
  }

  // The owner confirmed a crop of an UPLOADED photo → make it the face, and
  // optionally post it on their behalf (the "also post this photo to my feed"
  // intent). The crop ships as a NEW media doc (the face IS the crop); the
  // optional post references that same doc, so the photo appears in the
  // owner's feed + profile grid as a real post. The post is best-effort: a
  // post failure never undoes the face (the face save already landed).
  async function handleFaceUploadCrop(field: 'avatar' | 'banner', result: FaceCropResult, opts: { postOnBehalf: boolean }) {
    setFaceSaving(true);
    try {
      const ext = result.mimeType === 'image/png' ? 'png' : 'jpg';
      const file = new File([result.blob], `face-crop-${Date.now()}.${ext}`, { type: result.mimeType });
      console.log('[social] handleFaceUploadCrop — uploading crop for', field, result.width, 'x', result.height, result.blob.size, 'bytes', 'postOnBehalf:', opts.postOnBehalf);
      const media = await uploadMedia({ file, service: 'public_media', width: result.width, height: result.height });
      console.log('[social] handleFaceUploadCrop — uploaded, media _id:', media._id);
      // The crop ships as a NEW media doc — patch the mediaMap with its fresh
      // presigned URL so the face renders immediately (the profile points at
      // this doc; without the map entry the avatar/banner would fall back to
      // the letter/gradient until a reload).
      if (media._id) {
        const [presigned] = await refreshMediaUrls([media]);
        setMediaMap((prev) => ({ ...prev, [media._id!]: presigned }));
      }
      const updated = { ...(profile || {}), [field === 'avatar' ? 'avatar_ref' : 'banner_ref']: media._id || '' };
      const saved = await saveProfile(updated);
      setProfile(saved);
      setDraft(saved);
      setFaceLightbox(null);
      if (opts.postOnBehalf && media._id) {
        try {
          const post = await createPost({
            text: undefined,
            media_refs: [media._id],
            visibility: 'public',
            created_at: new Date().toISOString(),
          });
          console.log('[social] handleFaceUploadCrop — posted on behalf, post _id:', post._id);
          // The profile's `post-created` listener reloads the posts (the new
          // post shows up in the grid + wall).
          window.dispatchEvent(new CustomEvent('post-created'));
        } catch (postErr) {
          console.error('[social] handleFaceUploadCrop — post-on-behalf failed (face already saved):', postErr);
          toast.error(errorMessage(postErr, 'Your photo is set, but posting it to your feed failed.'));
        }
      }
    } catch (e) {
      console.error('Failed to set profile picture/banner:', e);
      toast.error(errorMessage(e, 'Could not update your profile picture.'));
    } finally {
      setFaceSaving(false);
    }
  }

  return (
    <div className="w-full">
      {/* Back button (mobile) */}
      {onBack && (
        <div className="md:hidden px-3 py-2 border-b border-border">
          <button
            onClick={onBack}
            className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
            aria-label="Go back"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
        </div>
      )}

      {/* Banner — click to view it enlarged (the face lightbox). The owner's
          hover "Banner" button still opens the upload picker (stopPropagation
          so it doesn't also open the lightbox). */}
      <div
        role="button"
        tabIndex={0}
        aria-label="View banner"
        data-testid="profile-banner"
        onClick={() => setFaceLightbox('banner')}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setFaceLightbox('banner');
          }
        }}
        className={cn(
          'relative h-32 sm:h-44 w-full group overflow-hidden cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
          'bg-gradient-to-br from-brand/40 via-brand-muted to-background',
        )}>
        <div
          className="absolute inset-0 bg-gradient-to-t from-background/60 via-transparent to-brand/10"
          aria-hidden="true"
        />
        {bannerMedia && (
          <ReliableImage src={bannerMedia.url} alt="" className="absolute inset-0 w-full h-full object-cover" />
        )}
        {isOwnProfile && (
          <button
            onClick={(e) => { e.stopPropagation(); setFaceLightbox('banner'); }}
            aria-label="Change banner"
            data-testid="edit-banner-button"
            className="absolute bottom-2 right-2 flex items-center gap-1.5 px-2.5 h-9 rounded-lg bg-background/70 border border-border text-xs text-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity backdrop-blur-sm hover:border-brand/30 hover:bg-background/90"
          >
            <ImagePlus className="w-3.5 h-3.5" />
            Banner
          </button>
        )}
      </div>

      {/* Header — the new-Instagram shape. On mobile the avatar sits on top and
          the name / stats / bio / action buttons stack below it at full width
          (Instagram's mobile profile). On desktop the avatar is on the left
          with the name + buttons beside it. */}
      <div className="px-4 pt-4 pb-4">
        <div className="flex flex-col sm:flex-row items-start gap-1.5 sm:gap-6">
          <div
            role="button"
            tabIndex={0}
            aria-label="View profile picture"
            data-testid="profile-avatar"
            onClick={() => setFaceLightbox('avatar')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setFaceLightbox('avatar');
              }
            }}
            className={cn(
              '-mt-14 group shrink-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset rounded-full self-center sm:self-start',
              isOwnProfile ? 'relative' : '',
            )}>
            <Avatar className={cn(
              'h-20 w-20 sm:h-24 sm:w-24 border-4 border-background',
              isOwnProfile ? 'ring-2 ring-brand/20 hover:ring-brand/40 transition-shadow duration-150' : '',
            )}>
              {avatarMedia ? (
                <AvatarImage data-testid="avatar-image" src={avatarMedia.url} alt={profile?.display_name || username} />
              ) : (
                <AvatarFallback className="bg-gradient-to-br from-brand to-brand-600 text-white text-2xl font-bold">
                  {profile?.display_name?.charAt(0)?.toUpperCase() || username.charAt(0).toUpperCase()}
                </AvatarFallback>
              )}
            </Avatar>
            {isOwnProfile && (
              <button
                className="absolute bottom-0 right-0 flex items-center justify-center h-7 w-7 rounded-full bg-background border border-border shadow-md opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity hover:border-brand/30"
                aria-label="Change avatar"
                data-testid="edit-avatar-button"
                onClick={(e) => { e.stopPropagation(); setFaceLightbox('avatar'); }}
              >
                <Camera className="w-3.5 h-3.5 text-foreground" />
              </button>
            )}
          </div>

          {/* The right column: name + @handle, the stats row, the bio, and the
              action buttons (Follow/Message for a viewer, Edit profile for the
              owner). The new-Instagram layout stacks them beside the avatar. */}
          <div className="flex-1 min-w-0 pt-0 sm:pt-2">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4">
              <div className="min-w-0">
                {isOwnProfile && editing ? (
                  <Input
                    value={draft.display_name || ''}
                    onChange={(e) => setDraft({ ...draft, display_name: e.target.value })}
                    placeholder="Display name"
                    data-testid="profile-name-input"
                    className="max-w-xs"
                  />
                ) : (
                  <>
                    {/* `profile-name` is a stable hook for e2e: the display name
                        also renders in the top bar account row (inside <main>),
                        so tests target this element directly. */}
                    <h1 className="font-display text-xl sm:text-2xl font-bold text-foreground truncate" data-testid="profile-name">
                      {profile?.display_name || username}
                    </h1>
                    <p className="text-xs sm:text-sm text-muted-foreground truncate">@{username}</p>
                  </>
                )}
              </div>
              <div className="flex w-full sm:w-auto shrink-0 items-center gap-2">
                {!isOwnProfile && (
                  <>
                    <Button
                      variant={following ? 'outline' : 'brand'}
                      size="sm"
                      className={cn(
                        'gap-1.5 flex-1 sm:flex-none sm:min-w-[100px]',
                        following && 'border-border hover:border-danger/50 hover:text-danger hover:bg-danger-muted',
                      )}
                      data-testid="follow-button"
                      onClick={handleFollow}
                      disabled={followLoading}
                    >
                      {followLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : following ? (
                        <>
                          <UserCheck className="w-3.5 h-3.5" />
                          Following
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-3.5 h-3.5" />
                          Follow
                        </>
                      )}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5 flex-1 sm:flex-none sm:min-w-[100px] border-border hover:bg-elevated"
                      data-testid="message-button"
                      onClick={() =>
                        navigate(`/messages?to=${username}&provider=${provider}`)
                      }
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      Message
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5 flex-1 sm:flex-none sm:min-w-[100px] border-border hover:bg-elevated"
                      data-testid="storefront-button"
                      onClick={() => navigate(`/u/${username}/store`, { state: { provider } })}
                    >
                      <Store className="w-3.5 h-3.5" />
                      Store
                    </Button>
                  </>
                )}
                {isOwnProfile && !editing && (
                  <>
                    <Button
                      variant="brand_subtle"
                      size="sm"
                      className="gap-1.5 flex-1 sm:flex-none"
                      data-testid="edit-profile-button"
                      onClick={() => setEditing(true)}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit profile
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5 flex-1 sm:flex-none border-border hover:bg-elevated"
                      data-testid="storefront-button"
                      onClick={() => navigate(`/u/${username}/store`, { state: { provider } })}
                    >
                      <Store className="w-3.5 h-3.5" />
                      Store
                    </Button>
                  </>
                )}
              </div>
            </div>

            {/* Stats row — tabular-nums (design.md §5). D80: the Followers +
                Following counts are clickable → the dedicated list screens. */}
            <div className="mt-3 flex gap-6" data-testid="user-profile-stats">
              <div>
                <span className="tabular-nums font-display font-bold text-foreground text-lg block">{postsError ? '-' : posts.length}</span>
                <span className="text-xs text-muted-foreground">Posts</span>
              </div>
              {followerCount !== null && followerCount !== undefined && (
                <button
                  type="button"
                  onClick={() => navigate(`/u/${username}/followers`)}
                  className="group text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md -mx-1 px-1"
                  data-testid="user-profile-followers-link"
                  aria-label={`View ${followerCount} followers`}
                >
                  <span className="tabular-nums font-display font-bold text-foreground text-lg block group-hover:text-brand-400 transition-colors">{followerCount}</span>
                  <span className="text-xs text-muted-foreground group-hover:text-brand-400 transition-colors">Followers</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate(`/u/${username}/following`)}
                className="group text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md -mx-1 px-1"
                data-testid="user-profile-following-link"
                aria-label="View who is being followed"
              >
                <span className="tabular-nums font-display font-bold text-foreground text-lg block group-hover:text-brand-400 transition-colors">
                  {followingCountError ? '—' : followingCount ?? ''}
                </span>
                <span className="text-xs text-muted-foreground group-hover:text-brand-400 transition-colors">Following</span>
              </button>
            </div>

            {/* Bio section */}
            <div className="mt-3">
              {isOwnProfile && editing ? (
                <div className="flex flex-col gap-3">
                  <Textarea
                    value={draft.bio || ''}
                    onChange={(e) => setDraft({ ...draft, bio: e.target.value })}
                    placeholder="Bio"
                    className="text-sm min-h-[60px] resize-none max-w-md"
                  />
                  <Input
                    value={draft.website || ''}
                    onChange={(e) => setDraft({ ...draft, website: e.target.value })}
                    placeholder="Website"
                    className="max-w-md"
                  />
                  <Input
                    value={draft.location || ''}
                    onChange={(e) => setDraft({ ...draft, location: e.target.value })}
                    placeholder="Location"
                    className="max-w-md"
                  />
                  <ProfileAffiliationFields profile={draft} disabled={saving} onChange={(field, value) => setDraft(current => ({ ...current, [field]: value }))} />
                  <div className="flex gap-2">
                    <Button size="sm" variant="brand" onClick={handleSave} disabled={saving} data-testid="save-profile-button" className="gap-1.5">
                      <Check className="w-3.5 h-3.5" />
                      {saving ? 'Saving…' : 'Save'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setEditing(false);
                        setDraft(profile || {});
                      }}
                      className="gap-1.5"
                    >
                      <X className="w-3.5 h-3.5" />
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {profile?.bio && (
                    <p className="text-sm text-foreground leading-relaxed whitespace-pre-wrap max-w-2xl">{profile.bio}</p>
                  )}
                  <ProfileAffiliationRows profile={profile} />
                  {profile?.location && (
                    <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                      <MapPin className="w-3.5 h-3.5" />
                      <span>{profile.location}</span>
                    </div>
                  )}
                  {profile?.website && (
                    <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                      {profile.website.startsWith('http') ? (
                        <Globe className="w-3.5 h-3.5" />
                      ) : (
                        <Link className="w-3.5 h-3.5" />
                      )}
                      <a
                        href={profile.website.startsWith('http') ? profile.website : `https://${profile.website}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-brand-300 hover:text-brand-400 hover:underline transition-colors duration-150"
                      >
                        {profile.website}
                      </a>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Follow error state */}
            {followError && (
              <div className="mt-3 flex items-center gap-2 text-sm text-danger" role="alert">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-danger flex-shrink-0" />
                {followError}
                <button
                  onClick={() => { setFollowError(null); handleFollow(); }}
                  className="text-brand-300 hover:text-brand-400 underline underline-offset-2 transition-colors duration-150"
                >
                  Retry
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Tabs (+ the posts tab's view lens: grid | feed). Icon tabs (the
          new-Instagram shape) — Posts (the content wall) | Media (every media
          item) | Saved. The view toggle (grid | feed) stays a posts-tab concept. */}
      <div className="flex items-center border-b border-border">
        <button
          data-testid="profile-tab-posts"
          aria-current={activeTab === 'posts' ? 'true' : undefined}
          className={cn(
            'flex-1 min-h-11 py-3 text-sm font-medium flex items-center justify-center gap-2 transition-all duration-150 relative',
            activeTab === 'posts'
              ? 'text-foreground'
              : 'text-muted-foreground hover:text-foreground',
          )}
          onClick={() => selectTab('posts')}
        >
          <LayoutGrid className="w-4 h-4" strokeWidth={2} />
          Posts
          {activeTab === 'posts' && (
            <div className="absolute bottom-0 inset-x-0 h-0.5 bg-gradient-to-r from-brand to-brand-600" />
          )}
        </button>
        <button
          data-testid="profile-tab-media"
          aria-current={activeTab === 'media' ? 'true' : undefined}
          className={cn(
            'flex-1 min-h-11 py-3 text-sm font-medium flex items-center justify-center gap-2 transition-all duration-150 relative',
            activeTab === 'media'
              ? 'text-foreground'
              : 'text-muted-foreground hover:text-foreground',
          )}
          onClick={() => selectTab('media')}
        >
          <Clapperboard className="w-4 h-4" strokeWidth={2} />
          Media
          {activeTab === 'media' && (
            <div className="absolute bottom-0 inset-x-0 h-0.5 bg-gradient-to-r from-brand to-brand-600" />
          )}
        </button>
        {/* Saved (D88) — the playlists. Owner: all their collections (the tab
            is always present on the owner's profile, even when empty — the
            tab's empty state). Visitor: only when the owner has ≥1 PUBLIC
            collection (a private collection never surfaces — the node's D80
            by-user read returns only membership_visibility='public' groups). */}
        {collections && (isOwnProfile || collections.length > 0) && (
          <button
            data-testid="profile-tab-saved"
            aria-current={activeTab === 'saved' ? 'true' : undefined}
            className={cn(
              'flex-1 min-h-11 py-3 text-sm font-medium flex items-center justify-center gap-2 transition-all duration-150 relative',
              activeTab === 'saved'
                ? 'text-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
            onClick={() => selectTab('saved')}
          >
            <Bookmark className="w-4 h-4" strokeWidth={2} />
            Saved
            {activeTab === 'saved' && (
              <div className="absolute bottom-0 inset-x-0 h-0.5 bg-gradient-to-r from-brand to-brand-600" />
            )}
          </button>
        )}
        {activeTab === 'posts' && (
          <div className="flex items-center shrink-0 pr-2 pb-2">
            <ProfileViewToggle value={viewMode} onChange={selectView} />
          </div>
        )}
      </div>

      {/* Content — the wall of video (the new-Instagram / TikTok shape). A
          responsive grid of 9:16 vertical tiles — 4 across on desktop (the
          Instagram shape), fewer as the width shrinks (explicit breakpoints).
          Posts tab: the insta-shaped wall (default) or the facebook-shaped
          feed. Media tab: every media item as a wall tile. Saved tab (D88):
          the owner's collection cards (or the open collection's contents). */}
      <div className="px-4 pb-4 pt-2">
        {activeTab === 'saved' && collections ? (
          <SavedTab
            username={username}
            collections={collections}
            onOpenCollection={openCollection}
          />
        ) : postsError ? (
          <div role="alert" className="py-16 text-center" data-testid="profile-posts-error">
            <p className="mb-3 text-sm text-muted-foreground">Posts could not be loaded.</p>
            <Button variant="outline" onClick={() => void loadData()}>Retry posts</Button>
          </div>
        ) : activeTab === 'posts' ? (
          <>
          {/* The composer is NOT inline (the operator: "it should be
              invisible") — the app-level New Post sheet (the Layout's
              floating "+" button) is the single compose surface, reachable
              from the profile too. */}
          {/* The pinned block's entry (profile-pins.md): the owner's held-up
              posts are visible to everyone; managing them (reorder / add /
              remove) is the owner's surface — a deep-linkable screen
              (/u/:username/pins), the D88 collection-detail idiom. Visitors
              and pin-less owners see nothing here. */}
          {isOwnProfile && pinnedIds.length > 0 && (
            <div className="flex items-center justify-between py-2" data-testid="profile-pins-chip">
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Pin className="h-3.5 w-3.5 text-brand-300" strokeWidth={2} aria-hidden="true" />
                Pinned · {pinnedIds.length}
              </span>
              <button
                type="button"
                onClick={() => navigate(`/u/${username}/pins`)}
                className="rounded px-2 py-1 text-xs font-medium text-brand-300 transition-colors duration-150 hover:text-brand-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                data-testid="profile-pins-manage"
              >
                Manage
              </button>
            </div>
          )}
          {posts.length ? (
            viewMode === 'feed' ? (
              <ProfileFeed
                posts={orderedPosts}
                mediaMap={mediaMap}
                authorName={profile?.display_name || username}
                authorUsername={username}
                authorProvider={provider}
                authorAvatar={avatarMedia?.url}
                isOwnProfile={isOwnProfile}
                pinnedIds={pinnedIds}
                onTogglePin={isOwnProfile ? handleTogglePin : undefined}
                onPostUpdated={loadData}
                onAuthorClick={(u) => navigate(`/u/${u}`)}
              />
            ) : (
            <div className="grid grid-cols-3 gap-0.5 sm:gap-2 lg:grid-cols-4">
              {orderedPosts.map((post) => {
                const firstMedia = post.media_refs?.[0] ? mediaMap[mediaRefId(post.media_refs[0])] : null;
                // A post with no media renders as a caption-only tile (the
                // text is the face); a post with media renders the first media
                // (video-first — the wall is a wall of video).
                return (
                  <WallTile
                    key={post._id}
                    media={firstMedia ?? { _id: post._id, url: '', created_at: '' }}
                    testId="profile-post-cell"
                    replayPrivate={post.visibility !== 'public'}
                    title={post.title}
                    caption={post.text}
                    postId={post._id}
                    multiCount={post.media_refs?.length}
                    pinned={pinnedSet.has(post._id || '')}
                    onClick={() => setLightboxPost(post)}
                  />
                );
              })}
            </div>
            )
          ) : (
            <div className="py-16 text-center" data-testid="profile-posts-empty">
              <p className="text-sm text-muted-foreground mb-2">No posts yet</p>
            </div>
          )}
          </>
        ) : mediaPosts.length ? (
          <div className="grid grid-cols-3 gap-0.5 sm:gap-2 lg:grid-cols-4">
            {mediaPosts.flatMap((post) =>
              (post.media_refs || []).map((ref) => {
                const media = mediaMap[mediaRefId(ref)];
                if (!media) return null;
                return (
                  <WallTile
                    key={mediaRefId(ref)}
                    media={media}
                    testId="profile-media-cell"
                    replayPrivate={post.visibility !== 'public'}
                    title={post.title}
                    caption={post.text}
                    postId={post._id}
                    onClick={() => setLightboxPost(post)}
                  />
                );
              }),
            )}
          </div>
        ) : (
          <div className="py-16 text-center">
            <p className="text-sm text-muted-foreground">No media yet</p>
          </div>
        )}
      </div>

      {lightboxPost && (() => {
        // Instagram-style post navigation: the modal's side arrows step
        // through the profile's posts (wrapping, like the Instagram grid) —
        // in the DISPLAY order (pinned first), so the arrows walk the wall the
        // grid just showed. The lightbox owns the modal; the profile owns the
        // list + index.
        const idx = orderedPosts.findIndex((p) => p._id === lightboxPost._id);
        const canNav = idx >= 0 && orderedPosts.length > 1;
        return (
          <PostLightbox
            post={lightboxPost}
            mediaMap={mediaMap}
            onClose={() => setLightboxPost(null)}
            onReload={loadData}
            postAuthor={username}
            postService={'public_posts'}
            isOwner={isOwnProfile}
            // The pin items (profile-pins.md): the owner's own personal posts
            // only — the lightbox offers "Pin to profile" / "Unpin" in its
            // post-detail menu (the shared PostIdentityRow's ⋯).
            pinnedPostIds={isOwnProfile ? pinnedIds : undefined}
            onTogglePin={isOwnProfile ? (postId, wantPin) => { void handleTogglePin(postId, wantPin); } : undefined}
            onPrevPost={canNav ? () => setLightboxPost(orderedPosts[(idx - 1 + orderedPosts.length) % orderedPosts.length]) : undefined}
            onNextPost={canNav ? () => setLightboxPost(orderedPosts[(idx + 1) % orderedPosts.length]) : undefined}
          />
        );
      })()}

      {faceLightbox && (
        <ProfileMediaLightbox
          media={faceLightbox === 'avatar' ? avatarMedia : bannerMedia}
          field={faceLightbox}
          onClose={() => setFaceLightbox(null)}
          isOwner={isOwnProfile}
          options={isOwnProfile ? faceOptions : []}
          onCrop={(result) => handleFaceCrop(faceLightbox, result)}
          onUploadCrop={(result, opts) => handleFaceUploadCrop(faceLightbox, result, opts)}
          allowPostOnBehalf={isOwnProfile}
          saving={faceSaving}
          displayName={profile?.display_name || username}
        />
      )}
    </div>
  );
}
