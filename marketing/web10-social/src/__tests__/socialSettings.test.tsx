import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { loadNodeTheme, resetNodeThemeForTests } from '../../../shared/appearance/nodeTheme';
import { getSocialSettings, installSocialSettingsCache, isSurfaceHidden, parseSocialSettings } from '@/lib/socialSettings';
import { composerKindChoices, usesContentKinds } from '@/lib/contentProfile';
import { validateMedia, validateVideoDuration } from '@/lib/mediaProcessing';
import { ContentTab } from '@/components/NodeSettings/ContentTab';

const TORAH = { surfaces: ['posts', 'video', 'shorts', 'shiurim', 'music'], kinds: ['shiur', 'music', 'general'], limits: { videoMb: 500, audioMb: 500, videoMinutes: 240 } };
const node = vi.hoisted(() => ({ config: {} as Record<string, unknown>, saved: vi.fn() }));
vi.mock('@/data/ads-catalog', () => ({ getNodeConfig: async () => node.config }));
vi.mock('@/data/moderation', () => ({ updateNodeConfig: node.saved }));

function serve(settings?: unknown) {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ app_settings: settings === undefined ? {} : { 'web10-social': settings } }) })));
  return loadNodeTheme('https://api.node.test');
}

beforeEach(() => { localStorage.clear(); resetNodeThemeForTests(); node.saved.mockReset().mockResolvedValue(undefined); node.config = {}; });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); resetNodeThemeForTests(); });

describe('operator settings', () => {
  it('leaves a node with nothing saved exactly as before', async () => {
    await serve();
    expect(getSocialSettings()).toEqual({ surfaces: ['posts', 'video', 'shorts', 'music', 'podcasts'], kinds: [], limits: TORAH.limits });
    expect(usesContentKinds()).toBe(false);
    expect(isSurfaceHidden('shiurim')).toBe(false);
  });

  it('reproduces the TorahAnytime build flag from saved settings alone', async () => {
    vi.stubEnv('VITE_CONTENT_PROFILE', 'torah');
    const flag = getSocialSettings();
    vi.unstubAllEnvs();
    await serve(TORAH);
    expect(getSocialSettings()).toEqual(flag);
    expect(composerKindChoices('video').map((choice) => choice.value)).toEqual(['shiur', 'general']);
    expect(isSurfaceHidden('podcasts')).toBe(true);
  });

  it('ignores bad values field by field and always keeps the home page', () => {
    expect(parseSocialSettings({ surfaces: ['music', 'evil', 'music'], kinds: 'shiur', limits: { videoMb: 9999, audioMb: 'x', videoMinutes: 30 } }))
      .toEqual({ surfaces: ['posts', 'music'], kinds: [], limits: { videoMb: 500, audioMb: 500, videoMinutes: 30 } });
    expect(parseSocialSettings(null).surfaces[0]).toBe('posts');
  });

  it('applies saved limits and names them in the refusal', async () => {
    await serve({ ...TORAH, limits: { videoMb: 1, audioMb: 500, videoMinutes: 90 } });
    expect(validateVideoDuration(5400)).toBeNull();
    expect(validateVideoDuration(5401)?.message).toContain('Max is 90 minutes.');
    const file = new File(['x'], 'a.mp4', { type: 'video/mp4' });
    Object.defineProperty(file, 'size', { value: 2 * 1024 * 1024 });
    expect(validateMedia(file)?.message).toContain('Max is 1 MB.');
  });

  it('paints the last known settings before the node answers', async () => {
    installSocialSettingsCache();
    await serve(TORAH);
    resetNodeThemeForTests();
    expect(getSocialSettings().surfaces).toContain('shiurim');
  });
});

describe('Content tab', () => {
  it('saves pages, order, names, kinds and limits without touching other apps', async () => {
    node.config = { app_settings: { 'another-app': { keep: 1 } }, brand_nav_labels: { people: 'Speakers' } };
    await serve();
    render(<ContentTab />);
    const row = await screen.findByTestId('surface-shiurim');
    expect(screen.getByRole('checkbox', { name: 'Show Posts' })).toBeDisabled();
    fireEvent.click(within(row).getByRole('checkbox'));
    for (let i = 0; i < 2; i++) fireEvent.click(screen.getByRole('button', { name: 'Move Shiurim up' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show Podcasts' }));
    fireEvent.change(screen.getByLabelText('Name for Posts'), { target: { value: 'Feed' } });
    expect(screen.getByRole('status')).toHaveTextContent('authors cannot mark');
    for (const name of [/^Shiur:/, /^Music:/, /^General:/]) fireEvent.click(screen.getByRole('checkbox', { name }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(node.saved).toHaveBeenCalledWith({
      app_settings: { 'another-app': { keep: 1 }, 'web10-social': TORAH },
      brand_nav_labels: { people: 'Speakers', posts: 'Feed' },
    }));
  });

  it('refuses a limit the node could not honour', async () => {
    render(<ContentTab />);
    fireEvent.change(await screen.findByLabelText('Video size (MB)'), { target: { value: '900' } });
    expect(screen.getByRole('alert')).toHaveTextContent('between 1 and 500');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});
