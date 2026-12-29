import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ActingIdentitySwitcher from '@/components/Social/ActingIdentitySwitcher';
import { actingPostGroups, getActingAuthor, mutationAuthor, selectActingAuthor } from '@/data/actingIdentity';
import { readMutationAuthority } from '@/data/mutationAuthority';
import { createReaction } from '@/data/reactions';
import { followUser, isFollowing, unfollowUser } from '@/data/follows';

const w = vi.hoisted(() => ({
  user: 'demo',
  readToken: vi.fn(), getMyGroups: vi.fn(), getGroup: vi.fn(), query: vi.fn(), listIdentities: vi.fn(), createAccount: vi.fn(),
  create: vi.fn(), joinGroup: vi.fn(), leaveGroup: vi.fn(), readById: vi.fn(), read: vi.fn(),
}));
vi.mock('@/data/v3', () => ({ getV3Client: () => w }));
vi.mock('@/data/notifications', () => ({ sendNotification: vi.fn() }));

const granted = { granted: true, services: ['posts', 'comments', 'reactions'], memberships: true, accounts: ['moshe-b', 'yy-jacobson'] };
const FOLLOWERS = (name: string) => `node.test/groups/users/${name}/followers`;

beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  w.readToken.mockImplementation(() => ({ provider: 'node.test', username: w.user }));
  w.getMyGroups.mockResolvedValue([]);
  w.listIdentities.mockResolvedValue(granted);
  w.query.mockResolvedValue({ rows: [{ author_key: 'yy-jacobson', body: { display_name: 'Rabbi YY Jacobson' }, avatar_url: 'https://cdn.example/yy.jpg' }] });
  w.create.mockResolvedValue({ doc_id: 'r', author_key: 'moshe-b', body: {} });
  w.readById.mockResolvedValue({ body: {} });
});

async function openPicker() {
  render(<ActingIdentitySwitcher personalName="Demo" />);
  fireEvent.click(screen.getByTestId('acting-identity-trigger'));
}

describe('admin identity list', () => {
  it('lists, searches and assumes an account only after confirmation', async () => {
    await openPicker();
    const admin = await screen.findByTestId('admin-identities');
    expect(await within(admin).findByText('Rabbi YY Jacobson')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search groups and accounts'), { target: { value: 'jacobson' } });
    expect(within(admin).queryByText('@moshe-b')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('admin-identity-yy-jacobson'));
    expect(getActingAuthor()).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Use identity' }));
    expect(getActingAuthor()).toBe('yy-jacobson');
  });

  it.each([
    ['no grant', () => w.listIdentities.mockResolvedValue({ granted: false, services: [], memberships: false, accounts: [] })],
    ['an older node', () => w.listIdentities.mockRejectedValue(new Error('404'))],
  ])('shows no admin section or create action with %s', async (_, arrange) => {
    arrange();
    await openPicker();
    await screen.findByText('Create a new identity!');
    expect(screen.queryByTestId('admin-identities')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create' })).not.toBeInTheDocument();
  });

  it('creates an account with its public profile and offers to use it', async () => {
    w.createAccount.mockImplementation(async () => { w.listIdentities.mockResolvedValue({ ...granted, accounts: [...granted.accounts, 'new-speaker'] }); });
    await openPicker();
    fireEvent.click(await screen.findByRole('button', { name: 'Create' }));
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: '-bad' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'chosen' } });
    fireEvent.submit(screen.getByTestId('create-account-form'));
    expect(await screen.findByRole('alert')).toHaveTextContent('1 to 30');
    expect(w.createAccount).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'New-Speaker' } });
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'New Speaker' } });
    fireEvent.change(screen.getByLabelText('Email or phone (optional)'), { target: { value: 'a@b.example' } });
    fireEvent.submit(screen.getByTestId('create-account-form'));
    expect(await screen.findByTestId('admin-identity-new-speaker')).toHaveAttribute('aria-pressed', 'true');
    expect(w.createAccount.mock.calls[0][0]).toMatchObject({
      username: 'new-speaker', password: 'chosen', email: 'a@b.example',
      groups: [{ slug: 'followers', public_role: 'reader', membership_visibility: 'public' }],
      documents: [{ service: 'profile', slugs: ['followers'], body: { display_name: 'New Speaker' } }],
    });
  });
});

describe('acting as an assumed account', () => {
  it('publishes to that account, never to the operator', async () => {
    expect(await actingPostGroups('yy-jacobson')).toEqual([FOLLOWERS('yy-jacobson')]);
    selectActingAuthor('moshe-b');
    await createReaction({ target_service: 'posts', target_id: 'p', type: 'like', created_at: '' });
    expect(w.create.mock.calls[0][1]).toMatchObject({ author_username: 'moshe-b' });
    expect(w.create.mock.calls[0][2]).toMatchObject({ author_as: 'moshe-b' });
  });

  it('follows and unfollows as that account', async () => {
    selectActingAuthor('moshe-b');
    await followUser('yy-jacobson');
    await unfollowUser('yy-jacobson');
    expect(w.joinGroup).toHaveBeenCalledWith(FOLLOWERS('yy-jacobson'), { author_as: 'moshe-b' });
    expect(w.leaveGroup).toHaveBeenCalledWith(FOLLOWERS('yy-jacobson'), { author_as: 'moshe-b' });
    await isFollowing('yy-jacobson');
    expect(w.getMyGroups).toHaveBeenCalledWith({ author_as: 'moshe-b', service: 'posts' });
  });

  it('follows personally when a group is selected', async () => {
    selectActingAuthor('node.test/groups/users/demo/club');
    await followUser('yy-jacobson');
    expect(w.joinGroup).toHaveBeenCalledWith(FOLLOWERS('yy-jacobson'));
  });

  it('offers edit and delete on that account’s documents only while it is selected', async () => {
    expect((await readMutationAuthority('moshe-b', 'posts')).canEdit).toBe(false);
    selectActingAuthor('moshe-b');
    expect((await readMutationAuthority('moshe-b', 'posts')).canEdit).toBe(true);
    expect((await readMutationAuthority('yy-jacobson', 'posts')).canEdit).toBe(false);
    expect(mutationAuthor('moshe-b')).toBe('moshe-b');
    expect(mutationAuthor('demo')).toBeUndefined();
    await waitFor(() => expect(mutationAuthor('node.test/groups/x/y')).toBe('node.test/groups/x/y'));
  });
});
