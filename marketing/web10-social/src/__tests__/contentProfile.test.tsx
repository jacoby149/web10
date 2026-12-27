import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';
import { audioArtwork } from '@web10/discover';
import {
  SHORT_VIDEO_MAX_SECONDS,
  audioCardLabel,
  audioKindTag,
  composerKindChoices,
  isDurationShortVideo,
  isFullLengthVideo,
  isTorahProfile,
  resolveContentKind,
} from '@/lib/contentProfile';
import { listeningPath, listeningTag, musicTrackFromPost } from '@/data/musicTrack';
import { tunedShort } from '@/components/Feed/useTunedSurface';
import MusicFeedMedia from '@/components/Music/MusicFeedMedia';
import { MusicProvider } from '@/context/MusicContext';
import type { MediaRecord, PostRecord } from '@/data/types';

vi.mock('@/data/wapi', () => ({ getWapi: () => ({ readToken: () => null, isSignedIn: () => false }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

const audioMedia: MediaRecord = {
  _id: 'm-audio',
  url: 'https://cdn.example/shiur.mp3',
  mime_type: 'audio/mpeg',
  duration_seconds: 1800,
  created_at: '',
};

const shortLandscapeVideo: MediaRecord = {
  _id: 'm-short-vid',
  url: 'https://cdn.example/clip.mp4',
  mime_type: 'video/mp4',
  width: 640,
  height: 360,
  duration_seconds: 180,
  created_at: '',
};

const fullVideo: MediaRecord = {
  _id: 'm-full-vid',
  url: 'https://cdn.example/shiur.mp4',
  mime_type: 'video/mp4',
  width: 640,
  height: 360,
  duration_seconds: 3600,
  created_at: '',
};

describe('contentProfile & content kind helpers (Part 1)', () => {
  it('classifies short vs full-length videos strictly by duration (< 10 minutes)', () => {
    expect(SHORT_VIDEO_MAX_SECONDS).toBe(600);
    expect(isDurationShortVideo(shortLandscapeVideo)).toBe(true);
    expect(isFullLengthVideo(shortLandscapeVideo)).toBe(false);
    expect(isDurationShortVideo({ mime_type: 'video/mp4', duration_seconds: 599 })).toBe(true);
    expect(isDurationShortVideo({ mime_type: 'video/mp4', duration_seconds: 600 })).toBe(false);
    expect(isFullLengthVideo({ mime_type: 'video/mp4', duration_seconds: 600 })).toBe(true);
    expect(isFullLengthVideo(fullVideo)).toBe(true);
    expect(isDurationShortVideo(audioMedia)).toBe(false);
  });

  it('resolves kind, labels, tags, and composer choices', () => {
    const shiurPost: PostRecord = { _id: 'p1', content_kind: 'shiur', tags: ['music'], created_at: '' };
    const musicPost: PostRecord = { _id: 'p2', content_kind: 'music', created_at: '' };
    const generalPost: PostRecord = { _id: 'p3', content_kind: 'general', created_at: '' };
    expect(resolveContentKind(shiurPost)).toBe('shiur');
    expect(audioCardLabel(shiurPost)).toBe('Shiur');
    expect(audioKindTag(shiurPost)).toBe('#shiur');
    expect(listeningTag(shiurPost)).toBe('shiur');
    expect(listeningPath('shiur')).toBe('/shiurim');
    expect(audioCardLabel(musicPost)).toBe('Music');
    expect(audioKindTag(musicPost)).toBe('#music');
    expect(audioKindTag(generalPost)).toBeUndefined();
    expect(composerKindChoices('audio').map((c) => c.value)).toEqual(['shiur', 'music']);
    expect(composerKindChoices('video').map((c) => c.value)).toEqual(['shiur', 'general']);
  });

  it('accepts landscape <10m clips on tunedShort when torah profile is enabled', () => {
    vi.stubEnv('VITE_CONTENT_PROFILE', 'torah');
    expect(isTorahProfile()).toBe(true);
    const clipPost: PostRecord = {
      _id: 'clip-1',
      created_at: '',
      tags: ['shiur'],
      content_kind: 'shiur',
      media_refs: [{
        doc_id: 'm-clip',
        read_url: 'https://cdn.example/clip.mp4',
        mime_type: 'video/mp4',
        width: 640,
        height: 360,
        duration_seconds: 120,
      }],
    };
    expect(tunedShort(clipPost)?.media.url).toBe('https://cdn.example/clip.mp4');
    const longPost: PostRecord = {
      ...clipPost,
      media_refs: [{
        doc_id: 'm-long',
        read_url: 'https://cdn.example/long.mp4',
        mime_type: 'video/mp4',
        width: 640,
        height: 360,
        duration_seconds: 600,
      }],
    };
    expect(tunedShort(longPost)).toBeNull();
  });

  it('places shiur audio, full video, and short video in shiurim while keeping music separate', () => {
    const shiurAudio: PostRecord = {
      _id: 'sa',
      content_kind: 'shiur',
      tags: ['shiur', 'music'],
      media_refs: ['m-audio'],
      avatar_url: 'https://cdn.example/sperling.jpg',
      created_at: '',
    };
    const shiurShort: PostRecord = { _id: 'ss', content_kind: 'shiur', tags: ['shiur'], media_refs: ['m-short-vid'], created_at: '' };
    const shiurFull: PostRecord = { _id: 'sf', content_kind: 'shiur', tags: ['shiur'], media_refs: ['m-full-vid'], created_at: '' };
    const kidsVideo: PostRecord = { _id: 'kv', content_kind: 'general', tags: ['music'], media_refs: ['m-short-vid'], created_at: '' };
    expect(musicTrackFromPost(shiurAudio, [audioMedia], 'shiur')?.artworkUrl).toBe('https://cdn.example/sperling.jpg');
    expect(musicTrackFromPost(shiurShort, [shortLandscapeVideo], 'shiur')).not.toBeNull();
    expect(musicTrackFromPost(shiurFull, [fullVideo], 'shiur')).not.toBeNull();
    // Reclassified shiur/general posts must NEVER leak into Music.
    expect(musicTrackFromPost(shiurAudio, [audioMedia], 'music')).toBeNull();
    expect(musicTrackFromPost(kidsVideo, [shortLandscapeVideo], 'music')).toBeNull();
  });
});

describe('audio thumbnail fallback & SHIUR card rendering (Part 2)', () => {
  it('prefers own thumbnail, then supporting image, then author/group avatar, never audio URL', () => {
    const audio = { url: 'https://cdn.example/track.mp3', mime_type: 'audio/mpeg', thumbnail_url: 'https://cdn.example/track.mp3' };
    const img = { url: 'https://cdn.example/cover.jpg', mime_type: 'image/jpeg' };
    expect(audioArtwork({ ...audio, thumbnail_url: 'https://cdn.example/thumb.jpg' }, [img], 'https://cdn.example/avatar.jpg')).toBe('https://cdn.example/thumb.jpg');
    expect(audioArtwork(audio, [img], 'https://cdn.example/avatar.jpg')).toBe('https://cdn.example/cover.jpg');
    expect(audioArtwork(audio, [], 'https://cdn.example/avatar.jpg')).toBe('https://cdn.example/avatar.jpg');
    expect(audioArtwork(audio, [])).toBeUndefined();
  });

  it('renders SHIUR label, #shiur tag, and author avatar fallback on feed cards', () => {
    const post: PostRecord = {
      _id: 'sperling-dd',
      title: 'Daily Dose #2,766: Our Darkest Roads',
      content_kind: 'shiur',
      tags: ['shiur'],
      media_refs: ['m-audio'],
      group_identity: { name: 'Rabbi Meir Simcha Sperling' },
      avatar_url: 'https://cdn.example/sperling.jpg',
      created_at: '',
    };
    render(
      <MemoryRouter>
        <MusicProvider sessionKey="anon">
          <MusicFeedMedia post={post} media={[audioMedia]}>
            <span>inline fallback</span>
          </MusicFeedMedia>
        </MusicProvider>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('music-feed-label')).toHaveTextContent('Shiur');
    expect(screen.getByTestId('music-feed-tag')).toHaveTextContent('#shiur');
    expect(screen.getByRole('button', { name: 'Play shiur' })).toBeInTheDocument();
    expect(screen.getByTestId('music-feed-media').querySelector('img')).toHaveAttribute('src', 'https://cdn.example/sperling.jpg');
  });
});
