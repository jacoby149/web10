import { cn } from '@/lib/utils';
import { useNodeTheme } from '@/lib/nodeTheme';

export function SocialWordmark({ className, accentClassName }: { className: string; accentClassName: string }) {
  const { brandName } = useNodeTheme();
  const customBrand = brandName && brandName !== 'web10' ? brandName : '';
  return (
    <span data-testid="social-header-wordmark" className={cn('whitespace-nowrap font-display leading-none font-bold tracking-tight', className, customBrand && 'min-w-0 truncate leading-normal max-md:text-base min-[360px]:max-md:text-base')}>
      {customBrand ? (
        customBrand
      ) : (
        <>web<span className={accentClassName}>10</span> <span>social</span></>
      )}
    </span>
  );
}
