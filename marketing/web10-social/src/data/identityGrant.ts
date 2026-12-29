import { getV3Client } from './v3';
import { FOLLOWER_ROLES, GROUP_TAG } from './groups';
import { uploadMedia } from './posts';

export interface NewLocalAccount {
  username: string;
  password: string;
  displayName: string;
  bio: string;
  contact: string;
  photo?: File;
}

/** The node creates the account; this app says what a social account starts with. */
export async function createLocalAccount(account: NewLocalAccount) {
  const w = getV3Client();
  // The node copies this into the new account's own storage.
  const photo = account.photo ? await uploadMedia({ file: account.photo, service: 'public_media' }) : undefined;
  return w.createAccount({
    username: account.username,
    password: account.password,
    ...(account.contact ? (account.contact.includes('@') ? { email: account.contact } : { phone: account.contact }) : {}),
    groups: [{
      slug: 'followers', roles: FOLLOWER_ROLES, join_policy: 'open', tags: [GROUP_TAG.followers],
      membership_visibility: 'public', public_role: 'reader',
    }],
    documents: [{
      service: 'profile', slugs: ['followers'],
      body: { display_name: account.displayName || account.username, bio: account.bio },
      ...(photo?._id ? { copy_media: { avatar_ref: photo._id } } : {}),
    }],
  });
}
