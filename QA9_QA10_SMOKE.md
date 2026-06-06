# QA-9 + QA-10 — Smoke Checklist

**Verify on iOS TestFlight (source of truth — web/jest can't see the modal/gesture class).**
One full pass; **do the ⚠️ rows first** (iOS-invisible class — where regressions hide).
All items ship OTA to the org project `dded0aa9` (`production` channel).

---

## ⚠️ Check first — iOS-invisible / ex-draft
| # | Item | Verify | OTA |
|---|------|--------|-----|
| #5a | Lightbox close→restore | Approvals → chore w/ proof photo → tap → opens **over** the chore detail → close → **back on the chore detail (not the list)** | `7f3485bb` |
| #5b | Multi-photo nav | Proof with ≥2 photos → next/prev cycles all, counter "n / N" | `7f3485bb` |
| #13 | Checklist drag | Setup chore editor **+ in-app create + edit** → ≥2 steps → long-press ≡ → drag reorders → persists; edit/remove still work | `7f3485bb` |
| #8a | Kebab Cancel | Chore detail (parent) → ⋮ → **Cancel** + tap-outside both dismiss the approve/reject menu | `7f3485bb` |
| QA-10 #2 | Feedback in editors | Setup chore **+** reward editor → feedback bubble opens the form **over** the editor + submits | `270adbd5` |

## Functional verify — shipped & OTA'd
| # | Item | Verify | OTA |
|---|------|--------|-----|
| #2 | Scheduled-for date | Approvals reward row: "Scheduled for" + "Purchase" both `MMM d, yyyy h:mm a` | `7f3485bb` |
| #3 | 60-day preview | Chore editor schedule preview reads "in next 60 days" | `ebdc31a1` |
| #4 | Bell badge | Read a notification → back → badge count updates | `fb2e7181` |
| #6/#7 | Overdue grouping | Kid w/ several overdue of one chore → one "N missed" expandable row | `bfa640c9` |
| #9 | DOB per child | Add 2 kids in a row → each DOB field starts fresh | `fb2e7181` |
| #10 | Editor error popup | Setup chore editor → save invalid → error **popup** over the editor | `ebdc31a1` |
| #11/#17 | Numeric Done bar | Points/dollar/interval keypads show a **Done** bar (iOS) | `a56e4d11` |
| #12 | Presets | Walk Dog AM/PM, Feed Pet AM/PM, Change Kitty Litter present | `7aa3fd47` |
| #14 | None label | Allowance period pill reads "None" (setup + in-app) | `7aa3fd47` |
| #15 | Default = Custom + rule prompt | **Allowance setup → period defaults to Custom, rule builder visible; Continue without rules prompts** (no auto-seed, no fallback) | _own OTA after #290_ |
| #16 | Auto-payout default | New household → auto-payout pre-checked | `7aa3fd47` |
| #19 | Disclosure links | Account page + COPPA notice → Privacy + Terms links open | `2c498df3` |
| #20 | DOB display | Member list shows "Month Day, Year · Age N" | `ebdc31a1` |
| QA-10 #1 | Welcome decoration | Setup welcome → gradient + circles + softly-floating emoji; CTAs tappable | `a8e558fd` |

## No-op verifies (confirm only — no change shipped)
| # | Item | Verify |
|---|------|--------|
| #1 | Intro card 4 | Setup intro → "Allowance" card copy shows in full (already fine in 1.0.5) |
| #8b | Kebab hidden from kids | Child account → chore detail → **no ⋮ menu** (already shipped via isAdmin gate) |
| #18 | Allowance caption | Allowance amount → static "= $X" + dynamic caption coexist, no overflow |

---

**Status:** 23/23 mapped. All shipped except **#15** (PR #290 — merges → its own release + OTA).
**Prereq for Bryson's device:** install 1.0.5, then open twice (first launch downloads the org OTA, second runs it).
**Failures:** report the item # + what happened → fix + re-OTA. Clear → tell Bryson the batch is done.
