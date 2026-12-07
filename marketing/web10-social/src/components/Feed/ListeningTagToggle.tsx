import { useRef, useState } from 'react';
import { Mic, Music } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { updatePost } from '@/data';
import type { ListeningTag } from '@/data/musicTrack';

/**
 * The "mark as music" / "mark as podcast" toggle in edit mode (music.md +
 * podcasts.md): a separate-save control that adds or removes that listening
 * tag on an existing post. Like the Discover audience control, it saves
 * independently from post content — toggling writes the tag via updatePost
 * without touching title/text/media.
 *
 * Tags ADD, they never displace each other: marking a music post as a podcast
 * keeps the music tag (the read side's podcast precedence puts the post in
 * Podcasts only); removing the podcast tag returns it to Music. A video CAN
 * be a podcast (opt-in), and an audio post's auto-set music tag can be
 * removed here (the choice, both directions).
 */
export function ListeningTagToggle({ docId, initialTags, authorAs, disabled, onBusyChange }: {
  docId: string;
  initialTags: string[];
  authorAs?: string;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
}) {
  const [tags, setTags] = useState(initialTags);
  const [busy, setBusy] = useState<ListeningTag | null>(null);
  const pending = useRef(false);
  const [result, setResult] = useState<{ tag: ListeningTag; saved: boolean } | null>(null);

  async function toggle(tag: ListeningTag) {
    if (disabled || pending.current) return;
    pending.current = true;
    const active = tags.includes(tag);
    setBusy(tag);
    onBusyChange(true);
    setResult(null);
    console.info(`[social] ${tag} tag mutation: started`, { target: !active });
    try {
      const newTags = active
        ? tags.filter((t) => t !== tag)
        : [...tags, tag];
      await updatePost(docId, { tags: newTags }, undefined, authorAs);
      setTags(newTags);
      setResult({ tag, saved: true });
      window.dispatchEvent(new Event('post-created'));
      console.info(`[social] ${tag} tag mutation: completed`);
    } catch {
      setResult({ tag, saved: false });
      console.error(`[social] ${tag} tag mutation: failed`);
    } finally {
      pending.current = false;
      setBusy(null);
      onBusyChange(false);
    }
  }

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {(['music', 'podcast'] as const).map(tag => {
          const active = tags.includes(tag);
          const Icon = tag === 'music' ? Music : Mic;
          return <Button key={tag} type="button" variant={active ? 'brand_subtle' : 'outline'}
            data-testid={`edit-mark-as-${tag}`} className="min-h-11 gap-2 px-3" disabled={disabled || busy !== null}
            onClick={() => void toggle(tag)}>
            <Icon className="size-4" aria-hidden="true" />
            {busy === tag ? 'Saving…' : active ? `Remove ${tag} tag` : `Mark as ${tag}`}
          </Button>;
        })}
      </div>
      {result && <p role={result.saved ? 'status' : 'alert'} className={result.saved ? 'text-xs text-muted-foreground' : 'text-xs text-danger'}>
        {result.tag === 'music' ? 'Music' : 'Podcast'} {result.saved ? 'tag saved.' : 'tag could not be saved. Try again.'}
      </p>}
    </>
  );
}
