"""Template hygiene — no multi-line ``{# … #}`` anywhere the engine can load.

Why this file exists, and why it is a *source* sweep rather than a route sweep.

Django's lexer is::

    tag_re = re.compile(r"({%.*?%}|{{.*?}}|{#.*?#})")   # no re.DOTALL

``.`` never matches a newline, so a ``{#`` whose ``#}`` sits on a later line is
**not a comment**. The lexer emits it as plain TEXT and every line of it renders
to the user as page copy.

This has now shipped to production twice. The first time it was caught during
the legal-pages work and guarded by
``apps/landing/tests/test_legal_pages.py::test_no_template_syntax_leaks_into_the_page``
— but that guard walks a hand-written list of three ``landing:`` routes, so the
second occurrence (a full paragraph of internal commentary about Django token
internals, rendered on the password-reset success page) sailed straight past it.
A parent resetting their password read it.

A route list is the wrong shape for this invariant. Templates leak this way
whether or not anyone remembered to add their route, and some — includes, email
bodies — have no route at all. So this sweep starts from the template
*loaders*: every directory the configured engine can load from, every file in
it. Nothing has to be registered, and a new app's templates are covered the
moment the app is installed.

The rendered-output counterpart lives next to each surface's own tests
(``test_password_reset_web.py``, ``test_legal_pages.py``); this file is the
belt-and-braces source rule that cannot be forgotten.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import pytest
from django.conf import settings
from django.template.utils import get_app_template_dirs

# A comment the lexer will actually consume: opener and closer on ONE line.
# Anything left holding a `{#` after these are stripped is a multi-line opener.
SAME_LINE_COMMENT = re.compile(r"\{#.*?#\}")

# Template suffixes the engine renders. `.txt` is included deliberately — the
# password-reset and COPPA emails are text templates and reach users too.
TEMPLATE_SUFFIXES = {".html", ".txt"}


def _template_roots() -> list[Path]:
    """Every directory the configured Django engine can load templates from.

    Both halves matter: ``DIRS`` holds ``backend/templates/`` (where the
    registration overrides live) and ``APP_DIRS`` discovery holds
    ``apps/landing/templates/``. Reading them from settings rather than
    hardcoding paths means an added app or an added DIRS entry is swept
    automatically.
    """
    engines: list[dict[str, Any]] = settings.TEMPLATES
    roots = [Path(d) for engine in engines for d in engine.get("DIRS", [])]
    roots += [Path(d) for d in get_app_template_dirs("templates")]
    return [r for r in roots if r.is_dir()]


def _template_files() -> list[Path]:
    return sorted(
        path
        for root in _template_roots()
        for path in root.rglob("*")
        if path.is_file() and path.suffix in TEMPLATE_SUFFIXES
    )


def _multiline_comment_openers(source: str) -> list[tuple[int, str]]:
    """`(line number, line)` for every ``{#`` not closed on its own line."""
    hits = []
    for lineno, line in enumerate(source.splitlines(), start=1):
        if "{#" in SAME_LINE_COMMENT.sub("", line):
            hits.append((lineno, line.strip()))
    return hits


def test_the_sweep_actually_finds_templates():
    """Guard against a vacuous pass.

    If a settings change or a path refactor emptied ``_template_files()``, every
    parametrised case below would silently collapse to "nothing to check" and
    the wall would report green while guarding nothing.
    """
    files = _template_files()
    assert len(files) >= 20, f"template discovery returned only {len(files)} file(s); the sweep is not sweeping"
    # The two roots that must always be present, named so a partial discovery
    # failure is legible rather than just a low count.
    assert any(f.name == "_password_reset_success_body.html" for f in files)
    assert any(f.parts[-2:] == ("landing", "home.html") for f in files)


@pytest.mark.parametrize("template", _template_files(), ids=lambda p: str(p.relative_to(settings.BASE_DIR)))
def test_no_multiline_hash_comment(template: Path):
    """Django's ``{# #}`` is single-line only; a multi-line one renders as text.

    Use ``{% comment %} … {% endcomment %}`` for a block comment. It is a real
    tag, so the parser consumes it across newlines and it never reaches the
    page.

    This fails even for templates whose multi-line comment happens *not* to
    render today — a comment sitting outside every ``{% block %}`` in a child
    template is discarded by the ``extends`` machinery, so it is invisible by
    accident, not by design. Move that comment inside a block, or drop the
    ``extends``, and it starts rendering. The rule is the same everywhere so the
    class of mistake cannot come back through a refactor.
    """
    hits = _multiline_comment_openers(template.read_text(encoding="utf-8"))
    assert not hits, (
        f"{template} opens a multi-line {{# #}} comment at line(s) "
        f"{[lineno for lineno, _ in hits]} — Django renders these as visible page text. "
        f"Use {{% comment %}} … {{% endcomment %}}."
    )
