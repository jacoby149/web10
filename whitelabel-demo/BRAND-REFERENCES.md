# TorahAnytime brand references (THEME0)

Captured on **25.12.2026** from the public site (`https://www.torahanytime.com/`,
its `/manifest.json`, and its production stylesheets). No partner brand kit has
been provided yet.

## Verified values (public site)

| Role | Value | Source |
|---|---|---|
| Primary blue (`50`) | `#F3F8FE` (`rgb(243 248 254)`) | `.bg-primary-color-50` |
| Primary blue (`100`) | `#E8F1FD` (`rgb(232 241 253)`) | `.bg-primary-color-100` |
| Primary blue (`400`) | `#5D9DEE` (`rgb(93 157 238)`) | `.bg-primary-color-400` |
| Primary blue (`500`) | `#1873E7` (`rgb(24 115 231)`) | `.bg-primary-color-500` / `.text-primary-color-500` |
| Primary blue (`600`) | `#1668D0` (`rgb(22 104 208)`) | `.bg-primary-color-600` |
| Primary blue (`700`) | `#1256AD` (`rgb(18 86 173)`) | `.bg-primary-color-700` |
| Secondary orange (`50`) | `#FFF9F2` (`rgb(255 249 242)`) | `.bg-secondary-color-50` |
| Secondary orange (`100`) | `#FFF2E6` (`rgb(255 242 230)`) | `.bg-secondary-color-100` |
| Secondary orange (`500`) | `#F48204` (`rgb(244 130 4)`) | `.bg-secondary-color-500` |
| Secondary orange (`600`) | `#E17100` (`rgb(225 113 0)`) | `.bg-secondary-color-600` |
| Light background | `#FCFDFD` | `/manifest.json` (`background_color`) |
| PWA icons | `/logos/icon-192x192.png` … `icon-512x512.png` | `/manifest.json` (not rehosted here; confirm rights before uploading) |
| Fonts | `Manrope` (200–800), `Playfair Display` (400–900), `Roboto` (300–700) | production CSS `@font-face` rules |

## Proposed adaptations (not published on `torahanytime.com`)

- **Dark mode palette** (`presets/torah-anytime.json` → `theme_dark`): adapted
  navy-slate surfaces (`#0B111A` / `#111A27` / `#182436`) paired with their
  verified `primary-color-400` (`#5D9DEE`) and `secondary-color-500` (`#F48204`).
- **Fonts:** preset keeps the already self-hosted `inter` / `space-grotesk`
  stacks so no unbundled remote font URLs are required. `manrope` and
  `playfair-display` are allowlisted in `api/app/services/theme.py` for when
  matching `@fontsource` packages are bundled (verify licensing + Hebrew/RTL
  fallback coverage before switching).

## Applying the preset to the demo node

Edit `brand_text`, `logo_light`, `logo_dark`, and colors in **Node Settings →
Branding & Theme** on `https://auth.torah.web10.app`, or POST the JSON object
(excluding `_comment`) as `update` to `https://api.torah.web10.app/config/update`
with an admin token.
