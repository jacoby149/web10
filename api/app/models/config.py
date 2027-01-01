from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.services.theme import (
    validate_app_settings,
    validate_fonts,
    validate_logo_url,
    validate_nav_labels,
    validate_palette,
    validate_short_text,
)
from app.v3.service_names import ServiceName


class SetupRequest(BaseModel):
    """First-run setup wizard payload."""

    provider: str
    admin_username: str
    admin_password: str
    db_url: str = ""
    db_name: str = "web10"
    brand_text: str = "web10"
    beta_required: bool = False
    verify_required: bool = False
    require_contact: bool = False
    pay_required: bool = False
    beta_code: str = ""
    free_credits: float = 0.10
    free_space: int = 8
    cors_service_managers: str = "auth.localhost"
    s3_endpoint: str = "http://minio:9000"
    s3_bucket: str = "web10-media"
    s3_access_key: str = "minioadmin"
    s3_secret_key: str = "minioadmin"
    twilio_service: str = ""
    twilio_account_sid: str = ""
    twilio_auth_token: str = ""
    twilio_number: str = ""


class SetupStatus(BaseModel):
    """Response from GET /setup."""

    configured: bool
    has_admin: bool


class ConfigUpdate(BaseModel):
    """Partial config update — only provided fields are changed."""

    model_config = ConfigDict(extra="allow")
    provider: str | None = None
    beta_required: bool | None = None
    verify_required: bool | None = None
    require_contact: bool | None = None
    pay_required: bool | None = None
    beta_code: str | None = None
    free_credits: float | None = None
    free_space: int | None = None
    cors_service_managers: str | None = None
    s3_endpoint: str | None = None
    s3_bucket: str | None = None
    s3_access_key: str | None = None
    s3_secret_key: str | None = None
    s3_region: str | None = None
    s3_use_ssl: bool | None = None
    max_upload_size: int | None = None
    twilio_service: str | None = None
    twilio_account_sid: str | None = None
    twilio_auth_token: str | None = None
    twilio_number: str | None = None
    dev_pay_pct: int | None = None
    posthog_enabled: bool | None = None
    posthog_replay_enabled: bool | None = None
    posthog_project_key: str | None = Field(default=None, pattern=r"^(?:phc_[A-Za-z0-9_-]{8,200})?$")
    posthog_host: Literal["https://us.i.posthog.com", "https://eu.i.posthog.com"] | None = None
    sensitive_words: list[str] | None = None
    auto_moderate: bool | None = None
    moderation_enabled: bool | None = None
    auto_hide_users: list[str] | None = None
    # Approval before publishing (D133): nowhere, the discover board, or every
    # group people outside it can read.
    review_scope: Literal["off", "discover", "public"] | None = None
    review_services: list[ServiceName] | None = Field(default=None, max_length=50)
    review_trusted_users: list[str] | None = None
    node_ad_percentage: int | None = None
    node_ad_overwrite: bool | None = None
    brand_text: str | None = Field(default=None, max_length=80)
    logo_dark: str | None = None
    logo_light: str | None = None
    brand_favicon: str | None = None
    brand_tagline: str | None = None
    brand_banner: str | None = None
    brand_banner_link: str | None = None
    brand_banner_cta: str | None = None
    brand_nav_labels: dict[str, str] | None = None
    theme_light: dict[str, str] | None = None
    theme_dark: dict[str, str] | None = None
    theme_fonts: dict[str, str] | None = None
    # Public per-app settings, served by GET /theme. Never put secrets here.
    app_settings: dict[str, dict] | None = None
    token_expire_minutes: int | None = None
    admins: list[str] | None = None

    @field_validator("logo_dark", "logo_light", "brand_favicon", "brand_banner_link")
    @classmethod
    def _check_logo_url(cls, v: str | None, info):
        if v is None:
            return None
        return validate_logo_url(v, info.field_name)

    @field_validator("brand_tagline")
    @classmethod
    def _check_tagline(cls, v: str | None):
        if v is None:
            return None
        return validate_short_text(v, "brand_tagline", 160)

    @field_validator("brand_banner")
    @classmethod
    def _check_banner(cls, v: str | None):
        if v is None:
            return None
        return validate_short_text(v, "brand_banner", 240)

    @field_validator("brand_banner_cta")
    @classmethod
    def _check_banner_cta(cls, v: str | None):
        if v is None:
            return None
        return validate_short_text(v, "brand_banner_cta", 40)

    @field_validator("brand_nav_labels")
    @classmethod
    def _check_nav_labels(cls, v: dict[str, str] | None):
        if v is None:
            return None
        return validate_nav_labels(v)

    @field_validator("app_settings")
    @classmethod
    def _check_app_settings(cls, v: dict[str, dict] | None):
        return None if v is None else validate_app_settings(v)

    @field_validator("theme_light", "theme_dark")
    @classmethod
    def _check_theme_palette(cls, v: dict[str, str] | None, info):
        if v is None:
            return None
        return validate_palette(v, info.field_name)

    @field_validator("theme_fonts")
    @classmethod
    def _check_theme_fonts(cls, v: dict[str, str] | None):
        if v is None:
            return None
        return validate_fonts(v)
