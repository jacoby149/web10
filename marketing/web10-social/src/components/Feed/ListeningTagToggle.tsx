import { useState } from 'react';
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
export function ListeningTagToggle({ tag, docId, initialTags, authorAs, disabled, onBusyChange }: {
  tag: ListeningTag;
  docId: string;
  initialTags: string[];
  authorAs?: string;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
}) {
  const noun = tag === 'podcast' ? 'Podcast' : 'Music';
  const [active, setActive] = useState(initialTags.includes(tag));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState(false);

  async function toggle() {
    setBusy(true);
    onBusyChange(true);
    setError(false);
    setSaved(false);
    console.info(`[social] ${tag} tag mutation: started`, { docId, authorAs, target: !active });
    try {
      const newTags = active
        ? initialTags.filter((t) => t !== tag)
        : [...new Set([...initialTags, tag])];
      await updatePost(docId, { tags: newTags.length ? newTags : undefined }, undefined, authorAs);
      setActive(!active);
      setSaved(true);
      window.dispatchEvent(new Event('post-created'));
      console.info(`[social] ${tag} tag mutation: completed`);
    } catch {
      setError(true);
      console.error(`[social] ${tag} tag mutation: failed`);
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="min-h-11"
        disabled={disabled || busy}
        onClick={toggle}
      >
        {busy ? 'Saving…' : active ? `Remove ${tag} tag` : `Mark as ${tag}`}
      </Button>
      {error && <div role="alert" className="text-xs text-danger">{noun} tag could not be saved. Your post content has not been saved by this action. Try again.</div>}
      {saved && <p role="status" className="text-xs text-muted-foreground">{noun} tag saved. Post content is saved separately.</p>}
    </>
  );
}
