import { getV3Client } from './v3';
import { followersGroupId } from './groups';
import { facePrepare, peopleFaceSql } from '@web10/discover/face';

export type ActingFace = { name: string; avatarUrl?: string };

/** Names and photos for local accounts. A private profile keeps its username. */
export async function readAccountFaces(usernames: string[]): Promise<Map<string, ActingFace>> {
  const faces = new Map<string, ActingFace>(usernames.map((name) => [name, { name }]));
  if (!usernames.length) return faces;
  try {
    const { rows } = await getV3Client().query(peopleFaceSql(usernames), {
      groups: usernames.map((name) => followersGroupId(name)),
      prepare: { face: facePrepare('avatar_ref', 'avatar_url') },
    });
    for (const row of rows) {
      const body = row.body as Record<string, unknown> | undefined;
      const name = typeof body?.display_name === 'string' && body.display_name ? body.display_name : String(row.author_key);
      faces.set(String(row.author_key), { name, avatarUrl: typeof row.avatar_url === 'string' ? row.avatar_url : undefined });
    }
  } catch (error) {
    console.warn('[social-identity] account faces unavailable; keeping usernames', error);
  }
  return faces;
}

export async function readActingFace(username: string): Promise<ActingFace> {
  return (await readAccountFaces([username])).get(username)!;
}
