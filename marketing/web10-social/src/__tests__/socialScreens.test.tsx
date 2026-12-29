import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import '@testing-library/jest-dom';
import * as v3 from '@/data/v3';

// Mock lucide-react icons as simple span elements (any icon, no manual list)
import { lucideMock } from './helpers/lucideMock';
import { composerEditor, typeInComposer } from './helpers/tiptap';
vi.mock('lucide-react', () => lucideMock);

// Mock data layer
vi.mock('@/data', async (importOriginal) => {
  const original = await importOriginal() as Record<string, unknown>;
  return {
    ...original,
    readFeed: vi.fn().mockResolvedValue([]),
    readFeedPage: vi.fn().mockResolvedValue({ posts: [], has_more: false, next_cursor: null }),
    readPullFeed: vi.fn().mockResolvedValue([]),
    getFeedGroups: vi.fn().mockResolvedValue([]),
    readFeedEngagement: vi.fn().mockResolvedValue({ likes: {}, comments: {} }),
    readFeedReactions: vi.fn().mockResolvedValue({ liked: {}, disliked: {}, reposted: {} }),
    readSettings: vi.fn().mockResolvedValue({ defaultVisibility: 'public' }),
    saveSettings: vi.fn().mockResolvedValue({ defaultVisibility: 'public' }),
    readPost: vi.fn().mockResolvedValue(null),
    countReactions: vi.fn().mockResolvedValue(0),
    countComments: vi.fn().mockResolvedValue(0),
    toggleReactionKind: vi.fn().mockResolvedValue('like'),
    resolveMediaRefs: vi.fn().mockResolvedValue([]),
    readUserProfile: vi.fn().mockResolvedValue(null),
    lookupUserProfile: vi.fn().mockResolvedValue(null),
    readProfile: vi.fn().mockResolvedValue(null),
    saveProfile: vi.fn().mockResolvedValue({}),
    readMyPosts: vi.fn().mockResolvedValue([]),
    uploadMedia: vi.fn().mockResolvedValue({ _id: 'media-1', url: 'http://test.com/img.png' }),
    createPost: vi.fn().mockResolvedValue({ _id: 'post-1' }),
    listConversations: vi.fn().mockResolvedValue([]),
    readDms: vi.fn().mockResolvedValue([]),
    sendDm: vi.fn().mockResolvedValue({}),
    getLastDm: vi.fn().mockResolvedValue(null),
    readContacts: vi.fn().mockResolvedValue([]),
    readFollows: vi.fn().mockResolvedValue([]),
    startConversation: vi.fn().mockResolvedValue({ conversation: 'test.localhost/testuser--test.localhost/other', message: {} }),
    addContact: vi.fn().mockResolvedValue({}),
    conversationKey: vi.fn().mockReturnValue('test.localhost/testuser--test.localhost/other'),
    // Group chat (group-chat.md, D77)
    getMyGroupChats: vi.fn().mockResolvedValue([]),
    readGroupChatFace: vi.fn().mockResolvedValue({ name: 'The Crew' }),
    readGroupChatMessages: vi.fn().mockResolvedValue([]),
    readGroupChatLastMessage: vi.fn().mockResolvedValue(null),
    sendGroupChatMessage: vi.fn().mockResolvedValue({ _id: 'gm-1', message: '', sent_at: new Date().toISOString(), sender_username: 'testuser', sender_provider: 'test.localhost', recipient_username: '', recipient_provider: '' }),
    createGroupChat: vi.fn().mockResolvedValue('test.localhost/groups/users/testuser/chat-crew'),
    getGroupMembers: vi.fn().mockResolvedValue([]),
  };
});

// Mock wapi
vi.mock('@/data/wapi', () => ({
  getWapi: vi.fn().mockReturnValue({
    readToken: vi.fn().mockReturnValue({
      provider: 'test.localhost',
      username: 'testuser',
    }),
  }),
  createWapiWrapper: vi.fn().mockReturnValue({
    readToken: vi.fn().mockReturnValue({
      provider: 'test.localhost',
      username: 'testuser',
    }),
    isSignedIn: vi.fn().mockReturnValue(false),
    signOut: vi.fn(),
    openAuthPortal: vi.fn(),
    authListen: vi.fn(),
  }),
  resetWapi: vi.fn(),
  buildSocialServiceSirs: vi.fn().mockReturnValue([]),
  clearReadUrlCache: vi.fn(),
  deriveObjectKey: vi.fn().mockReturnValue(''),
  buildReactionTarget: vi.fn(),
  buildCommentTarget: vi.fn(),
  recordRepost: vi.fn(),
  fanOutToFollowers: vi.fn(),
  readPullFeed: vi.fn().mockResolvedValue([]),
  readUserPostsFromDiscovery: vi.fn().mockResolvedValue([]),
  updateFollowNotify: vi.fn(),
}));

// (The old `vi.mock('web10-npm', ...)` block is gone with the v1 adapter —
// the screens' graph no longer imports the npm package at runtime. The D42
// auth seam lives in src/interfaces/auth and reads window.web10, which only
// App-level tests need to install.)

// Mock the ads-catalog data layer (the seam useNodeAdmin talks to) so the
// Layout's node-admin gate is controllable in tests.
const { checkNodeAdmin } = vi.hoisted(() => ({
  checkNodeAdmin: vi.fn().mockResolvedValue(false),
}));
vi.mock('@/data/ads-catalog', () => ({
  checkNodeAdmin: (...a: unknown[]) => checkNodeAdmin(...a),
}));

// Mock the Messages unread store so the Layout's Messages badge is controllable
// in tests (the real store is empty until initMessagesUnread seeds it).
const { messagesUnreadState } = vi.hoisted(() => ({
  messagesUnreadState: { unread: 0, unreadConvs: new Set<string>() },
}));
vi.mock('@/data/messagesUnread', () => ({
  unreadMessagesCount: () => messagesUnreadState.unread,
  isConversationUnread: (conv: string) => messagesUnreadState.unreadConvs.has(conv),
  onMessagesUnreadChange: () => () => {},
  initMessagesUnread: vi.fn(async () => {}),
  markConversationRead: vi.fn(async () => {}),
  teardownMessagesUnread: vi.fn(),
}));

describe('FeedScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(v3.getV3Client(), 'readToken').mockReturnValue({ username: 'testuser', provider: 'test.localhost' } as ReturnType<ReturnType<typeof v3.getV3Client>['readToken']>);
  });

  afterEach(() => { vi.restoreAllMocks(); });

  it('renders empty state with subtle import link', async () => {
    const { default: FeedScreen } = await import('@/components/Feed/FeedScreen');
    render(
      <MemoryRouter>
        <FeedScreen />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByText(/Your feed will appear here/)).toBeInTheDocument();
    });
  });

  it('renders feed media at the natural aspect ratio (not a forced 1:1 crop)', async () => {
    const { readFeedPage } = await import('@/data');
    // The feed read carries the resolved media (with the real 16:9 dims) inline.
    vi.mocked(readFeedPage).mockResolvedValueOnce({
      posts: [
        {
          _id: 'p1', text: 'a clip', author_username: 'testuser', author_provider: 'test.localhost',
          created_at: new Date().toISOString(),
          media_refs: [{ doc_id: 'm1', read_url: 'http://test.com/clip.mp4', mime_type: 'video/mp4', width: 1920, height: 1080 }],
        },
      ],
      has_more: false, next_cursor: null,
    });
    const { default: FeedScreen } = await import('@/components/Feed/FeedScreen');
    render(
      <MemoryRouter>
        <FeedScreen />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('media-video')).toBeInTheDocument();
    });
    // The container reserves the media's natural ratio (16:9 ≈ 1.7778),
    // not the old 1:1 fallback that cropped the clip into a square.
    const ar = parseFloat(screen.getByTestId('media-video').style.aspectRatio);
    expect(ar).toBeCloseTo(1920 / 1080, 5);
    // …and it never crops (object-contain, not object-cover).
    expect(screen.getByTestId('media-video').querySelector('video')?.className).toContain('object-contain');
  });

  it('falls back to a default ratio for legacy media with no stored dimensions', async () => {
    const { readFeedPage } = await import('@/data');
    // Legacy media: no width/height (jsdom won't fire onLoad, so the measure
    // fallback can't run — the default ratio is what's reserved).
    vi.mocked(readFeedPage).mockResolvedValueOnce({
      posts: [
        {
          _id: 'p2', text: 'old pic', author_username: 'testuser', author_provider: 'test.localhost',
          created_at: new Date().toISOString(),
          media_refs: [{ doc_id: 'm2', read_url: 'http://test.com/old.png', mime_type: 'image/png' }],
        },
      ],
      has_more: false, next_cursor: null,
    });
    const { default: FeedScreen } = await import('@/components/Feed/FeedScreen');
    render(
      <MemoryRouter>
        <FeedScreen />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('media-image')).toBeInTheDocument();
    });
    const ar = parseFloat(screen.getByTestId('media-image').style.aspectRatio);
    expect(ar).toBeCloseTo(4 / 3, 5);
    // The photo FILLS the reserved frame (object-cover) — the feed's no-shift
    // guarantee is the reserved aspect-ratio, not a letterboxed object-contain.
    expect((screen.getByTestId('media-image').querySelector('img') as HTMLImageElement).className).toContain('object-cover');
  });

  it('a feed photo renders the ORIGINAL, not the 480px tile rendition (grainy-feed report, 25.11.2026)', async () => {
    const { readFeedPage } = await import('@/data');
    // The composer uploads both: the original (read_url) + a client-side 480px
    // webp (thumbnail_url). The card is the full-bleed reading surface — it
    // must render the original. Preferring the thumbnail upscaled it and read
    // as grainy (the profile wall renders the original, the feed did not).
    vi.mocked(readFeedPage).mockResolvedValueOnce({
      posts: [
        {
          _id: 'p-orig', text: 'the photo', author_username: 'testuser', author_provider: 'test.localhost',
          created_at: new Date().toISOString(),
          media_refs: [{
            doc_id: 'm-orig', mime_type: 'image/jpeg', width: 3000, height: 4000,
            read_url: 'http://media.test/original.jpg',
            thumbnail_url: 'http://media.test/thumb-480.webp',
          }],
        },
      ],
      has_more: false, next_cursor: null,
    });
    const { default: FeedScreen } = await import('@/components/Feed/FeedScreen');
    render(
      <MemoryRouter>
        <FeedScreen />
      </MemoryRouter>,
    );
    const frame = await screen.findByTestId('media-image');
    const img = frame.querySelector('img') as HTMLImageElement;
    expect(img.src).toBe('http://media.test/original.jpg');
    // And never the tile rendition on this surface.
    expect(img.src).not.toBe('http://media.test/thumb-480.webp');
  });

  it('a portrait (tall) photo is centered in the card (the "photobox" letterbox), not left-aligned', async () => {
    const { readFeedPage } = await import('@/data');
    // A 9:16 photo: its reserved frame is capped at 60vh, so the frame width
    // shrinks below the card width. It must be centered (mx-auto) — the
    // "photobox" letterbox — not left-aligned with a black gap on the right.
    vi.mocked(readFeedPage).mockResolvedValueOnce({
      posts: [
        {
          _id: 'ptall', text: 'a tall photo', author_username: 'testuser', author_provider: 'test.localhost',
          created_at: new Date().toISOString(),
          media_refs: [{ doc_id: 'mt', read_url: 'http://test.com/tall.png', mime_type: 'image/png', width: 720, height: 1280 }],
        },
      ],
      has_more: false, next_cursor: null,
    });
    const { default: FeedScreen } = await import('@/components/Feed/FeedScreen');
    render(
      <MemoryRouter>
        <FeedScreen />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('media-image')).toBeInTheDocument();
    });
    const frame = screen.getByTestId('media-image');
    // The frame reserves the photo's natural portrait ratio…
    expect(parseFloat(frame.style.aspectRatio)).toBeCloseTo(720 / 1280, 5);
    // …and is centered (mx-auto) in a FULL-WIDTH BLACK "photobox" wrapper — the
    // black bars on the sides, the same shape the portrait video's letterbox
    // produces (not a centered box with grey card sides).
    expect(frame.className).toContain('mx-auto');
    const box = frame.parentElement as HTMLElement;
    expect(box.className).toContain('bg-black');
    expect(box.className).toContain('w-full');
  });

  it('multi-media posts render an inline carousel with a position indicator (all items reachable)', async () => {
    const { readFeedPage } = await import('@/data');
    vi.mocked(readFeedPage).mockResolvedValueOnce({
      posts: [
        {
          _id: 'p3', text: 'three pics', author_username: 'testuser', author_provider: 'test.localhost',
          created_at: new Date().toISOString(),
          media_refs: [
            { doc_id: 'a', read_url: 'http://test.com/a.png', mime_type: 'image/png', width: 800, height: 600 },
            { doc_id: 'b', read_url: 'http://test.com/b.png', mime_type: 'image/png', width: 800, height: 600 },
            { doc_id: 'c', read_url: 'http://test.com/c.png', mime_type: 'image/png', width: 800, height: 600 },
          ],
        },
      ],
      has_more: false, next_cursor: null,
    });
    const { default: FeedScreen } = await import('@/components/Feed/FeedScreen');
    render(
      <MemoryRouter>
        <FeedScreen />
      </MemoryRouter>,
    );
    // All three items render in the carousel (the old dead count badge is gone).
    await waitFor(() => {
      expect(screen.getByTestId('media-carousel')).toBeInTheDocument();
    });
    expect(screen.getByTestId('media-carousel-image-0')).toBeInTheDocument();
    expect(screen.getByTestId('media-carousel-image-1')).toBeInTheDocument();
    expect(screen.getByTestId('media-carousel-image-2')).toBeInTheDocument();
    // The position indicator shows 1/3 where the old "3" badge was.
    expect(screen.getByTestId('media-carousel-position')).toHaveTextContent('1/3');
    // Every photo FILLS the first item's frame (object-cover) — later photos
    // crop to one consistent frame instead of letterboxing (object-contain).
    expect((screen.getByTestId('media-carousel-image-0') as HTMLImageElement).className).toContain('object-cover');
  });

  it('tapping a video in the feed plays it inline and does NOT open the lightbox', async () => {
    const { readFeedPage } = await import('@/data');
    vi.mocked(readFeedPage).mockResolvedValueOnce({
      posts: [
        {
          _id: 'pv1', text: 'a clip', author_username: 'someone', author_provider: 'test.localhost',
          created_at: new Date().toISOString(),
          media_refs: [{ doc_id: 'mv1', read_url: 'http://test.com/clip.mp4', mime_type: 'video/mp4', width: 1080, height: 1920 }],
        },
      ],
      has_more: false, next_cursor: null,
    });
    const { default: FeedScreen } = await import('@/components/Feed/FeedScreen');
    render(
      <MemoryRouter>
        <FeedScreen />
      </MemoryRouter>,
    );
    const video = await screen.findByTestId('media-video');
    // The feed is a flat, inline surface — tapping the video toggles play/pause
    // in place and must never pop the lightbox modal (the old bug: the video
    // started playing behind the modal).
    expect(screen.queryByTestId('post-lightbox')).not.toBeInTheDocument();
    fireEvent.click(video);
    await waitFor(() => {
      expect(video).toHaveAttribute('aria-label', 'Pause video');
    });
    expect(screen.queryByTestId('post-lightbox')).not.toBeInTheDocument();
  });

  it('own posts expose an owner menu (edit / visibility / delete) + row share/save instead of a lightbox', async () => {
    const { readFeedPage } = await import('@/data');
    vi.mocked(readFeedPage).mockResolvedValueOnce({
      posts: [
        { _id: 'own1', text: 'my post', author_username: 'testuser', author_provider: 'test.localhost', visibility: 'public', created_at: new Date().toISOString() },
      ],
      has_more: false, next_cursor: null,
    });
    const { default: FeedScreen } = await import('@/components/Feed/FeedScreen');
    render(
      <MemoryRouter>
        <FeedScreen />
      </MemoryRouter>,
    );
    const options = await screen.findByTestId('post-options-button');
    expect(screen.queryByTestId('post-lightbox')).not.toBeInTheDocument();
    // Share + save-to-collection live in the engagement row (right-aligned),
    // not the kebab menu (the Twitter/X action cluster).
    expect(screen.getByTestId('post-action-share')).toBeInTheDocument();
    expect(screen.getByTestId('post-action-save')).toBeInTheDocument();
    fireEvent.click(options);
    await waitFor(() => {
      expect(screen.getByTestId('post-options-menu')).toBeInTheDocument();
    });
    // The kebab menu now holds only the owner actions (share/save moved to the row).
    expect(screen.queryByTestId('post-option-share')).not.toBeInTheDocument();
    expect(screen.getByTestId('post-option-edit')).toBeInTheDocument();
    expect(screen.getByTestId('post-option-visibility')).toBeInTheDocument();
    expect(screen.getByTestId('post-option-delete')).toBeInTheDocument();
    // The menu is a popover, not the lightbox modal.
    expect(screen.queryByTestId('post-lightbox')).not.toBeInTheDocument();
  });

  it('own posts expose the owner menu when author_provider is the v2 fallback (v3 author_key is a bare username)', async () => {
    // v3 writes author_key = the bare username, so extractProvider returns the
    // 'web10' fallback — which never equals the token's real provider. The
    // owner menu must key off the username alone (the regression: the provider
    // check hid the menu on every own post in the feed).
    const { readFeedPage } = await import('@/data');
    vi.mocked(readFeedPage).mockResolvedValueOnce({
      posts: [
        { _id: 'own2', text: 'my post (v3 author_key)', author_username: 'testuser', author_provider: 'web10', visibility: 'public', created_at: new Date().toISOString() },
      ],
      has_more: false, next_cursor: null,
    });
    const { default: FeedScreen } = await import('@/components/Feed/FeedScreen');
    render(
      <MemoryRouter>
        <FeedScreen />
      </MemoryRouter>,
    );
    const options = await screen.findByTestId('post-options-button');
    fireEvent.click(options);
    await waitFor(() => {
      expect(screen.getByTestId('post-options-menu')).toBeInTheDocument();
    });
    expect(screen.getByTestId('post-option-edit')).toBeInTheDocument();
    expect(screen.getByTestId('post-option-delete')).toBeInTheDocument();
  });

  it('non-own posts show the row save/share but no kebab (no owner actions, no lightbox)', async () => {
    const { readFeedPage } = await import('@/data');
    vi.mocked(readFeedPage).mockResolvedValueOnce({
      posts: [
        { _id: 'other1', text: 'their post', author_username: 'someone', author_provider: 'test.localhost', created_at: new Date().toISOString() },
      ],
      has_more: false, next_cursor: null,
    });
    const { default: FeedScreen } = await import('@/components/Feed/FeedScreen');
    render(
      <MemoryRouter>
        <FeedScreen />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('post-card')).toBeInTheDocument();
    });
    // A signed-in visitor sees the row save-to-collection affordance (D88) —
    // the owner actions (edit / delete / visibility) are NOT available, and the
    // kebab menu is own-posts-only (share/save moved to the engagement row).
    expect(screen.getByTestId('post-action-save')).toBeInTheDocument();
    expect(screen.getByTestId('post-action-share')).toBeInTheDocument();
    expect(screen.queryByTestId('post-options-button')).not.toBeInTheDocument();
    expect(screen.queryByTestId('post-lightbox')).not.toBeInTheDocument();
  });

  it('the feed post card renders the reaction pair (like + dislike) and taps report to the data layer', async () => {
    const { readFeedPage, toggleReactionKind } = await import('@/data');
    vi.mocked(readFeedPage).mockResolvedValueOnce({
      posts: [
        { _id: 'p1', text: 'a post', author_username: 'someone', author_provider: 'test.localhost', created_at: new Date().toISOString(), likes: 3, comments: 1 },
      ],
      has_more: false, next_cursor: null,
    });
    const { default: FeedScreen } = await import('@/components/Feed/FeedScreen');
    render(
      <MemoryRouter>
        <FeedScreen />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('post-card')).toBeInTheDocument();
    });
    // The reaction pair (post-actions.md): both the heart and the thumb render.
    expect(screen.getByTestId('like-button')).toBeInTheDocument();
    expect(screen.getByTestId('dislike-button')).toBeInTheDocument();
    // Tapping the thumb reports 'dislike' to the data layer (the mutual-exclusion
    // swap lives there, not in the surface).
    fireEvent.click(screen.getByTestId('dislike-button'));
    await waitFor(() => {
      expect(toggleReactionKind).toHaveBeenCalledWith('p1', 'dislike', undefined);
    });
  });

  it('infinite scroll: the sentinel loads the next page and appends (D69)', async () => {
    const { readFeedPage } = await import('@/data');
    // Page 1: two posts, has_more true + a cursor.
    vi.mocked(readFeedPage)
      .mockResolvedValueOnce({
        posts: [
          { _id: 'pg1-a', text: 'page one a', author_username: 'testuser', author_provider: 'test.localhost', created_at: new Date().toISOString() },
          { _id: 'pg1-b', text: 'page one b', author_username: 'testuser', author_provider: 'test.localhost', created_at: new Date().toISOString() },
        ],
        has_more: true,
        next_cursor: { created_at: '2026-09-07T09:00:00.000' },
      })
      // Page 2: two more posts, has_more false.
      .mockResolvedValueOnce({
        posts: [
          { _id: 'pg2-a', text: 'page two a', author_username: 'testuser', author_provider: 'test.localhost', created_at: new Date().toISOString() },
          { _id: 'pg2-b', text: 'page two b', author_username: 'testuser', author_provider: 'test.localhost', created_at: new Date().toISOString() },
        ],
        has_more: false,
        next_cursor: null,
      });
    const { default: FeedScreen } = await import('@/components/Feed/FeedScreen');
    render(
      <MemoryRouter>
        <FeedScreen />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getAllByTestId('post-card')).toHaveLength(2);
    });

    // The sentinel is visible → the observer fires → loadMore appends page 2.
    (globalThis as unknown as Record<string, () => void>).fireIntersectionObservers();
    await waitFor(() => {
      expect(screen.getAllByTestId('post-card')).toHaveLength(4);
    }, { timeout: 15_000 });
    // The second page was fetched with page 1's cursor.
    expect(readFeedPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ cursor: { created_at: '2026-09-07T09:00:00.000' } }),
    );
  });
});

describe('ProfileScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders full profile UI even when empty', async () => {
    const { default: ProfileScreen } = await import('@/components/Bio/ProfileScreen');
    render(
      <MemoryRouter>
        <ProfileScreen />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByText('Edit profile')).toBeInTheDocument();
    });
    expect(screen.getByTestId('profile-tab-posts')).toBeInTheDocument();
    expect(screen.getByTestId('profile-tab-media')).toBeInTheDocument();
  });
});

describe('DmsScreen', () => {
  // The paint-on-read regression's preview gate (3.225.0) — released by the
  // test, AND by this afterEach as a backstop (a failed assertion must not
  // leave the gated mock hanging for the rest of the file).
  let releasePreviewGate: (() => void) | null = null;
  beforeEach(() => {
    vi.clearAllMocks();
    messagesUnreadState.unread = 0;
    messagesUnreadState.unreadConvs.clear();
    // jsdom doesn't implement scrollIntoView (the thread's auto-scroll effect).
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => {
    releasePreviewGate?.();
    releasePreviewGate = null;
  });

  it('renders empty state with subtle import link', async () => {
    const { default: DmsScreen } = await import('@/components/Chat/DmsScreen');
    render(
      <MemoryRouter>
        <DmsScreen />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByText(/No conversations yet/)).toBeInTheDocument();
    });
  });

  it('shows new message button in empty state', async () => {
    const { default: DmsScreen } = await import('@/components/Chat/DmsScreen');
    render(
      <MemoryRouter>
        <DmsScreen />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('dm-new-message-btn')).toBeInTheDocument();
    });
  });

  it('shows a debounced profile preview card when typing a recipient username', async () => {
    const { lookupUserProfile } = await import('@/data');
    vi.mocked(lookupUserProfile).mockResolvedValue({
      username: 'coolguy',
      provider: 'test.localhost',
      display_name: 'Cool Guy',
      bio: 'streamer',
      avatar_url: 'http://test.com/coolguy.png',
    });

    const { default: DmsScreen } = await import('@/components/Chat/DmsScreen');
    render(
      <MemoryRouter>
        <DmsScreen />
      </MemoryRouter>,
    );

    // Open the new-message picker, then the compose-by-username mode.
    await waitFor(() => {
      expect(screen.getByTestId('dm-new-message-btn')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('dm-new-message-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('dm-contact-picker')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('dm-compose-username-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('dm-compose-username')).toBeInTheDocument();
    });

    // Type the username; the debounced lookup (400ms) fires and resolves the face.
    fireEvent.change(screen.getByTestId('dm-compose-username'), {
      target: { value: 'coolguy' },
    });

    await waitFor(
      () => {
        expect(screen.getByTestId('dm-compose-profile-name')).toHaveTextContent('Cool Guy');
      },
      { timeout: 2000 },
    );
    expect(screen.getByTestId('dm-compose-profile-avatar')).toBeInTheDocument();
    expect(screen.getByTestId('dm-compose-profile-handle')).toHaveTextContent('@coolguy');
    expect(screen.getByTestId('dm-compose-profile-bio')).toHaveTextContent('streamer');
    expect(lookupUserProfile).toHaveBeenCalledWith('coolguy', undefined);
  });

  it('shows a "no profile found" card when the typed username has no profile', async () => {
    const { lookupUserProfile } = await import('@/data');
    vi.mocked(lookupUserProfile).mockResolvedValue(null);

    const { default: DmsScreen } = await import('@/components/Chat/DmsScreen');
    render(
      <MemoryRouter>
        <DmsScreen />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('dm-new-message-btn')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('dm-new-message-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('dm-contact-picker')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('dm-compose-username-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('dm-compose-username')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByTestId('dm-compose-username'), {
      target: { value: 'ghost' },
    });

    await waitFor(
      () => {
        expect(screen.getByTestId('dm-compose-profile-notfound')).toBeInTheDocument();
      },
      { timeout: 2000 },
    );
  });

  it('renders the conversation list at /messages (no view toggle)', async () => {
    const { default: DmsScreen } = await import('@/components/Chat/DmsScreen');
    render(
      <MemoryRouter initialEntries={['/messages']}>
        <DmsScreen />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('dms-empty')).toBeInTheDocument();
    });
    // The Mail/CRM views were deleted (3.144.0) — the toggle is gone with them.
    expect(screen.queryByTestId('messages-view-toggle')).not.toBeInTheDocument();
  });

  it('shows a group chat in the conversation list (group-chat.md)', async () => {
    const { getMyGroupChats, readGroupChatMessages } = await import('@/data');
    vi.mocked(getMyGroupChats).mockResolvedValue([
      { groupId: 'test.localhost/groups/users/testuser/chat-crew', name: 'The Crew', avatarRef: undefined },
    ]);
    vi.mocked(readGroupChatMessages).mockResolvedValue([
      { _id: 'gm-1', message: 'hey crew', sent_at: new Date().toISOString(), sender_username: 'alice', sender_provider: 'test.localhost', recipient_username: '', recipient_provider: '' },
    ]);

    const { default: DmsScreen } = await import('@/components/Chat/DmsScreen');
    render(
      <MemoryRouter initialEntries={['/messages']}>
        <DmsScreen />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('group-chat-item')).toBeInTheDocument();
    });
    expect(screen.getByTestId('group-chat-item')).toHaveTextContent('The Crew');
    // A group row carries the group badge (not a presence dot).
    expect(screen.getByTestId('group-chat-badge')).toBeInTheDocument();
    // An explicit "Group" type badge makes it clear this is a group message.
    expect(screen.getByTestId('group-chat-type-badge')).toHaveTextContent('Group');
  });

  it('DM conversation rows do not carry a Group badge', async () => {
    const { listConversations, getMyGroupChats } = await import('@/data');
    vi.mocked(listConversations).mockResolvedValueOnce([
      'test.localhost/testuser--test.localhost/alice',
    ]);
    vi.mocked(getMyGroupChats).mockResolvedValueOnce([]);

    const { default: DmsScreen } = await import('@/components/Chat/DmsScreen');
    render(
      <MemoryRouter initialEntries={['/messages']}>
        <DmsScreen />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('dm-conversation-item')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('group-chat-type-badge')).not.toBeInTheDocument();
  });

  it('bolds the name + preview of an unread DM conversation row', async () => {
    const convKey = 'test.localhost/testuser--test.localhost/alice';
    const { listConversations, getLastDm, getMyGroupChats } = await import('@/data');
    vi.mocked(listConversations).mockResolvedValueOnce([convKey]);
    vi.mocked(getLastDm).mockResolvedValue({
      _id: 'dm-1', message: 'hey you', sent_at: new Date().toISOString(),
      sender_username: 'alice', sender_provider: 'test.localhost',
      recipient_username: 'testuser', recipient_provider: 'test.localhost',
    });
    vi.mocked(getMyGroupChats).mockResolvedValueOnce([]);
    messagesUnreadState.unreadConvs.add(convKey);

    const { default: DmsScreen } = await import('@/components/Chat/DmsScreen');
    render(
      <MemoryRouter initialEntries={['/messages']}>
        <DmsScreen />
      </MemoryRouter>,
    );
    const row = await screen.findByTestId('dm-conversation-item');
    // The name span is bolded (font-semibold) when unread.
    const nameSpan = within(row).getByText('alice');
    expect(nameSpan.className).toContain('font-semibold');
    // The preview is bolded + white (text-foreground) when unread.
    const preview = within(row).getByText('hey you');
    expect(preview.className).toContain('font-semibold');
    expect(preview.className).toContain('text-foreground');
  });

  it('does not bold a read DM conversation row', async () => {
    const convKey = 'test.localhost/testuser--test.localhost/alice';
    const { listConversations, getLastDm, getMyGroupChats } = await import('@/data');
    vi.mocked(listConversations).mockResolvedValueOnce([convKey]);
    vi.mocked(getLastDm).mockResolvedValue({
      _id: 'dm-1', message: 'hey you', sent_at: new Date().toISOString(),
      sender_username: 'alice', sender_provider: 'test.localhost',
      recipient_username: 'testuser', recipient_provider: 'test.localhost',
    });
    vi.mocked(getMyGroupChats).mockResolvedValueOnce([]);
    // convKey is NOT in unreadConvs → read.

    const { default: DmsScreen } = await import('@/components/Chat/DmsScreen');
    render(
      <MemoryRouter initialEntries={['/messages']}>
        <DmsScreen />
      </MemoryRouter>,
    );
    const row = await screen.findByTestId('dm-conversation-item');
    const nameSpan = within(row).getByText('alice');
    expect(nameSpan.className).not.toContain('font-semibold');
    const preview = within(row).getByText('hey you');
    expect(preview.className).not.toContain('font-semibold');
  });

  it('renders the group thread view — name header, member count, per-sender attribution (group-chat.md)', async () => {
    const { readGroupChatMessages, readGroupChatFace, getGroupMembers } = await import('@/data');
    vi.mocked(readGroupChatFace).mockResolvedValue({ name: 'The Crew' });
    vi.mocked(getGroupMembers).mockResolvedValue([
      { member_key: 'testuser', role: 'owner' },
      { member_key: 'alice', role: 'member' },
      { member_key: 'bob', role: 'member' },
    ]);
    vi.mocked(readGroupChatMessages).mockResolvedValue([
      { _id: 'gm-1', message: 'first', sent_at: '2026-01-01T01:00:00Z', sender_username: 'alice', sender_provider: 'test.localhost', recipient_username: '', recipient_provider: '' },
      { _id: 'gm-2', message: 'second', sent_at: '2026-01-01T02:00:00Z', sender_username: 'testuser', sender_provider: 'test.localhost', recipient_username: '', recipient_provider: '' },
    ]);

    const { default: DmsScreen } = await import('@/components/Chat/DmsScreen');
    render(
      <MemoryRouter initialEntries={['/messages/group/test.localhost/groups/users/testuser/chat-crew']}>
        <Routes>
          <Route path="/messages/*" element={<DmsScreen />} />
        </Routes>
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('group-chat-name')).toBeInTheDocument();
    });
    expect(screen.getByTestId('group-chat-name')).toHaveTextContent('The Crew');
    expect(screen.getByTestId('group-chat-members')).toHaveTextContent('3 members');
    // The header carries an explicit "Group" badge next to the name.
    expect(screen.getByTestId('group-chat-header-badge')).toHaveTextContent('Group');
    // Per-sender attribution: the inbound message (alice) shows the sender name;
    // my own message (testuser) does not (isMe). Exactly one sender label.
    expect(screen.getByTestId('dm-message-sender')).toHaveTextContent('alice');
  });

  it('a profile ?to=+?provider= deep link goes straight to the DM thread (no compose picker)', async () => {
    const { default: DmsScreen } = await import('@/components/Chat/DmsScreen');
    render(
      <MemoryRouter initialEntries={['/messages?to=otheruser&provider=test.localhost']}>
        <Routes>
          <Route path="/messages/*" element={<DmsScreen />} />
        </Routes>
      </MemoryRouter>,
    );
    // The provider is present, so the handler derives the conversation key and
    // navigates straight to the DM thread — the compose picker never opens.
    await waitFor(() => {
      expect(screen.getByTestId('dm-conversation')).toBeInTheDocument();
    }, { timeout: 2000 });
    expect(screen.queryByTestId('dm-contact-picker')).not.toBeInTheDocument();
  });

  it('paints the conversation list on the ONE read — the preview fan-out does not hold the paint (3.225.0)', async () => {
    // Regression (3.225.0): the old loadData held the whole-screen skeleton
    // behind FOUR serial fan-outs — per-DM getLastDm (2 reads each: a
    // getMyGroups re-read + the full history) + per-chat readGroupChatMessages
    // (the full history) — ~3N+2M sequential round-trips before
    // setLoading(false). The list must paint after the BASE batch
    // (listConversations + readContacts + getMyGroupChats); the previews
    // enrich in the background. Gate the preview fan-out behind a promise that
    // is NEVER released: if the rows still paint, the paint is not waiting on
    // the fan-out.
    const { listConversations, getLastDm, getMyGroupChats, readGroupChatLastMessage } = await import('@/data');
    let releasePreviews: () => void;
    const previewGate = new Promise<void>((resolve) => { releasePreviews = resolve; });
    // The describe-level afterEach releases the gate as a backstop (a failed
    // assertion must not leave the gated mock hanging for the rest of the file).
    releasePreviewGate = releasePreviews;
    vi.mocked(listConversations).mockResolvedValue([
      'test.localhost/testuser--test.localhost/alice',
      'test.localhost/testuser--test.localhost/bob',
    ]);
    vi.mocked(getMyGroupChats).mockResolvedValue([
      { groupId: 'test.localhost/groups/users/testuser/chat-crew', name: 'The Crew', avatarRef: undefined },
    ]);
    vi.mocked(getLastDm).mockImplementation(async () => {
      await previewGate; // the DM preview fan-out is gated — never released until below
      return {
        _id: 'dm-1', message: 'hey you', sent_at: new Date().toISOString(),
        sender_username: 'alice', sender_provider: 'test.localhost',
        recipient_username: 'testuser', recipient_provider: 'test.localhost',
      };
    });
    vi.mocked(readGroupChatLastMessage).mockImplementation(async () => {
      await previewGate; // the chat preview fan-out is gated too
      return {
        _id: 'gm-1', message: 'crew preview', sent_at: new Date().toISOString(),
        sender_username: 'alice', sender_provider: 'test.localhost',
        recipient_username: '', recipient_provider: '',
      };
    });

    const { default: DmsScreen } = await import('@/components/Chat/DmsScreen');
    render(
      <MemoryRouter initialEntries={['/messages']}>
        <DmsScreen />
      </MemoryRouter>,
    );

    // The list PAINTS while the preview fan-out is still gated: both DM rows
    // + the group row are up (the skeleton is gone).
    await waitFor(() => {
      expect(screen.getAllByTestId('dm-conversation-item')).toHaveLength(2);
    });
    expect(screen.getByTestId('group-chat-item')).toBeInTheDocument();
    // The previews have not landed yet — every row shows the fallback.
    expect(screen.getAllByText('No messages yet')).toHaveLength(3);

    // Release the gate — the background pass patches the previews in. Both DM
    // rows show the same mock preview (the gate returns one message for every
    // conversation), so assert with getAllByText.
    releasePreviews!();
    await waitFor(() => {
      expect(screen.getAllByText('hey you')).toHaveLength(2);
    });
    expect(screen.getByText('crew preview')).toBeInTheDocument();
    expect(screen.queryByText('No messages yet')).not.toBeInTheDocument();
  });
});

describe('PostComposer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders textarea with placeholder', async () => {
    const { default: PostComposer } = await import('@/components/Feed/PostComposer');
    const { container } = render(<PostComposer />);
    // The caption is a Tiptap editor: the placeholder is a `data-placeholder`
    // attr on the empty paragraph (a CSS pseudo-element), not a `placeholder`
    // attr on a textarea.
    await screen.findByTestId('composer-textarea');
    const empty = container.querySelector('[data-placeholder]');
    expect(empty).toBeTruthy();
    expect(empty?.getAttribute('data-placeholder')).toBe("What's on your mind?");
  });

  it('shows the general-media attach button (the paperclip — photos, videos, MP3)', async () => {
    const { default: PostComposer } = await import('@/components/Feed/PostComposer');
    render(<PostComposer />);
    const button = document.querySelector('[data-testid="attach-media-button"]');
    expect(button).toBeInTheDocument();
    expect(button?.querySelector('[data-testid="icon-paperclip"]')).toBeInTheDocument();
    // The picker accepts every media kind the validateMedia gate accepts.
    const input = document.querySelector('input[type="file"][multiple]') as HTMLInputElement;
    expect(input.accept).toContain('image/jpeg');
    expect(input.accept).toContain('video/mp4');
    expect(input.accept).toContain('audio/mpeg');
  });

  it('disables post button when empty', async () => {
    const { default: PostComposer } = await import('@/components/Feed/PostComposer');
    render(<PostComposer />);
    expect(screen.getByRole('button', { name: /post/i })).toBeDisabled();
  });

  it('enables post button when text is entered', async () => {
    const { default: PostComposer } = await import('@/components/Feed/PostComposer');
    render(<PostComposer />);
    await typeInComposer('Hello world');
    expect(screen.getByRole('button', { name: /post/i })).not.toBeDisabled();
  });

  it('compact mode rests collapsed (no action row) until focused, then expands', async () => {
    const { default: PostComposer } = await import('@/components/Feed/PostComposer');
    render(<PostComposer compact />);
    // Collapsed: the action row (attach button) is hidden…
    expect(screen.queryByTestId('attach-media-button')).not.toBeInTheDocument();
    // …focusing the editor expands the full form.
    (await composerEditor()).commands.focus();
    await waitFor(() => {
      expect(screen.getByTestId('attach-media-button')).toBeInTheDocument();
    });
  });
});

describe('Layout', () => {
  it('renders sidebar nav items', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    render(
      <MemoryRouter initialEntries={['/feed']}>
        <Layout onLogout={() => {}} onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    // Nav items render in both the desktop sidebar and the mobile bottom
    // nav (CSS breakpoints hide one in a real browser; both exist in the
    // DOM in jsdom) — assert via the stable data-testid hooks instead.
    // The merged Posts destination (the X/Threads model): the old Feed +
    // Hot Gossip tabs collapse into ONE "Posts" item (the flame, /feed) with
    // a Discover | Following tab row inside. Hot Gossip is no longer a
    // separate sidebar item for a signed-in user.
    expect(screen.getByTestId('nav-profile')).toBeInTheDocument();
    expect(screen.getByTestId('nav-feed')).toBeInTheDocument();
    expect(screen.getByTestId('nav-video')).toBeInTheDocument();
    expect(screen.getByTestId('nav-shorts')).toBeInTheDocument();
    expect(screen.queryByTestId('nav-hot-gossip')).not.toBeInTheDocument();
    expect(screen.getByTestId('nav-people')).toBeInTheDocument();
    expect(screen.getByTestId('nav-messages')).toBeInTheDocument();
    expect(screen.getByTestId('nav-monetization')).toBeInTheDocument();
    // The old single Discover item is retired (the four destinations replace it).
    expect(screen.queryByTestId('nav-discover')).not.toBeInTheDocument();
    // The profile item shows the user's own name (the mock token's username),
    // not the word "Profile" — it tells you you're visiting your own profile.
    expect(screen.getByTestId('nav-profile')).toHaveTextContent('testuser');
    // Groups is not a nav item (it lives in the People destination).
    expect(screen.queryByTestId('nav-groups')).not.toBeInTheDocument();
    // The merged destination is labeled "Posts" (the flame), not "Feed".
    expect(screen.getAllByText('Posts').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Feed')).not.toBeInTheDocument();
    expect(screen.getAllByText('Video').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Groups')).not.toBeInTheDocument();
    expect(screen.getAllByText('Messages').length).toBeGreaterThanOrEqual(1);
  });

  it('shows the purple unread count on the Messages icon when there are unread messages', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    messagesUnreadState.unread = 3;
    render(
      <MemoryRouter initialEntries={['/feed']}>
        <Layout onLogout={() => {}} onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    // Desktop retains Messages; mobile surfaces unread DMs through More.
    expect(screen.getByTestId('nav-messages-badge-desktop')).toHaveTextContent('3');
    expect(screen.getByTestId('nav-more-messages-badge')).toHaveTextContent('3');
    fireEvent.click(screen.getByTestId('nav-more-mobile'));
    expect(screen.getByTestId('nav-messages-badge-mobile')).toHaveTextContent('3');
    messagesUnreadState.unread = 0;
  });

  it('hides the Messages badge when there are no unread messages', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    messagesUnreadState.unread = 0;
    render(
      <MemoryRouter initialEntries={['/feed']}>
        <Layout onLogout={() => {}} onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    expect(screen.queryByTestId('nav-messages-badge-desktop')).not.toBeInTheDocument();
    expect(screen.queryByTestId('nav-messages-badge-mobile')).not.toBeInTheDocument();
    expect(screen.queryByTestId('nav-more-messages-badge')).not.toBeInTheDocument();
  });

  it('sidebar profile row shows the profile pic (not the generic icon)', async () => {
    const { readProfile, resolveMediaRefs } = await import('@/data');
    vi.mocked(readProfile).mockResolvedValueOnce({
      display_name: 'Test User',
      avatar_ref: 'avatar-1',
    });
    vi.mocked(resolveMediaRefs).mockResolvedValueOnce([
      { _id: 'avatar-1', url: 'http://test.com/avatar.png', created_at: '2026-01-01T00:00:00Z' },
    ]);
    const { default: Layout } = await import('@/components/Social/Layout');
    render(
      <MemoryRouter initialEntries={['/feed']}>
        <Layout onLogout={() => {}} onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    // The profile row's leading element is the avatar image (the profile pic),
    // not the generic User icon.
    const profileRow = await screen.findByTestId('nav-profile');
    const img = profileRow.querySelector('img');
    expect(img).not.toBeNull();
    expect(img).toHaveAttribute('src', 'http://test.com/avatar.png');
    fireEvent.click(screen.getByTestId('nav-more-mobile'));
    const profileCard = screen.getByTestId('nav-profile-mobile');
    expect(profileCard.querySelector('img')).toHaveAttribute('src', 'http://test.com/avatar.png');
    expect(within(profileCard).getByText('View profile')).toBeInTheDocument();
    const moreProfile = screen.getByTestId('more-profile-card');
    const change = within(moreProfile).getByRole('button', { name: /Change identity/ });
    expect(change).toHaveAccessibleDescription('Current posting identity: Test User');
    expect(change.querySelector('img')).toHaveAttribute('src', 'http://test.com/avatar.png');
    expect(change).not.toHaveTextContent('Test User');
    expect(profileCard).not.toContainElement(change);
    expect(within(screen.getByTestId('topbar-mobile')).queryByText('Acting as')).not.toBeInTheDocument();
    const appearance = screen.getByTestId('nav-appearance-mobile');
    expect(profileCard.compareDocumentPosition(appearance) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([false, true])('offers Podcasts under desktop and phone More (signed out: %s)', async (isAnon) => {
    const { default: Layout } = await import('@/components/Social/Layout');
    messagesUnreadState.unread = 3;
    render(<MemoryRouter initialEntries={['/feed']}><Layout isAnon={isAnon} onLogout={() => {}} onReportBug={() => {}} /></MemoryRouter>);
    expect(screen.queryByText('Podcasts')).not.toBeInTheDocument();
    for (const device of ['desktop', 'mobile']) {
      const trigger = screen.getByTestId(`nav-more-${device}`);
      fireEvent.click(trigger);
      const podcasts = screen.getByTestId(`nav-podcasts-${device}`);
      if (device === 'mobile') expect(screen.getByTestId('nav-people-mobile').nextElementSibling).toBe(podcasts);
      fireEvent.click(podcasts);
      expect(trigger).not.toHaveAttribute('aria-current');
      expect(trigger).toHaveAccessibleName('More');
      expect(screen.queryByTestId('nav-more-messages-badge')).not.toBeInTheDocument();
      expect(screen.queryByTestId(`nav-podcasts-${device}`)).not.toBeInTheDocument();
      fireEvent.click(trigger);
      expect(screen.getByTestId(`nav-podcasts-${device}`)).toHaveAttribute('aria-current', 'page');
      if (!isAnon && device === 'mobile') expect(screen.getByTestId('nav-messages-badge-mobile')).toHaveTextContent('3');
      fireEvent.click(screen.getByTestId(`nav-podcasts-${device}`));
    }
  });

  it.each([false, true])('hides Podcasts under desktop and phone More when torah profile is enabled (signed out: %s)', async (isAnon) => {
    vi.stubEnv('VITE_CONTENT_PROFILE', 'torah');
    try {
      const { default: Layout } = await import('@/components/Social/Layout');
      render(<MemoryRouter initialEntries={['/feed']}><Layout isAnon={isAnon} onLogout={() => {}} onReportBug={() => {}} /></MemoryRouter>);
      for (const device of ['desktop', 'mobile']) {
        fireEvent.click(screen.getByTestId(`nav-more-${device}`));
        expect(screen.queryByTestId(`nav-podcasts-${device}`)).not.toBeInTheDocument();
        expect(screen.queryByText('Podcasts')).not.toBeInTheDocument();
        if (device === 'mobile') expect(screen.getByTestId('nav-music-mobile')).toBeInTheDocument();
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each([false, true])('offers public About and rating links in desktop and phone More (signed out: %s)', async (isAnon) => {
    const { default: Layout } = await import('@/components/Social/Layout');
    render(<MemoryRouter initialEntries={['/feed']}><Layout isAnon={isAnon} onLogout={() => {}} onReportBug={() => {}} /></MemoryRouter>);
    expect(screen.queryByText('What is web10')).not.toBeInTheDocument();
    for (const [trigger, panel, role] of [
      ['nav-more-desktop', 'more-menu', 'menuitem'],
      ['nav-more-mobile', 'more-sheet', 'link'],
    ] as const) {
      fireEvent.click(screen.getByTestId(trigger));
      const group = within(screen.getByTestId(panel)).getByRole('group', { name: 'About web10' });
      const [about, rate] = within(group).getAllByRole(role);
      expect(about).toHaveAccessibleName(/^What is web10/);
      expect(about).toHaveAttribute('href', 'https://web10.app/revolution');
      expect(rate).toHaveAccessibleName(/^Rate us on the App Store/);
      expect(rate).toHaveAttribute('href', 'https://web10.app/app-store/app/https%3A%2F%2Fsocial.web10.app%2F');
      for (const link of [about, rate]) {
        expect(link).toHaveAttribute('target', '_blank');
        expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      }
    }
  });

  it('mobile bottom nav holds 4 core tabs + a More tab; coming-soon live in the More sheet, not the bar', async () => {
    // Operator, 30.08.2026: the mobile bottom bar was too crammed — a "More"
    // tab (the 5th icon) opens a sheet with Settings + the coming-soon
    // surfaces, so the bar never exceeds five icons and has room to grow.
    const { default: Layout } = await import('@/components/Social/Layout');
    render(
      <MemoryRouter initialEntries={['/feed']}>
        <Layout onLogout={() => {}} onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    // Desktop sidebar: Shorts is a real destination (a nav row). The
    // coming-soon surfaces (Stories, …) live in the "More" popover — they're
    // not permanent nav rows, so they don't hold sidebar space.
    expect(screen.getByTestId('nav-shorts')).toBeInTheDocument();
    expect(screen.getByTestId('nav-more-desktop')).toBeInTheDocument();
    // The popover is closed by default — the coming-soon items aren't in the doc.
    expect(screen.queryByTestId('nav-stories')).not.toBeInTheDocument();
    // Opening More reveals the coming-soon list.
    fireEvent.click(screen.getByTestId('nav-more-desktop'));
    expect(screen.getByTestId('nav-stories')).toBeInTheDocument();
    expect(screen.getByTestId('nav-livestream')).toBeInTheDocument();
    expect(screen.getByTestId('nav-games')).toBeInTheDocument();
    expect(screen.getByTestId('nav-marketplace')).toBeInTheDocument();

    // Mobile prioritizes consumption: Posts, Video, Shorts, Music and More.
    const mobileNav = screen.getByLabelText('Primary mobile');
    expect(within(mobileNav).getByTestId('nav-feed-mobile')).toBeInTheDocument();
    expect(within(mobileNav).getByTestId('nav-video-mobile')).toBeInTheDocument();
    expect(within(mobileNav).getByTestId('nav-shorts-mobile')).toBeInTheDocument();
    expect(within(mobileNav).getByTestId('nav-music-mobile')).toBeInTheDocument();
    expect(within(mobileNav).queryByTestId('nav-messages-mobile')).not.toBeInTheDocument();
    expect(within(mobileNav).getByTestId('nav-more-mobile')).toBeInTheDocument();
    // People is NOT in the bar (it lives in the More sheet); Hot Gossip is
    // gone (a tab inside Posts); Settings is not in the bar either.
    expect(within(mobileNav).queryByTestId('nav-hot-gossip-mobile')).not.toBeInTheDocument();
    expect(within(mobileNav).queryByTestId('nav-people-mobile')).not.toBeInTheDocument();
    expect(within(mobileNav).queryByTestId('nav-settings-mobile')).not.toBeInTheDocument();
    expect(within(mobileNav).queryByTestId('nav-groups-mobile')).not.toBeInTheDocument();
    // …and none of the coming-soon icons are crammed into the bar.
    expect(within(mobileNav).queryByTestId('nav-stories-mobile')).not.toBeInTheDocument();
    expect(within(mobileNav).queryByTestId('nav-livestream-mobile')).not.toBeInTheDocument();
    expect(within(mobileNav).queryByTestId('nav-games-mobile')).not.toBeInTheDocument();
    expect(within(mobileNav).queryByTestId('nav-marketplace-mobile')).not.toBeInTheDocument();

    // The More sheet is closed by default.
    expect(screen.queryByTestId('more-sheet')).not.toBeInTheDocument();

    // Tapping More opens the sheet: Profile (demoted from the bar) + People
    // (the discovery surface, moved from the bar) + Settings (real destination)
    // + the coming-soon list (Stories, Livestream, Games, Marketplace).
    // Messages is now in the sheet; Music is not duplicated there.
    fireEvent.click(screen.getByTestId('nav-more-mobile'));
    const sheet = screen.getByTestId('more-sheet');
    expect(sheet).toBeInTheDocument();
    expect(within(sheet).getByTestId('nav-profile-mobile')).toBeInTheDocument();
    expect(within(sheet).getByTestId('nav-people-mobile')).toBeInTheDocument();
    expect(within(sheet).queryByTestId('nav-hot-gossip-mobile')).not.toBeInTheDocument();
    expect(within(sheet).getByTestId('nav-messages-mobile')).toBeInTheDocument();
    expect(within(sheet).queryByTestId('nav-music-mobile')).not.toBeInTheDocument();
    expect(within(sheet).getByTestId('nav-settings-mobile')).toBeInTheDocument();
    const expectedMoreOrder = [
      'nav-profile-mobile', 'change-identity-mobile', 'nav-people-mobile', 'nav-podcasts-mobile', 'nav-messages-mobile', 'nav-appearance-mobile', 'nav-settings-mobile', 'nav-monetization-mobile',
    ].concat(screen.queryByTestId('nav-node-settings-mobile') ? ['nav-node-settings-mobile'] : []);
    expect(Array.from(sheet.querySelectorAll('button[data-testid]')).map(button => button.getAttribute('data-testid')).slice(0, expectedMoreOrder.length)).toEqual(expectedMoreOrder);
    expect(within(sheet).queryByTestId('nav-groups-mobile')).not.toBeInTheDocument();
    expect(within(sheet).getByTestId('nav-stories-mobile')).toBeInTheDocument();
    expect(within(sheet).getByTestId('nav-livestream-mobile')).toBeInTheDocument();
    expect(within(sheet).getByTestId('nav-games-mobile')).toBeInTheDocument();
    expect(within(sheet).getByTestId('nav-marketplace-mobile')).toBeInTheDocument();
  });

  it('People is a first-class nav destination (the Discover split)', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    render(
      <MemoryRouter initialEntries={['/feed']}>
        <Layout onLogout={() => {}} onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    // The People nav item is in the desktop sidebar (the old ?tab=explore
    // subtab is now its own destination)…
    expect(screen.getByTestId('nav-people')).toBeInTheDocument();
    // …and on mobile it lives in the More tab (the bottom bar holds Posts,
    // Video, Shorts, Messages). Open More and assert it's there.
    fireEvent.click(screen.getByTestId('nav-more-mobile'));
    const sheet = screen.getByTestId('more-sheet');
    expect(within(sheet).getByTestId('nav-people-mobile')).toBeInTheDocument();
    // The old single Discover item is retired (the four destinations replace it).
    expect(screen.queryByTestId('nav-discover')).not.toBeInTheDocument();
  });

  it('signed-in sidebar: the content pyramid order (Profile, People, Posts, Video, Shorts)', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    render(
      <MemoryRouter initialEntries={['/video']}>
        <Layout onLogout={() => {}} onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    const sidebarNav = screen.getByLabelText('Primary');
    const sidebarItems = Array.from(sidebarNav.querySelectorAll('[data-testid]'))
      .map((el) => el.getAttribute('data-testid'))
      .filter((id) => id?.startsWith('nav-'));
    // Profile at the top, then the content pyramid (People → Posts → Video →
    // Shorts), then Messages. Hot Gossip is no longer a separate item — it's a
    // tab inside Posts.
    expect(sidebarItems[0]).toBe('nav-profile');
    expect(sidebarItems.indexOf('nav-profile')).toBeLessThan(sidebarItems.indexOf('nav-people'));
    expect(sidebarItems.indexOf('nav-people')).toBeLessThan(sidebarItems.indexOf('nav-feed'));
    expect(sidebarItems.indexOf('nav-feed')).toBeLessThan(sidebarItems.indexOf('nav-video'));
    expect(sidebarItems.indexOf('nav-video')).toBeLessThan(sidebarItems.indexOf('nav-shorts'));
    expect(sidebarItems.indexOf('nav-shorts')).toBeLessThan(sidebarItems.indexOf('nav-messages'));
    expect(sidebarItems).not.toContain('nav-hot-gossip');
  });

  it('Monetization is a single nav entry for every user (no separate Node Monetization row)', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    // The "Monetization" entry is a permanent desktop sidebar row for every
    // signed-in user. There is NO separate "Node Monetization" nav row — the
    // node-ad inventory is the Monetization surface's in-page Node Ads tab.
    checkNodeAdmin.mockResolvedValue(false);
    const first = render(
      <MemoryRouter initialEntries={['/feed']}>
        <Layout onLogout={() => {}} onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    // Monetization is a permanent sidebar row (no popover needed).
    expect(await screen.findByTestId('nav-monetization')).toBeInTheDocument();
    // The node-ad inventory is NOT a separate nav row (admin or not).
    expect(screen.queryByTestId('nav-node-monetization')).not.toBeInTheDocument();
    // The More popover carries no Monetization row.
    fireEvent.click(screen.getByTestId('nav-more-desktop'));
    const moreMenu = screen.getByTestId('more-menu');
    expect(within(moreMenu).queryByTestId('nav-monetization')).not.toBeInTheDocument();
    first.unmount();

    // Node admin: still ONE Monetization row (the node inventory is its in-page
    // Node Ads tab, not a nav entry).
    checkNodeAdmin.mockResolvedValue(true);
    render(
      <MemoryRouter initialEntries={['/feed']}>
        <Layout onLogout={() => {}} onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId('nav-monetization')).toBeInTheDocument();
    expect(screen.queryByTestId('nav-node-monetization')).not.toBeInTheDocument();
  });

  it('Monetization nav: the single row highlights on any /monetize section', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    checkNodeAdmin.mockResolvedValue(true);

    // On /monetize (My Ads): the Monetization row highlights.
    render(
      <MemoryRouter initialEntries={['/monetize']}>
        <Layout onLogout={() => {}} onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId('nav-monetization')).toHaveAttribute('aria-current', 'page');
  });

  it('Monetization nav: the single row highlights on /monetize?tab=node too', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    checkNodeAdmin.mockResolvedValue(true);
    render(
      <MemoryRouter initialEntries={['/monetize?tab=node']}>
        <Layout onLogout={() => {}} onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    // The Node Ads section is the same surface — the one Monetization row
    // highlights (there is no separate Node row to light up instead).
    expect(await screen.findByTestId('nav-monetization')).toHaveAttribute('aria-current', 'page');
  });

  it('mobile More sheet: the single Monetization row highlights on /monetize?tab=node', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    checkNodeAdmin.mockResolvedValue(true);
    render(
      <MemoryRouter initialEntries={['/monetize?tab=node']}>
        <Layout onLogout={() => {}} onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('nav-more-mobile'));
    const sheet = screen.getByTestId('more-sheet');
    // The mobile rows use a class-based highlight, not aria-current; assert the
    // active styling (bg-brand-muted) is on the Monetization row.
    const monetizationRow = await within(sheet).findByTestId('nav-monetization-mobile');
    expect(monetizationRow.className).toContain('bg-brand-muted');
    // There is no separate Node Monetization mobile row.
    expect(within(sheet).queryByTestId('nav-node-monetization-mobile')).not.toBeInTheDocument();
  });

  it('mobile More sheet: Monetization for every user, no separate Node Monetization row', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    checkNodeAdmin.mockResolvedValue(false);
    const first = render(
      <MemoryRouter initialEntries={['/feed']}>
        <Layout onLogout={() => {}} onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('nav-more-mobile'));
    const sheet = screen.getByTestId('more-sheet');
    expect(await within(sheet).findByTestId('nav-monetization-mobile')).toBeInTheDocument();
    await waitFor(() => expect(checkNodeAdmin).toHaveBeenCalled());
    expect(within(sheet).queryByTestId('nav-node-monetization-mobile')).not.toBeInTheDocument();
    first.unmount();

    // Node admin: the sheet still carries ONE Monetization row (no Node row).
    checkNodeAdmin.mockResolvedValue(true);
    render(
      <MemoryRouter initialEntries={['/feed']}>
        <Layout onLogout={() => {}} onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('nav-more-mobile'));
    const adminSheet = screen.getByTestId('more-sheet');
    expect(await within(adminSheet).findByTestId('nav-monetization-mobile')).toBeInTheDocument();
    expect(within(adminSheet).queryByTestId('nav-node-monetization-mobile')).not.toBeInTheDocument();
  });

  it('report-a-bug is out of the mobile top header (the operator: "that is for us, this is for them")', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    render(
      <MemoryRouter initialEntries={['/feed']}>
        <Layout onLogout={() => {}} onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    // The header no longer carries the report-a-bug icon button (top-bar space
    // is for the user, not our tooling)…
    expect(screen.queryByTestId('report-bug-button-mobile')).not.toBeInTheDocument();
    // …and the bottom bar never carried one either.
    const mobileNav = screen.getByLabelText('Primary mobile');
    expect(within(mobileNav).queryByTestId('report-bug-button-mobile')).not.toBeInTheDocument();
    expect(within(mobileNav).queryByText('Help')).not.toBeInTheDocument();
  });

  it('renders logout button in the user menu', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    const onLogout = vi.fn();
    render(
      <MemoryRouter initialEntries={['/feed']}>
        <Layout onLogout={onLogout} onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    // The avatar row is the account entry point; the menu is closed by default.
    const trigger = screen.getByTestId('user-menu-trigger');
    expect(trigger).toBeInTheDocument();
    expect(screen.queryByText('Log out')).not.toBeInTheDocument();
    fireEvent.click(trigger);
    expect(screen.getByTestId('user-menu')).toBeInTheDocument();
    expect(screen.getByText('Log out')).toBeInTheDocument();
  });

  it('user menu: Log out fires onLogout', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    const onLogout = vi.fn();
    render(
      <MemoryRouter initialEntries={['/feed']}>
        <Layout onLogout={onLogout} onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('user-menu-trigger'));
    fireEvent.click(screen.getByTestId('logout-button'));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it('user menu: Profile / Settings / Report a bug are reachable', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    const onReportBug = vi.fn();
    render(
      <MemoryRouter initialEntries={['/feed']}>
        <Layout onLogout={() => {}} onReportBug={onReportBug}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('user-menu-trigger'));
    const menu = screen.getByTestId('user-menu');
    expect(within(screen.getByRole('navigation', { name: 'Primary' })).queryByTestId('acting-identity-trigger')).not.toBeInTheDocument();
    expect(within(menu).getByText('Signed in as')).toBeInTheDocument();
    expect(within(menu).getByRole('button', { name: 'Change identity' })).toHaveAccessibleDescription('Current posting identity: testuser');
    expect(within(menu).getByTestId('user-menu-profile')).toBeInTheDocument();
    expect(within(menu).getByTestId('user-menu-settings')).toBeInTheDocument();
    expect(within(menu).getByTestId('user-menu-report-bug')).toBeInTheDocument();
    fireEvent.click(within(menu).getByTestId('user-menu-report-bug'));
    expect(onReportBug).toHaveBeenCalledTimes(1);
    // The menu closes after an action.
    expect(screen.queryByTestId('user-menu')).not.toBeInTheDocument();
  });

  it('user menu: closes on outside click', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    render(
      <MemoryRouter initialEntries={['/feed']}>
        <Layout onLogout={() => {}} onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('user-menu-trigger'));
    expect(screen.getByTestId('user-menu')).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId('user-menu')).not.toBeInTheDocument();
  });

  it('renders report a bug button in the user menu', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    const onReportBug = vi.fn();
    render(
      <MemoryRouter initialEntries={['/feed']}>
        <Layout onLogout={() => {}} onReportBug={onReportBug}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('user-menu-trigger'));
    expect(screen.getByText('Report a bug')).toBeInTheDocument();
  });

  it('pairs the decorative web10 keys with the accented Social wordmark in both headers', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    render(
      <MemoryRouter initialEntries={['/feed']}>
        <Layout onLogout={() => {}} onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    for (const id of ['sidebar-brand-strip', 'topbar-mobile']) {
      const header = within(screen.getByTestId(id));
      expect(header.getByTestId('social-header-wordmark')).toHaveTextContent(/^web10 social$/);
      expect(header.getByText('social', { exact: true })).toBeInTheDocument();
      expect(header.getByText('10', { exact: true })).toHaveClass('text-social-header-accent');
      const mark = header.getByTestId('theme-key-mark');
      expect(mark).toHaveAttribute('aria-hidden', 'true');
      expect(mark.querySelector('[data-brand-variant="white"]')).toHaveAttribute('src', '/keys-mark.png');
      expect(mark.querySelector('[data-brand-variant="dark"]')).toHaveAttribute('src', '/keys-mark-dark.png');
      expect(header.queryByTestId('social-header-mark')).not.toBeInTheDocument();
    }
  });

  it('notifications bell is in the desktop top bar (not the sidebar)', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    render(
      <MemoryRouter initialEntries={['/feed']}>
        <Layout onLogout={() => {}} onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    // The notifications bell is in the top bar.
    const bell = await screen.findByTestId('nav-notifications');
    expect(bell).toBeInTheDocument();
    // It's inside the top bar (the desktop top bar testid).
    const topbar = screen.getByTestId('topbar-desktop');
    expect(topbar.contains(bell)).toBe(true);
  });

  it('the desktop search field is in the top bar, not the sidebar', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    render(
      <MemoryRouter initialEntries={['/feed']}>
        <Layout onLogout={() => {}} onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    const field = screen.getByTestId('global-search-field-wrap');
    expect(field).toBeInTheDocument();
    // The field is inside the desktop top bar (the 29.09.2026 pass moved it
    // back — the sidebar search was a "traffic jam").
    const topbar = screen.getByTestId('topbar-desktop');
    expect(topbar.contains(field)).toBe(true);
  });

  it('the Discover destinations live in the sidebar, not the top bar (the split retires B3)', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    render(
      <MemoryRouter initialEntries={['/video']}>
        <Layout onLogout={() => {}} onReportBug={() => {}}>
          <div>Discover content</div>
        </Layout>
      </MemoryRouter>,
    );
    // The old Trending | People top-bar tabs are retired — the destinations
    // are sidebar items now (the Discover split). Hot Gossip is no longer a
    // separate item — it's a tab inside the merged Posts destination.
    const topbar = screen.getByTestId('topbar-desktop');
    expect(topbar.querySelector('[data-testid="discover-tab-row"]')).toBeNull();
    // The destinations are in the sidebar.
    const sidebarNav = screen.getByLabelText('Primary');
    expect(sidebarNav.querySelector('[data-testid="nav-video"]')).not.toBeNull();
    expect(sidebarNav.querySelector('[data-testid="nav-shorts"]')).not.toBeNull();
    expect(sidebarNav.querySelector('[data-testid="nav-feed"]')).not.toBeNull();
    expect(sidebarNav.querySelector('[data-testid="nav-people"]')).not.toBeNull();
  });

  it('non-Discover screens show no tabs in the top bar', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    render(
      <MemoryRouter initialEntries={['/feed']}>
        <Layout onLogout={() => {}} onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    const topbar = screen.getByTestId('topbar-desktop');
    expect(topbar.querySelector('[data-testid="discover-tab-row"]')).toBeNull();
  });

  it('the "New post" button is NOT in the sidebar or the mobile top bar', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    render(
      <MemoryRouter initialEntries={['/feed']}>
        <Layout onLogout={() => {}} onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    await screen.findByTestId('topbar-desktop');
    // The sidebar "New post" row is gone.
    expect(screen.queryByTestId('nav-new-post')).not.toBeInTheDocument();
    // The mobile top bar "New post" button is gone.
    expect(screen.queryByTestId('new-post-button-mobile')).not.toBeInTheDocument();
  });

  it('anon chrome: desktop keeps People first but mobile shares the consumption dock', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    render(
      <MemoryRouter initialEntries={['/video']}>
        <Layout onLogout={() => {}} onLogin={() => {}} isAnon onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    // Desktop sidebar: the content pyramid (People → Posts → Video → Shorts).
    // People is the conceptual tip (the "why there's a network here").
    const sidebarNav = screen.getByLabelText('Primary');
    const sidebarItems = Array.from(sidebarNav.querySelectorAll('[data-testid]'))
      .map((el) => el.getAttribute('data-testid'))
      .filter((id) => id?.startsWith('nav-'));
    expect(sidebarItems[0]).toBe('nav-people');
    expect(sidebarItems.indexOf('nav-people')).toBeLessThan(sidebarItems.indexOf('nav-feed'));
    expect(sidebarItems.indexOf('nav-feed')).toBeLessThan(sidebarItems.indexOf('nav-video'));
    expect(sidebarItems.indexOf('nav-video')).toBeLessThan(sidebarItems.indexOf('nav-shorts'));
    // Mobile content destinations do not change on sign-in/out.
    const mobileNav = screen.getByLabelText('Primary mobile');
    const mobileItems = Array.from(mobileNav.querySelectorAll('[data-testid]'))
      .map((el) => el.getAttribute('data-testid'))
      .filter((id) => id?.startsWith('nav-'));
    expect(mobileItems).toEqual([
      'nav-feed-mobile', 'nav-video-mobile', 'nav-shorts-mobile', 'nav-music-mobile', 'nav-more-mobile',
    ]);
    fireEvent.click(within(mobileNav).getByTestId('nav-music-mobile'));
    expect(within(mobileNav).getByTestId('nav-music-mobile')).toHaveAttribute('aria-current', 'page');
    fireEvent.click(within(mobileNav).getByTestId('nav-more-mobile'));
    const sheet = screen.getByTestId('more-sheet');
    expect(within(sheet).getByTestId('nav-people-mobile')).toBeInTheDocument();
    expect(within(sheet).getByTestId('nav-appearance-mobile')).toBeInTheDocument();
    for (const id of ['nav-profile-mobile', 'change-identity-mobile', 'nav-messages-mobile', 'nav-settings-mobile', 'nav-monetization-mobile', 'nav-node-settings-mobile']) {
      expect(within(sheet).queryByTestId(id)).not.toBeInTheDocument();
    }
    fireEvent.click(within(sheet).getByTestId('nav-people-mobile'));
    expect(screen.queryByTestId('more-sheet')).not.toBeInTheDocument();
  });

  it('anon chrome: the desktop top bar keeps a fixed height (the Sign in button must not collapse it)', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    render(
      <MemoryRouter initialEntries={['/discover']}>
        <Layout onLogout={() => {}} onLogin={() => {}} isAnon onReportBug={() => {}}>
          <div>Content</div>
        </Layout>
      </MemoryRouter>,
    );
    // The anon top bar (Sign in affordance, no account row) is the SAME height
    // as the signed-in one — a fixed h-16, not content-driven (the missing
    // profile row used to shrink the bar and throw off the padding).
    const topbar = screen.getByTestId('topbar-desktop');
    expect(topbar).toHaveClass('h-16');
    expect(screen.getByTestId('sign-in-button-desktop')).toBeInTheDocument();
  });

  it('anon sidebar explains why to sign in and uses the existing login handler', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    const onLogin = vi.fn();
    render(<MemoryRouter initialEntries={['/feed']}><Layout isAnon onLogin={onLogin} onLogout={() => {}} onReportBug={() => {}}><div>Public posts</div></Layout></MemoryRouter>);
    expect(screen.getByTestId('sign-in-prompt-sidebar')).toHaveTextContent('like posts');
    expect(screen.getByTestId('sign-in-learn-sidebar')).toHaveAttribute('href', '/join');
    expect(screen.getByText('Public posts')).toBeInTheDocument();
    expect(onLogin).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('sign-in-button-sidebar'));
    expect(onLogin).toHaveBeenCalledTimes(1);
  });

  it('signed-in sidebar does not render the sign-in pitch', async () => {
    const { default: Layout } = await import('@/components/Social/Layout');
    render(<MemoryRouter><Layout isAnon={false} onLogin={() => {}} onLogout={() => {}} onReportBug={() => {}}><div>Content</div></Layout></MemoryRouter>);
    expect(screen.queryByTestId('sign-in-prompt-sidebar')).not.toBeInTheDocument();
  });

  it('immersive Shorts lens hides headers, dock, and clearance while the Shorts wall keeps normal chrome', async () => {
    const notifications = await import('@/hooks/useNotifications');
    const spy = vi.spyOn(notifications, 'useNotifications').mockReturnValue({ unread: 2, items: [], loading: false, markAllRead: vi.fn(), markRead: vi.fn(), refresh: vi.fn() } as unknown as ReturnType<typeof notifications.useNotifications>);
    try {
      const { default: Layout } = await import('@/components/Social/Layout');
      const wall = render(
        <MemoryRouter initialEntries={['/shorts']}>
          <Layout isAnon={false} onLogout={() => {}} onReportBug={() => {}}><div>Wall</div></Layout>
        </MemoryRouter>,
      );
      expect(screen.getByTestId('topbar-mobile')).toBeInTheDocument();
      expect(screen.getByTestId('topbar-desktop')).toBeInTheDocument();
      expect(screen.getByTestId('notification-banner')).toBeInTheDocument();
      expect(screen.getByTestId('shell-content').className).toContain('chrome-content-clearance');
      wall.unmount();

      render(
        <MemoryRouter initialEntries={['/shorts/s1']}>
          <Layout isAnon={false} onLogout={() => {}} onReportBug={() => {}}><div>Lens</div></Layout>
        </MemoryRouter>,
      );
      expect(screen.queryByTestId('topbar-mobile')).not.toBeInTheDocument();
      expect(screen.queryByTestId('topbar-desktop')).not.toBeInTheDocument();
      expect(screen.queryByTestId('notification-banner')).not.toBeInTheDocument();
      expect(screen.getByLabelText('Primary mobile').className).toContain('hidden');
      const content = screen.getByTestId('shell-content');
      expect(content.className).toContain('overflow-hidden');
      expect(content.className).not.toContain('chrome-content-clearance');
      expect(content.className).not.toContain('pb-36');
    } finally {
      spy.mockRestore();
    }
  });
});

describe('Anon shell (signed-out visitor)', () => {
  it('renders the Sign in affordance, not the login wall', async () => {
    const { default: App } = await import('@/App');
    render(
      <MemoryRouter initialEntries={['/feed']}>
        <App />
      </MemoryRouter>
    );
    // Anon mode: a signed-out visitor gets the app shell with a clear Sign in
    // button (the operator: "make it clear you can sign in"), not the old
    // full-screen login wall.
    await waitFor(() => {
      expect(screen.getAllByTestId(/sign-in-button/).length).toBeGreaterThan(0);
    });
    expect(screen.queryByText('Log in or create your account')).not.toBeInTheDocument();
  });

  it('renders branding', async () => {
    const { default: App } = await import('@/App');
    render(
      <MemoryRouter initialEntries={['/feed']}>
        <App />
      </MemoryRouter>
    );
    // The full web10 lockup (keys mark + "web" + "10") renders in BOTH the
    // desktop sidebar and the mobile header (in jsdom both are in the DOM),
    // so assert on the count, not a unique match.
    await waitFor(() => {
      expect(screen.getAllByText('web').length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText('10').length).toBeGreaterThanOrEqual(1);
    });
  });
});
