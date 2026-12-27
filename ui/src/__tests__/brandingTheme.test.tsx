import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import BrandingThemeCard from '@/components/Config/BrandingThemeCard';

describe('BrandingThemeCard (DEMO1 / theme editor)', () => {
  it('updates brand name, logos, colors, fonts and resets to defaults', () => {
    const updates: Record<string, unknown> = {};
    const updateField = vi.fn((key: string, value: unknown) => {
      updates[key] = value;
    });

    render(
      <BrandingThemeCard
        config={{
          brand_text: 'web10',
          logo_light: '',
          logo_dark: '',
          theme_light: {},
          theme_dark: {},
          theme_fonts: {},
        }}
        updateField={updateField}
      />,
    );

    fireEvent.change(screen.getByTestId('config-brand-text'), { target: { value: 'TorahAnytime' } });
    expect(updates.brand_text).toBe('TorahAnytime');

    fireEvent.change(screen.getByTestId('config-logo-light'), { target: { value: 'https://cdn.example.com/light.png' } });
    expect(updates.logo_light).toBe('https://cdn.example.com/light.png');

    fireEvent.change(screen.getByTestId('config-logo-dark'), { target: { value: 'https://cdn.example.com/dark.png' } });
    expect(updates.logo_dark).toBe('https://cdn.example.com/dark.png');

    fireEvent.change(screen.getByTestId('config-theme-light-brand'), { target: { value: '#1873E7' } });
    expect(updates.theme_light).toEqual({ brand: '#1873E7' });

    fireEvent.change(screen.getByTestId('config-theme-dark-secondary'), { target: { value: '#F48204' } });
    expect(updates.theme_dark).toEqual({ secondary: '#F48204' });

    fireEvent.change(screen.getByTestId('config-font-sans'), { target: { value: 'manrope' } });
    expect(updates.theme_fonts).toEqual({ sans: 'manrope' });

    fireEvent.click(screen.getByTestId('config-theme-reset'));
    expect(updates.brand_text).toBe('web10');
    expect(updates.logo_light).toBe('');
    expect(updates.logo_dark).toBe('');
    expect(updates.theme_light).toEqual({});
    expect(updates.theme_dark).toEqual({});
    expect(updates.theme_fonts).toEqual({});
  });
});
