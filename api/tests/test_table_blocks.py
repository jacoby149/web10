"""Writes that meet a table swap. The swap itself needs a real engine: table_blocks_clickhouse.py."""

from unittest.mock import MagicMock

import pytest

from app.v3.services import clickhouse as ch
from app.v3.services import table_blocks
from app.v3.services.safe_query import UnsafeQueryError, build_safe_query


@pytest.mark.parametrize("name", ["command", "insert"])
def test_a_write_is_repeated_only_for_a_swap(monkeypatch, name):
    monkeypatch.setattr(ch.time, "sleep", lambda s: None)
    client = MagicMock()
    monkeypatch.setattr(ch, "_get_client", lambda: client)
    write = getattr(client, name)

    swapped = ch._ch_exceptions.Error("code: 741 (TABLE_UUID_MISMATCH)")
    write.side_effect = [swapped, swapped, "saved"]
    assert getattr(ch.client, name)("documents", [1]) == "saved"
    assert write.call_count == 3

    write.reset_mock()
    write.side_effect = ch._ch_exceptions.Error("code: 241 (MEMORY_LIMIT_EXCEEDED)")
    with pytest.raises(ch._ch_exceptions.Error):
        getattr(ch.client, name)("documents", [1])
    assert write.call_count == 1

    write.reset_mock()
    write.side_effect = swapped
    with pytest.raises(ch._ch_exceptions.Error):
        getattr(ch.client, name)("documents", [1])
    assert write.call_count == 5


@pytest.mark.parametrize("table", table_blocks.TABLES)
def test_an_app_query_cannot_name_the_second_copy(table):
    for name in (table_blocks._other(table), table_blocks._mirror(table)):
        with pytest.raises(UnsafeQueryError):
            build_safe_query(f"SELECT doc_id FROM {name}", {name: ["g"]})
