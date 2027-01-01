import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import {
  fetchPeoplePage,
  sortPeople,
  filterPeople,
  fetchMyFollowersCards,
  fetchMyFollowingCards,
  type PersonCard,
  type PeopleFilter,
} from '@/data';
import {
  readGroupDirectory,
  joinGroup,
  requestJoinGroup,
  getMyCommunityGroups,
  leaveGroup,
  createDraftGroup,
  getV3Client,
  type GroupDirectoryEntry,
  type V3Group,
} from '@/data';
import { followUser, unfollowUser } from '@/data';
import { toast, errorMessage } from '@/components/shared/Toast';
import {
  PersonCardRow,
  PersonCardSkeleton,
} from './DiscoverPeopleTab';
import {
  DiscoverGroupCard,
  DiscoverGroupCardSkeleton,
  MyGroupRow,
  MyGroupRowSkeleton,
  resolveGroupFaces,
  type MyGroupFace,
} from './DiscoverGroupsTab';
import {
  User,
  Hash,
  Search,
  X,
  Plus,
  Loader2,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useFeedSources } from '@/components/Feed/useFeedSources';
import { DirectoryControls, directorySort } from '@web10/discover/directory-controls';
import { useDirectoryMixer } from '@web10/discover/use-directory-mixer';
import { PersonCard as SharedPersonCard, GroupCard as SharedGroupCard } from '@web10/discover';
import type { DirectoryRead } from '@web10/discover/directory-mixer';
import { personCardKey, uniquePeople } from '@/data/people';

const LOG = (...args: unknown[]) => console.log('[social:explore-tab]', ...args);

// The page size for the paged reads (the "view more" increment).
const PAGE_SIZE = 20;

// The Profiles tab filters (the "easy filters" the operator asked for — the
// social graph, not just discovery). `all` is the bare URL (the public
// directory); `following` / `followers` are the reader's own graph; `mutuals`
// is the directory filtered to people you have in common.
const PEOPLE_FILTERS: [PeopleFilter, string][] = [
  ['all', 'All'],
  ['following', 'Following'],
  ['mutuals', 'Mutuals'],
  ['followers', 'Followers'],
];

// All composes community memberships with the public directory; Discover
// remains directory-only. Membership never requires listing or publication.
type GroupFilter = 'all' | 'mine' | 'discover';

const GROUP_FILTERS: [GroupFilter, string][] = [
  ['all', 'All'],
  ['mine', 'My Groups'],
  ['discover', 'Discover'],
];

type JoinState = 'idle' | 'joining' | 'joined' | 'requested';

// The two destinations (the People tab's tab row, the operator 05.10.2026 —
// the screenshot of the Posts screen's Discover | Following row): **Profiles**
// (individual profiles, the one-person glyph) | **Groups** (the hash glyph).
// The URL holds the active tab (?section=): bare /people = Profiles (the
// default), ?section=groups = the groups browser. The old ?show= visibility
// toggle (both / people / groups / none) retires with the mashed stream —
// tabs are one-at-a-time, so the "both hidden" state class disappears.
type ExploreSection = 'profiles' | 'groups';

function sectionFromParam(raw: string | null): ExploreSection {
  return raw === 'groups' ? 'groups' : 'profiles';
}

interface DiscoverExploreTabProps {
  /** The active query from ?q= (set by the top bar's search, which opens this tab). */
  query: string;
}

// ── The People browser (the /people destination) ─────────────────────────────
// Tabs, not a mash: the Profiles | Groups tab row (the X/Threads idiom the
// Posts screen's Discover | Following row established) holds the active
// destination in the URL (?section=). Each tab is one browser — the Profiles
// browser (the paged D0 directory + the social-graph filters) or the Groups
// browser (the paged D53 directory + the My Groups / Discover filters) — so
// each keeps its own filter chips, sort, and "View more" without two card
// types bleeding into one scroll. The top bar's search opens this tab with
// ?q= — the query chip shows + clears it on either tab. There is no search
// field of its own (search is the top bar).

export default function DiscoverExploreTab({ query }: DiscoverExploreTabProps) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // ── The active tab (?section=, deep-linkable) ──────────────────────────────
  const section: ExploreSection = useMemo(
    () => sectionFromParam(searchParams.get('section')),
    [searchParams],
  );
  // Start a browser only on its first visit; returning keeps its loaded pages.
  const [profilesActivated, setProfilesActivated] = useState(section === 'profiles');
  const [groupsActivated, setGroupsActivated] = useState(section === 'groups');
  useEffect(() => {
    if (section === 'profiles') setProfilesActivated(true);
    else setGroupsActivated(true);
  }, [section]);
  const setSection = useCallback(
    (next: ExploreSection) => {
      const params = new URLSearchParams(searchParams);
      if (next === 'profiles') params.delete('section');
      else params.set('section', next);
      setSearchParams(params);
      LOG('section —', next);
    },
    [searchParams, setSearchParams],
  );

  // ── Profiles filter (?personFilter=, deep-linkable) ────────────────────────
  const personFilter: PeopleFilter = useMemo(() => {
    const raw = searchParams.get('personFilter');
    return raw === 'following' || raw === 'mutuals' || raw === 'followers' ? raw : 'all';
  }, [searchParams]);
  const setPersonFilter = useCallback(
    (next: PeopleFilter) => {
      const params = new URLSearchParams(searchParams);
      if (next === 'all') params.delete('personFilter');
      else params.set('personFilter', next);
      setSearchParams(params);
      LOG('personFilter —', next);
    },
    [searchParams, setSearchParams],
  );

  // ── Groups filter (?groupFilter=, deep-linkable) ───────────────────────────
  const groupFilter: GroupFilter = useMemo(() => {
    const raw = searchParams.get('groupFilter');
    return raw === 'mine' || raw === 'discover' ? raw : 'all';
  }, [searchParams]);
  const setGroupFilter = useCallback(
    (next: GroupFilter) => {
      const params = new URLSearchParams(searchParams);
      if (next === 'all') params.delete('groupFilter');
      else params.set('groupFilter', next);
      setSearchParams(params);
      LOG('groupFilter —', next);
    },
    [searchParams, setSearchParams],
  );

  const sort = directorySort(searchParams, 'profiles');
  const groupSort = directorySort(searchParams, 'groups');
  const sourceControl = useFeedSources();
  const [followOverrides, setFollowOverrides] = useState<Record<string, boolean>>({});
  useEffect(() => { setFollowOverrides({}); }, [sourceControl.scope]);
  const approvedSources = sourceControl.ready ? sourceControl.sources.filter(row => sourceControl.approved.has(row.origin)) : [];
  const mixing = sourceControl.ready && (approvedSources.length !== 1 || approvedSources[0]?.origin !== sourceControl.home || approvedSources[0]?.weight === 0);
  const directoryView = section === 'profiles' ? personFilter === 'all' || personFilter === 'mutuals' : groupFilter !== 'mine';
  const homeDirectoryRead: DirectoryRead = async (kind, order, limit, offset) => {
    if (kind === 'profiles') {
      const result = await fetchPeoplePage({ limit, offset, sort: order });
      return { people: result.people, groups: [] };
    }
    const entries = await readGroupDirectory(limit, offset, order);
    const faces = await resolveGroupFaces(entries.map((entry) => entry.group_id));
    const groups = entries.map((entry) => ({ ...entry, face: faces[entry.group_id] ?? {} }));
    return { people: [], groups };
  };
  const mixed = useDirectoryMixer({ enabled: mixing && directoryView, sources: approvedSources, home: sourceControl.home,
    credential: sourceControl.credential, scope: sourceControl.scope, kind: section, sort: section === 'profiles' ? sort : groupSort,
    homeRead: homeDirectoryRead, isCurrent: sourceControl.live });

  // ── Profiles (the D0 public directory, paged) ──────────────────────────────
  const [people, setPeople] = useState<PersonCard[]>([]);
  const [peopleLoading, setPeopleLoading] = useState(true);
  const [peopleLoadingMore, setPeopleLoadingMore] = useState(false);
  const [peopleError, setPeopleError] = useState(false);
  const [peopleHasMore, setPeopleHasMore] = useState(false);
  const [peopleFollowLoading, setPeopleFollowLoading] = useState<Record<string, boolean>>({});
  const peopleNextOffsetRef = useRef(0);
  const peopleFirstPageCountRef = useRef<number | null>(null);
  const peopleGenerationRef = useRef(0);
  useEffect(() => () => { peopleGenerationRef.current += 1; }, []);

  const loadPeoplePage = useCallback(async (offset: number, append: boolean) => {
    if (mixing) return;
    const generation = append ? peopleGenerationRef.current : ++peopleGenerationRef.current;
    let painted = false;
    const publish = ({ people: page, hasMore }: { people: PersonCard[]; hasMore: boolean }) => {
      if (generation !== peopleGenerationRef.current) return;
      if (!painted) {
        if (!append) peopleFirstPageCountRef.current = page.length;
        peopleNextOffsetRef.current = offset + page.length;
        setPeople((prev) => {
          if (!append) return uniquePeople(page);
          const existing = new Map(prev.map(person => [personCardKey(person), person]));
          const incoming = page.map(person => {
            const previous = existing.get(personCardKey(person));
            return previous?.follow_pending === false ? { ...person, is_following: previous.is_following } : person;
          });
          return uniquePeople([...prev, ...incoming]);
        });
        setPeopleHasMore(hasMore);
        setPeopleLoading(false);
        setPeopleLoadingMore(false);
        painted = true;
        LOG('loadPeoplePage — base painted, offset:', offset);
      } else {
        const updates = new Map(page.map((p) => [personCardKey(p), p]));
        setPeople((prev) => prev.map((p) => {
          const update = updates.get(personCardKey(p));
          if (!update) return p;
          // Once follow state is known, only a user action changes it. Late face
          // or mutual snapshots must not undo a follow/unfollow performed here.
          return { ...update, is_following: p.follow_pending === false ? p.is_following : update.is_following };
        }));
      }
    };
    if (append) setPeopleLoadingMore(true);
    else {
      setPeopleLoading(true);
      setPeopleError(false);
    }
    LOG('loadPeoplePage — offset:', offset, 'append:', append);
    try {
      const result = await fetchPeoplePage({ limit: PAGE_SIZE, offset, sort, ...(query.trim() ? { q: query } : {}), onProgress: publish });
      publish(result);
    } catch (e) {
      LOG('loadPeoplePage — failed:', e);
      if (generation === peopleGenerationRef.current && !append && !painted) setPeopleError(true);
    } finally {
      if (generation === peopleGenerationRef.current && !painted) {
        setPeopleLoading(false);
        setPeopleLoadingMore(false);
      }
    }
  }, [mixing, sort, query]);

  useEffect(() => {
    if (!profilesActivated) return;
    loadPeoplePage(0, false);
    return () => { peopleGenerationRef.current += 1; };
  }, [loadPeoplePage, profilesActivated]);

  // ── Profiles: own-graph filters (Following / Followers) ────────────────────
  // `mutuals` reuses the directory (filtered to mutuals > 0) — no separate
  // read. `following` + `followers` are the reader's own graph (the directory
  // can't express them), so they're separate reads, cached once loaded.
  const [myFollowing, setMyFollowing] = useState<PersonCard[] | null>(null);
  const [myFollowers, setMyFollowers] = useState<PersonCard[] | null>(null);
  const [graphLoading, setGraphLoading] = useState(false);

  useEffect(() => {
    if (!profilesActivated) return;
    if ((personFilter !== 'following' && personFilter !== 'followers') ||
      (personFilter === 'following' && myFollowing) ||
      (personFilter === 'followers' && myFollowers)) {
      setGraphLoading(false);
      return;
    }
    let cancelled = false;
    setGraphLoading(true);
    LOG('load graph —', personFilter);
    (async () => {
      try {
        if (personFilter === 'following') {
          const cards = await fetchMyFollowingCards();
          if (!cancelled) setMyFollowing(uniquePeople(cards));
        } else {
          const cards = await fetchMyFollowersCards();
          if (!cancelled) setMyFollowers(uniquePeople(cards));
        }
      } catch (e) {
        LOG('load graph — failed:', e);
        if (!cancelled) setMyFollowing(personFilter === 'following' ? [] : myFollowing);
        if (!cancelled) setMyFollowers(personFilter === 'followers' ? [] : myFollowers);
      } finally {
        if (!cancelled) setGraphLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [personFilter, profilesActivated]);

  const handlePeopleFollow = useCallback(async (person: PersonCard) => {
    setPeopleFollowLoading((prev) => ({ ...prev, [person.username]: true }));
    try {
      await followUser(person.username, person.provider);
      setFollowOverrides(previous => ({ ...previous, [person.username]: true }));
      const flip = (list: PersonCard[]) =>
        list.map((p) => (p.username === person.username ? { ...p, is_following: true } : p));
      setPeople((prev) => flip(prev));
      setMyFollowing((prev) => (prev ? flip(prev) : prev));
      setMyFollowers((prev) => (prev ? flip(prev) : prev));
    } catch (e) {
      toast.error(errorMessage(e, `Could not follow ${person.username}.`));
    } finally {
      setPeopleFollowLoading((prev) => ({ ...prev, [person.username]: false }));
    }
  }, []);

  const handlePeopleUnfollow = useCallback(async (person: PersonCard) => {
    setPeopleFollowLoading((prev) => ({ ...prev, [person.username]: true }));
    try {
      await unfollowUser(person.username, person.provider);
      setFollowOverrides(previous => ({ ...previous, [person.username]: false }));
      const flip = (list: PersonCard[]) =>
        list.map((p) => (p.username === person.username ? { ...p, is_following: false } : p));
      setPeople((prev) => flip(prev));
      setMyFollowing((prev) => (prev ? flip(prev) : prev));
      setMyFollowers((prev) => (prev ? flip(prev) : prev));
    } catch (e) {
      toast.error(errorMessage(e, `Could not unfollow ${person.username}.`));
    } finally {
      setPeopleFollowLoading((prev) => ({ ...prev, [person.username]: false }));
    }
  }, []);

  const openProfile = useCallback((person: PersonCard) => {
    navigate(`/u/${person.username}`, { state: { provider: person.provider } });
  }, [navigate]);

  // ── Groups (the D53 public directory, paged) ───────────────────────────────
  const [groups, setGroups] = useState<GroupDirectoryEntry[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(true);
  const [groupsLoadingMore, setGroupsLoadingMore] = useState(false);
  const [groupsError, setGroupsError] = useState(false);
  const [groupsHasMore, setGroupsHasMore] = useState(false);
  const [joinStates, setJoinStates] = useState<Record<string, JoinState>>({});
  const [groupFaces, setGroupFaces] = useState<Record<string, MyGroupFace>>({});
  const groupsNextOffsetRef = useRef(0);
  const groupGeneration = useRef(0);

  const loadGroupsPage = useCallback(async (offset: number, append: boolean) => {
    if (mixing) return;
    const generation = append ? groupGeneration.current : ++groupGeneration.current;
    if (append) setGroupsLoadingMore(true);
    else {
      setGroupsLoading(true);
      setGroupsError(false);
    }
    LOG('loadPage — offset:', offset, 'append:', append);
    try {
      // The node searches names and owners. A group's title lives with the app, so the
      // ordinary page is still read and filtered by title here.
      const [page, named] = await Promise.all([
        readGroupDirectory(PAGE_SIZE, offset, groupSort),
        query.trim() && !append ? readGroupDirectory(PAGE_SIZE, 0, groupSort, query) : [],
      ]);
      if (generation !== groupGeneration.current) return;
      LOG('loadPage — got', page.length, 'group(s)');
      groupsNextOffsetRef.current = offset + page.length;
      setGroups((prev) => (append ? [...prev, ...page] : [...new Map([...named, ...page].map((g) => [g.group_id, g])).values()]));
      setGroupsHasMore(page.length === PAGE_SIZE);
    } catch (e) {
      LOG('loadPage — failed:', e);
      if (generation === groupGeneration.current && !append) setGroupsError(true);
    } finally {
      if (generation === groupGeneration.current) { setGroupsLoading(false); setGroupsLoadingMore(false); }
    }
  }, [mixing, groupSort, query]);

  useEffect(() => {
    if (!groupsActivated) return;
    loadGroupsPage(0, false);
    return () => { groupGeneration.current += 1; };
  }, [loadGroupsPage, groupsActivated]);

  // Resolve each group's face (banner + avatar) so the card matches the
  // directory card shape. A per-group failure just leaves that card
  // faceless (the gradient fallback).
  useEffect(() => {
    if (groups.length === 0) return;
    let cancelled = false;
    (async () => {
      const missing = groups.filter((g) => !(g.group_id in groupFaces));
      if (missing.length === 0) return;
      const ids = missing.map((g) => g.group_id);
      const faces = await resolveGroupFaces(ids);
      if (cancelled) return;
      setGroupFaces((prev) => ({
        ...prev,
        ...Object.fromEntries(ids.map((id) => [id, faces[id] ?? {}])),
      }));
    })();
    return () => { cancelled = true; };
  }, [groups, groupFaces]);

  const handleGroupJoin = useCallback(async (entry: GroupDirectoryEntry) => {
    if (entry.join_policy === 'invite_only') return;
    setJoinStates((prev) => ({ ...prev, [entry.group_id]: 'joining' }));
    try {
      if (entry.join_policy === 'request') {
        LOG('request join —', entry.group_id);
        await requestJoinGroup(entry.group_id);
        setJoinStates((prev) => ({ ...prev, [entry.group_id]: 'requested' }));
      } else {
        LOG('join —', entry.group_id);
        await joinGroup(entry.group_id);
        setJoinStates((prev) => ({ ...prev, [entry.group_id]: 'joined' }));
      }
    } catch (e) {
      LOG('join — failed:', e);
      toast.error(errorMessage(e, 'Could not join the group.'));
      setJoinStates((prev) => ({ ...prev, [entry.group_id]: 'idle' }));
    }
  }, []);

  const openGroup = useCallback((entry: GroupDirectoryEntry) => {
    navigate(`/groups/${encodeURIComponent(entry.group_id)}`);
  }, [navigate]);

  // ── Groups: My Groups (the groups you're a member of, the "mine" filter) ──
  const [myGroups, setMyGroups] = useState<V3Group[]>([]);
  const [myGroupsLoading, setMyGroupsLoading] = useState(false);
  const [myGroupsError, setMyGroupsError] = useState(false);
  const [myGroupsAttempt, setMyGroupsAttempt] = useState(0);
  const [leavingGroups, setLeavingGroups] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!groupsActivated) return;
    let cancelled = false;
    setMyGroupsLoading(true);
    setMyGroupsError(false);
    LOG('loadMyGroups — start');
    (async () => {
      try {
        const gs = await getMyCommunityGroups();
        if (cancelled) return;
        LOG('loadMyGroups — got', gs.length, 'group(s)');
        setMyGroups([...new Map(gs.map((g) => [g.group_id, g])).values()]);
        setMyGroupsLoading(false);
        LOG('loadMyGroups — base painted; resolving faces in one batch');
        try {
          const ids = gs.map((g) => g.group_id);
          const faces = await resolveGroupFaces(ids);
          if (!cancelled) {
            setGroupFaces((prev) => ({
              ...prev,
              ...Object.fromEntries(ids.map((id) => [id, faces[id] ?? {}])),
            }));
          }
        } catch (e) {
          LOG('loadMyGroups — face batch failed; retaining base rows:', e);
        }
        LOG('loadMyGroups — faces settled');
      } catch {
        LOG('loadMyGroups — failed');
        if (!cancelled) setMyGroupsError(true);
      } finally {
        if (!cancelled) setMyGroupsLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [myGroupsAttempt, groupsActivated]);

  const handleLeaveGroup = useCallback(async (groupId: string) => {
    setLeavingGroups((prev) => ({ ...prev, [groupId]: true }));
    try {
      LOG('leave —', groupId);
      await leaveGroup(groupId);
      setMyGroups((prev) => prev.filter((g) => g.group_id !== groupId));
    } catch (e) {
      LOG('leave — failed:', e);
      toast.error(errorMessage(e, 'Could not leave the group.'));
    } finally {
      setLeavingGroups((prev) => ({ ...prev, [groupId]: false }));
    }
  }, []);

  // ── New group (the create entry — the same flow as the /groups screen) ─────
  // The People tab is the groups browser's home (discover-reorg D3: /groups
  // redirects here), so the create entry lives in the Groups tab header —
  // the same "New group" button the old Groups screen carried.
  const [creating, setCreating] = useState(false);
  const handleNewGroup = useCallback(async () => {
    if (creating) return;
    setCreating(true);
    LOG('new group — creating draft');
    try {
      const username = getV3Client().readToken()?.username || '';
      const groupId = await createDraftGroup(username);
      LOG('new group — draft created, opening edit mode', groupId);
      navigate(`/groups/${encodeURIComponent(groupId)}?edit=1`);
    } catch (e) {
      LOG('new group — failed:', e);
      toast.error(errorMessage(e, 'Could not create the group. Try again.'));
      setCreating(false);
    }
  }, [creating, navigate]);

  // ── The active ?q= filter (from the top bar's search) ─────────────────────
  const clearQuery = useCallback(() => {
    const params = new URLSearchParams(searchParams);
    params.delete('q');
    setSearchParams(params);
    LOG('query cleared');
  }, [searchParams, setSearchParams]);

  // ── Profiles display (per filter) ──────────────────────────────────────────
  const displayPeople: PersonCard[] = mixing ? mixed.people.map(person => ({ ...person, mutuals: person.mutuals ?? 0,
    is_following: person.source_origin === sourceControl.home ? followOverrides[person.username] ?? person.is_following ?? false : false })) : people;
  const displayGroups: GroupDirectoryEntry[] = mixing ? mixed.groups.map(group => ({ ...group, slug: group.slug ?? group.name, permission_summary: group.permission_summary ?? '' })) : groups;
  const sortedPeople = sortPeople(displayPeople, sort);
  const filteredPeople = useMemo(() => filterPeople(sortedPeople, query), [sortedPeople, query]);
  // "Mutuals" = the directory filtered to people you have in common.
  const mutualPeople = useMemo(
    () => filteredPeople.filter((p) => p.mutuals > 0),
    [filteredPeople],
  );
  // Personal graph lists are home-account reads, not directory selections.
  const sortedFollowing = useMemo(() => sortPeople(myFollowing ?? [], 'popular'), [myFollowing]);
  const sortedFollowers = useMemo(() => sortPeople(myFollowers ?? [], 'popular'), [myFollowers]);

  const peopleQuiet = peopleFirstPageCountRef.current !== null && peopleFirstPageCountRef.current < 10;

  // ── Groups display (per filter) ────────────────────────────────────────────
  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return displayGroups;
    return displayGroups.filter(
      (g) =>
        (groupFaces[g.group_id]?.name ?? '').toLowerCase().includes(q) ||
        g.group_id.toLowerCase().includes(q) ||
        g.name.toLowerCase().includes(q) ||
        g.owner.toLowerCase().includes(q) ||
        (g.tags ?? []).some((t) => t.toLowerCase().includes(q)),
    );
  }, [displayGroups, query, groupFaces]);

  const filteredMyGroups = myGroups.filter((g) => {
    const q = query.trim().toLowerCase();
    return !q || g.group_id.toLowerCase().includes(q) ||
      (groupFaces[g.group_id]?.name ?? '').toLowerCase().includes(q);
  });
  const ownGroupIds = new Set(myGroups.map((g) => g.group_id));
  const directoryGroups = [...new Map(filteredGroups
    .filter((g) => groupFilter !== 'all' || (g.source_origin && g.source_origin !== sourceControl.home) || !ownGroupIds.has(g.group_id))
    .map((g) => [g.source_key ?? g.group_id, g])).values()];

  const peopleNoResults =
    query.trim() !== '' &&
    ((personFilter === 'all' && filteredPeople.length === 0) ||
      (personFilter === 'mutuals' && mutualPeople.length === 0) ||
      (personFilter === 'following' && !graphLoading && sortedFollowing.length === 0) ||
      (personFilter === 'followers' && !graphLoading && sortedFollowers.length === 0));
  const groupsNoResults = query.trim() !== '' && directoryGroups.length === 0 &&
    (groupFilter !== 'all' || filteredMyGroups.length === 0);

  const peopleList =
    personFilter === 'mutuals'
      ? mutualPeople
      : personFilter === 'following'
        ? sortedFollowing
        : personFilter === 'followers'
          ? sortedFollowers
          : filteredPeople;
  const peopleListLoading =
    personFilter === 'following' || personFilter === 'followers' ? graphLoading :
      (mixing ? mixed.loading && mixed.people.length === 0 : peopleLoading) || (personFilter === 'mutuals' && mutualPeople.length === 0 && displayPeople.some((p) => p.mutuals_pending));

  return (
    <div data-testid="discover-explore-tab" className="flex flex-col">
      {/* The tab row — X/Threads-style: Profiles | Groups (the same idiom the
          Posts screen's Discover | Following row established). Centered, bold,
          with the brand underline. The URL holds the tab (?section=), so
          refresh restores it + it's shareable. Profiles is the default (the
          bare URL). */}
      <div
        className="sticky top-0 z-10 border-b border-border bg-background/95 backdrop-blur-md"
        role="tablist"
        aria-label="People"
        data-testid="explore-tab-row"
      >
        <div className="mx-auto flex max-w-2xl">
          {([
            ['profiles', 'Profiles', User],
            ['groups', 'Groups', Hash],
          ] as const).map(([id, label, Icon]) => {
            const active = section === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSection(id)}
                data-testid={`explore-tab-${id}`}
                className={cn(
                  'relative flex flex-1 items-center justify-center gap-2 py-3.5 text-[0.9375rem] transition-colors duration-150',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                  active ? 'font-semibold text-foreground' : 'font-medium text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon className={cn('h-[18px] w-[18px]', active && 'text-brand')} strokeWidth={active ? 2.25 : 1.75} />
                <span>{label}</span>
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute -bottom-px left-1/2 h-[3px] w-14 -translate-x-1/2 rounded-full bg-brand"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {directoryView && <div className="px-4 lg:px-6"><DirectoryControls kind={section} control={{ ...sourceControl, canEdit: !!sourceControl.credential, requiresApproval: true }} errors={mixed.errors} allocations={mixed.allocations} onRetry={mixed.retry} />
        {mixing && approvedSources.every(row => row.weight === 0) && <p role="status" className="pb-3 text-sm text-muted-foreground">Directory paused. Turn up a server to discover people and groups.</p>}
      </div>}

      {/* The active ?q= filter (from the top bar's search) — a chip that shows
          the query + clears it. Rendered on both tabs so the search can be
          X'd from either. No search field of its own (search is the top bar). */}
      {query.trim() !== '' && (
        <div className="px-4 pt-3 md:px-4 lg:px-6">
          <span
            data-testid="discover-explore-tab-query"
            className="inline-flex items-center gap-1.5 rounded-full border border-brand/40 bg-brand-muted/40 px-3 py-1 text-xs text-brand-300"
          >
            <Search className="h-3.5 w-3.5" strokeWidth={1.75} />
            {query.trim()}
            <button
              type="button"
              onClick={clearQuery}
              data-testid="discover-explore-tab-query-clear"
              aria-label="Clear search"
              className="ml-0.5 -mr-1 flex h-4 w-4 items-center justify-center rounded-full hover:bg-brand-muted transition-colors duration-150"
            >
              <X className="h-3 w-3" strokeWidth={2} />
            </button>
          </span>
        </div>
      )}

      {section === 'profiles' ? (
        /* Profiles — the people browser (the paged D0 directory + the social-
           graph filters). The desktop gutter (md:px-4 lg:px-6) matches the
           Posts content column. */
        <section data-testid="explore-people-section" className="flex-1 px-4 pb-4 md:px-4 lg:px-6">
          {/* The Profiles filter chips (?personFilter=) — the "easy filters". */}
          <div className="flex items-center gap-1 pt-3 pb-3" data-testid="explore-people-filter" role="tablist" aria-label="Filter people">
            {PEOPLE_FILTERS.map(([f, label]) => (
              <button
                key={f}
                type="button"
                role="tab"
                aria-selected={personFilter === f}
                onClick={() => setPersonFilter(f)}
                data-testid={`explore-people-filter-${f}`}
                className={cn(
                  'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                  personFilter === f
                    ? 'bg-brand-muted text-brand-300'
                    : 'text-muted-foreground hover:text-foreground hover:bg-elevated',
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {!mixing && peopleError ? (
            <div
              data-testid="explore-people-error"
              className="flex flex-col items-center justify-center py-10 px-8 text-center"
            >
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-danger-muted">
                <AlertTriangle className="h-6 w-6 text-danger" strokeWidth={1.5} />
              </div>
              <p className="text-sm text-muted-foreground">Couldn't load people.</p>
              <Button variant="outline" size="sm" className="mt-3 gap-2" onClick={() => loadPeoplePage(0, false)} data-testid="explore-people-retry">
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={2} />
                Retry
              </Button>
            </div>
          ) : peopleListLoading ? (
            <div className="space-y-3" data-testid="explore-people-skeleton">
              {Array.from({ length: 3 }).map((_, i) => (
                <PersonCardSkeleton key={i} />
              ))}
            </div>
          ) : (
            <>
              {peopleList.length > 0 ? (
                <div className="space-y-3" data-testid="explore-people-list">
                  {peopleList.map((p) => (
                    p.source_origin && p.source_origin !== sourceControl.home ? <div key={p.source_key} className="space-y-1">
                      <p className="break-all text-xs text-muted-foreground">{new URL(p.source_origin).host} · read-only</p>
                      <SharedPersonCard person={p} testId="source-person-card" />
                    </div> :
                    <PersonCardRow
                      key={personCardKey(p)}
                      person={p}
                      followLoading={!!peopleFollowLoading[p.username] || !!p.follow_pending}
                      onFollow={() => handlePeopleFollow(p)}
                      onUnfollow={() => handlePeopleUnfollow(p)}
                      onOpen={() => openProfile(p)}
                    />
                  ))}
                </div>
              ) : peopleNoResults ? (
                <p className="px-1 py-2 text-sm text-muted-foreground" data-testid="explore-people-no-results">
                  No people match “{query.trim()}”.
                </p>
              ) : personFilter === 'all' && peopleQuiet && !query.trim() ? (
                <p className="px-1 py-2 text-sm text-muted-foreground" data-testid="explore-people-quiet">
                  It's quiet here — follow a few people to get started.
                </p>
              ) : personFilter === 'following' ? (
                <p className="px-1 py-2 text-sm text-muted-foreground" data-testid="explore-people-following-empty">
                  You're not following anyone yet. Find people in “All” or “Mutuals”.
                </p>
              ) : personFilter === 'followers' ? (
                <p className="px-1 py-2 text-sm text-muted-foreground" data-testid="explore-people-followers-empty">
                  No one follows you yet. Share your profile to get your first followers.
                </p>
              ) : personFilter === 'mutuals' ? (
                <p className="px-1 py-2 text-sm text-muted-foreground" data-testid="explore-people-mutuals-empty">
                  No mutuals yet — follow a few people and the ones you have in common show up here.
                </p>
              ) : null}
              {personFilter === 'all' && (mixing ? mixed.hasMore : peopleHasMore) && (
                <div className="mt-4 flex justify-center">
                  <Button
                    variant="outline"
                    size="sm"
                    data-testid="explore-people-view-more"
                    onClick={() => mixing ? mixed.loadMore() : loadPeoplePage(peopleNextOffsetRef.current, true)}
                    disabled={mixing ? mixed.loading : peopleLoadingMore}
                    className="gap-2"
                  >
                    {peopleLoadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2} />}
                    View more people
                  </Button>
                </div>
              )}
            </>
          )}
        </section>
      ) : (
        /* Groups — the groups browser (the paged D53 directory + the My Groups
           / Discover filters + the create entry). */
        <section data-testid="explore-groups-section" className="flex-1 px-4 pb-4 md:px-4 lg:px-6">
          {/* The Groups filter chips (?groupFilter=) + the "New group" create
              entry (the People tab is the groups browser's home). */}
          <div className="flex items-center justify-between gap-2 pt-3 pb-3">
            <div className="flex items-center gap-1" data-testid="explore-groups-filter" role="tablist" aria-label="Filter groups">
              {GROUP_FILTERS.map(([f, label]) => (
                <button
                  key={f}
                  type="button"
                  role="tab"
                  aria-selected={groupFilter === f}
                  onClick={() => setGroupFilter(f)}
                  data-testid={`explore-groups-filter-${f}`}
                  className={cn(
                    'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                    groupFilter === f
                      ? 'bg-brand-muted text-brand-300'
                      : 'text-muted-foreground hover:text-foreground hover:bg-elevated',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <Button
              variant="brand"
              size="sm"
              className="shrink-0 gap-1.5"
              onClick={handleNewGroup}
              disabled={creating}
              data-testid="explore-groups-new-button"
            >
              {creating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2} />
              ) : (
                <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              )}
              {creating ? 'Creating…' : 'New group'}
            </Button>
          </div>

          {groupFilter !== 'discover' && (
            /* My Groups — the groups you're a member of */
            <div data-testid="explore-groups-mine" className="mb-3">
              {myGroupsError ? (
                <div className="py-4 text-sm text-muted-foreground" data-testid="explore-groups-mine-error">
                  <p>Couldn't load your groups.</p>
                  <Button variant="outline" size="sm" className="mt-3 gap-2" onClick={() => setMyGroupsAttempt((n) => n + 1)} data-testid="explore-groups-mine-retry">
                    <RefreshCw className="h-3.5 w-3.5" />Retry
                  </Button>
                </div>
              ) : myGroupsLoading ? (
                <div className="space-y-3" data-testid="explore-groups-mine-skeleton">
                  {Array.from({ length: 2 }).map((_, i) => (
                    <MyGroupRowSkeleton key={i} />
                  ))}
                </div>
              ) : filteredMyGroups.length > 0 ? (
                <div className="space-y-3" data-testid="explore-groups-mine-list">
                  {filteredMyGroups.map((g) => (
                    <MyGroupRow
                      key={g.group_id}
                      group={g}
                      face={groupFaces[g.group_id]}
                      onOpen={() => navigate(`/groups/${encodeURIComponent(g.group_id)}`)}
                      onLeave={() => handleLeaveGroup(g.group_id)}
                      leaving={!!leavingGroups[g.group_id]}
                    />
                  ))}
                </div>
              ) : groupFilter === 'mine' ? (
                <p className="px-1 py-2 text-sm text-muted-foreground" data-testid="explore-groups-mine-empty">
                  {query.trim() ? `No groups match "${query.trim()}".` : 'You\'re not in any groups yet. Find some in Discover.'}
                </p>
              ) : null}
            </div>
          )}
          {groupFilter !== 'mine' && (!mixing && groupsError ? (
            <div
              data-testid="explore-groups-error"
              className="flex flex-col items-center justify-center py-10 px-8 text-center"
            >
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-danger-muted">
                <AlertTriangle className="h-6 w-6 text-danger" strokeWidth={1.5} />
              </div>
              <p className="text-sm text-muted-foreground">Couldn't load groups.</p>
              <Button variant="outline" size="sm" className="mt-3 gap-2" onClick={() => loadGroupsPage(0, false)} data-testid="explore-groups-retry">
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={2} />
                Retry
              </Button>
            </div>
          ) : (mixing ? mixed.loading && mixed.groups.length === 0 : groupsLoading) ? (
            <div className="space-y-3" data-testid="explore-groups-skeleton">
              {Array.from({ length: 3 }).map((_, i) => (
                <DiscoverGroupCardSkeleton key={i} />
              ))}
            </div>
          ) : (
            <>
            {groupsNoResults ? (
            <p className="px-1 py-2 text-sm text-muted-foreground" data-testid="explore-groups-no-results">
              No groups match “{query.trim()}”.
            </p>
          ) : directoryGroups.length === 0 && !query.trim() && (groupFilter !== 'all' || (!myGroupsLoading && !myGroupsError && myGroups.length === 0)) ? (
            <p className="px-1 py-2 text-sm text-muted-foreground" data-testid="explore-groups-empty">
              No groups listed yet — when a creator lists a group, it shows up here.
            </p>
          ) : (
            <>
              <div className="space-y-3" data-testid="explore-groups-list">
                {directoryGroups.map((g) => (
                  g.source_origin && g.source_origin !== sourceControl.home ? <div key={g.source_key} className="space-y-1">
                    <p className="break-all text-xs text-muted-foreground">{new URL(g.source_origin).host} · read-only</p>
                    <SharedGroupCard entry={g} face={mixed.groups.find(row => row.source_key === g.source_key)?.face} testId="source-group-card" />
                  </div> :
                  <DiscoverGroupCard
                    key={g.source_key ?? g.group_id}
                    entry={g}
                    face={mixing ? mixed.groups.find(row => row.source_key === g.source_key)?.face : groupFaces[g.group_id]}
                    joinState={joinStates[g.group_id] || 'idle'}
                    onJoin={() => handleGroupJoin(g)}
                    onOpen={() => openGroup(g)}
                  />
                ))}
              </div>
            </>
            )}
              {(mixing ? mixed.hasMore : groupsHasMore) && (
                <div className="mt-4 flex justify-center">
                  <Button
                    variant="outline"
                    size="sm"
                    data-testid="explore-groups-view-more"
                    onClick={() => mixing ? mixed.loadMore() : loadGroupsPage(groupsNextOffsetRef.current, true)}
                    disabled={mixing ? mixed.loading : groupsLoadingMore}
                    className="gap-2"
                  >
                    {groupsLoadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2} />}
                    View more groups
                  </Button>
                </div>
              )}
            </>
          ))}
        </section>
      )}
    </div>
  );
}
