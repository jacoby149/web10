/** Answers the count and own-mark queries a post surface sends, from plain facts. */
export function engagementQueries(facts: {
  likes?: Record<string, number>; dislikes?: Record<string, number>; comments?: Record<string, number>;
  mine?: { author_key: string; ref_value: string; type: string }[];
  reposted?: { author_key: string; repost_of: string }[];
}) {
  const rows = (counts: Record<string, number> | undefined, make: (id: string, n: number) => Record<string, unknown>) =>
    Object.entries(counts ?? {}).map(([id, n]) => make(id, n));
  return async (sql: string): Promise<{ rows: Record<string, unknown>[]; count: number }> => {
    const found = /reactions\.by_target_totals/.test(sql)
      ? [...rows(facts.likes, (ref_value, n) => ({ ref_value, type: 'like', n })), ...rows(facts.dislikes, (ref_value, n) => ({ ref_value, type: 'dislike', n }))]
      : /comments\.by_post_totals/.test(sql) ? rows(facts.comments, (post_id, n) => ({ post_id, n }))
      : /FROM reactions WHERE ref_value/.test(sql)
        ? [...new Set([...Object.keys(facts.likes ?? {}), ...Object.keys(facts.dislikes ?? {})])].map((ref_value) => (
          { ref_value, like_count: facts.likes?.[ref_value] ?? 0, dislike_count: facts.dislikes?.[ref_value] ?? 0 }))
      : /FROM comments WHERE/.test(sql) ? rows(facts.comments, (post_id, comment_count) => ({ post_id, comment_count }))
      : /FROM reactions WHERE author_key/.test(sql) ? facts.mine ?? []
      : /FROM posts WHERE author_key/.test(sql) ? facts.reposted ?? []
      : [];
    return { rows: found, count: found.length };
  };
}
