from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.v3.service_names import GroupRoles, ServiceName


class ListIdentities(BaseModel):
    token: str


class AccountGroup(BaseModel):
    """A group the new account owns from the start. ``slug`` is its own name."""

    model_config = ConfigDict(extra="forbid")
    slug: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{0,63}$")
    roles: GroupRoles
    join_policy: str = "open"
    discoverable: bool = False
    tags: list[str] = Field(default_factory=list, max_length=20)
    membership_visibility: Literal["public", "hidden"] = "hidden"
    # Reserved principal classes only; other people join by themselves.
    public_role: str | None = None


class AccountDocument(BaseModel):
    """A document the new account authors itself, such as its profile."""

    model_config = ConfigDict(extra="forbid")
    service: ServiceName
    body: dict[str, Any]
    slugs: list[str] = Field(min_length=1, max_length=5)
    # body field -> the caller's own uploaded media, copied to the new account.
    copy_media: dict[str, str] = Field(default_factory=dict, max_length=4)


class CreateAccount(BaseModel):
    token: str
    username: str
    password: str = Field(max_length=1024)
    phone: str = Field(default="", max_length=64)
    email: str = Field(default="", max_length=320)
    groups: list[AccountGroup] = Field(default_factory=list, max_length=5)
    documents: list[AccountDocument] = Field(default_factory=list, max_length=5)
