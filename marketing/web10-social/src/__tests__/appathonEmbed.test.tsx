import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { parseAppathonLink } from '@web10/discover/appathon-embed';
import { PostBody } from '@/components/Feed/PostBody';
import { TextWithLinks } from '@/components/Feed/LinkEmbed';
import { sharedDraftText } from '@/context/UploadContext';
import { MarkdownText } from '../../../shared/discover/src/MarkdownText';

const WORLD_URL = 'https://games.web10.app/games/web10-worlds/?join=jacob~abc12345';

describe('Appathon links in web10 Social posts', () => {
  it('parses a Web10 Worlds invite link with Shared World badge, owner chip, og-image preview, and live embed URL', () => {
    const parsed = parseAppathonLink(WORLD_URL, 'social.web10.app');
    expect(parsed).toEqual({
      key: 'games/web10-worlds',
      kind: 'games',
      slug: 'web10-worlds',
      title: 'Web10 Worlds',
      description: 'An endless world of biomes, a bag of blocks and eight wands.',
      badge: 'Shared World',
      meta: '@jacob',
      open: 'https://games.web10.app/games/web10-worlds/?join=jacob%7Eabc12345',
      embed: 'https://games.web10.app/games/web10-worlds/?join=jacob%7Eabc12345&embed=1',
      embedLabel: 'Explore live',
      previewImage: 'https://games.web10.app/games/web10-worlds/og-image.png',
    });
  });

  it('renders rich artwork preview first and swaps to a sandboxed live iframe on click', () => {
    render(<PostBody text={`Check out my world! ${WORLD_URL}`} />);
    expect(screen.getByTestId('appathon-embed')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Web10 Worlds preview artwork' })).toHaveAttribute(
      'src',
      'https://games.web10.app/games/web10-worlds/og-image.png',
    );
    expect(screen.getByText('Shared World')).toBeInTheDocument();
    expect(screen.getByText('@jacob')).toBeInTheDocument();
    expect(screen.queryByTitle('Web10 Worlds')).toBeNull();

    fireEvent.click(screen.getByTestId('appathon-embed-play'));
    const frame = screen.getByTitle('Web10 Worlds');
    expect(frame).toHaveAttribute('src', 'https://games.web10.app/games/web10-worlds/?join=jacob%7Eabc12345&embed=1');
    expect(frame.getAttribute('sandbox')).not.toContain('top-navigation');
  });

  it('works in TextWithLinks and MarkdownText full density, while keeping light density plain', () => {
    const gameUrl = 'https://games.web10.app/games/2048/?size=5';
    const { rerender } = render(<TextWithLinks text={gameUrl} />);
    expect(screen.getByTestId('appathon-embed')).toBeInTheDocument();
    expect(screen.getByText('5×5')).toBeInTheDocument();

    rerender(<MarkdownText text={gameUrl} unfurlEndpoint="https://social.web10.app/preview/unfurl" />);
    expect(screen.getByTestId('appathon-embed')).toBeInTheDocument();

    rerender(<PostBody text={gameUrl} density="light" />);
    expect(screen.queryByTestId('appathon-embed')).toBeNull();
  });

  it.each([
    'https://games.web10.app.evil.com/games/web10-worlds/',
    'https://evil.com/games/2048/',
    'http://games.web10.app/games/2048/',
    'https://games.web10.app:8443/games/2048/',
    'https://a@games.web10.app/games/2048/',
    'https://games.web10.app/games/unknown-game/',
    'https://games.web10.app/random/',
    'not-a-url',
  ])('rejects untrusted or unknown URL %s', (href) => {
    expect(parseAppathonLink(href, 'social.web10.app')).toBeNull();
  });

  it('combines optional share text and safe URL in sharedDraftText', () => {
    expect(sharedDraftText(WORLD_URL, 'Built a castle!')).toBe(`Built a castle!\n\n${WORLD_URL}`);
    expect(sharedDraftText('javascript:alert(1)', 'Just text')).toBe('Just text');
    expect(sharedDraftText(WORLD_URL, null)).toBe(WORLD_URL);
  });

  it('shows context-specific metadata for Diggity Run audiobooks, Paintball lobbies, and Fractal Maker', () => {
    const book = parseAppathonLink('https://games.web10.app/games/diggity-run/?book=meditations_0708_librivox&ch=4', 'social.web10.app');
    expect(book?.badge).toBe('Audiobook');
    expect(book?.title).toBe('Meditations · Diggity Run');
    expect(book?.meta).toBe('Ch. 4');

    const fractal = parseAppathonLink('https://games.web10.app/art/fractal-maker/?preset=snowflake&sides=6&palette=aurora', 'social.web10.app');
    expect(fractal?.badge).toBe('Fractal');
    expect(fractal?.meta).toBe('Snowflake');
    expect(fractal?.open).toContain('sides=6');

    const pb = parseAppathonLink('https://games.web10.app/games/web10-paintball/?map=courtyard&join=jacob', 'social.web10.app');
    expect(pb?.badge).toBe('Paintball Invite');
    expect(pb?.meta).toBe('@jacob');
  });

  it('supports web10 Ink, web10 Learning (home/math/reading), and legacy game aliases', () => {
    const ink = parseAppathonLink('https://ink.web10.app/?view=story&id=story12345&author=jacob', 'social.web10.app');
    expect(ink?.kind).toBe('ink');
    expect(ink?.badge).toBe('Story');
    expect(ink?.meta).toBe('@jacob');
    expect(ink?.previewImage).toBe('https://ink.web10.app/og-image.png');

    const math = parseAppathonLink('https://learning.web10.app/math/', 'social.web10.app');
    expect(math?.kind).toBe('learning');
    expect(math?.title).toBe('web10 Math');
    expect(math?.previewImage).toBe('https://learning.web10.app/math/og-image.png');

    const reading = parseAppathonLink('https://learning.web10.app/reading/', 'social.web10.app');
    expect(reading?.title).toBe('web10 Reading');
    expect(reading?.previewImage).toBe('https://learning.web10.app/reading/og-image.png');

    const legacy = parseAppathonLink('https://games.web10.app/games/dreamcast-rpg/?visit=world12345', 'social.web10.app');
    expect(legacy?.key).toBe('games/web10-quest');
    expect(legacy?.badge).toBe('Shared Quest');
    expect(legacy?.previewImage).toBe('https://games.web10.app/games/web10-quest/og-image.png');
  });
});
