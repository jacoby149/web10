from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints

from app.v3.service_names import ServiceName

Status = Literal["pending", "approved", "rejected", "revoked"]
_Key = Annotated[str, StringConstraints(min_length=1, max_length=512)]


class ReviewQueue(BaseModel):
    """What is waiting, or was decided (D133). Without ``group_id`` it covers the
    whole node and needs a node admin."""

    token: str
    group_id: _Key | None = None
    service: ServiceName | None = None
    status: Status = "pending"
    limit: int = Field(default=50, ge=1, le=100)
    offset: int = Field(default=0, ge=0)


class ReviewDecision(BaseModel):
    token: str
    doc_id: _Key
    group_ids: list[_Key] = Field(min_length=1, max_length=50)
    decision: Literal["approve", "reject", "revoke"]
    # The ``version`` the reviewer read. Required to approve.
    version: str | None = None
    note: str = Field(default="", max_length=500)


class MyReviews(BaseModel):
    token: str
    service: ServiceName | None = None
    status: Status | None = None
    limit: int = Field(default=50, ge=1, le=100)
    offset: int = Field(default=0, ge=0)
