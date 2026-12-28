import { ExternalLink, HardDrive } from 'lucide-react';

const FILE_ID = /^[A-Za-z0-9_-]{8,64}$/;
const CATEGORY_PATH = /^\/(?:drive\/)?(docs?|sheets?|slides?|notes?|boards?|pdfs?|vectors?|cad|video|film|files?)\/([^/?#]+)\/?$/;

/**
 * A shared web10 Drive link, or null. Only Drive's own addresses qualify: the
 * matching page is framed, so a look-alike host must stay a plain link.
 * Accepts both categorical paths (`/docs/<id>`) and legacy `/?file=<id>` links.
 */
export function driveFile(href: string, page = typeof window === 'undefined' ? '' : window.location.hostname): { open: string; embed: string } | null {
  let url: URL;
  try { url = new URL(href); } catch { return null; }
  const local = page === 'localhost' || page.endsWith('.localhost') || page === '127.0.0.1';
  const trusted = url.protocol === 'https:'
    ? !url.port && ['drive.web10.app', 'drive.dev.web10.app'].includes(url.hostname)
    : local && url.protocol === 'http:' && url.hostname === 'drive.localhost';
  if (!trusted || url.username || url.password) return null;

  const pathMatch = CATEGORY_PATH.exec(url.pathname);
  if (pathMatch) {
    const rawId = pathMatch[2]!;
    if (!FILE_ID.test(rawId)) return null;
    const open = `${url.origin}${url.pathname.replace(/\/$/, '')}`;
    return { open, embed: `${open}?embed=1` };
  }

  const id = url.searchParams.get('file');
  if (!/^\/(drive\/)?$/.test(url.pathname) || !id || !FILE_ID.test(id)) return null;
  const open = `${url.origin}${url.pathname}?file=${id}`;
  return { open, embed: `${open}&embed=1` };
}

/** A Drive file inside a post. Drive decides whether this viewer may see it. */
export function DriveEmbed({ file }: { file: { open: string; embed: string } }) {
  const theme = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  return (
    <span className="my-2 block w-full overflow-hidden rounded-lg border border-border bg-surface" data-testid="drive-embed" onClick={(event) => event.stopPropagation()}>
      <iframe
        src={`${file.embed}&theme=${theme}`}
        title="web10 Drive file"
        loading="lazy"
        className="block h-80 w-full border-0"
        sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        allow="fullscreen"
        referrerPolicy="strict-origin-when-cross-origin"
      />
      <a href={file.open} target="_blank" rel="noopener noreferrer"
        className="flex min-h-11 items-center gap-2 border-t border-border px-3 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <HardDrive className="h-4 w-4 shrink-0 text-brand-300" aria-hidden="true" />
        Open in web10 Drive
        <ExternalLink className="ml-auto h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      </a>
    </span>
  );
}
