/** A local account assumed under the node identity grant, not a group. */
export function isAssumedAccount(author: string | null | undefined): author is string {
  return !!author && !author.includes('/');
}
