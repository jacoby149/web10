import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  attachNodeThemeStylesheet,
  loadNodeTheme,
  resetNodeThemeForTests,
} from '../../../shared/appearance/nodeTheme';
import { ThemeMark } from '@/components/shared/ThemeMark';
import { SocialWordmark } from '@/components/shared/SocialWordmark';
import { AnnouncementBanner } from '@/components/shared/AnnouncementBanner';

describe('shared node theme loader and brand components', () => {
  afterEach(() => {
    resetNodeThemeForTests();
    document.querySelectorAll('link[data-w10-node-theme="true"]').forEach(el => el.remove());
    vi.unstubAllGlobals();
  });

  it('attaches one deduplicated /theme.css link and updates it on cacheBust', () => {
    attachNodeThemeStylesheet('https://api.torah.web10.app/');
    attachNodeThemeStylesheet('https://api.torah.web10.app');
    const links = document.querySelectorAll('link[data-w10-node-theme="true"]');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', 'https://api.torah.web10.app/theme.css');

    attachNodeThemeStylesheet('https://api.torah.web10.app', 123);
    expect(links[0]).toHaveAttribute('href', 'https://api.torah.web10.app/theme.css?v=123');
  });

  it('applies custom brand name and light/dark logos, falling back on broken images and unsafe URLs', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          brand_name: 'TorahAnytime',
          logo_light: 'https://cdn.example.com/ta-dark.png',
          logo_dark: 'javascript:alert(1)',
        }),
      }),
    );

    const loaded = await loadNodeTheme('https://api.torah.web10.app');
    expect(loaded.brandName).toBe('TorahAnytime');
    expect(loaded.logoLight).toBe('https://cdn.example.com/ta-dark.png');
    expect(loaded.logoDark).toBe('');

    const { container } = render(
      <>
        <ThemeMark className="h-6 w-6" />
        <SocialWordmark className="text-lg" accentClassName="text-brand" />
      </>,
    );
    expect(screen.getByTestId('social-header-wordmark')).toHaveTextContent('TorahAnytime');
    expect(screen.getByTestId('social-header-wordmark')).toHaveClass('truncate', 'min-w-0');
    const lightImg = container.querySelector('[data-brand-variant="dark"]')!;
    const darkImg = container.querySelector('[data-brand-variant="white"]')!;
    expect(lightImg).toHaveAttribute('src', 'https://cdn.example.com/ta-dark.png');
    expect(darkImg).toHaveAttribute('src', '/keys-mark.png');

    // Broken custom asset falls straight back to the canonical mark.
    fireEvent.error(lightImg);
    expect(lightImg).toHaveAttribute('src', '/keys-mark-dark.png');
  });

  it('keeps default web10 wordmark and marks when /theme fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await loadNodeTheme('https://api.example.com');
    const { container } = render(
      <>
        <ThemeMark className="h-6 w-6" />
        <SocialWordmark className="text-lg" accentClassName="text-brand" />
      </>,
    );
    expect(screen.getByTestId('social-header-wordmark')).toHaveTextContent(/^web10 social$/);
    expect(screen.getByTestId('social-header-wordmark')).not.toHaveClass('truncate');
    expect(container.querySelector('[data-brand-variant="dark"]')).toHaveAttribute('src', '/keys-mark-dark.png');
    expect(container.querySelector('[data-brand-variant="white"]')).toHaveAttribute('src', '/keys-mark.png');
  });

  it('applies favicon, tagline, banner, and nav labels cleanly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          brand_name: 'TorahAnytime',
          favicon: 'https://torah.web10.app/ta-logo.svg',
          tagline: 'Torah lectures and community.',
          banner: 'Welcome to the preview',
          banner_link: 'https://torah.web10.app/about',
          banner_cta: 'Learn more',
          nav_labels: { people: 'Speakers', video: 'Shiurim', invalid: 'Ignored' },
        }),
      }),
    );

    const loaded = await loadNodeTheme('https://api.torah.web10.app');
    expect(loaded.favicon).toBe('https://torah.web10.app/ta-logo.svg');
    expect(loaded.tagline).toBe('Torah lectures and community.');
    expect(loaded.navLabels).toEqual({ people: 'Speakers', video: 'Shiurim' });
    expect(document.querySelector('link[rel="icon"]')).toHaveAttribute('href', 'https://torah.web10.app/ta-logo.svg');

    render(<AnnouncementBanner />);
    const banner = screen.getByTestId('node-announcement-banner');
    expect(banner).toHaveTextContent('Welcome to the preview');
    expect(screen.getByRole('link', { name: 'Learn more' })).toHaveAttribute('href', 'https://torah.web10.app/about');
  });
});
