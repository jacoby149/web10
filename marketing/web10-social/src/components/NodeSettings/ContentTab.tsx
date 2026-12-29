import { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { toast, errorMessage } from '@/components/shared/Toast';
import { readNodeContentSettings, saveNodeContentSettings, type NodeContentSettings } from '@/data/nodeSettings';
import { KINDS, LIMIT_BOUNDS, SURFACES, type ContentKind, type Surface } from '@/lib/socialSettings';

const NAMES: Record<Surface | 'people', string> = {
  people: 'People', posts: 'Posts', video: 'Video', shorts: 'Shorts', shiurim: 'Shiurim', music: 'Music', podcasts: 'Podcasts',
};
const KIND_TEXT: Record<ContentKind, string> = {
  shiur: 'Shiur: listed on the Shiurim page',
  music: 'Music: audio listed on the Music page',
  general: 'General: video that is not a shiur',
};
const LIMIT_TEXT = { videoMb: 'Video size (MB)', audioMb: 'Audio size (MB)', videoMinutes: 'Video length (minutes)' } as const;
const check = 'size-5 shrink-0 accent-brand';

/** What this node's app shows. Saved to the node and live on the next load. */
export function ContentTab() {
  const [value, setValue] = useState<NodeContentSettings | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    readNodeContentSettings().then(setValue).catch((error) => {
      console.error('[social-settings] load failed', error);
      setFailed(true);
    });
  }, []);
  useEffect(load, [load]);

  if (failed) return <div role="alert" className="rounded-lg border border-border bg-card p-6 text-sm text-foreground">
    <p>These settings could not be loaded.</p><Button variant="outline" className="mt-3 min-h-11" onClick={load}>Try again</Button></div>;
  if (!value) return <div className="space-y-3" aria-label="Loading content settings"><Skeleton className="h-64 w-full" /><Skeleton className="h-32 w-full" /></div>;

  const rows = [...value.surfaces, ...SURFACES.filter((surface) => !value.surfaces.includes(surface))];
  const update = (next: Partial<NodeContentSettings>) => setValue({ ...value, ...next });
  const move = (surface: Surface, by: number) => {
    const surfaces = [...value.surfaces];
    const from = surfaces.indexOf(surface);
    surfaces.splice(from, 1);
    surfaces.splice(from + by, 0, surface);
    update({ surfaces });
  };
  const toggle = <T,>(list: T[], item: T, on: boolean) => on ? [...list, item] : list.filter((entry) => entry !== item);
  const setLabel = (key: string, text: string) => {
    const labels = { ...value.labels };
    if (text) labels[key] = text; else delete labels[key];
    update({ labels });
  };
  const badLimit = (Object.keys(LIMIT_BOUNDS) as (keyof typeof LIMIT_BOUNDS)[])
    .find((key) => !(value.limits[key] >= 1 && value.limits[key] <= LIMIT_BOUNDS[key]));

  async function save() {
    if (!value) return;
    setSaving(true);
    try {
      await saveNodeContentSettings(value);
      toast.success('Saved. Visitors see this the next time they open the app.');
    } catch (error) {
      console.error('[social-settings] save failed', error);
      toast.error(errorMessage(error, 'These settings could not be saved'));
    } finally { setSaving(false); }
  }

  const label = (key: Surface | 'people') => <Input aria-label={`Name for ${NAMES[key]}`} maxLength={24} placeholder={NAMES[key]}
    value={value.labels[key] || ''} onChange={(event) => setLabel(key, event.target.value)} className="min-h-11 min-w-0 flex-1" />;

  return <div className="space-y-6" data-testid="node-content-settings">
    <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="pages-title">
      <h2 id="pages-title" className="text-base font-semibold text-foreground">Pages</h2>
      <p className="mt-1 text-xs text-muted-foreground">Choose the pages, their order and their names. On phones the first four sit in the bottom bar and the rest are under More.</p>
      <ul className="mt-3 divide-y divide-border">
        {rows.map((surface) => {
          const at = value.surfaces.indexOf(surface);
          return <li key={surface} className="flex items-center gap-2 py-2" data-testid={`surface-${surface}`}>
            <input type="checkbox" className={check} aria-label={`Show ${NAMES[surface]}`} checked={at >= 0} disabled={surface === 'posts'}
              onChange={(event) => update({ surfaces: toggle(value.surfaces, surface, event.target.checked) })} />
            {label(surface)}
            <Button type="button" variant="ghost" size="icon" className="size-11" aria-label={`Move ${NAMES[surface]} up`} disabled={at < 1} onClick={() => move(surface, -1)}><ArrowUp className="size-4" /></Button>
            <Button type="button" variant="ghost" size="icon" className="size-11" aria-label={`Move ${NAMES[surface]} down`} disabled={at < 0 || at === value.surfaces.length - 1} onClick={() => move(surface, 1)}><ArrowDown className="size-4" /></Button>
          </li>;
        })}
      </ul>
      <div className="mt-2 border-t border-border pt-3"><p className="mb-1 text-xs text-muted-foreground">Name of the people directory</p><div className="flex">{label('people')}</div></div>
      <p className="mt-3 text-xs text-muted-foreground">Videos taller than they are wide go to Shorts. All others go to Video.</p>
    </section>

    <fieldset className="rounded-lg border border-border bg-card p-4">
      <legend className="sr-only">Content kinds</legend>
      <h2 className="text-base font-semibold text-foreground">Content kinds</h2>
      <p className="mt-1 text-xs text-muted-foreground">Authors pick one when they post audio or video. With none selected they are not asked, and audio is treated as music.</p>
      {KINDS.map((kind) => <label key={kind} className="mt-1 flex min-h-11 items-center gap-3 text-sm text-foreground">
        <input type="checkbox" className={check} checked={value.kinds.includes(kind)} onChange={(event) => update({ kinds: toggle(value.kinds, kind, event.target.checked) })} />{KIND_TEXT[kind]}
      </label>)}
      {value.kinds.includes('shiur') !== value.surfaces.includes('shiurim') && <p role="status" className="mt-2 text-sm text-warning">
        {value.kinds.includes('shiur') ? 'Shiurim is off, so posts marked as a shiur have no page of their own.' : 'Shiurim is on, but authors cannot mark a post as a shiur.'}</p>}
    </fieldset>

    <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="limits-title">
      <h2 id="limits-title" className="text-base font-semibold text-foreground">Upload limits</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {(Object.keys(LIMIT_TEXT) as (keyof typeof LIMIT_TEXT)[]).map((key) => <div key={key}>
          <Label htmlFor={`limit-${key}`} className="text-xs text-muted-foreground">{LIMIT_TEXT[key]}</Label>
          <Input id={`limit-${key}`} type="number" inputMode="numeric" min={1} max={LIMIT_BOUNDS[key]} className="mt-1 min-h-11" aria-invalid={badLimit === key}
            value={value.limits[key] || ''} onChange={(event) => update({ limits: { ...value.limits, [key]: Number(event.target.value) } })} />
        </div>)}
      </div>
      {badLimit && <p role="alert" className="mt-2 text-sm text-danger">{LIMIT_TEXT[badLimit]} must be between 1 and {LIMIT_BOUNDS[badLimit]}.</p>}
    </section>

    <Button type="button" className="min-h-11 w-full sm:w-auto" disabled={saving || !!badLimit} onClick={save}>{saving ? 'Saving…' : 'Save'}</Button>
  </div>;
}
