# web10 Social logo options

Retired from the App Store and Join in 6.100.3; the pair read as a dating app. Current art: [social-cover](../social-cover/README.md). The notes below are history.

These PNG drafts and previews are here for comparison, not bundled with the app. The current selection is the lower two-person crop. The three-person skirt draft was the earlier selection.

- [Selected three-person artwork with transparency](web10-social-conversation-skirt-transparent.png)
- [Selected artwork on dark and white](web10-social-conversation-skirt-preview.png)
- [Two-person option, cropped at the bottom of the tile](web10-social-two-person-lower-store.png)
- [Two-person App Store card preview](web10-social-two-person-lower-card.png)

The transparent source artwork is `marketing/web10-social/public/social-conversation-pair.png`; Social uses it directly on the ice-blue bar. The App Store copy, `marketing/marketing-ui/public/brand/social-conversation-pair.png`, composites that artwork onto `#0467f2` (the operator's swatch converted to sRGB). Join retains a 192px copy of that blue composite (`social-conversation-pair-blue.png`), rounded in CSS. The install icons use the same artwork and blue with more breathing room around the figures for launcher crops. The white drafts above are retained for comparison.

For the Android launcher and startup splash, downsample the [full-bleed source](web10-social-two-person-full-bleed.png) directly, not the 256px chrome crop. From the repository root, with ImageMagick:

```sh
magick knowledge-base/strategy/brand/social-logo-options/web10-social-two-person-full-bleed.png \
  -colorspace sRGB -filter Lanczos -resize 464x464 \
  -background '#0467f2' -alpha remove -alpha off \
  -gravity NorthWest -splice 24x113 -extent 512x512 \
  PNG24:marketing/web10-social/public/logo-maskable-crisp-512.png
```
