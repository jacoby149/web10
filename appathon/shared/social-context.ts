/**
 * Shared, least-data shape for web10 Social context used by Appathon apps.
 * This module currently ships a fixture source only; it does not call web10.
 * A future SDK adapter must request app permission first and read only the
 * profile, people, and group IDs the person selected.
 */
export interface SocialIdentity {
  principalKey: string
  displayName: string
  avatarUrl: string | null
}

export interface SocialGroupChoice {
  groupId: string
  name: string
  membershipVisibility: 'public' | 'hidden'
}

export interface SocialContextSelection {
  includeOwnProfile: boolean
  personKeys: readonly string[]
  groupIds: readonly string[]
}

export interface SelectedSocialContext {
  profile: SocialIdentity | null
  people: SocialIdentity[]
  groups: SocialGroupChoice[]
}

export interface SocialContextSource {
  readOwnProfile(): Promise<SocialIdentity | null>
  listSelectablePeople(): Promise<SocialIdentity[]>
  listSelectableGroups(): Promise<SocialGroupChoice[]>
  readPeople(principalKeys: readonly string[]): Promise<SocialIdentity[]>
  readGroups(groupIds: readonly string[]): Promise<SocialGroupChoice[]>
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values.filter(Boolean))]
}

function dedupePeople(people: readonly SocialIdentity[]): SocialIdentity[] {
  const seen = new Set<string>()
  return people.filter((person) => {
    if (seen.has(person.principalKey)) return false
    seen.add(person.principalKey)
    return true
  })
}

/** Resolve only the requested data. Choosing a group reads its metadata, not its
 * membership; choosing people is a separate action. Empty selections make no
 * corresponding source read. A live implementation requires app consent. */
export async function loadSelectedSocialContext(
  source: SocialContextSource,
  selection: SocialContextSelection,
): Promise<SelectedSocialContext> {
  const personKeys = unique(selection.personKeys)
  const groupIds = unique(selection.groupIds)
  const [profile, people, groups] = await Promise.all([
    selection.includeOwnProfile ? source.readOwnProfile() : Promise.resolve(null),
    personKeys.length ? source.readPeople(personKeys) : Promise.resolve([]),
    groupIds.length ? source.readGroups(groupIds) : Promise.resolve([]),
  ])

  const selectedGroups = new Set(groupIds)
  const selectedPeople = new Set(personKeys)
  const filteredGroups = groups.filter((group) => selectedGroups.has(group.groupId))
  const filteredPeople = people.filter((person) => selectedPeople.has(person.principalKey))

  return {
    profile,
    people: dedupePeople(filteredPeople),
    groups: filteredGroups,
  }
}

const fixtureProfile: SocialIdentity = {
  principalKey: 'fixture:users/demo-player',
  displayName: 'Demo Social profile',
  avatarUrl: null,
}

const fixturePeople: SocialIdentity[] = [
  { principalKey: 'fixture:people/player-01', displayName: 'Social person fixture 01', avatarUrl: null },
  { principalKey: 'fixture:people/player-02', displayName: 'Social person fixture 02', avatarUrl: null },
  { principalKey: 'fixture:people/player-03', displayName: 'Social person fixture 03', avatarUrl: null },
]

const fixtureGroups: SocialGroupChoice[] = [
  { groupId: 'fixture:groups/chess-club', name: 'Chess club · fixture', membershipVisibility: 'public' },
  { groupId: 'fixture:groups/study-circle', name: 'Study circle · fixture', membershipVisibility: 'public' },
]

/** Local-only context source for Appathon pages and tests. */
export function createDemoSocialContextSource(): SocialContextSource {
  return {
    async readOwnProfile() { return fixtureProfile },
    async listSelectablePeople() { return [...fixturePeople] },
    async listSelectableGroups() { return [...fixtureGroups] },
    async readPeople(principalKeys) {
      const selected = new Set(principalKeys)
      return fixturePeople.filter((person) => selected.has(person.principalKey))
    },
    async readGroups(groupIds) {
      const selected = new Set(groupIds)
      return fixtureGroups.filter((group) => selected.has(group.groupId))
    },
  }
}
