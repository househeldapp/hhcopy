#!/usr/bin/env python3
"""Guard the two Expo config files against comment-key mistakes that CI misses.

Two real incidents, two different failure modes, neither caught by any existing
check (see DEFERRED.md, "mobile/eas.json cannot carry comments"):

1. ★ `eas.json` REJECTS `"//"` keys outright. It is schema-validated, and
   `eas build` refuses to run:
       eas.json is not valid.
       - "submit.production.android.//" is not allowed
   PR #711 merged fully green — lint, type-check, jest and gitleaks all pass
   without ever parsing eas.json against the EAS schema — and left `develop`
   unable to produce a build at all. The mistake was copying app.json's
   convention, which is why the fix has to be a guard rather than a note.

   `//` LINE comments are not an escape hatch either: the eas-cli parser accepts
   JSONC, but pre-commit's `check-json` does not. Neither style is available.

2. ★ `app.json` TOLERATES `"//"` keys — Expo ignores unknown config keys — but
   it embeds the RESOLVED config into the app. Verified in the shipped artifact:
   `base/assets/app.config` inside the 1.0.14 AAB carried a 1307-character
   `//blockedPermissions` note. Short markers are free; paragraphs are bytes in
   every binary, on both platforms. Prose belongs in DEFERRED.md.

Deliberately NOT a full EAS schema validation: that needs `eas-cli` plus an
authenticated project resolution, which in CI means a token and a whole class of
false reds. This checks the exact thing that broke, needs no credentials, and
cannot fail for an unrelated reason.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

# Long enough for a real marker ("//note": "kept for X"), short enough that a
# paragraph trips it. The 1307-char case that motivated this was 6x over.
MAX_APP_JSON_COMMENT_CHARS = 200

HERE = Path(__file__).resolve().parent.parent
EAS_JSON = HERE / "eas.json"
APP_JSON = HERE / "app.json"


def comment_keys(node: object, path: str = "") -> list[tuple[str, str]]:
    """Every ("dotted.path", value-as-str) whose key starts with '//'."""
    found: list[tuple[str, str]] = []
    if isinstance(node, dict):
        for key, value in node.items():
            if key.startswith("//"):
                found.append((f"{path}{key}", str(value)))
            found.extend(comment_keys(value, f"{path}{key}."))
    elif isinstance(node, list):
        for item in node:
            found.extend(comment_keys(item, path))
    return found


def main() -> int:
    problems: list[str] = []

    # --- eas.json: strict JSON, and no comment keys at all -------------------
    try:
        eas = json.loads(EAS_JSON.read_text())
    except json.JSONDecodeError as exc:
        print(f"eas.json is not valid JSON: {exc}")
        print(
            "  ('//' LINE comments are rejected here by check-json; eas.json can carry no comments at all.)"
        )
        return 1

    for path, _ in comment_keys(eas):
        problems.append(
            f"eas.json: comment key {path!r} — the EAS schema rejects unknown keys and "
            f"`eas build` will refuse to run. eas.json can carry NO comments in any form; "
            f"put the reasoning in DEFERRED.md."
        )

    # --- app.json: comment keys allowed, but they SHIP -----------------------
    try:
        app = json.loads(APP_JSON.read_text())
    except json.JSONDecodeError as exc:
        print(f"app.json is not valid JSON: {exc}")
        return 1

    for path, value in comment_keys(app):
        if len(value) > MAX_APP_JSON_COMMENT_CHARS:
            problems.append(
                f"app.json: comment key {path!r} is {len(value)} chars "
                f"(max {MAX_APP_JSON_COMMENT_CHARS}). Expo embeds the RESOLVED config into the "
                f"app, so this ships verbatim in base/assets/app.config of every binary on both "
                f"platforms. Keep a short marker here and move the prose to DEFERRED.md."
            )

    if problems:
        print("Expo config check failed:\n")
        for p in problems:
            print(f"  - {p}\n")
        return 1

    print(
        "Expo config check passed (eas.json comment-free; app.json comment keys within budget)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
