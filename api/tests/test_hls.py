"""Tests for the HLS streaming helpers + endpoints (D44 — the video spine).

The helpers are pure (sig mint/verify, manifest synthesis, segment-key
validation) and tested directly. The endpoints are tested with the S3 client
and the access re-check mocked — the security seams under test are: sig
verification (bad/expired/wrong-doc → 403), the access re-check
(non-member → 403), and segment-key traversal rejection.
"""

from unittest.mock import MagicMock, patch

import jwt
import pytest
from fastapi.testclient import TestClient

import app.settings as settings
from app.main import app as fastapi_app
from app.services import hls, transcode

# ---------------------------------------------------------------------------
# Pure helpers
# ---------------------------------------------------------------------------


class TestHlsPrefix:
    def test_prefix_is_the_dir_plus_hls(self):
        assert hls.hls_prefix("alice/abc123/vacation.mp4") == "alice/abc123/hls"

    def test_prefix_single_segment_key(self):
        assert hls.hls_prefix("video.mp4") == "hls"


class TestSig:
    def test_mint_verify_roundtrip(self):
        sig = hls.mint_sig("alice", "doc-1", "alice/abc/hls")
        payload = hls.verify_sig(sig, "doc-1")
        assert payload["username"] == "alice"
        assert payload["doc_id"] == "doc-1"
        assert payload["prefix"] == "alice/abc/hls"
        # The D58 principal-class flag rides in the sig (default: anon read).
        assert payload["authenticated"] is False

    def test_mint_carries_authenticated_flag(self):
        """The re-check must evaluate the same D58 principal classes the read
        used — an authenticated read mints a sig that says so (an anon-minted
        sig must not unlock authenticated-only grants on re-check)."""
        sig = hls.mint_sig("bob", "doc-1", "alice/abc/hls", authenticated=True)
        payload = hls.verify_sig(sig, "doc-1")
        assert payload["authenticated"] is True

    def test_verify_rejects_wrong_doc(self):
        sig = hls.mint_sig("alice", "doc-1", "alice/abc/hls")
        with pytest.raises(ValueError, match="does not match"):
            hls.verify_sig(sig, "doc-2")

    def test_verify_rejects_expired(self, monkeypatch):
        monkeypatch.setattr(settings, "HLS_SIG_TTL", -10)  # mint already-expired
        sig = hls.mint_sig("alice", "doc-1", "alice/abc/hls")
        with pytest.raises(ValueError, match="invalid or expired"):
            hls.verify_sig(sig, "doc-1")

    def test_verify_rejects_tampered(self):
        sig = hls.mint_sig("alice", "doc-1", "alice/abc/hls")
        tampered = sig[:-4] + ("aaaa" if not sig.endswith("aaaa") else "bbbb")
        with pytest.raises(ValueError):
            hls.verify_sig(tampered, "doc-1")

    def test_verify_rejects_foreign_token(self):
        # A valid node token (different secret shape is impossible — same
        # secret — but a token WITHOUT the hls claims must be rejected).
        foreign = jwt.encode(
            {"username": "alice", "doc_id": "doc-1"}, settings.PRIVATE_KEY, algorithm=settings.ALGORITHM
        )
        with pytest.raises(ValueError, match="malformed"):
            hls.verify_sig(foreign, "doc-1")

    def test_verify_rejects_missing(self):
        with pytest.raises(ValueError, match="missing sig"):
            hls.verify_sig("", "doc-1")


class TestManifestSynthesis:
    VARIANTS = [
        {"width": 640, "height": 360, "bitrate_kbps": 1000, "url": {"type": "minio", "value": "p/hls/360p/index.m3u8"}},
        {
            "width": 1280,
            "height": 720,
            "bitrate_kbps": 3000,
            "url": {"type": "minio", "value": "p/hls/720p/index.m3u8"},
        },
    ]

    def test_master_manifest_lists_all_variants_with_sig(self):
        body = hls.synthesize_master_manifest("doc-1", "SIG", self.VARIANTS)
        lines = body.splitlines()
        assert lines[0] == "#EXTM3U"
        assert any(line.startswith("#EXT-X-STREAM-INF:BANDWIDTH=1000000,RESOLUTION=640x360") for line in lines)
        assert any(line.startswith("#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1280x720") for line in lines)
        assert "/v3/media/hls/variant?doc_id=doc-1&variant=360p&sig=SIG" in lines
        assert "/v3/media/hls/variant?doc_id=doc-1&variant=720p&sig=SIG" in lines

    def test_variant_rewrite_signs_every_segment(self):
        text = "#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6.0,\nseg001.ts\n#EXTINF:2.0,\nseg002.ts\n"
        body = hls.rewrite_variant_manifest("doc-1", "360p", "SIG", text)
        lines = body.splitlines()
        assert lines[0] == "#EXTM3U"
        assert "#EXT-X-TARGETDURATION:6" in lines
        assert "/v3/media/hls/segment?doc_id=doc-1&variant=360p&seg=seg001.ts&sig=SIG" in lines
        assert "/v3/media/hls/segment?doc_id=doc-1&variant=360p&seg=seg002.ts&sig=SIG" in lines
        # No bare segment names survive.
        assert "seg001.ts\n" not in body


class TestSegmentKey:
    def test_valid(self):
        assert hls.segment_key("alice/abc/hls", "360p", "seg001.ts") == "alice/abc/hls/360p/seg001.ts"

    @pytest.mark.parametrize("variant", ["../etc", "360p/..", "abc", "360px", ""])
    def test_bad_variant(self, variant):
        with pytest.raises(ValueError):
            hls.segment_key("p", variant, "seg001.ts")

    @pytest.mark.parametrize("seg", ["../seg001.ts", "seg001.ts/..", "index.m3u8", "seg001.tsx", "segX.ts", ""])
    def test_bad_segment(self, seg):
        with pytest.raises(ValueError):
            hls.segment_key("p", "360p", seg)


class TestPlanRenditions:
    """The aspect-ratio policy (video-experience.md): preserve the source
    ratio, target by height, never upscale, even dimensions."""

    SPEC = [{"height": 360, "bitrate": "1M"}, {"height": 720, "bitrate": "3M"}, {"height": 1080, "bitrate": "6M"}]

    def test_landscape_16_9(self):
        planned = transcode._plan_renditions(1920, 1080, self.SPEC)
        dims = [(p["width"], p["height"]) for p in planned]
        assert dims == [(640, 360), (1280, 720), (1920, 1080)]

    def test_vertical_9_16(self):
        planned = transcode._plan_renditions(1080, 1920, self.SPEC)
        dims = [(p["width"], p["height"]) for p in planned]
        assert [h for _, h in dims] == [360, 720, 1080]
        # 9:16 preserved at every target height — the phone-video case.
        for w, h in dims:
            assert abs(w / h - 1080 / 1920) < 0.01
            assert w % 2 == 0 and h % 2 == 0

    def test_square_1_1(self):
        planned = transcode._plan_renditions(1080, 1080, self.SPEC)
        for p in planned:
            assert p["width"] == p["height"]

    def test_no_upscaling(self):
        # 404x720 source: the 1080p target is taller than the source → dropped.
        planned = transcode._plan_renditions(404, 720, self.SPEC)
        assert [p["height"] for p in planned] == [360, 720]

    def test_tiny_source_gets_one_rendition(self):
        # 320x240 source: smaller than every target → one rendition at source res.
        planned = transcode._plan_renditions(320, 240, self.SPEC)
        assert len(planned) == 1
        assert (planned[0]["width"], planned[0]["height"]) == (320, 240)

    def test_odd_source_dimensions_evened(self):
        planned = transcode._plan_renditions(1081, 1921, self.SPEC)
        for p in planned:
            assert p["width"] % 2 == 0 and p["height"] % 2 == 0

    def test_tags_are_height_p(self):
        planned = transcode._plan_renditions(1920, 1080, self.SPEC)
        assert [p["tag"] for p in planned] == ["360p", "720p", "1080p"]


class TestThumbnailDims:
    def test_landscape_fits_box(self):
        assert transcode._thumbnail_dims(1920, 1080) == (640, 360)

    def test_vertical_preserves_ratio(self):
        w, h = transcode._thumbnail_dims(1080, 1920)
        assert h == 360
        assert abs(w / h - 1080 / 1920) < 0.02
        assert w % 2 == 0 and h % 2 == 0

    def test_small_source_upscales_to_box(self):
        w, h = transcode._thumbnail_dims(320, 240)
        assert (w, h) == (480, 360)


# ---------------------------------------------------------------------------
# The read-path mint (documents.py) — the feed's per-reader manifest_url
# ---------------------------------------------------------------------------


def _post_with_hls_ref():
    return {
        "doc_id": "post-1",
        "author_key": "alice",
        "body": {
            "media_refs": [
                {
                    "doc_id": "media-1",
                    "object_key": "alice/abc/video.mp4",
                    "transcoding_settings": {"enabled": True, "status": "done"},
                }
            ],
        },
    }


class TestRefHlsOwnership:
    def test_actual_resolver_and_mint_keep_three_uploader_contexts(self):
        import json
        from types import SimpleNamespace

        from app.v3.endpoints.documents import _mint_hls_manifest_urls
        from app.v3.services import clickhouse as ch

        doc = {
            "doc_id": "carrier",
            "author_key": "group-main",
            "posted_by": "alice",
            "body": {"media_refs": ["main-media"]},
        }
        doc["ad"] = {"doc_id": "ad", "author_key": "carol", "posted_by": None, "body": {"media_refs": ["ad-media"]}}
        doc["node_ad"] = {
            "doc_id": "node-ad",
            "author_key": "dave",
            "posted_by": "",
            "body": {"media_refs": ["node-media"]},
        }
        owners = []

        def metadata_query(sql, params):
            owner = params["author_key"]
            owners.append(owner)
            meta = {
                "object_key": f"{owner}/opaque%2F/../video name.mp4",
                "transcoding_settings": {"enabled": True, "status": "done"},
            }
            return SimpleNamespace(result_rows=[(params["r0"], json.dumps(meta), "media_metadata")])

        with (
            patch.object(ch.client, "query", side_effect=metadata_query),
            patch.object(ch, "get_s3_signing_client", return_value=MagicMock()),
        ):
            resolved = ch.resolve_media_urls_in_docs([doc])
        result = _mint_hls_manifest_urls(resolved, "viewer", authenticated=True)[0]
        assert owners == ["alice", "carol", "dave"]
        for entry, owner in [(result, "alice"), (result["ad"], "carol"), (result["node_ad"], "dave")]:
            ref = entry["body"]["media_refs"][0]
            url = ref["transcoding_settings"]["manifest_url"]
            claims = hls.verify_sig(url.split("sig=")[1], ref["doc_id"])
            assert claims["prefix"] == f"{owner}/opaque%2F/../hls"
            assert claims["username"] == "viewer"
            assert claims["authenticated"] is True
        assert doc["body"]["media_refs"] == ["main-media"]

    @pytest.mark.parametrize("doc_id", [None, "", {}, 7])
    def test_invalid_ref_id_drops_stale_url_without_mint(self, doc_id):
        from app.v3.endpoints.documents import _mint_ref_manifest

        ref = _post_with_hls_ref()["body"]["media_refs"][0]
        ref["doc_id"] = doc_id
        ref["transcoding_settings"]["manifest_url"] = "/stale"
        with patch("app.v3.endpoints.documents.mint_sig") as mint:
            result = _mint_ref_manifest(ref, "viewer", "alice")
        assert "manifest_url" not in result["transcoding_settings"]
        mint.assert_not_called()

    @pytest.mark.parametrize("site", ["main", "ad", "node_ad"])
    @pytest.mark.parametrize(
        "key", [None, {}, 9, "", "alice/", "alice2/video.mp4", "viewer/video.mp4", "carol/video.mp4"]
    )
    def test_invalid_keys_remove_stale_url_and_preserve_sibling(self, site, key):
        import copy

        from app.v3.endpoints.documents import _mint_hls_manifest_urls

        entry = _post_with_hls_ref()
        valid = copy.deepcopy(entry["body"]["media_refs"][0])
        invalid = entry["body"]["media_refs"][0]
        invalid["object_key"] = key
        invalid["transcoding_settings"]["manifest_url"] = "/stale-capability"
        entry["body"]["media_refs"].append(valid)
        post = entry if site == "main" else {"doc_id": "carrier", "author_key": "carol", "body": {}, site: entry}
        original = copy.deepcopy(post)
        result = _mint_hls_manifest_urls([post], "viewer")[0]
        target = result if site == "main" else result[site]
        refs = target["body"]["media_refs"]
        assert "manifest_url" not in refs[0]["transcoding_settings"]
        url = refs[1]["transcoding_settings"]["manifest_url"]
        assert hls.verify_sig(url.split("sig=")[1], "media-1")["prefix"] == "alice/abc/hls"
        assert post == original

    @pytest.mark.parametrize("owner", [None, "", {}, 9, "bob"])
    def test_invalid_owner_cannot_mint(self, owner):
        from app.v3.endpoints.documents import _mint_ref_manifest

        ref = _post_with_hls_ref()["body"]["media_refs"][0]
        ref["transcoding_settings"]["manifest_url"] = "/stale-capability"
        with patch("app.v3.endpoints.documents.mint_sig") as mint:
            result = _mint_ref_manifest(ref, "viewer", owner)
        assert "manifest_url" not in result["transcoding_settings"]
        mint.assert_not_called()

    @pytest.mark.parametrize("site", ["main", "ad", "node_ad"])
    @pytest.mark.parametrize("reader,authenticated", [("viewer", True), ("anon", False)])
    def test_group_uploader_not_carrier_owns_ref(self, site, reader, authenticated):
        from app.v3.endpoints.documents import _mint_hls_manifest_urls

        entry = _post_with_hls_ref()
        entry.update(author_key="group-id", posted_by="alice")
        post = entry if site == "main" else {"doc_id": "carrier", "author_key": "carol", "body": {}, site: entry}
        result = _mint_hls_manifest_urls([post], reader, authenticated)[0]
        target = result if site == "main" else result[site]
        url = target["body"]["media_refs"][0]["transcoding_settings"]["manifest_url"]
        claims = hls.verify_sig(url.split("sig=")[1], "media-1")
        assert claims["prefix"] == "alice/abc/hls"
        assert claims["username"] == reader
        assert claims["authenticated"] is authenticated

    @pytest.mark.parametrize("site", ["main", "ad", "node_ad"])
    def test_disabled_settings_remove_stale_url(self, site):
        from app.v3.endpoints.documents import _mint_hls_manifest_urls

        entry = _post_with_hls_ref()
        entry["body"]["media_refs"][0]["transcoding_settings"].update(enabled=False, manifest_url="/stale")
        post = entry if site == "main" else {"doc_id": "carrier", "body": {}, site: entry}
        with patch("app.v3.endpoints.documents.mint_sig") as mint:
            result = _mint_hls_manifest_urls([post], "viewer")[0]
        target = result if site == "main" else result[site]
        assert "manifest_url" not in target["body"]["media_refs"][0]["transcoding_settings"]
        mint.assert_not_called()

    @pytest.mark.parametrize("site", ["main", "ad", "node_ad"])
    def test_foreign_ref_cannot_issue_segment_capability(self, client, site):
        from app.v3.endpoints.documents import _mint_hls_manifest_urls

        entry = _post_with_hls_ref()
        entry["body"]["media_refs"][0]["object_key"] = "bob/private/video.mp4"
        post = entry if site == "main" else {"doc_id": "carrier", "author_key": "carol", "body": {}, site: entry}
        result = _mint_hls_manifest_urls([post], "viewer", authenticated=True)[0]
        target = result if site == "main" else result[site]
        url = target["body"]["media_refs"][0]["transcoding_settings"].get("manifest_url")
        if url:
            sig = url.split("sig=")[1]
            assert hls.verify_sig(sig, "media-1")["prefix"] == "bob/private/hls"
            s3 = MagicMock()

            def get_object(**kwargs):
                assert kwargs["Key"] == "bob/private/hls/360p/seg001.ts"
                return {"Body": MagicMock(read=lambda: b"SYNTHETIC-FOREIGN-REF-SEGMENT")}

            s3.get_object.side_effect = get_object
            with patch("app.v3.endpoints.media.get_s3_client", return_value=s3):
                response = client.get(
                    "/v3/media/hls/segment",
                    params={
                        "doc_id": "media-1",
                        "variant": "360p",
                        "seg": "seg001.ts",
                        "sig": sig,
                    },
                )
            assert response.status_code == 200
            assert response.content == b"SYNTHETIC-FOREIGN-REF-SEGMENT"
        assert url is None, "reference mint issued a working foreign segment capability"


class TestMintHlsManifestUrls:
    @pytest.mark.parametrize(
        "video",
        [None, {}, "bad", {"type": "url", "value": "alice/abc/video.mp4"}]
        + [{"type": "minio", "value": key} for key in [None, {}, 9, "", "alice/", "alice2/x.mp4", "bob/x.mp4"]],
    )
    def test_direct_invalid_video_drops_stale_manifest_without_mint(self, video):
        import copy

        from app.v3.endpoints.documents import _mint_hls_manifest_urls

        doc = _doc_with_hls()
        doc["body"]["video"] = video
        doc["body"]["transcoding_settings"]["manifest_url"] = "/stale-capability"
        original = copy.deepcopy(doc)
        with patch("app.v3.endpoints.documents.mint_sig") as mint:
            result = _mint_hls_manifest_urls([doc], "alice", authenticated=True)
        assert "manifest_url" not in result[0]["body"]["transcoding_settings"]
        assert result[0]["body"]["transcoding_settings"]["status"] == "done"
        mint.assert_not_called()
        assert doc == original

    @pytest.mark.parametrize("owner", [None, "", {}, 9, "bob"])
    def test_direct_invalid_owner_does_not_mint(self, owner):
        from app.v3.endpoints.documents import _mint_hls_manifest_urls

        doc = _doc_with_hls()
        doc["author_key"] = owner
        with patch("app.v3.endpoints.documents.mint_sig") as mint:
            result = _mint_hls_manifest_urls([doc], "alice")
        assert "manifest_url" not in result[0]["body"]["transcoding_settings"]
        mint.assert_not_called()

    @pytest.mark.parametrize("reader,authenticated", [("bob", True), ("anon", False)])
    def test_direct_group_uploader_mints_for_authorized_reader(self, reader, authenticated):
        from app.v3.endpoints.documents import _mint_hls_manifest_urls

        doc = _doc_with_hls()
        doc.update(author_key="group-id", posted_by="alice")
        result = _mint_hls_manifest_urls([doc], reader, authenticated)
        url = result[0]["body"]["transcoding_settings"]["manifest_url"]
        claims = hls.verify_sig(url.split("sig=")[1], "doc-1")
        assert claims["username"] == reader
        assert claims["authenticated"] is authenticated
        assert claims["prefix"] == "alice/abc/hls"

    def test_direct_disabled_settings_drop_stale_manifest(self):
        from app.v3.endpoints.documents import _mint_hls_manifest_urls

        doc = _doc_with_hls()
        doc["body"]["transcoding_settings"].update(enabled=False, manifest_url="/stale-capability")
        with patch("app.v3.endpoints.documents.mint_sig") as mint:
            result = _mint_hls_manifest_urls([doc], "alice")
        assert "manifest_url" not in result[0]["body"]["transcoding_settings"]
        mint.assert_not_called()

    @pytest.mark.parametrize("key", ["group-id/upload/video.mp4", "bob/upload/video.mp4"])
    def test_direct_group_key_cannot_override_uploader(self, key):
        from app.v3.endpoints.documents import _mint_hls_manifest_urls

        doc = _doc_with_hls()
        doc.update(author_key="group-id", posted_by="alice")
        doc["body"]["video"]["value"] = key
        with patch("app.v3.endpoints.documents.mint_sig") as mint:
            result = _mint_hls_manifest_urls([doc], "bob")
        assert "manifest_url" not in result[0]["body"]["transcoding_settings"]
        mint.assert_not_called()

    @pytest.mark.parametrize("posted_by", [None, ""])
    def test_direct_legacy_owner_and_opaque_key_replace_stale_url(self, posted_by):
        import copy

        from app.v3.endpoints.documents import _mint_hls_manifest_urls

        doc = _doc_with_hls()
        doc["posted_by"] = posted_by
        doc["body"]["video"]["value"] = "alice/a%2Fb/../odd name.mp4"
        doc["body"]["transcoding_settings"]["manifest_url"] = "/stale-capability"
        original = copy.deepcopy(doc)
        result = _mint_hls_manifest_urls([doc], "bob", authenticated=True)
        url = result[0]["body"]["transcoding_settings"]["manifest_url"]
        claims = hls.verify_sig(url.split("sig=")[1], "doc-1")
        assert claims["prefix"] == "alice/a%2Fb/../hls"
        assert claims["username"] == "bob"
        assert doc == original

    def test_direct_foreign_prefix_cannot_mint_segment_capability(self, client):
        from app.v3.endpoints.documents import _mint_hls_manifest_urls

        doc = _doc_with_hls()
        doc["body"]["video"]["value"] = "bob/private/video.mp4"
        result = _mint_hls_manifest_urls([doc], "alice", authenticated=True)
        url = result[0]["body"]["transcoding_settings"].get("manifest_url")
        if url:
            sig = url.split("sig=")[1]
            claims = hls.verify_sig(sig, "doc-1")
            assert claims["prefix"] == "bob/private/hls"
            s3 = MagicMock()

            def get_object(**kwargs):
                assert kwargs["Key"] == "bob/private/hls/360p/seg001.ts"
                return {"Body": MagicMock(read=lambda: b"SYNTHETIC-FOREIGN-SEGMENT")}

            s3.get_object.side_effect = get_object
            with patch("app.v3.endpoints.media.get_s3_client", return_value=s3):
                response = client.get(
                    "/v3/media/hls/segment",
                    params={"doc_id": "doc-1", "variant": "360p", "seg": "seg001.ts", "sig": sig},
                )
            assert response.status_code == 200
            assert response.content == b"SYNTHETIC-FOREIGN-SEGMENT"
        assert url is None, "read mint issued a working foreign-tree segment capability"

    def test_doc_itself_mints_manifest_url(self):
        """A direct read of a media doc (video + transcoding_settings) gets a
        manifest_url minted for the reader (the media demo's poll path)."""
        from app.v3.endpoints.documents import _mint_hls_manifest_urls

        docs = _mint_hls_manifest_urls([_doc_with_hls()], "bob")
        ts = docs[0]["body"]["transcoding_settings"]
        assert ts["manifest_url"].startswith("/v3/media/hls/manifest?doc_id=doc-1&sig=")
        payload = hls.verify_sig(ts["manifest_url"].split("sig=")[1], "doc-1")
        assert payload["username"] == "bob"
        assert payload["prefix"] == "alice/abc/hls"

    def test_resolved_media_ref_mints_manifest_url_for_reader(self):
        """The feed path: a post's resolved media_refs carry the media doc's
        transcoding_settings; the mint pass injects a per-reader manifest_url
        (the sig binds to the ref's object_key — the raw file's key)."""
        from app.v3.endpoints.documents import _mint_hls_manifest_urls

        post = {
            "doc_id": "post-1",
            "author_key": "alice",
            "body": {
                "text": "watch this",
                "media_refs": [
                    {
                        "doc_id": "media-1",
                        "object_key": "alice/abc/vacation.mp4",
                        "mime_type": "video/mp4",
                        "read_url": "http://minio/alice/abc/vacation.mp4?sig=x",
                        "transcoding_settings": {
                            "enabled": True,
                            "status": "done",
                            "variants": [{"height": 360, "width": 640}],
                        },
                    }
                ],
            },
        }
        docs = _mint_hls_manifest_urls([post], "bob")
        ts = docs[0]["body"]["media_refs"][0]["transcoding_settings"]
        assert ts["status"] == "done"
        assert ts["manifest_url"].startswith("/v3/media/hls/manifest?doc_id=media-1&sig=")
        payload = hls.verify_sig(ts["manifest_url"].split("sig=")[1], "media-1")
        assert payload["username"] == "bob"
        assert payload["prefix"] == "alice/abc/hls"

    def test_anon_read_mints_anon_sig(self):
        """The marketing /trending path: an anon board read mints a sig for
        `anon` (authenticated=False) — the manifest re-check must run as the
        same principal, through the group's `anyone` grant, not a membership
        row the D58 backfill renamed away."""
        from app.v3.endpoints.documents import _mint_hls_manifest_urls

        post = {
            "doc_id": "post-1",
            "author_key": "alice",
            "body": {
                "media_refs": [
                    {
                        "doc_id": "media-1",
                        "object_key": "alice/abc/vacation.mp4",
                        "transcoding_settings": {"enabled": True, "status": "done"},
                    }
                ],
            },
        }
        docs = _mint_hls_manifest_urls([post], "anon")
        ts = docs[0]["body"]["media_refs"][0]["transcoding_settings"]
        payload = hls.verify_sig(ts["manifest_url"].split("sig=")[1], "media-1")
        assert payload["username"] == "anon"
        assert payload["authenticated"] is False

    def test_authenticated_read_mints_authenticated_sig(self):
        """A token-bearing read mints a sig that carries authenticated=True —
        the re-check may then evaluate the `authenticated` principal class
        (and only that: an anon sig can never upgrade to it)."""
        from app.v3.endpoints.documents import _mint_hls_manifest_urls

        post = {
            "doc_id": "post-1",
            "author_key": "alice",
            "body": {
                "media_refs": [
                    {
                        "doc_id": "media-1",
                        "object_key": "alice/abc/vacation.mp4",
                        "transcoding_settings": {"enabled": True, "status": "done"},
                    }
                ],
            },
        }
        docs = _mint_hls_manifest_urls([post], "bob", authenticated=True)
        ts = docs[0]["body"]["media_refs"][0]["transcoding_settings"]
        payload = hls.verify_sig(ts["manifest_url"].split("sig=")[1], "media-1")
        assert payload["username"] == "bob"
        assert payload["authenticated"] is True

    def test_ref_without_settings_untouched(self):
        """Plain media (image, untranscoded video) gets no manifest_url and no
        sig mint (no JWT churn on the common path)."""
        from app.v3.endpoints.documents import _mint_hls_manifest_urls

        post = {
            "doc_id": "post-1",
            "body": {
                "media_refs": [
                    {"doc_id": "img-1", "object_key": "alice/cat.png", "mime_type": "image/png"},
                    {"doc_id": "vid-1", "object_key": "alice/vid.mp4", "mime_type": "video/mp4"},
                ],
            },
        }
        docs = _mint_hls_manifest_urls([post], "bob")
        for ref in docs[0]["body"]["media_refs"]:
            assert "transcoding_settings" not in ref

    def test_ref_disabled_settings_untouched(self):
        """A failed/processing transcode (enabled: False) is not minted — the
        client falls back to the native <video> path."""
        from app.v3.endpoints.documents import _mint_hls_manifest_urls

        post = {
            "doc_id": "post-1",
            "body": {
                "media_refs": [
                    {
                        "doc_id": "vid-1",
                        "object_key": "alice/vid.mp4",
                        "transcoding_settings": {"enabled": False, "status": "failed", "error": "boom"},
                    }
                ],
            },
        }
        docs = _mint_hls_manifest_urls([post], "bob")
        ref = docs[0]["body"]["media_refs"][0]
        assert ref["transcoding_settings"]["status"] == "failed"
        assert "manifest_url" not in ref["transcoding_settings"]

    def test_inline_ad_media_ref_mints(self):
        """The pinned ad's resolved media_refs get minted the same way (the ad
        rides the post's read)."""
        from app.v3.endpoints.documents import _mint_hls_manifest_urls

        post = {
            "doc_id": "post-1",
            "body": {"text": "post"},
            "ad": {
                "doc_id": "ad-1",
                "author_key": "alice",
                "body": {
                    "media_refs": [
                        {
                            "doc_id": "ad-media-1",
                            "object_key": "alice/ad-vid.mp4",
                            "transcoding_settings": {"enabled": True, "status": "done"},
                        }
                    ]
                },
            },
        }
        docs = _mint_hls_manifest_urls([post], "bob")
        ts = docs[0]["ad"]["body"]["media_refs"][0]["transcoding_settings"]
        assert ts["manifest_url"].startswith("/v3/media/hls/manifest?doc_id=ad-media-1&sig=")
        payload = hls.verify_sig(ts["manifest_url"].split("sig=")[1], "ad-media-1")
        assert payload["username"] == "bob"
        assert payload["prefix"] == "alice/hls"


# ---------------------------------------------------------------------------
# can_view_doc — the access re-check (author / media-doc group / carrier post)
# ---------------------------------------------------------------------------


class TestCanViewDoc:
    def _media_doc(self):
        return {"doc_id": "media-1", "author_key": "alice", "body": {}}

    def test_author_passes_without_carrier_check(self):
        with (
            patch("app.services.hls.ch.get_document_any_author", return_value=self._media_doc()),
            patch("app.services.hls.ch.get_doc_groups", return_value=[]),
            patch("app.services.hls.ch.can_read_carrier_post") as carrier,
        ):
            assert hls.can_view_doc("media-1", "alice") is not None
        carrier.assert_not_called()

    def test_media_doc_group_member_passes_without_carrier_check(self):
        with (
            patch("app.services.hls.ch.get_document_any_author", return_value=self._media_doc()),
            patch("app.services.hls.ch.get_doc_groups", return_value=["g/media"]),
            patch("app.services.hls.ch.is_group_member", return_value=True),
            patch("app.services.hls.ch.can_read_carrier_post") as carrier,
        ):
            assert hls.can_view_doc("media-1", "bob") is not None
        carrier.assert_not_called()

    def test_carrier_post_reader_passes(self):
        """D68 — the cross-user feed path: a follower who can read the post
        that carries the media may stream it (the media doc is groupless)."""
        with (
            patch("app.services.hls.ch.get_document_any_author", return_value=self._media_doc()),
            patch("app.services.hls.ch.get_doc_groups", return_value=[]),
            patch("app.services.hls.ch.can_read_carrier_post", return_value=True) as carrier,
        ):
            assert hls.can_view_doc("media-1", "bob") is not None
        carrier.assert_called_once_with("media-1", "alice", "bob", False)

    def test_anon_carrier_post_reader_passes(self):
        """The marketing /trending bug — the public board's reader is `anon`
        (no token). The carrier-post rule must use the read path's D58
        effective-role gate (the group's `anyone` grant), not a literal
        membership row: the D58 backfill renamed the discover board's `anon`
        row to `anyone`, so a membership check 403'd every anon-minted sig
        and the player degraded to 'can't be played'. The re-check runs as
        the sig's principal (anon → authenticated=False)."""
        with (
            patch("app.services.hls.ch.get_document_any_author", return_value=self._media_doc()),
            patch("app.services.hls.ch.get_doc_groups", return_value=[]),
            patch("app.services.hls.ch.can_read_carrier_post", return_value=True) as carrier,
        ):
            assert hls.can_view_doc("media-1", "anon") is not None
        carrier.assert_called_once_with("media-1", "alice", "anon", False)

    def test_authenticated_flag_rides_to_the_carrier_check(self):
        """The sig's `authenticated` flag selects the D58 principal classes —
        an authenticated read re-checks with the `authenticated` class, an
        anon read does not (the re-check can only confirm what the read
        granted, never more)."""
        with (
            patch("app.services.hls.ch.get_document_any_author", return_value=self._media_doc()),
            patch("app.services.hls.ch.get_doc_groups", return_value=[]),
            patch("app.services.hls.ch.can_read_carrier_post", return_value=True) as carrier,
        ):
            assert hls.can_view_doc("media-1", "bob", authenticated=True) is not None
        carrier.assert_called_once_with("media-1", "alice", "bob", True)

    def test_stranger_without_carrier_post_denied(self):
        """I3 at the stream layer: no authorship, no media-doc group, no
        carrier post the reader can read → None (the endpoint 403s)."""
        with (
            patch("app.services.hls.ch.get_document_any_author", return_value=self._media_doc()),
            patch("app.services.hls.ch.get_doc_groups", return_value=[]),
            patch("app.services.hls.ch.can_read_carrier_post", return_value=False),
        ):
            assert hls.can_view_doc("media-1", "eve") is None

    def test_missing_doc_denied(self):
        with patch("app.services.hls.ch.get_document_any_author", return_value=None):
            assert hls.can_view_doc("media-1", "alice") is None


# ---------------------------------------------------------------------------
# Endpoints — the security seams
# ---------------------------------------------------------------------------


def _doc_with_hls():
    return {
        "doc_id": "doc-1",
        "author_key": "alice",
        "service": "media",
        "body": {
            "video": {"type": "minio", "value": "alice/abc/vacation.mp4"},
            "transcoding_settings": {
                "enabled": True,
                "status": "done",
                "variants": [
                    {
                        "width": 640,
                        "height": 360,
                        "bitrate_kbps": 1000,
                        "url": {"type": "minio", "value": "alice/abc/hls/360p/index.m3u8"},
                    }
                ],
            },
        },
    }


@pytest.fixture
def client():
    with patch("app.v3.services.clickhouse.client"):
        yield TestClient(fastapi_app)


def _sig(username="alice", doc_id="doc-1"):
    return hls.mint_sig(username, doc_id, "alice/abc/hls")


class TestHlsManifestEndpoint:
    def test_200_for_author(self, client):
        with patch("app.v3.endpoints.media.can_view_doc", return_value=_doc_with_hls()):
            res = client.get(f"/v3/media/hls/manifest?doc_id=doc-1&sig={_sig()}")
        assert res.status_code == 200
        assert res.headers["content-type"].startswith("application/vnd.apple.mpegurl")
        assert "#EXTM3U" in res.text
        assert "RESOLUTION=640x360" in res.text

    def test_recheck_runs_as_the_sig_principal(self, client):
        """The manifest re-check evaluates the sig's principal classes — the
        `authenticated` flag minted at read time rides sig → can_view_doc.
        An anon-minted sig re-checks as anon (the /trending bug's seam)."""
        with patch("app.v3.endpoints.media.can_view_doc", return_value=_doc_with_hls()) as cvd:
            anon_sig = hls.mint_sig("anon", "doc-1", "alice/abc/hls")
            res = client.get(f"/v3/media/hls/manifest?doc_id=doc-1&sig={anon_sig}")
        assert res.status_code == 200
        cvd.assert_called_once_with("doc-1", "anon", False)
        with patch("app.v3.endpoints.media.can_view_doc", return_value=_doc_with_hls()) as cvd:
            auth_sig = hls.mint_sig("bob", "doc-1", "alice/abc/hls", authenticated=True)
            res = client.get(f"/v3/media/hls/manifest?doc_id=doc-1&sig={auth_sig}")
        assert res.status_code == 200
        cvd.assert_called_once_with("doc-1", "bob", True)

    def test_403_without_sig(self, client):
        res = client.get("/v3/media/hls/manifest?doc_id=doc-1")
        assert res.status_code == 403

    def test_403_expired_sig(self, client, monkeypatch):
        monkeypatch.setattr(settings, "HLS_SIG_TTL", -10)
        sig = hls.mint_sig("alice", "doc-1", "alice/abc/hls")
        res = client.get(f"/v3/media/hls/manifest?doc_id=doc-1&sig={sig}")
        assert res.status_code == 403

    def test_403_sig_for_other_doc(self, client):
        res = client.get(f"/v3/media/hls/manifest?doc_id=doc-OTHER&sig={_sig()}")
        assert res.status_code == 403

    def test_403_when_access_recheck_fails(self, client):
        # Valid sig, but the membership re-check says no (revoked member).
        with patch("app.v3.endpoints.media.can_view_doc", return_value=None):
            res = client.get(f"/v3/media/hls/manifest?doc_id=doc-1&sig={_sig()}")
        assert res.status_code == 403
        assert "not a member" in res.json()["detail"]

    def test_404_when_not_transcoded(self, client):
        doc = _doc_with_hls()
        doc["body"]["transcoding_settings"] = {"enabled": False, "status": "processing"}
        with patch("app.v3.endpoints.media.can_view_doc", return_value=doc):
            res = client.get(f"/v3/media/hls/manifest?doc_id=doc-1&sig={_sig()}")
        assert res.status_code == 404


class TestHlsVariantEndpoint:
    @pytest.mark.parametrize("field", ["video", "url", "owner", "prefix"])
    @pytest.mark.parametrize("value", [None, {}, 7, "bob/private/hls"])
    def test_invalid_provenance_denied(self, client, field, value):
        doc = _doc_with_hls()
        sig = _sig()
        if field == "video":
            doc["body"]["video"] = {"type": "minio", "value": value}
        elif field == "url":
            doc["body"]["transcoding_settings"]["variants"][0]["url"] = {"type": "minio", "value": value}
        elif field == "owner":
            doc["author_key"] = value
        else:
            # A valid signature alone cannot establish the object's provenance.
            sig = hls.mint_sig("alice", "doc-1", value)
        with (
            patch("app.v3.endpoints.media.can_view_doc", return_value=doc),
            patch("app.v3.endpoints.media.get_s3_client") as storage,
        ):
            res = client.get("/v3/media/hls/variant", params={"doc_id": "doc-1", "variant": "360p", "sig": sig})
        assert res.status_code == 403
        storage.assert_not_called()

    @pytest.mark.parametrize("reader,authenticated", [("bob", True), ("anon", False)])
    def test_group_uploader_not_reader_or_group_owns_tree(self, client, reader, authenticated):
        doc = _doc_with_hls()
        doc.update(author_key="group-id", posted_by="alice")
        s3 = MagicMock()
        s3.get_object.return_value = {"Body": MagicMock(read=lambda: b"#EXTM3U\nseg001.ts\n")}
        with (
            patch("app.v3.endpoints.media.can_view_doc", return_value=doc) as access,
            patch("app.v3.endpoints.media.get_s3_client", return_value=s3),
        ):
            sig = hls.mint_sig(reader, "doc-1", "alice/abc/hls", authenticated=authenticated)
            res = client.get(f"/v3/media/hls/variant?doc_id=doc-1&variant=360p&sig={sig}")
        assert res.status_code == 200
        access.assert_called_once_with("doc-1", reader, authenticated)
        assert s3.get_object.call_args.kwargs["Key"] == "alice/abc/hls/360p/index.m3u8"

    @pytest.mark.parametrize("field", ["video", "url"])
    @pytest.mark.parametrize(
        "ref",
        [
            None,
            "malformed",
            {"value": "alice/abc/hls/360p/index.m3u8"},
            {"type": "url", "value": "alice/abc/hls/360p/index.m3u8"},
        ],
    )
    def test_invalid_reference_shape_denied(self, client, field, ref):
        doc = _doc_with_hls()
        if field == "video":
            doc["body"]["video"] = ref
        else:
            doc["body"]["transcoding_settings"]["variants"][0]["url"] = ref
        with (
            patch("app.v3.endpoints.media.can_view_doc", return_value=doc),
            patch("app.v3.endpoints.media.get_s3_client") as storage,
        ):
            res = client.get(f"/v3/media/hls/variant?doc_id=doc-1&variant=360p&sig={_sig()}")
        assert res.status_code == 403
        storage.assert_not_called()

    @pytest.mark.parametrize("key", ["bob/private/hls/360p/index.m3u8", "alice/other/hls/360p/index.m3u8"])
    def test_unrelated_manifest_is_denied_before_storage(self, client, key):
        doc = _doc_with_hls()
        doc["body"]["transcoding_settings"]["variants"][0]["url"]["value"] = key
        s3 = MagicMock()

        def read_object(**kwargs):
            assert kwargs["Key"] == key
            return {"Body": MagicMock(read=lambda: b"#EXTM3U\n#FOREIGN-PRIVATE-MARKER\n")}

        s3.get_object.side_effect = read_object
        with (
            patch("app.v3.endpoints.media.can_view_doc", return_value=doc),
            patch("app.v3.endpoints.media.get_s3_client", return_value=s3) as storage,
        ):
            res = client.get(f"/v3/media/hls/variant?doc_id=doc-1&variant=360p&sig={_sig()}")
        assert res.status_code == 403, res.text
        assert "FOREIGN-PRIVATE-MARKER" not in res.text
        storage.assert_not_called()

    def test_200_and_segments_rewritten(self, client):
        variant_body = b"#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6.0,\nseg001.ts\n"
        s3 = MagicMock()
        s3.get_object.return_value = {"Body": MagicMock(read=lambda: variant_body)}
        with (
            patch("app.v3.endpoints.media.can_view_doc", return_value=_doc_with_hls()),
            patch("app.v3.endpoints.media.get_s3_client", return_value=s3),
        ):
            res = client.get(f"/v3/media/hls/variant?doc_id=doc-1&variant=360p&sig={_sig()}")
        assert res.status_code == 200
        assert "seg=seg001.ts&sig=" in res.text
        assert "seg001.ts\n" not in res.text
        # The variant manifest is fetched from the rendition's object key.
        s3.get_object.assert_called_once()
        assert s3.get_object.call_args.kwargs["Key"] == "alice/abc/hls/360p/index.m3u8"

    def test_404_unknown_variant(self, client):
        with patch("app.v3.endpoints.media.can_view_doc", return_value=_doc_with_hls()):
            res = client.get(f"/v3/media/hls/variant?doc_id=doc-1&variant=480p&sig={_sig()}")
        assert res.status_code == 404


class TestHlsSegmentEndpoint:
    def test_200_streams_bytes(self, client):
        seg_bytes = b"\x47\x00\x00\x80" * 100  # MPEG-TS sync-byte shaped
        s3 = MagicMock()
        s3.get_object.return_value = {"Body": MagicMock(read=lambda: seg_bytes)}
        with patch("app.v3.endpoints.media.get_s3_client", return_value=s3):
            res = client.get(f"/v3/media/hls/segment?doc_id=doc-1&variant=360p&seg=seg001.ts&sig={_sig()}")
        assert res.status_code == 200
        assert res.headers["content-type"] == "video/MP2T"
        assert res.content == seg_bytes
        # Addressed under the sig's prefix — no DB involved.
        assert s3.get_object.call_args.kwargs["Key"] == "alice/abc/hls/360p/seg001.ts"

    def test_400_traversal_segment(self, client):
        res = client.get(f"/v3/media/hls/segment?doc_id=doc-1&variant=360p&seg=..%2F..%2Fetc%2Fpasswd&sig={_sig()}")
        assert res.status_code == 400

    def test_400_traversal_variant(self, client):
        res = client.get(f"/v3/media/hls/segment?doc_id=doc-1&variant=..%2F..&seg=seg001.ts&sig={_sig()}")
        assert res.status_code == 400

    def test_403_expired_sig(self, client, monkeypatch):
        monkeypatch.setattr(settings, "HLS_SIG_TTL", -10)
        sig = hls.mint_sig("alice", "doc-1", "alice/abc/hls")
        res = client.get(f"/v3/media/hls/segment?doc_id=doc-1&variant=360p&seg=seg001.ts&sig={sig}")
        assert res.status_code == 403

    def test_404_missing_segment(self, client):
        s3 = MagicMock()
        s3.get_object.side_effect = Exception("NoSuchKey")
        with patch("app.v3.endpoints.media.get_s3_client", return_value=s3):
            res = client.get(f"/v3/media/hls/segment?doc_id=doc-1&variant=360p&seg=seg999.ts&sig={_sig()}")
        assert res.status_code == 404


class TestTranscodeEndpoint:
    def test_404_unknown_doc(self, client):
        with patch("app.v3.endpoints.media.ch.get_document", return_value=None):
            res = client.post("/v3/media/transcode", json={"token": _make_token(), "doc_id": "ghost"})
        assert res.status_code == 404

    def test_400_doc_without_video(self, client):
        doc = _doc_with_hls()
        del doc["body"]["video"]
        with patch("app.v3.endpoints.media.ch.get_document", return_value=doc):
            res = client.post("/v3/media/transcode", json={"token": _make_token(), "doc_id": "doc-1"})
        assert res.status_code == 400

    def test_404_when_not_author(self, client):
        # get_document is author-scoped: bob's lookup of alice's doc returns
        # None → 404 (no existence leak, no 403 either).
        with patch("app.v3.endpoints.media.ch.get_document", return_value=None):
            res = client.post("/v3/media/transcode", json={"token": _make_token("bob"), "doc_id": "doc-1"})
        assert res.status_code == 404

    def test_200_queues_the_job(self, client):
        with (
            patch("app.v3.endpoints.media.ch.get_document", return_value=_doc_with_hls()),
            patch("app.v3.endpoints.media.transcode.submit_transcode_job") as submit,
        ):
            res = client.post("/v3/media/transcode", json={"token": _make_token("alice"), "doc_id": "doc-1"})
        assert res.status_code == 200
        assert res.json()["status"] == "queued"
        submit.assert_called_once_with("doc-1", "alice")

    def test_processing_is_idempotent(self, client):
        doc = _doc_with_hls()
        doc["body"]["transcoding_settings"]["status"] = "processing"
        with (
            patch("app.v3.endpoints.media.ch.get_document", return_value=doc),
            patch("app.v3.endpoints.media.transcode.submit_transcode_job") as submit,
        ):
            res = client.post("/v3/media/transcode", json={"token": _make_token("alice"), "doc_id": "doc-1"})
        assert res.status_code == 200
        assert res.json()["status"] == "processing"
        submit.assert_not_called()

    def test_403_foreign_object_key(self, client):
        doc = _doc_with_hls()
        doc["body"]["video"]["value"] = "bob/abc/secret.mp4"
        with (
            patch("app.v3.endpoints.media.ch.get_document", return_value=doc),
            patch("app.v3.endpoints.media.transcode.submit_transcode_job") as submit,
        ):
            res = client.post("/v3/media/transcode", json={"token": _make_token("alice"), "doc_id": "doc-1"})
        assert res.status_code == 403
        submit.assert_not_called()

    def test_process_job_rejects_foreign_object_key(self):
        from app.services import transcode

        doc = _doc_with_hls()
        doc["body"]["video"]["value"] = "bob/abc/secret.mp4"
        with (
            patch("app.services.transcode.ch.get_document", return_value=doc),
            patch("app.services.transcode.media_svc.get_s3_client") as s3_factory,
        ):
            with pytest.raises(RuntimeError, match="owner"):
                transcode._process_job("doc-1", "alice")
        s3_factory.assert_not_called()

    def test_ffmpeg_and_ffprobe_restrict_protocols(self):
        from pathlib import Path
        from unittest.mock import MagicMock

        from app.services import transcode

        with patch("app.services.transcode.subprocess.run") as run:
            run.return_value = MagicMock(returncode=0, stdout="1.0\n", stderr="")
            transcode._run_ffmpeg(["-i", "in.mp4", "out.mp4"], "test")
            transcode._probe_duration(Path("in.mp4"))
            run.return_value = MagicMock(
                returncode=0,
                stdout='{"streams":[{"width":640,"height":360,"r_frame_rate":"30/1"}]}',
                stderr="",
            )
            transcode._probe_dimensions(Path("in.mp4"))

        assert run.call_count == 3
        for call in run.call_args_list:
            cmd = call.args[0]
            assert "-protocol_whitelist" in cmd
            assert cmd[cmd.index("-protocol_whitelist") + 1] == "file,pipe"


def _make_token(username="alice", **extra):
    from datetime import datetime, timedelta

    payload = {
        "username": username,
        "site": "auth.localhost",
        "target": settings.PROVIDER,
        "provider": settings.PROVIDER,
        "expires": (datetime.utcnow() + timedelta(minutes=60)).isoformat(),
        **extra,
    }
    return jwt.encode(payload, settings.PRIVATE_KEY, algorithm=settings.ALGORITHM)
