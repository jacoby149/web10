# Approval Before Publishing (D133)

A generic protocol feature that lets a group or a node hold documents until a reviewer approves them. It works for posts, comments, articles, shop listings, or any other document service without adding app-specific concepts to `api/` (D60).

## Core model

> Your role decides whether a write starts as approved or pending. Moderators can change the status at any time. Each group decides for itself.

- **`create` vs `submit`:** `create` publishes on arrival. `submit` ("create lite") writes the document and attaches it as `pending`. If a role grants both `create` and `submit`, `create` wins (union semantics, D58).
- **App trust:** the existing app-contract `create` permission covers `submit`, since submitting is the weaker action.
- **Per-`(group_id, doc_id)` state:** status lives in `group_hidden_docs` (extended with `state`, `author_key`, `submitted_by`, `reasons`, `note`, `node`), never inside the author-controlled document `body`.
  - Missing row = approved on arrival (`create`), zero migration and zero extra write cost on normal posting.
  - `pending`, `rejected`, `revoked`, and legacy `hidden` rows keep `deleted = 0`, so every read path that already filters `group_hidden_docs` automatically hides them (feeds, `w.query`, `indexes`, `rankings`, `index_texts`, `read_docs_by_ref`, `read_ref_counts_by_ref`, `resolve_pinned_ads`, `get_active_node_ads`, `can_read_carrier_post`).
  - `approved` rows are appended with `deleted = 1` and `state = 'approved'` so reviewers/history survive while reads treat the doc as visible.
- **Fail-closed:** on `/v3/create`, `/v3/update`, `/v3/attachment`, and `/v3/identities/create`, the hold row is saved **before** attaching the document or saving the new text. If saving the hold or reading `node_config` fails, the write fails instead of publishing unreviewed content.
- **Re-review on edit:** editing the body of a document in a group that requires approval returns an `approved` document to `pending`. Editing or re-attaching a `revoked` document stays `revoked`.
- **Approval race guard:** approving requires passing the `version` (`updated_at`) the reviewer read; stale approvals return `409`, and a concurrent edit landing mid-approval flips the document back to `pending`.
- **Legacy `unhide` guard:** `POST /v3/groups/unhide` refuses (`409`) documents in `pending`, `rejected`, or `revoked` state so hiding a pending item cannot bypass review.

## Node-wide switch

Configured in `node_config` (admin only, via `/config/update`):

| Field | Values | Default | Meaning |
|---|---|---|---|
| `review_scope` | `"off"` \| `"discover"` \| `"public"` | `"off"` | Off, Discover board only, or every group outsiders can read/self-join |
| `review_services` | `list[ServiceName]` | `[]` | Which document services the node rule holds |
| `review_trusted_users` | `list[str]` | `[]` | Usernames that skip the node rule (node admins always skip) |
| `review_since` | `int` (microseconds) | `0` | Stamped when `review_scope` flips to `"public"`; docs written since then are held if a private group opens later |

- A **node hold** sets `node = 1`. Even if the author owns the group (e.g. their own followers group), only a node admin can approve or reject it. Group moderators can still **revoke** it.
- Private groups (such as DMs and private drafts) are never held by `review_scope`.
- Opening a private group (`add_group_member('anyone', ...)`, `join_policy='open'`, or changing `roles` to grant `readAll`) runs `reviews.before_opening` to hold unreviewed docs written since `review_since`.
- Note: `_heal_discover_group_roles()` resets Discover's contract on boot, so node-wide Discover approval uses `review_scope="discover"` rather than editing `DISCOVER_ROLES`.

## Endpoints

All three endpoints reject delegated assistant tokens (`client_id`) until explicitly approved in D130.

- `POST /v3/reviews/queue` — `{ group_id?, service?, status?, limit?, offset? }`. Omitting `group_id` requires node admin. Moderators need `hideAll` on the service in that group. Returns `{ items, next_offset }` with `can_decide` per row.
- `POST /v3/reviews/decide` — `{ doc_id, group_ids, decision: "approve"|"reject"|"revoke", version?, note? }`. Non-admins receive the same `401` (`exceptions.CRUD`) for unauthorized groups and missing documents to prevent doc-id enumeration.
- `POST /v3/reviews/mine` — `{ service?, status?, limit?, offset? }`. Caller's own documents and submissions (with `reviewed_by` stripped).

## Verification

- Real ClickHouse: `api/tests/reviews_clickhouse.py` (CI job in `.github/workflows/api.yml`) — tests `submit`, `create`, `approve`, `reject`, `revoke`, edits, re-attach, stale approval races, failed-hold fail-closed behavior, node ads, shared index totals, `review_scope="discover"|"public"`, private-then-open groups, and every read path with indexes on and off.
- Unit tests: `api/tests/test_reviews.py`, `sdk/src/v3.test.ts`, `appathon/ink/src/moderation.test.ts`.
- Independent security review and live rollout remain OPEN.
