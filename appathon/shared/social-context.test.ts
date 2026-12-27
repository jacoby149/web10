import { describe, expect, it } from 'vitest'
import {
  createDemoSocialContextSource,
  loadSelectedSocialContext,
  type SocialContextSource,
} from './social-context'

describe('loadSelectedSocialContext', () => {
  it('does not read profile, people, or groups when nothing is selected', async () => {
    const source = createDemoSocialContextSource()
    const calls: string[] = []
    const recording: SocialContextSource = {
      async readOwnProfile() { calls.push('profile'); return source.readOwnProfile() },
      async listSelectablePeople() { calls.push('people-picker'); return source.listSelectablePeople() },
      async listSelectableGroups() { calls.push('group-picker'); return source.listSelectableGroups() },
      async readPeople(keys) { calls.push(`people:${keys.join(',')}`); return source.readPeople(keys) },
      async readGroups(ids) { calls.push(`groups:${ids.join(',')}`); return source.readGroups(ids) },
    }

    const result = await loadSelectedSocialContext(recording, {
      includeOwnProfile: false,
      personKeys: [],
      groupIds: [],
    })

    expect(result).toEqual({ profile: null, people: [], groups: [] })
    expect(calls).toEqual([])
  })

  it('reads only selected people and selected groups', async () => {
    const source = createDemoSocialContextSource()
    const calls: string[] = []
    const recording: SocialContextSource = {
      async readOwnProfile() { calls.push('profile'); return source.readOwnProfile() },
      async listSelectablePeople() { calls.push('people-picker'); return source.listSelectablePeople() },
      async listSelectableGroups() { calls.push('group-picker'); return source.listSelectableGroups() },
      async readPeople(keys) { calls.push(`people:${keys.join(',')}`); return source.readPeople(keys) },
      async readGroups(ids) { calls.push(`groups:${ids.join(',')}`); return source.readGroups(ids) },
    }

    const result = await loadSelectedSocialContext(recording, {
      includeOwnProfile: true,
      personKeys: ['fixture:people/player-01'],
      groupIds: ['fixture:groups/chess-club'],
    })

    expect(result.profile?.principalKey).toBe('fixture:users/demo-player')
    expect(result.groups.map((group) => group.groupId)).toEqual(['fixture:groups/chess-club'])
    expect(result.people.map((person) => person.displayName)).toEqual(['Social person fixture 01'])
    expect(calls).toEqual([
      'profile',
      'people:fixture:people/player-01',
      'groups:fixture:groups/chess-club',
    ])
  })

  it('filters over-broad source responses back to the exact selected keys', async () => {
    const fixture = createDemoSocialContextSource()
    const source: SocialContextSource = {
      ...fixture,
      async readPeople() { return fixture.listSelectablePeople() },
      async readGroups() { return fixture.listSelectableGroups() },
    }
    const result = await loadSelectedSocialContext(source, {
      includeOwnProfile: false,
      personKeys: ['fixture:people/player-02'],
      groupIds: ['fixture:groups/study-circle'],
    })

    expect(result.people.map((person) => person.principalKey)).toEqual(['fixture:people/player-02'])
    expect(result.groups.map((group) => group.groupId)).toEqual(['fixture:groups/study-circle'])
  })
})
