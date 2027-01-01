// Screenshot harness entry — renders the REAL Layout + screens (full app
// chrome, real Tailwind tokens) with only the data layer mocked
// (see vite.config.ts aliases). This is how screens are captured
// for PR screenshots without the docker stack. See README.md.
// ?screen=settings renders the Settings screen; ?screen=feed renders the
// Feed (knob rack + follower feed); ?screen=groups /
// groups-discover / groups-detail render the Groups surface; ?screen=profile /
// profile-feed render the profile (grid view / facebook-shaped feed view);
// default is /messages.
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route, useParams } from 'react-router-dom';
import '@fontsource-variable/inter/standard.css';
import '@fontsource-variable/space-grotesk';
import '../../src/index.css';
import Layout from '@/components/Social/Layout';
import JoinScreen from '@/components/Join/JoinScreen';
import DmsScreen from '@/components/Chat/DmsScreen';
import SettingsScreen from '@/components/Settings/SettingsScreen';
import AppearanceScreen from '@/components/Settings/Appearance';
import { getThemeStore } from '@/lib/theme';
import GroupsScreen from '@/components/Groups/GroupsScreen';
import GroupDetailScreen from '@/components/Groups/GroupDetailScreen';
import PostsScreen from '@/components/Feed/PostsScreen';
import NotificationsScreen from '@/components/Notifications/NotificationsScreen';
import DiscoverScreen from '@/components/Discover/DiscoverScreen';
import WatchScreen from '@/components/Watch/WatchScreen';
import ShortsScreen from '@/components/Shorts/ShortsScreen';
import MusicScreen from '@/components/Music/MusicScreen';
import MusicPlayer from '@/components/Music/MusicPlayer';
import { MusicProvider } from '@/context/MusicContext';
import UserProfileScreen from '@/components/Bio/UserProfileScreen';
import ProfilePinsScreen from '@/components/Bio/ProfilePinsScreen';
import SavedCollectionScreen from '@/components/Bio/SavedCollectionScreen';
import UserFollowListScreen from '@/components/Bio/UserFollowListScreen';
import PostComposer from '@/components/Feed/PostComposer';
import MonetizationScreen from '@/components/Monetization/MonetizationScreen';
import StorefrontScreen from '@/components/Monetization/StorefrontScreen';
import NodeSettingsScreen from '@/components/NodeSettings/NodeSettingsScreen';
import { InstallPrompt } from '@/components/shared/InstallPrompt';
import { RepostProvider } from '@/context/RepostContext';
import { ComposerProvider } from '@/context/ComposerContext';
import { SaveProvider } from '@/context/SaveContext';
import { NewPostSheet } from '@/components/Feed/NewPostSheet';
import { SaveSheet } from '@/components/Feed/SaveSheet';
import { PostDetailHarness } from './PostDetailHarness';
import { ProductDetailHarness } from './ProductDetailHarness';
import { UploadPreviewProvider, UploadPreviewCenter, UploadPreviewComposer, UploadPreviewDock, previewScenario } from './UploadPreview';
import { previewOwner } from './previewUploadQueue';

// Fake hls.js — the harness has no backend, so the seeded manifest sigs are
// not valid against the production API (a real hls.js would 403 → the
// player's error state). Stub window.Hls with the same surface the player
// uses (isSupported / loadSource / attachMedia / on / destroy) and fire
// MANIFEST_PARSED with fake levels, so the hls path renders its real frame
// (poster + control rack) deterministically, offline. The vendored
// /hls.min.js script tag is left in place for the native-HLS fallback path;
// this assignment wins (the entry module runs after the classic script).
class HarnessHls {
  static Events = { MANIFEST_PARSED: 'manifestParsed', LEVEL_SWITCHED: 'levelSwitched', ERROR: 'error' };
  static isSupported = () => true;
  levels: { height: number }[] = [{ height: 360 }, { height: 720 }];
  currentLevel = -1;
  private listeners: Record<string, ((e: unknown, d: unknown) => void)[]> = {};
  loadSource = (_url: string) => {
    // The manifest "parses" — the quality menu fills (Auto + 360p + 720p).
    queueMicrotask(() => this.emit(HarnessHls.Events.MANIFEST_PARSED, { levels: this.levels }));
  };
  attachMedia = (_el: HTMLVideoElement) => {};
  destroy = () => {};
  on = (event: string, cb: (e: unknown, d: unknown) => void) => {
    (this.listeners[event] ||= []).push(cb);
  };
  off = () => {};
  private emit(event: string, data: unknown) {
    for (const cb of this.listeners[event] || []) cb(event, data);
  }
}
(window as unknown as { Hls: unknown }).Hls = HarnessHls;

// The group detail reads its id from the route (the harness seeds faces per
// group — synthwave-sessions has a full face, lofi-study-room has none, so
// both hero variants are capturable).
function GroupDetailRoute() {
  const { groupId } = useParams();
  return <GroupDetailScreen groupId={groupId || ''} />;
}

function UserFollowersRoute() {
  return <UserFollowListScreen kind="followers" />;
}
function UserFollowingRoute() {
  return <UserFollowListScreen kind="following" />;
}
function UserProfileRoute() {
  const { username } = useParams();
  return <UserProfileScreen username={username || 'me'} provider={'web10'} />;
}

function SavedCollectionRoute() {
  const { username } = useParams();
  return (
    <SavedCollectionScreen
      username={username || 'me'}
      provider={'web10'}
      onBack={() => {}}
    />
  );
}

// A group collection's detail view (a group is a profile) — the group's
// playlists. The harness user manages the synthwave-sessions group, so this
// renders the manager view (the per-item remove + the visibility toggle).
function GroupSavedCollectionRoute() {
  const { groupId } = useParams();
  return (
    <SavedCollectionScreen
      groupId={groupId || ''}
      onBack={() => {}}
    />
  );
}

getThemeStore();
const params = new URLSearchParams(window.location.search);
const screen = params.get('screen');
// Anon mode (?anon=1): a signed-out visitor. The chrome is the anon shell
// (Sign in affordance + public-only nav) and the default surface is Discover.
const anon = params.get('anon') === '1';
const onHarnessLogin = () => window.dispatchEvent(new Event('harness:login'));
// The Discover board's URL-owned tuner state (?tune=1 expands the knob rack;
// ?knobs=r,l,c,hl,ch deep-links the knob detents) — forwarded into the
// router URL so captures can show the rack in a specific state.
const discoverTunerParams = () =>
  [params.get('tune') ? `tune=${params.get('tune')}` : null,
    params.get('knobs') ? `knobs=${params.get('knobs')}` : null]
    .filter(Boolean)
    .join('&');
const discoverUrl = (base: string) =>
  discoverTunerParams() ? `${base}?${discoverTunerParams()}` : base;
// The install-prompt capture: render over Shorts and force the surface open
// (?pwa-prompt=1) so the shot shows the real card without a live beforeinstallprompt.
if (screen === 'install-prompt') {
  window.history.replaceState({}, '', '?pwa-prompt=1');
}
// The post-detail capture: the PostLightbox is a fixed overlay, so render it
// directly (no Layout chrome) — the modal is the whole shot.
if (screen === 'post-detail' || screen === 'group-post-detail' || screen === 'post-detail-essay') {
  createRoot(document.getElementById('root')!).render(<PostDetailHarness group={screen === 'group-post-detail'} essay={screen === 'post-detail-essay'} />);
} else if (screen === 'post-detail-audio') {
  createRoot(document.getElementById('root')!).render(<PostDetailHarness audio />);
} else if (screen === 'post-detail-portrait') {
  createRoot(document.getElementById('root')!).render(<PostDetailHarness portrait />);
} else if (screen === 'product-detail') {
  createRoot(document.getElementById('root')!).render(<ProductDetailHarness />);
} else {
  const initialRoute =
    screen === 'settings' ? '/settings'
    : screen === 'appearance' ? '/appearance'
    : screen === 'feed' ? '/feed'
    : screen === 'posts' ? '/feed'
    : screen === 'posts-following' ? '/feed?tab=following'
    : screen === 'posts-discover' ? discoverUrl('/feed')
    : screen === 'composer' ? '/composer'
    : screen === 'uploads' ? `/uploads${params.get('upload') ? `?upload=${encodeURIComponent(params.get('upload')!)}` : ''}`
    : screen === 'upload-compose' ? '/upload-compose'
    : screen === 'upload-browse' ? '/feed'
      : screen === 'notifications' ? '/notifications'
      : screen === 'notifications-all' ? '/notifications?filter=all'
      : screen === 'discover' ? discoverUrl('/discover')
      : screen === 'video' ? '/video'
       : screen === 'music' ? '/music'
       : screen === 'shiurim' ? '/shiurim'
       : screen === 'podcasts' ? '/podcasts'
       : screen === 'podcasts-player' ? '/podcasts?track=episode-1&panel=player'
      : screen === 'music-saved' ? '/music?view=saved'
      : screen === 'music-playlists' ? '/music?view=playlists'
      : screen === 'music-player' ? '/music?track=music-1&panel=player'
      : screen === 'music-queue' ? '/music?track=music-1&panel=queue'
      : screen === 'music-video-player' ? '/music?track=music-7&panel=player'
      : screen === 'music-track-pending' ? '/music?track=music-1&panel=player&music-track-pending=1'
      : screen === 'music-playlist' ? '/music?view=playlists&collection=web10%2Fgroups%2Fusers%2Fme%2Fsaved-tour-sets'
      : screen === 'hot-gossip' ? '/hot-gossip'
      : screen === 'discover-searched' ? '/discover?q=lofi'
      : screen === 'discover-people-searched' ? '/discover?tab=explore&q=lofi'
      : screen === 'discover-grid' ? '/discover?view=grid'
      : screen === 'discover-youtube' ? '/discover?view=youtube'
     : screen === 'discover-people' ? '/discover?tab=explore'
     : screen === 'discover-groups' ? '/discover?tab=explore'
     : screen === 'discover-explore' ? '/discover?tab=explore'
      : screen === 'watch' ? '/watch/dp-1'
      : screen === 'watch-hls' ? '/watch/dp-5'
      : screen === 'watch-essay' ? '/watch/dp-essay'
      : screen === 'shorts' || screen === 'install-prompt' ? '/shorts'
      : screen === 'shorts-lens' ? '/shorts/dp-2'
     : screen === 'shorts-searched' ? '/shorts?q=studio'
    : screen === 'groups' ? '/groups'
    : screen === 'groups-discover' ? '/groups?tab=discover'
    : screen === 'groups-detail' ? '/groups/web10%2Fgroups%2Fusers%2Fnova%2Fsynthwave-sessions'
    : screen === 'groups-media' ? '/groups/web10%2Fgroups%2Fusers%2Fnova%2Fsynthwave-sessions?tab=media'
    : screen === 'groups-grid' ? '/groups/web10%2Fgroups%2Fusers%2Fnova%2Fsynthwave-sessions?view=grid'
    : screen === 'groups-saved' ? '/groups/web10%2Fgroups%2Fusers%2Fnova%2Fsynthwave-sessions?tab=saved'
    : screen === 'groups-saved-collection' ? '/groups/web10%2Fgroups%2Fusers%2Fnova%2Fsynthwave-sessions/saved/web10%2Fgroups%2Fusers%2Fnova%2Fsaved-synthwave-sessions-best-of'
    : screen === 'groups-detail-noface' ? '/groups/web10%2Fgroups%2Fusers%2Fkai%2Flofi-study-room'
     : screen === 'groups-create' ? '/groups/web10%2Fgroups%2Fusers%2Fme%2Fnew-group?edit=1'
     : screen === 'chat-group-thread'
       ? '/messages/group/web10%2Fgroups%2Fusers%2Fnova%2Fchat-the-crew'
       : screen === 'people' ? `/people${params.get('personFilter') ? `?personFilter=${params.get('personFilter')}` : ''}`
       : screen === 'people-groups' ? '/people?section=groups'
       : screen === 'profile' ? '/u/nova'
       : screen === 'profile-me' ? '/u/me'
      : screen === 'profile-me-feed' ? '/u/me?view=feed'
      : screen === 'profile-pins' ? '/u/me/pins'
      : screen === 'profile-followers' ? '/u/nova/followers'
      : screen === 'profile-following' ? '/u/nova/following'
      : screen === 'profile-feed' ? '/u/nova?view=feed'
      : screen === 'saved-tab' ? '/u/me?tab=saved'
      : screen === 'saved-visitor' ? '/u/nova?tab=saved'
      : screen === 'saved-collection' ? '/u/me/saved/web10%2Fgroups%2Fusers%2Fme%2Fsaved-guitar-riffs'
        : screen === 'monetize' ? '/monetize'
        : screen === 'monetize-products' ? '/monetize?tab=products'
         : screen === 'monetize-analytics' ? '/monetize?tab=analytics'
         : screen === 'monetize-analytics-post' ? '/monetize?tab=analytics&post=doc-2'
         : screen === 'monetize-analytics-ad' ? '/monetize?tab=analytics&ad=ad-1'
         : screen === 'monetize-analytics-product' ? '/monetize?tab=analytics&product=prod-1'
         : screen === 'monetize-node' ? '/monetize?tab=node'
        : screen === 'storefront' ? '/u/nova/store'
      : screen === 'node-settings' ? '/node-settings'
      : screen === 'node-settings-people' ? '/node-settings?tab=people'
      : screen === 'node-settings-link' ? '/node-settings?tab=link'
      : screen === 'node-settings-speed' ? '/node-settings?tab=speed'
      : anon ? '/discover'
      : '/messages';

  createRoot(document.getElementById('root')!).render(
    <MemoryRouter initialEntries={[initialRoute]}>
      <RepostProvider>
      <ComposerProvider>
      <SaveProvider>
      <MusicProvider sessionKey={anon ? 'anonymous' : 'web10/me'}>
      <UploadPreviewProvider owner={params.get('signed-out') === '1' ? null : previewOwner} scenario={screen?.startsWith('upload') ? previewScenario(params.get('scenario')) : 'empty'}>
      <Routes>
        <Route path="/join" element={<JoinScreen onLogin={onHarnessLogin} />} />
        <Route element={<Layout onLogout={() => {}} onLogin={onHarnessLogin} isAnon={anon} onReportBug={() => {}} />}>
          <Route path="/feed" element={<PostsScreen onLogin={onHarnessLogin} />} />
          <Route path="/uploads" element={<UploadPreviewCenter />} />
          <Route path="/upload-compose" element={<UploadPreviewComposer />} />
          <Route path="/composer" element={<PostComposer editingPost={params.get('edit') === 'podcast'
            // The edit-mode "mark as podcast" capture (podcasts.md): one's own
            // video post with no listening tag yet — both the music and the
            // podcast toggles render in their "Mark as …" state.
            ? { _id: 'podcast-edit-example', author_username: 'me', author_provider: 'web10', title: 'Live from the studio', text: 'One take, long version.', visibility: 'public', media_refs: ['dm-landscape'], created_at: '2026-11-02' }
            : params.get('edit')
              ? { _id: 'audience-example', author_key: 'web10/groups/users/me/studio', posted_by: 'another-operator', title: 'The next chapter', text: 'A new film night, with the same people who made it possible.', created_at: '2026-11-02' }
              : undefined} repostingTo={params.get('repost') ? { _id: 'original-example', author_username: 'nova', text: 'An original public post.', created_at: '2026-11-02', visibility: 'public' } : undefined} />} />
          <Route path="/notifications" element={<NotificationsScreen />} />
          <Route path="/discover" element={<DiscoverScreen />} />
          <Route path="/video" element={<DiscoverScreen />} />
          <Route path="/music" element={<MusicScreen />} />
          <Route path="/shiurim" element={<MusicScreen key="shiur" tag="shiur" />} />
          <Route path="/podcasts" element={<MusicScreen key="podcast" tag="podcast" />} />
          <Route path="/hot-gossip" element={<DiscoverScreen />} />
          <Route path="/watch/:postId" element={<WatchScreen />} />
          <Route path="/shorts" element={<ShortsScreen />} />
          <Route path="/shorts/:postId" element={<ShortsScreen />} />
          <Route path="/messages/*" element={<DmsScreen />} />
          <Route path="/settings" element={<SettingsScreen onLogout={() => {}} onReportBug={() => {}} />} />
          <Route path="/appearance" element={<AppearanceScreen />} />
          <Route path="/groups" element={<GroupsScreen />} />
          <Route path="/groups/:groupId" element={<GroupDetailRoute />} />
          <Route path="/groups/:groupId/saved/:collectionId" element={<GroupSavedCollectionRoute />} />
          <Route path="/people" element={<DiscoverScreen />} />
          <Route path="/u/:username" element={<UserProfileRoute />} />
          <Route path="/u/:username/store" element={<StorefrontScreen />} />
          <Route path="/u/:username/saved/:collectionId" element={<SavedCollectionRoute />} />
          <Route path="/u/:username/pins" element={<ProfilePinsScreen />} />
          <Route path="/u/:username/followers" element={<UserFollowersRoute />} />
          <Route path="/u/:username/following" element={<UserFollowingRoute />} />
          <Route path="/monetize" element={<MonetizationScreen />} />
          <Route path="/node-settings" element={<NodeSettingsScreen />} />
        </Route>
      </Routes>
      <MusicPlayer />
        {params.get('signin-prompts') !== '1' && !params.has('storageFixture') && <UploadPreviewDock />}
      {/* D72: the install surface — forced open by ?pwa-prompt=1 for the capture. */}
      <InstallPrompt />
      {/* The app-level New Post sheet (the FAB in the Layout opens it). */}
      <NewPostSheet />
      {/* The app-level "Save to…" sheet (D88) — opened by a post's kebab. */}
      <SaveSheet />
      </UploadPreviewProvider>
      </MusicProvider>
      </SaveProvider>
      </ComposerProvider>
      </RepostProvider>
    </MemoryRouter>,
  );
}
