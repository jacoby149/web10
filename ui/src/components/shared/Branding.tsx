import { useState } from 'react';
import { useTheme } from '@/lib/theme';
import { useNodeTheme } from '@/lib/nodeTheme';

interface BrandingProps {
  I: Record<string, any>;
  // sm = compact lockup; lg = the auth-page hero mark.
  size?: 'sm' | 'lg';
  tagline?: boolean;
  hubHeader?: boolean;
}

function Branding({ I, size = 'lg', tagline = true, hubHeader = false }: BrandingProps) {
  // Defaults are the canonical theme pair; a node may configure its own via
  // GET /theme (saved in Node Settings) or build-time env vars.
  // Custom artwork can be missing on a deploy — never show a broken
  // <img>. If it fails to load, drop it and let the wordmark carry the brand
  // (design.md §1: "no broken image icons").
  const { resolved } = useTheme();
  const nodeTheme = useNodeTheme();
  const light = resolved === 'light';
  const savedLogo = light ? nodeTheme.logoLight : nodeTheme.logoDark;
  const configuredLogo = light ? I.config?.REACT_APP_LOGO_LIGHT : I.config?.REACT_APP_LOGO_DARK;
  const fallbackLogo = hubHeader ? (light ? '/keys-mark-dark.png' : '/keys-mark.png') : I.logo;
  const logo = savedLogo || configuredLogo || fallbackLogo;
  const brandLabel = nodeTheme.brandName && nodeTheme.brandName !== 'web10' ? nodeTheme.brandName : 'web10';
  const [failedLogo, setFailedLogo] = useState<string | null>(null);
  const showLogo = logo && failedLogo !== logo;

  const large = size === 'lg';
  const isCustomLogo = Boolean(savedLogo && failedLogo !== savedLogo);
  const markSize = large
    ? (isCustomLogo ? 'h-11 w-auto max-w-24' : 'h-11 w-11')
    : (isCustomLogo ? 'h-8 w-auto max-w-16' : 'h-8 w-8');
  const wordSize = large ? 'text-2xl' : 'text-lg';

  return (
    <div className={large ? 'flex flex-col items-center gap-3' : 'flex items-center gap-2.5'}>
      <div className="flex items-center gap-2.5">
        {showLogo && (
          <img
            className={`${markSize} object-contain`}
            src={logo}
            alt=""
            onError={() => setFailedLogo(logo)}
            data-testid="brand-logo"
          />
        )}
        <span className={`whitespace-nowrap font-display font-semibold tracking-tight ${hubHeader ? 'text-hub-ink' : 'text-foreground'} ${wordSize}`}>
          {brandLabel}{hubHeader && brandLabel === 'web10' && ' hub'}
        </span>
      </div>
      {tagline && large && (
        <p className="text-sm text-muted-foreground">{nodeTheme.tagline || 'Own your data. Own your audience.'}</p>
      )}
    </div>
  );
}

export default Branding;
