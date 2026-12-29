"""Generic, safe node-theme builder and CSS generator (D60-clean).

Stores only structured, strictly validated presentation values in node_config:
- brand_text (display name)
- logo_light / logo_dark (https/http URL or root-relative path)
- theme_light / theme_dark (exact #RRGGBB hex tokens from an allowlisted set)
- theme_fonts (allowlisted self-hosted font keys only)

Serves BOTH:
- `GET /theme` (JSON) for editors, logos, brand names, and non-CSS clients
- `GET /theme.css` (generated CSS custom properties only — zero arbitrary
  selectors, zero url(), zero @import, zero untrusted strings).
"""

from __future__ import annotations

import hashlib
import json
import re
from urllib.parse import urlsplit

HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")

ALLOWED_PALETTE_KEYS: tuple[str, ...] = (
    "brand",
    "brand_muted",
    "brand_foreground",
    "secondary",
    "background",
    "surface",
    "elevated",
    "border",
    "foreground",
    "muted_foreground",
)

# Allowlisted self-hosted font families (never remote font URLs or arbitrary strings).
ALLOWED_FONT_STACKS: dict[str, str] = {
    "inter": "'Inter Variable', 'Inter', ui-sans-serif, system-ui, sans-serif",
    "space-grotesk": "'Space Grotesk Variable', 'Space Grotesk', ui-sans-serif, system-ui, sans-serif",
    "manrope": "'Manrope Variable', 'Manrope', 'Inter Variable', 'Inter', ui-sans-serif, system-ui, sans-serif",
    "playfair-display": "'Playfair Display', Georgia, ui-serif, serif",
    "system": "ui-sans-serif, system-ui, -apple-system, sans-serif",
}

ALLOWED_FONT_SLOTS: tuple[str, ...] = ("sans", "display")

ALLOWED_NAV_LABEL_KEYS: tuple[str, ...] = ("people", "posts", "video", "shorts", "music", "shiurim", "podcasts")

APP_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
APP_SETTINGS_MAX_BYTES = 16_384

_DIRECT_CSS_VARS: dict[str, str] = {
    "brand": "--color-brand",
    "brand_muted": "--color-brand-muted",
    "brand_foreground": "--color-brand-foreground",
    "secondary": "--color-brand-secondary",
    "background": "--color-background",
    "surface": "--color-surface",
    "elevated": "--color-elevated",
    "border": "--color-border",
    "foreground": "--color-foreground",
    "muted_foreground": "--color-muted-foreground",
}

_MODE_SELECTORS: dict[str, tuple[str, ...]] = {
    "light": (':root[data-theme="light"]',),
    "dark": (":root", ':root[data-theme="dark"]'),
}


def validate_hex_color(value: object, field: str) -> str:
    if not isinstance(value, str) or not HEX_COLOR_RE.match(value.strip()):
        raise ValueError(f"{field} must be a 6-digit hex color like #1873E7")
    return value.strip().upper()


def validate_logo_url(value: object, field: str) -> str:
    if not isinstance(value, str):
        raise ValueError(f"{field} must be a string URL or relative path")
    cleaned = value.strip()
    if not cleaned:
        return ""
    if len(cleaned) > 1024:
        raise ValueError(f"{field} is too long")
    if any(ord(ch) <= 32 or ord(ch) >= 127 for ch in cleaned) or any(
        ch in cleaned for ch in ('"', "'", "<", ">", "\\")
    ):
        raise ValueError(f"{field} contains disallowed characters")
    if cleaned.startswith("/") and not cleaned.startswith("//"):
        return cleaned
    parsed = urlsplit(cleaned)
    if parsed.scheme not in ("https", "http") or not parsed.netloc or parsed.username or parsed.password:
        raise ValueError(f"{field} must be an http(s) URL or root-relative path")
    return cleaned


def validate_palette(raw: object, field: str) -> dict[str, str]:
    if raw is None:
        return {}
    if not isinstance(raw, dict):
        raise ValueError(f"{field} must be an object mapping token names to #RRGGBB hex colors")
    out: dict[str, str] = {}
    for key, val in raw.items():
        if key not in ALLOWED_PALETTE_KEYS:
            raise ValueError(f"{field} contains unknown color token: {key}")
        if val is None or (isinstance(val, str) and not val.strip()):
            continue
        out[key] = validate_hex_color(val, f"{field}.{key}")
    return out


def validate_fonts(raw: object, field: str = "theme_fonts") -> dict[str, str]:
    if raw is None:
        return {}
    if not isinstance(raw, dict):
        raise ValueError(f"{field} must be an object mapping font slots to allowlisted keys")
    out: dict[str, str] = {}
    for slot, val in raw.items():
        if slot not in ALLOWED_FONT_SLOTS:
            raise ValueError(f"{field} contains unknown font slot: {slot}")
        if val is None or (isinstance(val, str) and not val.strip()):
            continue
        if not isinstance(val, str) or val.strip() not in ALLOWED_FONT_STACKS:
            raise ValueError(f"{field}.{slot} must be one of: {', '.join(sorted(ALLOWED_FONT_STACKS))}")
        out[slot] = val.strip()
    return out


def _hex_to_rgb(color: str) -> tuple[int, int, int]:
    c = color.lstrip("#")
    return int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16)


def _rgb_to_hex(r: int, g: int, b: int) -> str:
    return f"#{max(0, min(255, round(r))):02X}{max(0, min(255, round(g))):02X}{max(0, min(255, round(b))):02X}"


def _mix(a: str, b: str, weight_b: float) -> str:
    ar, ag, ab = _hex_to_rgb(a)
    br, bg, bb = _hex_to_rgb(b)
    w = max(0.0, min(1.0, weight_b))
    return _rgb_to_hex(ar * (1 - w) + br * w, ag * (1 - w) + bg * w, ab * (1 - w) + bb * w)


def _luminance(color: str) -> float:
    def ch(v: int) -> float:
        x = v / 255.0
        return x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4

    r, g, b = _hex_to_rgb(color)
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)


def _safe_logo_or_empty(value: object) -> str:
    try:
        return validate_logo_url(value, "logo")
    except ValueError:
        return ""


def _safe_palette(raw: object) -> dict[str, str]:
    if not isinstance(raw, dict):
        return {}
    out: dict[str, str] = {}
    for key, val in raw.items():
        if key in ALLOWED_PALETTE_KEYS and isinstance(val, str) and HEX_COLOR_RE.match(val.strip()):
            out[key] = val.strip().upper()
    return out


def _safe_fonts(raw: object) -> dict[str, str]:
    if not isinstance(raw, dict):
        return {}
    out: dict[str, str] = {}
    for slot, val in raw.items():
        if slot in ALLOWED_FONT_SLOTS and isinstance(val, str) and val.strip() in ALLOWED_FONT_STACKS:
            out[slot] = val.strip()
    return out


def validate_short_text(value: object, field: str, max_len: int) -> str:
    if not isinstance(value, str):
        raise ValueError(f"{field} must be a string")
    cleaned = value.strip()
    if len(cleaned) > max_len:
        raise ValueError(f"{field} must be at most {max_len} characters")
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in cleaned):
        raise ValueError(f"{field} contains disallowed control characters")
    return cleaned


def validate_nav_labels(raw: object, field: str = "brand_nav_labels") -> dict[str, str]:
    if raw is None:
        return {}
    if not isinstance(raw, dict):
        raise ValueError(f"{field} must be an object mapping navigation ids to display labels")
    out: dict[str, str] = {}
    for key, val in raw.items():
        if key not in ALLOWED_NAV_LABEL_KEYS:
            raise ValueError(f"{field} contains unknown nav id: {key}")
        if val is None or (isinstance(val, str) and not val.strip()):
            continue
        out[key] = validate_short_text(val, f"{field}.{key}", 24)
    return out


def validate_app_settings(raw: object, field: str = "app_settings") -> dict[str, dict]:
    """Public, operator-chosen settings an app reads at startup, keyed by app.

    The node stores and serves them without interpreting them (D60): each app
    validates its own fields. Only the shape and the total size are checked.
    """
    if not isinstance(raw, dict):
        raise ValueError(f"{field} must be an object mapping app ids to settings objects")
    for app_id, value in raw.items():
        if not isinstance(app_id, str) or not APP_ID_RE.match(app_id):
            raise ValueError(f"{field} contains an invalid app id")
        if not isinstance(value, dict):
            raise ValueError(f"{field}.{app_id} must be an object")
    try:
        size = len(json.dumps(raw, allow_nan=False).encode("utf-8"))
    except (TypeError, ValueError, RecursionError):
        raise ValueError(f"{field} must be plain JSON") from None
    if size > APP_SETTINGS_MAX_BYTES:
        raise ValueError(f"{field} must be at most {APP_SETTINGS_MAX_BYTES} bytes")
    return raw


def _safe_app_settings(raw: object) -> dict[str, dict]:
    try:
        return validate_app_settings(raw) if raw else {}
    except ValueError:
        return {}


def _safe_text(value: object, max_len: int) -> str:
    if not isinstance(value, str):
        return ""
    cleaned = value.strip()
    if len(cleaned) > max_len or any(ord(ch) < 32 or ord(ch) == 127 for ch in cleaned):
        return ""
    return cleaned


def _safe_nav_labels(raw: object) -> dict[str, str]:
    if not isinstance(raw, dict):
        return {}
    out: dict[str, str] = {}
    for key, val in raw.items():
        if key in ALLOWED_NAV_LABEL_KEYS:
            cleaned = _safe_text(val, 24)
            if cleaned:
                out[key] = cleaned
    return out


def build_theme_payload(cfg: dict) -> dict:
    """Build the sanitized, versioned public theme payload from effective_config()."""
    raw_name = cfg.get("brand_text")
    brand_name = raw_name.strip()[:80] if isinstance(raw_name, str) and raw_name.strip() else "web10"
    payload = {
        "version": 1,
        "brand_name": brand_name,
        "logo_light": _safe_logo_or_empty(cfg.get("logo_light")),
        "logo_dark": _safe_logo_or_empty(cfg.get("logo_dark")),
        "favicon": _safe_logo_or_empty(cfg.get("brand_favicon")),
        "tagline": _safe_text(cfg.get("brand_tagline"), 160),
        "banner": _safe_text(cfg.get("brand_banner"), 240),
        "banner_link": _safe_logo_or_empty(cfg.get("brand_banner_link")),
        "banner_cta": _safe_text(cfg.get("brand_banner_cta"), 40),
        "nav_labels": _safe_nav_labels(cfg.get("brand_nav_labels")),
        "palette": {
            "light": _safe_palette(cfg.get("theme_light")),
            "dark": _safe_palette(cfg.get("theme_dark")),
        },
        "fonts": _safe_fonts(cfg.get("theme_fonts")),
        "app_settings": _safe_app_settings(cfg.get("app_settings")),
    }
    digest = hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()[:16]
    payload["etag"] = f'"{digest}"'
    return payload


def _palette_declarations(mode: str, palette: dict[str, str]) -> list[str]:
    decls: list[str] = []
    for key, value in palette.items():
        css_var = _DIRECT_CSS_VARS.get(key)
        if css_var:
            decls.append(f"  {css_var}: {value};")

    # Derive coordinated companion tokens from `brand` so setting one hex
    # updates hover, tint, focus ring, foreground, and ambient glow cleanly.
    brand = palette.get("brand")
    if brand:
        if mode == "light":
            decls.append(f"  --color-brand-300: {_mix(brand, '#000000', 0.35)};")
            decls.append(f"  --color-brand-400: {_mix(brand, '#000000', 0.18)};")
            decls.append(f"  --color-brand-600: {_mix(brand, '#000000', 0.12)};")
            if "brand_muted" not in palette:
                decls.append(f"  --color-brand-muted: {_mix(brand, '#FFFFFF', 0.88)};")
        else:
            decls.append(f"  --color-brand-300: {_mix(brand, '#FFFFFF', 0.55)};")
            decls.append(f"  --color-brand-400: {_mix(brand, '#FFFFFF', 0.30)};")
            decls.append(f"  --color-brand-600: {_mix(brand, '#000000', 0.15)};")
            if "brand_muted" not in palette:
                decls.append(f"  --color-brand-muted: {_mix(brand, '#09090B', 0.78)};")
        if "brand_foreground" not in palette:
            fg = "#09090B" if _luminance(brand) > 0.55 else "#FAFAFA"
            decls.append(f"  --color-brand-foreground: {fg};")
        decls.append(f"  --color-ring: {brand};")
        decls.append(f"  --color-glow: color-mix(in srgb, {brand} 15%, transparent);")
        decls.append(f"  --color-glow-intense: color-mix(in srgb, {brand} 35%, transparent);")

    secondary = palette.get("secondary")
    if secondary:
        if mode == "light":
            decls.append(f"  --color-brand-secondary-muted: {_mix(secondary, '#FFFFFF', 0.90)};")
            decls.append(f"  --color-brand-secondary-text: {_mix(secondary, '#000000', 0.30)};")
        else:
            decls.append(f"  --color-brand-secondary-muted: {_mix(secondary, '#0B111A', 0.80)};")
            decls.append(f"  --color-brand-secondary-text: {_mix(secondary, '#FFFFFF', 0.32)};")

    if "surface" in palette:
        decls.append(f"  --color-card: {palette['surface']};")
    if "foreground" in palette:
        decls.append(f"  --color-card-foreground: {palette['foreground']};")
        decls.append(f"  --color-popover-foreground: {palette['foreground']};")
        decls.append(f"  --color-primary: {palette['foreground']};")
    if "elevated" in palette:
        decls.append(f"  --color-muted: {palette['elevated']};")
        decls.append(f"  --color-popover: {palette['elevated']};")
    if "border" in palette:
        decls.append(f"  --color-input: {palette['border']};")
    if "background" in palette:
        decls.append(f"  --color-primary-foreground: {palette['background']};")

    return decls


def render_theme_css(payload: dict) -> str:
    """Generate safe, declarative CSS custom properties from a validated theme payload."""
    blocks: list[str] = []

    fonts = payload.get("fonts") or {}
    font_decls: list[str] = []
    if fonts.get("sans") in ALLOWED_FONT_STACKS:
        font_decls.append(f"  --font-sans: {ALLOWED_FONT_STACKS[fonts['sans']]};")
    if fonts.get("display") in ALLOWED_FONT_STACKS:
        font_decls.append(f"  --font-display: {ALLOWED_FONT_STACKS[fonts['display']]};")
    if font_decls:
        blocks.append(":root {\n" + "\n".join(font_decls) + "\n}")

    palettes = payload.get("palette") or {}
    for mode in ("dark", "light"):
        decls = _palette_declarations(mode, palettes.get(mode) or {})
        if decls:
            selectors = ",\n".join(_MODE_SELECTORS[mode])
            blocks.append(f"{selectors} {{\n" + "\n".join(decls) + "\n}")

    if not blocks:
        return "/* web10 default theme */\n"
    return "/* web10 generated node theme — do not edit by hand */\n" + "\n\n".join(blocks) + "\n"
