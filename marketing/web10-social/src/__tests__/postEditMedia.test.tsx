import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';

import { lucideMock } from './helpers/lucideMock';
vi.mock('lucide-react', () => lucideMock);

// The composer's edit mode resolves the post's media via resolveMediaRefs and
// saves via updatePost. Mock both (plus the profile/ads/settings reads the
// composer does on mount).
const { updatePost, resolveMediaRefs } = vi.hoisted(() => ({
  updatePost: vi.fn().mockResolvedValue({}),
  resolveMediaRefs: vi.fn().mockResolvedValue([]),
}));
vi.mock('@/data', async (importOriginal) => {
  const original = await importOriginal() as Record<string, unknown>;
  return {
    ...original,
    updatePost,
    resolveMediaRefs,
    createPost: vi.fn().mockResolvedValue({ _id: 'p' }),
    createRepost: vi.fn().mockResolvedValue({ _id: 'r' }),
    uploadMedia: vi.fn(),
    fanOutToFollowers: vi.fn().mockResolvedValue(undefined),
    readProfile: vi.fn().mockResolvedValue({ display_name: 'Test User' }),
    readMyAds: vi.fn().mockResolvedValue({ ads: [], albums: [] }),
  };
});
vi.mock('@/data/settings', () => ({ readSettings: vi.fn().mockResolvedValue({}) }));
vi.mock('@/data/wapi', () => ({
  getWapi: vi.fn().mockReturnValue({
    readToken: vi.fn().mockReturnValue({ provider: 'test.localhost', username: 'testuser' }),
  }),
}));

import PostComposer from '@/components/Feed/PostComposer';
import type { PostRecord, MediaRecord } from '@/data/types';

const mediaA: MediaRecord = { _id: 'media-a', url: 'https://cdn/a.jpg', thumbnail_url: 'https://cdn/a.jpg', mime_type: 'image/jpeg', width: 100, height: 100, created_at: new Date().toISOString() };
const mediaB: MediaRecord = { _id: 'media-b', url: 'https://cdn/b.jpg', thumbnail_url: 'https://cdn/b.jpg', mime_type: 'image/jpeg', width: 100, height: 100, created_at: new Date().toISOString() };

// A post with a title + two pieces of media (the owner's — editable).
const post: PostRecord = {
  _id: 'post-1',
  title: 'My headline',
  text: 'two pics',
  author_username: 'testuser',
  author_provider: 'test.localhost',
  created_at: new Date().toISOString(),
  visibility: 'public',
  media_refs: ['media-a', 'media-b'],
};

function renderEdit() {
  return render(<PostComposer editingPost={post} onPostCreated={vi.fn()} />);
}

describe('PostComposer edit mode — the ONE edit path (title + body + media remove)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resolveMediaRefs.mockResolvedValue([mediaA, mediaB]);
  });

  it('pre-fills the title (editable) and shows the media with a remove button each', async () => {
    renderEdit();
    // The title is pre-filled from the post (and is an editable input).
    const title = await screen.findByTestId('composer-title');
    expect(title).toHaveValue('My headline');
    // The media grid renders once the refs resolve, with a remove button each.
    await waitFor(() => expect(screen.getByTestId('composer-edit-remove-media-0')).toBeTruthy());
    expect(screen.getByTestId('composer-edit-remove-media-1')).toBeTruthy();
    // The submit button reads "Save" (not "Post").
    expect(screen.getByTestId('post-submit')).toHaveTextContent('Save');
  });

  it('removing a media item writes the surviving refs back on save (with the title)', async () => {
    renderEdit();
    await waitFor(() => expect(screen.getByTestId('composer-edit-remove-media-0')).toBeTruthy());
    // Drop the first media.
    fireEvent.click(screen.getByTestId('composer-edit-remove-media-0'));
    await waitFor(() => expect(screen.queryAllByTestId(/composer-edit-remove-media-/)).toHaveLength(1));
    // Save → updatePost is called with the surviving ref (media-b) + the title.
    fireEvent.click(screen.getByTestId('post-submit'));
    await waitFor(() => expect(updatePost).toHaveBeenCalled());
    const call = (updatePost as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(call[0]).toBe('post-1');
    expect(call[1].title).toBe('My headline');
    expect(call[1].media_refs).toEqual(['media-b']);
  });

  it('saving without removing media does not send media_refs (no-op)', async () => {
    renderEdit();
    await waitFor(() => expect(screen.getByTestId('composer-edit-remove-media-0')).toBeTruthy());
    // Just save — no media removed.
    fireEvent.click(screen.getByTestId('post-submit'));
    await waitFor(() => expect(updatePost).toHaveBeenCalled());
    const call = (updatePost as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(call[1].media_refs).toBeUndefined();
    expect(call[1].title).toBe('My headline');
  });

  it('retains original nonempty refs when saving before preview resolution', async () => {
    resolveMediaRefs.mockReturnValueOnce(new Promise(() => {}));
    renderEdit();
    fireEvent.change(await screen.findByTestId('composer-title'), { target: { value: 'Edited while loading' } });
    fireEvent.click(screen.getByTestId('post-submit'));
    await waitFor(() => expect(updatePost).toHaveBeenCalledOnce());
    expect(updatePost.mock.calls[0][1]).not.toHaveProperty('media_refs');
    expect(post.media_refs).toEqual(['media-a', 'media-b']);
  });

  it.each(['failed', 'empty', 'partial'])('retains original refs after %s preview resolution', async (mode) => {
    if (mode === 'failed') resolveMediaRefs.mockRejectedValueOnce(new Error('Preview unavailable'));
    else resolveMediaRefs.mockResolvedValueOnce(mode === 'partial' ? [mediaA] : []);
    renderEdit();
    const title = await screen.findByTestId('composer-title');
    if (mode === 'partial') await screen.findByTestId('composer-edit-remove-media-0');
    fireEvent.change(title, { target: { value: 'Title only' } });
    fireEvent.click(screen.getByTestId('post-submit'));
    await waitFor(() => expect(updatePost).toHaveBeenCalledOnce());
    expect(updatePost.mock.calls[0][1]).not.toHaveProperty('media_refs');
  });

  it('explicit removal retains unresolved siblings and survives failed-save retry', async () => {
    resolveMediaRefs.mockResolvedValueOnce([mediaA]);
    updatePost.mockRejectedValueOnce(new Error('Save unavailable'));
    renderEdit();
    fireEvent.click(await screen.findByTestId('composer-edit-remove-media-0'));
    fireEvent.click(screen.getByTestId('post-submit'));
    await screen.findByText('Save unavailable');
    expect(updatePost.mock.calls[0][1].media_refs).toEqual(['media-b']);
    expect(post.media_refs).toEqual(['media-a', 'media-b']);
    fireEvent.click(screen.getByTestId('post-submit'));
    await waitFor(() => expect(updatePost).toHaveBeenCalledTimes(2));
    expect(updatePost.mock.calls[1][1].media_refs).toEqual(['media-b']);
  });

  it('clearing the title saves it as undefined (the title is optional)', async () => {
    renderEdit();
    await waitFor(() => expect(screen.getByTestId('composer-edit-remove-media-0')).toBeTruthy());
    // Clear the title → the save should drop it (title is optional).
    fireEvent.change(screen.getByTestId('composer-title'), { target: { value: '' } });
    fireEvent.click(screen.getByTestId('post-submit'));
    await waitFor(() => expect(updatePost).toHaveBeenCalled());
    const call = (updatePost as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(call[1].title).toBeUndefined();
  });

  it('re-opening a markdown post shows the formatted text in the editor — never the raw `**` syntax (D85 write side)', async () => {
    // A post whose caption is markdown (the true data, written by the composer).
    const mdPost: PostRecord = {
      _id: 'post-md',
      title: 'all right',
      text: 'wow **lets** do this :)',
      author_username: 'testuser',
      author_provider: 'test.localhost',
      created_at: new Date().toISOString(),
      visibility: 'public',
    };
    render(<PostComposer editingPost={mdPost} onPostCreated={vi.fn()} />);
    const caption = await screen.findByTestId('composer-textarea');
    // The markdown is converted to the editor's HTML (a real <strong>), so the
    // user sees **lets** as bold — not the literal `**lets**` syntax.
    expect(caption.querySelector('strong')).toHaveTextContent('lets');
    expect(caption).not.toHaveTextContent('**');
  });
});

describe('PostComposer edit mode — the "mark as music" choice (music.md: a video CAN be music; an audio post can opt OUT)', () => {
  const musicAudioPost: PostRecord = {
    _id: 'post-audio',
    title: 'Late Night Loop',
    text: 'an mp3',
    author_username: 'testuser',
    author_provider: 'test.localhost',
    created_at: new Date().toISOString(),
    visibility: 'public',
    tags: ['music'],
    media_refs: ['media-music'],
  };
  const musicMedia: MediaRecord = { _id: 'media-music', url: 'https://cdn/track.mp3', mime_type: 'audio/mpeg', created_at: new Date().toISOString() };

  beforeEach(() => {
    vi.clearAllMocks();
    resolveMediaRefs.mockResolvedValue([musicMedia]);
  });

  it('an AUDIO post offers the toggle in edit mode — removing the tag opts it out of Music (saves separately from content)', async () => {
    render(<PostComposer editingPost={musicAudioPost} onPostCreated={vi.fn()} />);
    const section = await screen.findByTestId('edit-mark-as-music');
    // The post carries the tag → the control offers the REMOVAL.
    expect(section).toHaveTextContent('Remove music tag');
    fireEvent.click(screen.getByRole('button', { name: 'Remove music tag' }));
    await waitFor(() => expect(updatePost).toHaveBeenCalled());
    const call = updatePost.mock.calls[0];
    expect(call[0]).toBe('post-audio');
    expect(call[1].tags).toEqual([]); // clear the last tag rather than omitting the update
    expect(call[1].media_refs).toBeUndefined(); // the toggle never touches content
    expect(call[1].title).toBeUndefined();
  });

  it('a VIDEO post offers the toggle in edit mode — marking it opts it in to Music', async () => {
    const videoPost: PostRecord = { ...musicAudioPost, _id: 'post-video', tags: [], media_refs: ['media-video'] };
    resolveMediaRefs.mockResolvedValue([{ _id: 'media-video', url: 'https://cdn/clip.mp4', mime_type: 'video/mp4', width: 1280, height: 720, created_at: new Date().toISOString() }]);
    render(<PostComposer editingPost={videoPost} onPostCreated={vi.fn()} />);
    const section = await screen.findByTestId('edit-mark-as-music');
    expect(section).toHaveTextContent('Mark as music');
    fireEvent.click(screen.getByRole('button', { name: 'Mark as music' }));
    await waitFor(() => expect(updatePost).toHaveBeenCalled());
    expect(updatePost.mock.calls[0][1].tags).toEqual(['music']);
  });

  it('an image-only post offers no music toggle in edit mode', async () => {
    resolveMediaRefs.mockResolvedValue([mediaA, mediaB]);
    renderEdit();
    await screen.findByTestId('composer-edit-remove-media-0');
    expect(screen.queryByTestId('edit-mark-as-music')).not.toBeInTheDocument();
  });
});

describe('PostComposer edit mode — the "mark as podcast" choice (podcasts.md: an existing audio/video post can become an episode, both directions)', () => {
  const podcastAudioPost: PostRecord = {
    _id: 'post-podcast',
    title: 'Late Night Show',
    text: 'an mp3',
    author_username: 'testuser',
    author_provider: 'test.localhost',
    created_at: new Date().toISOString(),
    visibility: 'public',
    tags: ['podcast'],
    media_refs: ['media-podcast'],
  };
  const podcastMedia: MediaRecord = { _id: 'media-podcast', url: 'https://cdn/episode.mp3', mime_type: 'audio/mpeg', created_at: new Date().toISOString() };

  beforeEach(() => {
    vi.clearAllMocks();
    resolveMediaRefs.mockResolvedValue([podcastMedia]);
  });

  it('an AUDIO post tagged podcast offers the removal — saving drops only the podcast tag', async () => {
    render(<PostComposer editingPost={podcastAudioPost} onPostCreated={vi.fn()} />);
    const section = await screen.findByTestId('edit-mark-as-podcast');
    expect(section).toHaveTextContent('Remove podcast tag');
    fireEvent.click(screen.getByRole('button', { name: 'Remove podcast tag' }));
    await waitFor(() => expect(updatePost).toHaveBeenCalled());
    const call = updatePost.mock.calls[0];
    expect(call[0]).toBe('post-podcast');
    expect(call[1].tags).toEqual([]); // clear the last tag rather than omitting the update
    expect(call[1].media_refs).toBeUndefined(); // the toggle never touches content
    expect(call[1].title).toBeUndefined();
  });

  it('a MUSIC post gains the podcast tag additively — the music tag stays (the read side’s podcast precedence decides the catalog)', async () => {
    const musicPost: PostRecord = { ...podcastAudioPost, _id: 'post-music', title: 'Late Night Loop', tags: ['music'] };
    render(<PostComposer editingPost={musicPost} onPostCreated={vi.fn()} />);
    const section = await screen.findByTestId('edit-mark-as-podcast');
    expect(section).toHaveTextContent('Mark as podcast');
    fireEvent.click(screen.getByRole('button', { name: 'Mark as podcast' }));
    await waitFor(() => expect(updatePost).toHaveBeenCalled());
    expect(updatePost.mock.calls[0][1].tags).toEqual(['music', 'podcast']);
  });

  it('an image-only post offers no podcast toggle in edit mode', async () => {
    resolveMediaRefs.mockResolvedValue([mediaA, mediaB]);
    renderEdit();
    await screen.findByTestId('composer-edit-remove-media-0');
    expect(screen.queryByTestId('edit-mark-as-podcast')).not.toBeInTheDocument();
  });

  it('keeps successive tag changes together in one placement section', async () => {
    render(<PostComposer editingPost={{ ...podcastAudioPost, tags: ['short'] }} />);
    const placement = screen.getByRole('region', { name: 'Post placement' });
    expect(placement).toContainElement(await screen.findByTestId('edit-mark-as-podcast'));
    expect(placement).toContainElement(screen.getByTestId('edit-mark-as-music'));
    expect(placement).toContainElement(screen.getByTestId('edit-discover-audience'));
    fireEvent.click(screen.getByRole('button', { name: 'Mark as music' }));
    await screen.findByRole('button', { name: 'Remove music tag' });
    fireEvent.click(screen.getByRole('button', { name: 'Mark as podcast' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove music tag' }));
    await screen.findByRole('button', { name: 'Remove podcast tag' });
    expect(updatePost.mock.calls.map(call => call[1].tags)).toEqual([
      ['short', 'music'], ['short', 'music', 'podcast'],
    ]);
  });
});
