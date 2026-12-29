# Connecting an AI assistant to a node

A person connects their own assistant (Muse first) to their node and asks it to
do things: put a file in Drive, write a note, publish a post, read their own
material. On a demo node, the operator's assistant can also set up the demo.
Operator direction, 29.12.2026. Decision: D129.

## Rules

- **It connects through a sign-in, never a pasted key.** The person approves it
  on their node and can disconnect it there. Disconnecting works immediately.
- **It acts as the person and can do no more than they can.** It never reaches
  account settings, admin settings, app grants or other apps' approval.
- **The record shows the assistant.** Posts are authored by the person, and the
  data privately records which connected app made them.
- **Acting as anyone is for demo nodes.** `ADMIN_ACT_AS_ANYONE` is off by default
  and on web10.app; it is on for the TorahAnytime demo. Where it is on, the
  identity-grant holder's assistant may use the grant too. There is no separate
  admin connection.
- **Seeded activity stays marked as seeded in the data.** Admins can see it.
- **The tool server sits beside `api/`.** "Publish a post" is an app concept, so
  the node only gains generic sign-in and permission pieces (D60).

## Order

1. **Confine assistant tokens.** Refused everywhere by default.
2. **`ADMIN_ACT_AS_ANYONE` switch.** Set it on the demo before deploying there, or
   the demo account loses its grant.
3. **Finish the sign-in.** Create the missing code table on fresh nodes (O11),
   store the app's permissions on approval, send the person back to the assistant,
   and add what MCP clients need: discovery, PKCE and client registration.
4. **User tools, first set.** Drive files, notes, Ink, posts, and reading your own
   profile, posts and files.
5. **User tools, second set.** Comments, reactions, follows, Word and Sheets.
6. **Edit any item under the grant.** Date, hashtags, kind, author, image, delete.
   Each edit records `edited_by`.
7. **Import** (NODE-SETUP2), then **seeding** (NODE-SETUP3), as tools and in the app.

## Open checks

- The demo's password gate answers API calls with 401. Muse has the gate login for
  its browser; whether its connector can also send it is untested.
- Meta says custom connector support can vary by account. Test with a real Muse
  account as soon as step 4 has one tool.
