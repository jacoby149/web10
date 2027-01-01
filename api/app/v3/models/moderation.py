from pydantic import BaseModel


class ModerationFlags(BaseModel):
    """Admin requests the content-moderation review queue (D59).

    Optional ``service`` narrows the queue to flags recorded for one document
    service (e.g. ``web10_ink_articles``). Omitted returns all flags.
    """

    token: str
    service: str | None = None


class ModerationAutoHide(BaseModel):
    """Admin adds or removes a username from the node's ``auto_hide_users``
    list (D59). ``hide=True`` adds (keep hiding their future posts from
    discover); ``hide=False`` removes (restore future discover visibility)."""

    token: str
    username: str
    hide: bool = True


class ModerationBan(BaseModel):
    """Admin adds or removes a username from the node's ``banned_users`` list
    (D59a — the node-level ban). ``ban=True`` bans (their content is filtered
    out of every read path); ``ban=False`` unbans (their content returns)."""

    token: str
    username: str
    ban: bool = True
