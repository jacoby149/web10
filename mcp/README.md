# web10 MCP server

Lets a person's AI assistant (Muse, or any MCP client) use their web10 node by
tool call. It acts as that person, with only what they approved. Plan:
[assistant connections](../knowledge-base/strategy/assistant-connections.md).

## Tools

| Area | Tools |
| --- | --- |
| Person | `get_my_profile` |
| Drive | `drive_list`, `drive_read`, `drive_create_folder`, `drive_create_note`, `drive_update_note`, `drive_upload`, `drive_start_upload`, `drive_finish_upload`, `drive_organize` |
| Ink | `ink_list`, `ink_read`, `ink_save_draft`, `ink_publish` |
| Social | `posts_mine`, `posts_discover`, `posts_publish` |

Not here: deleting for good, sharing files, comments, reactions, follows, editing
inside Word or Excel files, images on posts, and anything for admins.

Files are saved by Drive's and Ink's own code, so the apps open them normally.
The server keeps nothing between requests and never logs content or tokens.

## Connect Muse

Ask Muse, with your node's address:

> Create a custom connector for a remote MCP server named web10. Transport:
> Streamable HTTP. URL: https://mcp.example.com/mcp. Sign-in: OAuth.

Muse opens your node's approval screen. To disconnect, remove Muse from your
connected apps in the authenticator.

## Run it

| Variable | Meaning |
| --- | --- |
| `API_ORIGIN` | The node, e.g. `https://api.web10.app` |
| `INTERNAL_API_ORIGIN` | Optional in-network API address (for nodes behind a password gate) |
| `INTERNAL_S3_ORIGIN` | Optional in-network S3 address with the same hostname as presigned URLs |
| `MCP_ORIGIN` | This server's own public https address |
| `DRIVE_ORIGIN`, `INK_ORIGIN`, `SOCIAL_ORIGIN` | Optional; adds links to results |
| `PORT` | Default 8090 |

```sh
bun install && bun run check && bun run test
API_ORIGIN=http://api.localhost MCP_ORIGIN=http://localhost:8090 bun run start
```

On a deployed node it is off until the stack turns on the `mcp` profile
(`COMPOSE_PROFILES=mcp`), sets `MCP_ORIGIN`, and routes that https address to
`${STACK}-mcp:8090`. The assistant's servers must reach both that address and the
node's API, so a password gate in front of either one blocks it.

`scripts/live-check.ts` connects like a real assistant and tries every kind of
tool. Run it with a throwaway account's token in `WEB10_SESSION`.
