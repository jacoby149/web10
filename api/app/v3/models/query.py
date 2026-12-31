from pydantic import BaseModel, Field

from app.v3.service_names import ServiceName


class PrepareFace(BaseModel):
    """The author's face resolution (D73): presign a media field from a
    (JOINed) face body, author-scoped, and set it on a row field.

    For a query that JOINs the author's profile service, this is the avatar:
    ``bodyField`` is the column holding the profile body, ``mediaField`` the
    field in it that is a media ref (``avatar_ref``), ``authorColumn`` the
    author to request a canonical face read for (defaults to ``author_key``), and
    ``urlField`` the row field to set with the presigned URL (defaults to
    ``avatar_url``). The output column must not already exist in the input.
    An exact author/media-field/ref match in the query's readable canonical
    bodies supplies the uploader; projected owner/body fields grant no authority.
    """

    bodyField: str
    mediaField: str
    authorColumn: str | None = None
    urlField: str = "avatar_url"


class PrepareSpec(BaseModel):
    """The engine's prepare pass (D73): which post-query minting passes to run
    on the result rows, so a single ``w.query()`` returns render-ready rows.

    Media/ad document projections are rebound through the query's current full
    read boundary before minting. Canonical body/uploader/ad preference replace
    projected fields; non-document rows no-op. Faces independently bind their
    author/ref requests to readable canonical bodies and uploaders. Attached-ad
    loader authorization remains a separate open boundary. All passes remain
    generic primitives (D44/D49/D55/D57).
    """

    # Replace rows picked from an index with their current, authorized documents.
    documents: bool | None = None
    media: bool | None = None
    ads: bool | None = None
    face: PrepareFace | None = None


class QueryRequest(BaseModel):
    """A caller-written ClickHouse SELECT, run over the caller's groups only.

    The flexible read (query-engine.md / safe-query.md): the app writes a
    SELECT over service names (``posts``, ``comments``, ...), the node
    compiles it through the safe-query engine (boundary CTEs + block/
    sharing/hidden anti-joins) and runs it. Read-only by construction — the
    engine rejects anything but a single SELECT, raw tables, and table
    functions before anything executes.

    `token` is optional: a missing token reads as the node's `anon` member
    (the public board), the same rule as the group read (D41: the node is
    readable by design).

    `groups` (optional): the group IDs to scope the read to. Omitted = all
    the reader's groups (the "me" semantics of the group read).

    `sql` is the caller's query. Service names are the only tables it may
    reference; each is replaced by an API-built boundary CTE filtered to the
    reader's readable groups for that service. Aggregations, self-joins,
    subqueries, and caller CTEs are all allowed — the raw tables are simply
    unreachable, so none of them can leak past the boundary.

    `prepare` (optional, D73): the post-query minting pass — presign media +
    mint HLS sigs + attach ads + resolve the author's face on the result rows,
    so the query returns render-ready rows in one round-trip (the feed-as-query
    pattern; retires the bespoke ``/v3/feed``).

    `withGroupMeta` (optional, QE-A): opt-in to the ``group_meta`` boundary
    CTE. When true the query may reference ``group_meta`` (group metadata —
    ``member_count``, ``join_policy``, ``discoverable``) and join it on the
    content CTE's ``group_id``. When false (default) ``group_meta`` is an
    unknown table and the query is rejected.
    """

    token: str | None = None
    sql: str = Field(min_length=1)
    groups: list[str] | None = None
    prepare: PrepareSpec | None = None
    withGroupMeta: bool = False
    # Return what the query read, with hints for services it scanned in full.
    explain: bool = False
    # The surface label (D86): the screen the app shows the content on
    # ("feed" / "shorts" / "discover" / …). When present + the reader is
    # verified, the node logs a delivery impression per returned doc (the
    # server-side, un-gameable floor) — the query-path analog of the read
    # path's delivery capture. The feed-as-query (D73) is the first consumer.
    surface: str | None = None
    # The content service this query is SHOWING the reader (D86): the service
    # whose docs the query surfaces (the feed's `posts`), as opposed to the
    # engagement services it joins (`reactions` / `comments`). The app declares
    # it (it knows what content it's showing); the node logs a delivery per
    # returned `doc_id` for this service. Absent = no delivery logged (the
    # query is not a content view — e.g. an aggregate / analytics query).
    content_service: ServiceName | None = None


class DeclareIndexes(BaseModel):
    token: str
    service: ServiceName
    # {name: {by: [field | {field, type}], sum?: field}}; validated by the service.
    indexes: dict[str, dict] = Field(min_length=1, max_length=8)


class ListIndexes(BaseModel):
    token: str | None = None
    service: ServiceName


class RemoveIndex(BaseModel):
    token: str
    service: ServiceName
    name: str
