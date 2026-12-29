import { useNodeTheme } from '@/lib/nodeTheme';
import { ArrowRight } from 'lucide-react';

/** Optional node-level announcement strip. Hidden when `brand_banner` is empty. */
export function AnnouncementBanner() {
  const { banner, bannerLink, bannerCta } = useNodeTheme();
  if (!banner) return null;
  return (
    <div
      role="status"
      data-testid="node-announcement-banner"
      className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-b border-brand-secondary/25 bg-brand-secondary-muted px-4 py-2 text-center text-xs font-medium text-foreground sm:px-6 sm:text-[0.8125rem]"
    >
      <span className="min-w-0">{banner}</span>
      {bannerLink && bannerCta && (
        <a
          href={bannerLink}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center gap-1 font-semibold text-brand-secondary-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {bannerCta}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      )}
    </div>
  );
}
