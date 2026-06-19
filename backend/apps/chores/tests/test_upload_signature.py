"""Vuln #3 — magic-byte signature validation on image uploads.

The upload endpoints must not trust the client multipart Content-Type: a
leading-bytes sniff against the allowlist rejects anything whose actual bytes
aren't a supported image (no decode, no Pillow). One shared helper backs all
three upload endpoints (chores / rewards / setup).
"""

from __future__ import annotations

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.exceptions import ValidationError

from apps.chores.photo_storage import sniff_image_content_type, validate_image_signature

# Minimal real-magic-byte payloads (headers only — no decode needed).
JPEG = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00" + b"\x00" * 32
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
WEBP = b"RIFF\x24\x00\x00\x00WEBPVP8 " + b"\x00" * 32
HEIC = b"\x00\x00\x00\x18ftypheic" + b"\x00" * 32
PDF = b"%PDF-1.7\n" + b"\x00" * 32
TEXT = b"x" * 40


class TestSniff:
    @pytest.mark.parametrize(
        ("head", "expected"),
        [
            (JPEG, "image/jpeg"),
            (PNG, "image/png"),
            (WEBP, "image/webp"),
            (HEIC, "image/heic"),
            (PDF, None),
            (TEXT, None),
            (b"", None),
        ],
    )
    def test_sniff(self, head, expected):
        assert sniff_image_content_type(head) == expected


class TestValidateSignature:
    def _upload(self, body, *, content_type="image/jpeg"):
        return SimpleUploadedFile("f.jpg", body, content_type=content_type)

    def test_accepts_real_jpeg(self):
        validate_image_signature(self._upload(JPEG))  # no raise

    def test_rejects_non_image_bytes_despite_image_content_type(self):
        # Client claims image/jpeg, bytes are a PDF — must be rejected.
        with pytest.raises(ValidationError):
            validate_image_signature(self._upload(PDF, content_type="image/jpeg"))

    def test_rejects_plain_text(self):
        with pytest.raises(ValidationError):
            validate_image_signature(self._upload(TEXT))

    def test_rewinds_file_so_full_content_is_still_saved(self):
        up = self._upload(JPEG)
        validate_image_signature(up)
        # Position must be back at 0 — otherwise default_storage.save would
        # persist a truncated file (the sniff consumed the header).
        assert up.tell() == 0
        assert up.read() == JPEG
