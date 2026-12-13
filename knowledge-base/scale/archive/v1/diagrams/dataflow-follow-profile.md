# Follow / Profile diagram index

The previous combined flow bundled current profile loading with five different
proposals. Each question now has its own diagram and short rationale:

| Diagram | One question it answers |
|---|---|
| [Current profile load](dataflow-profile-current.md) | What does opening the profile read today? |
| [G15 header composition](dataflow-g15-profile-header.md) | Which header round trips can existing group-detail data replace? |
| [G13 graph values](dataflow-g13-graph-values.md) | What would moving membership counts/recent followers to writes add? |
| [G14 mutuals](dataflow-g14-mutuals.md) | How does one set-intersection query replace per-card enumeration? |
| [G16 face prepare](dataflow-g16-face-prepare.md) | Why do avatar and banner currently require separate face reads? |
| [G17 pre-prepare dedupe](dataflow-g17-pre-prepare-dedupe.md) | Why prepare duplicate group-attachment rows if the response keeps one post? |

All proposals preserve `group_members` and canonical documents as authority.
G13 is the only diagram here that proposes maintained graph state; its
migration/repair lifecycle is a separate, high-complexity decision. G15 does
not solve the exact unbounded following total.
