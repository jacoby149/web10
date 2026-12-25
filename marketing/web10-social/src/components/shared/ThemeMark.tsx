import { useState } from 'react';
import { useNodeTheme } from '@/lib/nodeTheme';

/** Dark ink on light surfaces, white ink on dark. Falls back to the default keys mark on error. */
export function ThemeMark({ className }: { className: string }) {
  const { logoDark, logoLight } = useNodeTheme();
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const darkSrc = logoDark && !failed[logoDark] ? logoDark : '/keys-mark.png';
  const lightSrc = logoLight && !failed[logoLight] ? logoLight : '/keys-mark-dark.png';
  const hasCustomDark = darkSrc !== '/keys-mark.png';
  const hasCustomLight = lightSrc !== '/keys-mark-dark.png';
  const wrapperClass = hasCustomDark || hasCustomLight ? 'inline-flex h-6 min-[360px]:h-7 md:h-8 w-auto max-w-16 shrink-0 items-center' : `inline-flex shrink-0 ${className}`;
  return <span className={wrapperClass} aria-hidden="true" data-testid="theme-key-mark">
    <img src={darkSrc} alt="" onError={() => { if (darkSrc !== '/keys-mark.png') setFailed(f => ({ ...f, [darkSrc]: true })); }} className={`hidden h-full ${hasCustomDark ? 'w-auto max-w-full' : 'w-full'} object-contain dark:block`} data-brand-variant="white" />
    <img src={lightSrc} alt="" onError={() => { if (lightSrc !== '/keys-mark-dark.png') setFailed(f => ({ ...f, [lightSrc]: true })); }} className={`h-full ${hasCustomLight ? 'w-auto max-w-full' : 'w-full'} object-contain dark:hidden`} data-brand-variant="dark" />
  </span>;
}

/** Join illustration, not part of the Social brand lockup. */
export function SocialConversationIllustration() {
  return <img src="/social-conversation-pair-blue.png" alt="" className="size-16 shrink-0 rounded-sm object-contain" data-testid="social-conversation-illustration" />;
}

/** The same bundled icon used by the manifest, for the in-app install prompt. */
export function SocialAppIcon() {
  return <img src="/logo192.png" alt="" width={48} height={48} className="h-12 w-12 shrink-0 rounded-lg" />;
}
