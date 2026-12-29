import React from 'react';
import { Palette, RotateCcw } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const COLOR_FIELDS: ReadonlyArray<{ key: string; label: string; lightPlaceholder: string; darkPlaceholder: string }> = [
  { key: 'brand', label: 'Primary / Brand', lightPlaceholder: '#0467F2', darkPlaceholder: '#0467F2' },
  { key: 'secondary', label: 'Secondary Accent', lightPlaceholder: '#F48204', darkPlaceholder: '#F48204' },
  { key: 'background', label: 'Page Background', lightPlaceholder: '#FAFAFA', darkPlaceholder: '#09090B' },
  { key: 'surface', label: 'Card / Surface', lightPlaceholder: '#FFFFFF', darkPlaceholder: '#111113' },
  { key: 'elevated', label: 'Elevated Surface', lightPlaceholder: '#F4F4F5', darkPlaceholder: '#18181B' },
  { key: 'border', label: 'Border', lightPlaceholder: '#D4D4D8', darkPlaceholder: '#27272A' },
  { key: 'foreground', label: 'Primary Text', lightPlaceholder: '#18181B', darkPlaceholder: '#FAFAFA' },
  { key: 'muted_foreground', label: 'Muted Text', lightPlaceholder: '#52525B', darkPlaceholder: '#A1A1AA' },
];

const FONT_OPTIONS = [
  { value: '', label: 'Default' },
  { value: 'inter', label: 'Inter' },
  { value: 'space-grotesk', label: 'Space Grotesk' },
  { value: 'manrope', label: 'Manrope' },
  { value: 'playfair-display', label: 'Playfair Display' },
  { value: 'system', label: 'System UI' },
];

const NAV_LABEL_FIELDS: ReadonlyArray<{ key: string; label: string; placeholder: string }> = [
  { key: 'people', label: 'People tab', placeholder: 'People' },
  { key: 'posts', label: 'Posts tab', placeholder: 'Posts' },
  { key: 'video', label: 'Video tab', placeholder: 'Video' },
  { key: 'shorts', label: 'Shorts tab', placeholder: 'Shorts' },
  { key: 'music', label: 'Music tab', placeholder: 'Music' },
  { key: 'shiurim', label: 'Shiurim tab', placeholder: 'Shiurim' },
  { key: 'podcasts', label: 'Podcasts tab', placeholder: 'Podcasts' },
];

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

function LogoPreview({ url, mode }: { url: string; mode: 'light' | 'dark' }) {
  const [failed, setFailed] = React.useState<string | null>(null);
  if (!url || failed === url) return null;
  return (
    <div
      className={`mt-2 inline-flex h-12 items-center rounded border border-border px-3 ${
        mode === 'light' ? 'bg-white' : 'bg-zinc-950'
      }`}
    >
      <img
        src={url}
        alt={`${mode} mode logo preview`}
        className="max-h-8 max-w-36 object-contain"
        onError={() => setFailed(url)}
      />
    </div>
  );
}

function PaletteEditor({
  mode,
  values,
  onChange,
}: {
  mode: 'light' | 'dark';
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
}) {
  return (
    <div className="space-y-3" data-testid={`theme-palette-${mode}`}>
      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {mode === 'light' ? 'Light mode colors' : 'Dark mode colors'}
      </h4>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {COLOR_FIELDS.map(({ key, label, lightPlaceholder, darkPlaceholder }) => {
          const placeholder = mode === 'light' ? lightPlaceholder : darkPlaceholder;
          const current = values[key] || '';
          const pickerValue = HEX_RE.test(current) ? current : placeholder;
          return (
            <div key={key} className="space-y-1">
              <Label className="text-xs text-muted-foreground" htmlFor={`theme-${mode}-${key}`}>
                {label}
              </Label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label={`${mode} ${label} color picker`}
                  value={pickerValue}
                  onChange={e => onChange(key, e.target.value.toUpperCase())}
                  className="h-9 w-10 shrink-0 cursor-pointer rounded border border-input bg-transparent p-0.5"
                />
                <Input
                  id={`theme-${mode}-${key}`}
                  value={current}
                  placeholder={placeholder}
                  onChange={e => onChange(key, e.target.value.trim())}
                  className="font-mono text-xs"
                  data-testid={`config-theme-${mode}-${key}`}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function BrandingThemeCard({
  config,
  updateField,
}: {
  config: Record<string, any>;
  updateField: (key: string, value: any) => void;
}) {
  const lightPalette: Record<string, string> = config?.theme_light || {};
  const darkPalette: Record<string, string> = config?.theme_dark || {};
  const fonts: Record<string, string> = config?.theme_fonts || {};

  const setColor = (mode: 'light' | 'dark', key: string, value: string) => {
    const field = mode === 'light' ? 'theme_light' : 'theme_dark';
    const current = { ...(config?.[field] || {}) };
    if (!value) delete current[key];
    else current[key] = value;
    updateField(field, current);
  };

  const setFont = (slot: 'sans' | 'display', value: string) => {
    const current = { ...(config?.theme_fonts || {}) };
    if (!value) delete current[slot];
    else current[slot] = value;
    updateField('theme_fonts', current);
  };

  const navLabels: Record<string, string> = config?.brand_nav_labels || {};
  const setNavLabel = (key: string, value: string) => {
    const current = { ...(config?.brand_nav_labels || {}) };
    if (!value.trim()) delete current[key];
    else current[key] = value;
    updateField('brand_nav_labels', current);
  };

  const resetDefaults = () => {
    updateField('brand_text', 'web10');
    updateField('logo_light', '');
    updateField('logo_dark', '');
    updateField('brand_favicon', '');
    updateField('brand_tagline', '');
    updateField('brand_banner', '');
    updateField('brand_banner_link', '');
    updateField('brand_banner_cta', '');
    updateField('brand_nav_labels', {});
    updateField('theme_light', {});
    updateField('theme_dark', {});
    updateField('theme_fonts', {});
  };

  return (
    <Card data-testid="config-branding-card">
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2">
            <Palette className="h-4 w-4 text-brand-300" strokeWidth={1.5} />
            Branding &amp; Theme
          </CardTitle>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={resetDefaults}
            data-testid="config-theme-reset"
          >
            <RotateCcw className="mr-1.5 h-3.5 w-3.5" strokeWidth={1.5} />
            Reset defaults
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Served live via <span className="font-mono">/theme</span> and generated{' '}
          <span className="font-mono">/theme.css</span> — no rebuild needed. Leave blank
          to keep default web10 styling.
        </p>
      </CardHeader>
      <CardContent className="space-y-5">
        <div>
          <Label className="mb-1 block text-muted-foreground" htmlFor="config-brand-text">
            Brand name
          </Label>
          <Input
            id="config-brand-text"
            value={config?.brand_text || ''}
            placeholder="web10"
            onChange={e => updateField('brand_text', e.target.value)}
            data-testid="config-brand-text"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label className="mb-1 block text-muted-foreground" htmlFor="config-logo-light">
              Logo for light mode
            </Label>
            <Input
              id="config-logo-light"
              value={config?.logo_light || ''}
              placeholder="https://... or /logo-light.png"
              onChange={e => updateField('logo_light', e.target.value)}
              data-testid="config-logo-light"
            />
            <LogoPreview url={config?.logo_light || ''} mode="light" />
          </div>
          <div>
            <Label className="mb-1 block text-muted-foreground" htmlFor="config-logo-dark">
              Logo for dark mode
            </Label>
            <Input
              id="config-logo-dark"
              value={config?.logo_dark || ''}
              placeholder="https://... or /logo-dark.png"
              onChange={e => updateField('logo_dark', e.target.value)}
              data-testid="config-logo-dark"
            />
            <LogoPreview url={config?.logo_dark || ''} mode="dark" />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label className="mb-1 block text-muted-foreground" htmlFor="config-brand-favicon">
              Favicon URL
            </Label>
            <Input
              id="config-brand-favicon"
              value={config?.brand_favicon || ''}
              placeholder="https://... or /favicon.svg"
              onChange={e => updateField('brand_favicon', e.target.value)}
              data-testid="config-brand-favicon"
            />
          </div>
          <div>
            <Label className="mb-1 block text-muted-foreground" htmlFor="config-brand-tagline">
              Tagline
            </Label>
            <Input
              id="config-brand-tagline"
              value={config?.brand_tagline || ''}
              placeholder="Short description shown on sign-in prompts"
              onChange={e => updateField('brand_tagline', e.target.value)}
              data-testid="config-brand-tagline"
            />
          </div>
        </div>

        <div className="space-y-3 rounded-md border border-border bg-elevated/40 p-3">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Announcement banner (optional)
          </h4>
          <div>
            <Label className="mb-1 block text-xs text-muted-foreground" htmlFor="config-brand-banner">
              Banner message
            </Label>
            <Input
              id="config-brand-banner"
              value={config?.brand_banner || ''}
              placeholder="Leave blank to hide"
              onChange={e => updateField('brand_banner', e.target.value)}
              data-testid="config-brand-banner"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label className="mb-1 block text-xs text-muted-foreground" htmlFor="config-brand-banner-cta">
                Link text (optional)
              </Label>
              <Input
                id="config-brand-banner-cta"
                value={config?.brand_banner_cta || ''}
                placeholder="Learn more"
                onChange={e => updateField('brand_banner_cta', e.target.value)}
                data-testid="config-brand-banner-cta"
              />
            </div>
            <div>
              <Label className="mb-1 block text-xs text-muted-foreground" htmlFor="config-brand-banner-link">
                Link URL (optional)
              </Label>
              <Input
                id="config-brand-banner-link"
                value={config?.brand_banner_link || ''}
                placeholder="https://..."
                onChange={e => updateField('brand_banner_link', e.target.value)}
                data-testid="config-brand-banner-link"
              />
            </div>
          </div>
        </div>

        <div className="space-y-3">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Navigation tab labels
          </h4>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {NAV_LABEL_FIELDS.map(({ key, label, placeholder }) => (
              <div key={key}>
                <Label className="mb-1 block text-xs text-muted-foreground" htmlFor={`config-nav-${key}`}>
                  {label}
                </Label>
                <Input
                  id={`config-nav-${key}`}
                  value={navLabels[key] || ''}
                  placeholder={placeholder}
                  onChange={e => setNavLabel(key, e.target.value)}
                  data-testid={`config-nav-${key}`}
                />
              </div>
            ))}
          </div>
        </div>

        <PaletteEditor mode="light" values={lightPalette} onChange={(k, v) => setColor('light', k, v)} />
        <PaletteEditor mode="dark" values={darkPalette} onChange={(k, v) => setColor('dark', k, v)} />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label className="mb-1 block text-muted-foreground" htmlFor="config-font-sans">
              Body font
            </Label>
            <select
              id="config-font-sans"
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
              value={fonts.sans || ''}
              onChange={e => setFont('sans', e.target.value)}
              data-testid="config-font-sans"
            >
              {FONT_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
          <div>
            <Label className="mb-1 block text-muted-foreground" htmlFor="config-font-display">
              Display / heading font
            </Label>
            <select
              id="config-font-display"
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
              value={fonts.display || ''}
              onChange={e => setFont('display', e.target.value)}
              data-testid="config-font-display"
            >
              {FONT_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
