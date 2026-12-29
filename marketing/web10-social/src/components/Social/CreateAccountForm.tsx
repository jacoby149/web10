import { useId, useRef, useState, type FormEvent } from 'react';
import { ImagePlus } from 'lucide-react';
import { createLocalAccount } from '@/data/identityGrant';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';

const USERNAME = /^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/;
const field = 'mt-1 min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** One ordinary account, made by the operator. No code is sent to anyone. */
export default function CreateAccountForm({ onCreated, onCancel }: { onCreated: (username: string) => void; onCancel: () => void }) {
  const id = useId();
  const file = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<{ file: File; url: string }>();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const text = (key: string) => String(data.get(key) || '').trim();
    const username = text('username').toLowerCase();
    if (!USERNAME.test(username)) { setError('Use 1 to 30 letters, numbers or hyphens. A hyphen cannot be first or last.'); return; }
    if (!text('password')) { setError('Set a password for this account.'); return; }
    setBusy(true);
    setError('');
    console.log('[social-identity] account creation started');
    try {
      await createLocalAccount({
        username, password: String(data.get('password')), displayName: text('display_name'),
        bio: text('bio'), contact: text('contact'), photo: photo?.file,
      });
      console.log('[social-identity] account created');
      onCreated(username);
    } catch (failure) {
      console.error('[social-identity] account creation failed', { errorType: failure instanceof Error ? failure.name : 'unknown' });
      setError(failure instanceof Error && failure.message ? failure.message : 'The account could not be created. Try again.');
      setBusy(false);
    }
  }

  return <form onSubmit={submit} className="space-y-3" data-testid="create-account-form">
    <div className="flex items-center gap-3">
      <Avatar className="size-14 shrink-0" aria-hidden="true">
        {photo && <AvatarImage src={photo.url} alt="" />}
        <AvatarFallback className="bg-brand-muted text-brand-300">{name.charAt(0).toUpperCase() || '?'}</AvatarFallback>
      </Avatar>
      <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-label="Profile photo"
        onChange={(event) => {
          const next = event.target.files?.[0];
          if (!next) return;
          if (photo) URL.revokeObjectURL(photo.url);
          setPhoto({ file: next, url: URL.createObjectURL(next) });
        }} />
      <Button type="button" variant="outline" onClick={() => file.current?.click()}><ImagePlus aria-hidden="true" className="mr-2 size-4" />{photo ? 'Change photo' : 'Add photo'}</Button>
    </div>
    <label className="block text-xs text-muted-foreground" htmlFor={`${id}-name`}>Display name
      <input id={`${id}-name`} name="display_name" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} className={`${field} text-foreground`} /></label>
    <label className="block text-xs text-muted-foreground" htmlFor={`${id}-username`}>Username
      <input id={`${id}-username`} name="username" required maxLength={30} autoCapitalize="none" autoComplete="off" spellCheck={false} className={`${field} text-foreground`} /></label>
    <label className="block text-xs text-muted-foreground" htmlFor={`${id}-bio`}>Biography
      <textarea id={`${id}-bio`} name="bio" rows={3} maxLength={2000} className={`${field} py-2 text-foreground`} /></label>
    <label className="block text-xs text-muted-foreground" htmlFor={`${id}-contact`}>Email or phone (optional)
      <input id={`${id}-contact`} name="contact" maxLength={320} autoComplete="off" className={`${field} text-foreground`} /></label>
    <label className="block text-xs text-muted-foreground" htmlFor={`${id}-password`}>Password
      <input id={`${id}-password`} name="password" type="password" required autoComplete="new-password" className={`${field} text-foreground`} /></label>
    <p className="text-xs text-muted-foreground">They sign in with this password. No code or email is sent.</p>
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    <div className="flex gap-2">
      <Button type="button" variant="outline" className="flex-1" disabled={busy} onClick={onCancel}>Cancel</Button>
      <Button type="submit" className="flex-1" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</Button>
    </div>
  </form>;
}
