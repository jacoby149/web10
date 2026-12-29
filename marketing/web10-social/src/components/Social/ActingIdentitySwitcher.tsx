import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Pin, UserPlus, X } from 'lucide-react';
import { getV3Client } from '@/data/v3';
import { readGroupIdentity } from '@/data/groups';
import { selectActingAuthor, useActingAuthor } from '@/data/actingIdentity';
import { isAssumedAccount } from '@/lib/identityKind';
import { readAccountFaces, readActingFace, type ActingFace } from '@/data/actingFace';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import CreateAccountForm from './CreateAccountForm';
import { resolveFaceMedia, GROUP_FACE_SQL, type FaceUrls } from '@web10/discover/face';

type Identity = { id: string; name: string };

type SwitcherProps = {
  personalName?: string;
  personalAvatar?: string;
  onCreateGroup?: () => void;
  placement?: 'profile-card';
  onPickerOpenChange?: (open: boolean) => void;
};

export default function ActingIdentitySwitcher({ personalName, personalAvatar, onCreateGroup, placement, onPickerOpenChange }: SwitcherProps) {
  const selected = useActingAuthor();
  const token = getV3Client().readToken();
  const account = token ? `${token.provider}:${token.username}` : '';
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<string>();
  const [identities, setIdentities] = useState<Identity[]>([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [retry, setRetry] = useState(0);
  const [selectedFace, setSelectedFace] = useState<{ id: string; name?: string; avatarUrl?: string }>();
  const [faces, setFaces] = useState<Map<string, FaceUrls>>(new Map());
  // null = this account holds no grant, so no admin section exists for it.
  const [accounts, setAccounts] = useState<string[] | null>(null);
  const [accountFaces, setAccountFaces] = useState<Map<string, ActingFace>>(new Map());
  const [creating, setCreating] = useState(false);
  const [pins, setPins] = useState<string[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const searchId = useId();
  const activeIdentityId = useId();
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 767px)').matches);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const preferenceKey = `social:identity-preferences:${account}`;
  const profileCard = placement === 'profile-card';
  const setPickerOpen = useCallback((next: boolean) => {
    setOpen(next);
    onPickerOpenChange?.(next);
  }, [onPickerOpenChange]);
  const closePicker = useCallback(() => {
    restoreFocus.current = true;
    setPickerOpen(false);
  }, [setPickerOpen]);

  useEffect(() => {
    // More is inert while the chooser is open. Restore focus after that clears.
    if (!open && restoreFocus.current) {
      restoreFocus.current = false;
      trigger.current?.focus();
    }
  }, [open]);

  const mountPanel = (content: ReactNode) => mobile ? createPortal(profileCard ? (
    <div className="fixed inset-0 z-[60] md:hidden">
      <div aria-hidden="true" className="absolute inset-0 bg-background/80" onClick={closePicker} />
      {content}
    </div>
  ) : content, document.body) : content;

  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)');
    const update = () => setMobile(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (isAssumedAccount(selected)) {
      readActingFace(selected).then((face) => { if (!cancelled) setSelectedFace({ id: selected, ...face }); });
      return () => { cancelled = true; };
    }
    if (selected) Promise.all([
      readGroupIdentity(selected),
      resolveFaceMedia(async (sql, scope, prepare) => (await getV3Client().query(sql, { groups: scope, prepare })).rows, GROUP_FACE_SQL, [selected], 'group_id'),
    ]).then(([identity, faces]) => {
      const face = faces.get(selected);
      if (!cancelled) setSelectedFace({ id: selected, name: face?.name || identity.name, avatarUrl: face?.avatar_url });
    });
    return () => { cancelled = true; };
  }, [selected, account]);

  useEffect(() => {
    setIdentities([]);
    setAccounts(null);
    setPickerOpen(false);
    try {
      const saved = JSON.parse(sessionStorage.getItem(preferenceKey) || '{}');
      setPins(Array.isArray(saved.pins) ? saved.pins : []);
      setRecent(Array.isArray(saved.recent) ? saved.recent : []);
    } catch { setPins([]); setRecent([]); }
  }, [preferenceKey, setPickerOpen]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    // A node without this endpoint simply has no admin section.
    Promise.resolve().then(() => getV3Client().listIdentities()).then((grant) => {
      if (cancelled) return;
      console.log('[social-identity] account grant read', { granted: grant.granted, accounts: grant.accounts.length });
      setAccounts(grant.granted ? grant.accounts : null);
      if (grant.granted) readAccountFaces(grant.accounts).then((resolved) => { if (!cancelled) setAccountFaces(resolved); });
    }).catch((failure) => {
      console.warn('[social-identity] account grant unavailable', failure);
      if (!cancelled) setAccounts(null);
    });
    return () => { cancelled = true; };
  }, [open, account, retry]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    console.log('[social-identity] loading eligible identities');
    getV3Client().getMyGroups().then(async (groups) => {
      const results = await Promise.allSettled(groups.map(async (membership) => {
        const group = await getV3Client().getGroup(membership.group_id);
        const role = group.roles?.find((role) => role.name === membership.my_role);
        const perms = role?.permissions as Record<string, string[]> | undefined;
        if (!['posts', 'comments', 'reactions'].some((service) =>
          [...(perms?.['*'] || []), ...(perms?.[service] || [])].includes('create'))) return null;
        const face = await readGroupIdentity(group.group_id);
        return { id: group.group_id, name: face.name || group.group_id.split('/').pop() || 'Group' };
      }));
      const eligible = results.flatMap((result) => result.status === 'fulfilled' && result.value ? [result.value] : []);
      if (!cancelled) {
        setIdentities(eligible);
        const failed = results.filter((result) => result.status === 'rejected');
        if (failed.length) {
          console.warn('[social-identity] some identity details failed to load', failed);
          setError('Some identities could not be loaded. Retry to load missing choices.');
        }
      }
      // Resolve eligible faces in batches through the shared feed resolver.
      // A face the reader can't read is absent — the row keeps its initial.
      if (eligible.length) {
        resolveFaceMedia(async (sql, scope, prepare) => (await getV3Client().query(sql, { groups: scope, prepare })).rows, GROUP_FACE_SQL, eligible.map((identity) => identity.id), 'group_id')
          .then((resolved) => {
            if (cancelled) return;
            console.log('[social-identity] identity faces resolved', { resolved: resolved.size });
            setFaces(resolved);
          });
      } else if (!cancelled) {
        setFaces(new Map());
      }
    }).catch((error) => {
      console.warn('[social-identity] identities failed to load', error);
      if (!cancelled) setError('Identities could not be loaded. Retry to load choices.');
    }).finally(() => { if (!cancelled) setLoading(false); });
    input.current?.focus();
    function dismiss(event: MouseEvent | KeyboardEvent) {
      if (mobile && event instanceof KeyboardEvent && event.key === 'Tab') {
        const controls = panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(.sr-only), textarea');
        if (controls?.length) {
          const first = controls[0];
          const last = controls[controls.length - 1];
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }
      }
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !root.current?.contains(event.target as Node) && !panel.current?.contains(event.target as Node)) {
        console.log('[social-identity] picker dismissed without applying');
        closePicker();
      }
    }
    document.addEventListener('mousedown', dismiss);
    document.addEventListener('keydown', dismiss);
    return () => {
      cancelled = true;
      document.removeEventListener('mousedown', dismiss);
      document.removeEventListener('keydown', dismiss);
    };
  }, [open, account, mobile, retry, closePicker]);

  if (!token) return null;
  const name = selected ? identities.find((identity) => identity.id === selected)?.name || (selectedFace?.id === selected ? selectedFace.name : undefined) || selected.split('/').pop() : personalName || token.username;
  const accountName = (id: string) => accountFaces.get(id)?.name || id;
  const accountChoices = (accounts || []).filter((id) => `${accountName(id)} ${id}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => accountName(a).localeCompare(accountName(b)));
  const pendingName = identities.find((identity) => identity.id === pending)?.name || (isAssumedAccount(pending) ? accountName(pending) : pending) || token.username;
  const pendingAvailable = !pending || (isAssumedAccount(pending) ? !!accounts?.includes(pending) : !loading && identities.some((identity) => identity.id === pending));
  const choices = identities.filter((identity) => `${identity.name} ${identity.id}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => Number(pins.includes(b.id)) - Number(pins.includes(a.id)) ||
      (recent.indexOf(a.id) < 0 ? 999 : recent.indexOf(a.id)) - (recent.indexOf(b.id) < 0 ? 999 : recent.indexOf(b.id)) || a.name.localeCompare(b.name));
  function choose(id?: string) {
    selectActingAuthor(id);
    const nextRecent = id ? [id, ...recent.filter((item) => item !== id)].slice(0, 8) : recent;
    setRecent(nextRecent);
    sessionStorage.setItem(preferenceKey, JSON.stringify({ pins, recent: nextRecent }));
    closePicker();
  }
  function openPicker() {
    setPending(selected);
    setQuery('');
    setCreating(false);
    setPickerOpen(true);
    console.log('[social-identity] explicit change requested');
  }
  function togglePicker() {
    if (open) closePicker();
    else openPicker();
  }
  const avatar = selected ? (selectedFace?.id === selected ? selectedFace.avatarUrl : undefined) : personalAvatar;
  return <div ref={root} className="relative min-w-0 md:shrink-0" data-testid="acting-identity">
    <span id={activeIdentityId} className="sr-only">Current posting identity: {name}</span>
    <button ref={trigger} type="button" aria-haspopup="dialog" aria-expanded={open} aria-describedby={activeIdentityId} onClick={togglePicker}
      data-testid={profileCard ? 'change-identity-mobile' : 'acting-identity-trigger'}
      className={`flex min-h-11 w-full items-center gap-2 rounded-sm px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${profileCard ? 'hover:bg-surface' : 'hover:bg-elevated'}`}>
      <Avatar className="size-6 shrink-0" aria-hidden="true">
        {avatar && <AvatarImage src={avatar} alt="" />}
        <AvatarFallback className="bg-brand-muted text-xs text-brand-300">{name?.charAt(0).toUpperCase()}</AvatarFallback>
      </Avatar>
      <span className="flex-1 text-sm font-medium text-foreground">Change identity</span>
      <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
    </button>
    {open && mountPanel(<section ref={panel} role="dialog" aria-modal={mobile} aria-label="Choose acting identity" className="fixed inset-x-0 bottom-0 z-50 max-h-[80dvh] overflow-y-auto rounded-t-lg border border-border bg-popover p-4 shadow-lg [&_button]:min-h-11 [&_button]:min-w-11 md:max-h-[calc(100dvh-18rem)] md:absolute md:inset-x-auto md:right-0 md:bottom-auto md:top-full md:mt-2 md:w-80 md:rounded-lg" data-testid="acting-identity-panel">
      <div className="mb-3 flex items-center justify-between"><h2 className="text-base font-semibold">Acting identity</h2><Button type="button" variant="ghost" size="icon" aria-label="Close identities" onClick={() => { console.log('[social-identity] picker closed without applying'); closePicker(); }}><X className="h-4 w-4" /></Button></div>
      {creating ? <CreateAccountForm onCancel={() => setCreating(false)} onCreated={(username) => {
        setCreating(false);
        setQuery('');
        setPending(username);
        setRetry((value) => value + 1);
      }} /> : <>
      <p className="mb-3 break-words text-sm text-muted-foreground">Currently posting as <span className="font-medium text-foreground">{name}</span></p>
      <label className="block text-xs text-muted-foreground" htmlFor={searchId}>{accounts ? 'Search groups and accounts' : 'Search eligible groups'}</label>
      <input ref={input} id={searchId} value={query} onChange={(event) => setQuery(event.target.value)} className="my-2 min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
      <button type="button" data-testid="personal-identity-option" aria-pressed={!pending}
        onClick={() => { setPending(undefined); console.log('[social-identity] personal choice previewed'); }}
        className="mb-2 flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left hover:bg-elevated focus-visible:ring-2 focus-visible:ring-ring">
        <Avatar className="size-8 shrink-0" aria-hidden="true">
          {personalAvatar && <AvatarImage src={personalAvatar} alt="" />}
          <AvatarFallback className="bg-brand-muted text-brand-300">{(personalName || token.username)?.charAt(0).toUpperCase()}</AvatarFallback>
        </Avatar>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{selected ? 'Switch to personal identity' : token.username}</span>
          <span className="block truncate text-xs text-muted-foreground">{selected ? token.username : 'Personal identity'}</span>
        </span>
        {!pending && <Check aria-hidden="true" className="size-4 shrink-0 text-brand-300" />}
      </button>
      {loading && <div className="h-16 animate-pulse rounded-lg bg-muted" aria-label="Loading identities" />}
      {error && <div role="alert" className="py-3 text-sm text-danger"><p>{error}</p><Button variant="ghost" onClick={() => setRetry((value) => value + 1)}>Retry</Button></div>}
      {!loading && !error && !identities.length && !accounts ? <div className="my-3 rounded-lg border border-border bg-elevated p-3">
        <p className="text-sm font-medium text-foreground">Create a new identity!</p>
        <p className="mt-1 text-xs text-muted-foreground">Create a group in My Groups to post as it. Your personal profile is always available.</p>
        {onCreateGroup && <Button type="button" variant="outline" className="mt-3 h-11 w-full" onClick={() => { setPickerOpen(false); console.log('[social-identity] opening group creation entry'); onCreateGroup(); }}>Create a group</Button>}
      </div> : !loading && !error && !choices.length && !accounts && <p className="py-3 text-sm text-muted-foreground">No eligible groups match. Your personal identity is always available.</p>}
      {choices.map((identity) => <div key={identity.id} className="flex items-center rounded-lg hover:bg-elevated">
        <button type="button" aria-pressed={pending === identity.id} onClick={() => { setPending(identity.id); console.log('[social-identity] group choice previewed'); }} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-3 py-2 text-left focus-visible:ring-2 focus-visible:ring-ring"><Avatar className="h-8 w-8" aria-hidden="true">{faces.get(identity.id)?.avatar_url && <AvatarImage src={faces.get(identity.id)!.avatar_url!} alt="" />}<AvatarFallback className="bg-brand-muted text-brand-300">{identity.name.charAt(0).toUpperCase()}</AvatarFallback></Avatar><span className="min-w-0 flex-1"><span className="block truncate text-sm">{identity.name}</span><span className="block text-xs text-muted-foreground">{pins.includes(identity.id) ? 'Pinned' : recent.includes(identity.id) ? 'Recent' : 'Group'}</span></span>{pending === identity.id && <Check className="h-4 w-4 text-brand-300" />}</button>
        <Button variant="ghost" size="icon" aria-label={`${pins.includes(identity.id) ? 'Unpin' : 'Pin'} ${identity.name}`} aria-pressed={pins.includes(identity.id)} onClick={() => { const next = pins.includes(identity.id) ? pins.filter((id) => id !== identity.id) : [...pins, identity.id]; setPins(next); sessionStorage.setItem(preferenceKey, JSON.stringify({ pins: next, recent })); }}><Pin className="h-4 w-4" /></Button>
      </div>)}
      {accounts && <section aria-labelledby={`${searchId}-admin`} className="mt-3 border-t border-border pt-3" data-testid="admin-identities">
        <div className="flex items-center justify-between gap-2">
          <h3 id={`${searchId}-admin`} className="text-sm font-semibold text-foreground">Admin: all accounts</h3>
          <Button type="button" variant="ghost" onClick={() => setCreating(true)}><UserPlus aria-hidden="true" className="mr-2 size-4" />Create</Button>
        </div>
        <p className="mb-2 text-xs text-muted-foreground">Post, comment, react and follow as any account on this node. Your name is kept on the record.</p>
        <div className="md:max-h-64 md:overflow-y-auto">
          {accountChoices.map((id) => <button key={id} type="button" aria-pressed={pending === id} data-testid={`admin-identity-${id}`} onClick={() => setPending(id)}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left hover:bg-elevated focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
            <Avatar className="size-8 shrink-0" aria-hidden="true">{accountFaces.get(id)?.avatarUrl && <AvatarImage src={accountFaces.get(id)!.avatarUrl!} alt="" />}<AvatarFallback className="bg-brand-muted text-brand-300">{accountName(id).charAt(0).toUpperCase()}</AvatarFallback></Avatar>
            <span className="min-w-0 flex-1"><span className="block truncate text-sm text-foreground">{accountName(id)}</span><span className="block truncate text-xs text-muted-foreground">@{id}</span></span>
            {pending === id && <Check aria-hidden="true" className="size-4 shrink-0 text-brand-300" />}
          </button>)}
          {!accountChoices.length && <p className="py-3 text-sm text-muted-foreground">No accounts match.</p>}
        </div>
      </section>}
      <div className="sticky bottom-0 border-t border-border bg-popover py-3">
        <p className="mb-2 text-sm" aria-live="polite">{pending === selected ? 'Choose an identity, then confirm.' : `Switch to ${pendingName}?`}</p>
        <Button type="button" className="w-full" disabled={pending === selected || !pendingAvailable} onClick={() => choose(pending)}>Use identity</Button>
      </div>
      <p className="mt-3 border-t border-border pt-3 text-xs text-muted-foreground">Posts, comments and reactions only. Messages, billing and administration remain personal. Each action checks current permissions.</p>
      </>}
    </section>)}
  </div>;
}
