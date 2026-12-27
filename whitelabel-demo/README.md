# White-label demo — OPS

Show TorahAnytime its own social experience: its branding, a populated Torah
feed and playable shiurim, behind a password. A convincing demonstration, not
a petabyte migration wearing a nice hat.

## TorahAnytime demo

| Role | Confirmed hostname |
|---|---|
| Social UI | `https://torah.web10.app` |
| Node API | `https://api.torah.web10.app` |

DNS and deployment **exist**: both names (plus `api`, `auth`, `rtc`, `minio`
subdomains) are live on the dedicated Debian rack guest (VM 103), with public
TLS on the web10 node's edge and a Let's Encrypt certificate for the demo
names. The password gate (DEMO2), branding (DEMO1) and content seeding are
still open, so the demo is currently **publicly reachable and open to signup**
with no content. See the [ops log](OPS-LOG.md). Do not reuse the public web10
node. Partner-provided hosting remains a separate discussion for a later pilot.

## Files

| File | Purpose |
|---|---|
| [gate/README.md](gate/README.md) | Authelia + nginx `auth_request` edge password gate covering all 5 demo hostnames (`DEMO2`) |
| [BRAND-REFERENCES.md](BRAND-REFERENCES.md) | Dated TorahAnytime brand palette/font inventory (`THEME0`) and `presets/torah-anytime.json` |
| [OPS.md](OPS.md) | DNS, TLS, isolated stack, password gate, verification and rollback |
| [CONTENT.md](CONTENT.md) | Select, download and stock an attributed Torah sample |
| [OPS-LOG.md](OPS-LOG.md) | Sanitized dated execution receipts; planning is separate from live changes |

Source of product scope and sent offer:
[partner brief](../knowledge-base/strategy/torah-anytime.md).
Execution queue: [plan](../knowledge-base/strategy/plan.md) and
[partnership lane](../knowledge-base/strategy/parallel-execution.md).

## Build only what the demo needs

1. Node Settings: editable **Logo for light mode / Logo for dark mode**,
   persisted through the existing `logo_light` / `logo_dark` fields and used
   by the actual demo UI. This feature is queued, not implemented here.
2. A real server/edge password gate around the isolated demo and its content
   routes. Normal web10 account authorization remains behind it.
3. A small selection of rabbis/shiurim from TorahAnytime's supported downloads,
   with permission, attribution and working media—not placeholder cards.

Use the existing applications; this folder is their operating kit, not a
forked social app. **Use the same participation, account, posting, commenting
and moderation policy as web10-social for the first demo.** Keep existing
authorization intact; do not introduce speaker-only posting, new account
levels, an approval queue or “Log in with TorahAnytime” for this showcase.
Normal demo accounts are separate from real TorahAnytime identities. The outer
password gate limits access to the showcase; it is not speaker approval.

The sequence is **show → learn their policies → propose the integration**:
first let them experience TorahAnytime Social with their branding/content;
then ask how accounts, speakers, comments, inappropriate content and moderation
work today and what they want to change. Discuss account/catalog syncing and
login options at that point, without promising an existing integration.
Write a tailored proposal from their answers, identifying confirmed facts,
open questions, permission changes, integration requirements and bounded scope.

**Demo Part 2 — mirror their confirmed policies.** After they agree the bounded
policy scope, demonstrate those account/publishing/comment/moderation workflows
on the isolated demo and let their team validate them. Use their answers, not
our speaker-approval hypothesis. Exercise real allowed/denied operations and
moderator actions, not just different buttons. Record mismatches and refine
the proposal before rollout. This is a second showcase, not a new requirement
for Part 1; `DEMO2` in the task queue still means the password-gate bite.

Login/account/catalog synchronization is separate: include it in Part 2 only
if explicitly agreed and technically available. Mirrored policies do not imply
working TorahAnytime SSO or a full sync. No production-policy claim follows
from a curated private demo alone.

## Start here

Read OPS.md before making changes. Get the approved target server/public IP,
private access mechanism, logo pair, content selection/limits and permission
to rehost the sample. Provision secrets out of band. Do not paste passwords,
tokens, signed media URLs or private server addresses into these docs.

No live DNS/server changes, downloads or deployment were performed when this
kit was created. No executable deploy configuration is supplied yet; routing
and access-gate design must be resolved before building one.
