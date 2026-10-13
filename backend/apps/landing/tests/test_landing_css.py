"""The landing site's Tailwind is compiled at build time (backend/tailwind →
`make css` → static/landing/site.css), no longer by the Play CDN in the browser.

The risk that creates: someone adds a class to a template and doesn't
recompile, and the page silently loses that style. These tests close it — every
class any landing-chrome template uses must exist in the compiled file — and pin
that the runtime CDN is gone.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest
from django.conf import settings
from django.test import Client
from django.urls import reverse

BACKEND = Path(settings.BASE_DIR)
CSS = (BACKEND / "static" / "landing" / "site.css").read_text()
TEMPLATES = sorted([*BACKEND.glob("apps/**/templates/**/*.html"), *BACKEND.glob("templates/**/*.html")])

# Classes styled by the templates' own <style> blocks, or used only as markers.
NOT_TAILWIND = {"hero-headline", "display-wonk", "blob-shape", "dropdown", "dropdown-menu", "group", "doc-body"}
# Not a Tailwind class (default border widths are 0/2/4/8), so the Play CDN never
# generated it either — parent_rights.html sets the width inline. A pre-existing
# no-op, kept so this change renders identically.
KNOWN_NO_OP = {"border-l-3"}


def _escape(cls: str) -> str:
    """Tailwind's selector escaping: commas become the hex escape `\\2c `, every
    other char outside [A-Za-z0-9_-] gets a backslash."""
    return "".join("\\2c " if ch == "," else ch if re.match(r"[A-Za-z0-9_-]", ch) else "\\" + ch for ch in cls)


def _template_classes() -> dict[str, set[str]]:
    found: dict[str, set[str]] = {}
    for path in TEMPLATES:
        text = path.read_text()
        values = re.findall(r'class="([^"]*)"', text)
        # Classes passed into an include, e.g. {% include ... with badge_align="justify-center" %}.
        values += re.findall(r'badge_align="([^"]*)"', text)
        for value in values:
            value = re.sub(r"{%.*?%}|{{.*?}}", " ", value)
            for cls in value.split():
                found.setdefault(cls, set()).add(path.name)
    return found


def _in_css(cls: str) -> bool:
    return f".{_escape(cls)}" in CSS


def test_every_template_class_is_compiled():
    missing = {
        cls: sorted(files)
        for cls, files in _template_classes().items()
        if cls not in NOT_TAILWIND | KNOWN_NO_OP and not _in_css(cls)
    }
    assert not missing, f"Run `make css` (backend/) — classes missing from site.css: {missing}"


def test_the_check_can_fail():
    """Positive control: a class nobody compiled is reported missing, and real
    ones — including escaped variants and arbitrary values — are found."""
    assert not _in_css("bg-definitely-not-a-class")
    for real in [
        "bg-bluedeep",
        "md:grid-cols-3",
        "bg-primary/5",
        "w-[420px]",
        "-translate-x-1/2",
        "hover:bg-bluedeep",
        "shadow-[0_25px_70px_rgba(0,0,0,0.6)]",
    ]:
        assert _in_css(real), real
    assert len(_template_classes()) > 100


@pytest.mark.django_db
@pytest.mark.parametrize("route", ["landing:home", "landing:support", "landing:parent-rights"])
def test_pages_use_the_static_css_not_the_cdn(route):
    body = Client().get(reverse(route)).content.decode()
    assert "cdn.tailwindcss.com" not in body
    assert "tailwind.config" not in body
    assert "landing/site.css" in body
