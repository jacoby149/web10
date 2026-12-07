# Podcasts in web10 Social

A listener wants to put on an interview or conversation, not hunt through a
video wall. **More → Podcasts** on desktop and phone opens `/podcasts` for
signed-in and signed-out visitors. Keep the primary dock unchanged. Podcasts
includes audio and video; it is not a catch-all for television series.
The More menu uses a microphone icon for Podcasts, directly after People on
phones. On `/podcasts`, the primary
navigation stays unselected and More shows no unread badge. The badge is still
available on the Messages row in the open phone menu.

## First slice: the same listening experience

Use the Music screen, controls, queue, search, artwork, comments and collection
flows, with Podcasts copy and its own catalog. Both destinations share one
playback session; opening either catalog does not start playback. Links to an
episode or listening playlist stay on `/podcasts`. Saved Podcasts is a separate
private-by-default collection created on first save; ordinary playlists can
contain both music and episodes and each screen shows its eligible items.

Authors can mark one audio or video upload as a podcast on creation. Use an
explicit `podcast` document tag, not length, file format or hashtags to infer
intent. It takes precedence over `music`, but can coexist with `short`.
Edit mode offers the same separate-save "Mark as podcast" button beside
"Mark as music" for an existing audio/video post. Tags add: marking a music
post keeps the music tag, and the read side's podcast precedence puts the
post in Podcasts only; removing it returns the post to Music.
Keep both buttons and the Discover audience action in one compact **Post
placement** section, with one save note. Edits use the last successful tag list
and send an explicit empty list when removing the final tag. Discover remains
public; removing the Discover attachment does not make the post private.
Discover uses existing group/read rules and the shared playable-media gate.
At the Social app -> node API boundary, reuse generic posts, tag filtering,
media resolution, collections and access grants; no podcast-specific API.

## Later, if needed

Show pages, episode-series metadata, follows and resume across visits are not
part of this slice. Existing personal and group publishers can publish episodes
without that machinery. White-label instances remain separate under TABS1.
No third-party catalog import or Apple branding is implied by the label.

## Local verification

Chromium fixtures exercise More and check layout at 375, 768, 1280 and 1440px
in both themes. At 375 and 1440px, the shared player starts fixture audio,
opens the episode player and keeps playing when the reader moves to Music.
Desktop and 375px captures also verify direct episode-link rendering without
autoplay. These checks use synthetic content, not connected-node uploads or
physical-phone playback.
