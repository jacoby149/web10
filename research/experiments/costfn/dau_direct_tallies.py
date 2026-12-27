"""Complete developer-authored DAU query for a scoped storage session."""

DIRECT_PATH = 'DAU_DIRECT_TALLIES'
LEGACY_PATH = 'F_DOCUMENT_STREAM_V1'


def enabled(operation):
    return operation.get('dau_direct_tallies') is True


def expected_path(operation):
    return DIRECT_PATH if enabled(operation) else LEGACY_PATH


def page_payload(payload, operation):
    return {**payload, 'sql': PAGE_SQL} if enabled(operation) else payload


# Authored app SQL. `tallies` is a proposed logical relation, not a physical table.
PAGE_SQL = """SELECT p.doc_id AS doc_id, p.author_key AS author_key, p.posted_by AS posted_by,
    p.group_id AS group_id, p.body AS body, p.tags AS tags, p.created_at AS created_at,
    p.ref_value AS ref_value, p.ad_mode AS ad_mode, p.ad_target AS ad_target,
    coalesce(tl.value, 0) AS likes, coalesce(td.value, 0) AS dislikes,
    coalesce(tr.value, 0) AS reposts, coalesce(tc.value, 0) AS comments,
    0 AS score, pr.body AS profile_body
FROM posts p
LEFT JOIN tallies tl ON tl.doc_id = p.doc_id AND tl.counter_name = 'reactions:like:direct'
LEFT JOIN tallies td ON td.doc_id = p.doc_id AND td.counter_name = 'reactions:dislike:direct'
LEFT JOIN tallies tr ON tr.doc_id = p.doc_id AND tr.counter_name = 'reposts'
LEFT JOIN tallies tc ON tc.doc_id = p.doc_id AND tc.counter_name = 'comments'
LEFT JOIN (SELECT author_key, body FROM profile
    QUALIFY row_number() OVER (PARTITION BY author_key ORDER BY updated_at DESC) = 1) pr
    ON pr.author_key = p.author_key
WHERE not has(p.tags, 'ad') AND not has(p.tags, 'product')
ORDER BY toUnixTimestamp64Milli(p.created_at) DESC LIMIT 21"""
