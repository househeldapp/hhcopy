# PROFILE AVATAR UPLOAD — RECON

**Status:** diagnosed 2026-07-31, built same day (tier 2, COPPA-touching, deploy-before-OTA).
**Symptom (device):** after the #581 gallery fix, Edit Profile picks an image but saving fails with
"Could not save profile: Enter a valid URL."
**Protected files untouched:** `CLAUDE.md`, `DEFERRED.md`, `mobile/ios/HouseHeld/Supporting/Expo.plist`
(these carry pre-existing local edits from before this work; not in the change set).

## Root cause (confirmed empirically, not inferred)

`Profile.avatar_url` is `models.URLField` (`backend/apps/users/models.py:194`) and `ProfileSerializer`
listed it as a plain ModelSerializer field (`backend/apps/users/serializers.py:26`), so DRF auto-mapped it
to `serializers.URLField`. Probed against the live field:

```
field class: URLField | allow_blank: True | required: False
'file:///var/mobile/Containers/Data/...'  -> REJECT  'Enter a valid URL.'
''                                        -> OK
'https://x.s3.amazonaws.com/a.jpg'        -> OK
```

That is the exact alert string: `apiErrorAlert(err, 'Could not save profile')` renders title + extracted
field error.

**What was sent:** the raw picker URI, with no upload step anywhere in the chain —
`pickImage.ts:56/70` (`assets[0].uri`) → `edit.tsx:119` → `edit.tsx:151` (`avatarUrl: avatarImageUri`) →
`profileStore.ts:57` → `auth.ts:329` (`body.avatar_url = …`) → `PATCH /profiles/{id}/` → 400.

## Not a #581 regression

`git show 46c8d17^:mobile/app/(app)/profile/edit.tsx` line 171 is `avatarUrl: avatarImageUri` — identical.
There was **no avatar upload endpoint in the backend at all**. Camera worked before #581 (per that commit's
own message, camera escaped both picker defects), so **"Take Photo → Save" was already returning this 400**.
#581 didn't cause the bug; it opened a second door to a pre-existing dead end. The avatar upload has never
worked.

## Why rewards work

`RewardImageUploadView`'s docstring (`rewards/views.py:186`) says it "Replaces the old broken flow that sent
a local file:// URI into the URLField (400)." The avatar was the **same bug, left behind** when QA-7 PR-C
fixed rewards.

| Step | Rewards | Profile avatar (before) |
|---|---|---|
| Pick | `pickRewardImage` → local URI | `pickImage` → local URI (shared util) |
| **Upload** | `uploadRewardImage` → `POST /rewards/upload-image/` → `{key}` | **absent** |
| Write | write-only `image_key` (`source=image_url`) + household-scoping validator | raw `avatar_url` into a URLField |
| Read | `SerializerMethodField` → `signed_photo_url(key)` | raw DB value |

The #581 consolidation shared the **picker only** — profile never had upload/save wiring to drop.

## Scope: profile-only, confirmed

`patchProfile` (`auth.ts:329`) was the only `avatar_url` writer app-wide; `profile/edit.tsx` the only avatar
picker surface; `createProfile` (`auth.ts:373`) never sends an avatar. Chore photos, reward images and setup
reward images all already use key+sign. `avatar_url` was the last URL-validated image field in the app.

**Failed only when a new photo was picked.** `avatarImageUri` initialises from `profile.avatarUrl`, which was
either `null` (→ sends `''`, passes) or an already-valid URL (passes). Name/colour/role-only saves were fine.
The store's optimistic update (`profileStore.ts:45-52`) showed the picked image and rolled back on the 400
(`:70-78`) — that was the visual revert.

## Fix shipped — mirror rewards

**Backend** (needs deploy before OTA):
- `apps/users/avatar_storage.py` — `build_avatar_key`, `is_our_avatar_key`, `is_household_avatar_key`,
  re-exported `signed_photo_url`. Prefix `avatars/{household_id}/`, private.
- `ProfileAvatarUploadView` — multipart, `CHORE_PHOTO_ALLOWED_TYPES`/`MAX_BYTES`, `validate_image_signature`
  (magic-byte sniff), returns `{key, url}`. Gated `IsAuthenticated + IsAdminProfile` — the **same** gate as
  profile PATCH. Deliberately **not** `IsHouseholdEntitled`: profile PATCH doesn't require entitlement, and
  adding it would silently take avatar editing away from un-entitled households.
- URL registered **before** the router include (DRF's lookup regex `[^/.]+` would otherwise capture
  `avatar-upload` as a pk).
- `ProfileSerializer`: `avatar_url` → `SerializerMethodField` signing the key; write-only
  `avatar_key = CharField(source="avatar_url")` + `validate_avatar_key` household scoping, failing **closed**
  when context lacks `household_id`; `ProfileViewSet.get_serializer_context` supplies it. **No migration** —
  `.save()` skips `full_clean` and the serializer field is overridden.
- Leaderboard (`gamification/services.py`) signs too — it builds entry dicts by hand and never touches
  ProfileSerializer, so the raw key would render broken (and a bare private-bucket URL would 403).
- Both compliance sweeps extended to `avatars/`.

**Mobile** (OTA-able, no new dep):
- `uploadProfileAvatar` in `services/auth.ts` (guarded `resizeForUpload`, same as rewards).
- `patchProfile` sends `avatar_key`, not `avatar_url`.
- `edit.tsx` three-way save: fresh local pick → upload → key; cleared → `''`; unchanged https → omit.
- `profileStore.updateProfile` takes `avatarKey` as transport-only and strips it before the optimistic merge.
- `edit.tsx` avatar preview → `CachedImage` (query-stripped cache key, built for rotating signed URLs).

## Deviations from the brief (deliberate, both flagged)

1. **`profile-select.tsx:83` needed no change** — it was **already** `CachedImage` (line 82). The recon
   mis-read the grep (line 83 is the `source` prop, not the element). Only `edit.tsx` needed the swap.
2. **Empty avatar serialises to `""`, not `null`** (rewards returns `null`). The long-standing response
   contract is `avatar_url: string` — mobile's `ApiProfile.avatar_url` is a non-nullable string that maps
   `'' → null` itself (`services/auth.ts:82`), and `LeaderboardEntrySerializer.avatar_url` is
   `CharField(allow_blank=True)`. Returning `null` would break both.
3. **`avatarKey` is not on the `Profile` type** (rewards put `imageKey` on `Reward`). The server never returns
   an avatar key, and `Profile` renders in ~15 components; widening the store signature keeps the transport
   field out of domain state.

## Data-export decision (brief item 5)

Exported as the **raw key**, deliberately unsigned — matching the chore-photo precedent in the same payload
(`"photos"` is a key list). Signing would be worse than useless: the payload is persisted on
`DataExportRequest` and served later, so a 1-hour signed URL (`querystring_expire`, `prod.py:54`) would
already be dead by download time. The key documents that an image existed and what was erased.

## Two non-fixes (rejected)

- Relaxing the URLField validator to accept `file://` — stores a device-local path, useless on any other
  device or after reinstall.
- Making the S3 bucket public — these are photographs of minors.

## Known characteristic (not introduced here)

`querystring_expire: 3600` and `profileStore` is not persisted, so avatars re-sign each session; a session
held open >1h shows stale URLs until the next profile refresh. Rewards and chore photos already behave this
way. Not addressed — would need a refresh-on-expiry pass across all three pipelines.

## Device gate (open — Leke)

1. Pick avatar via **camera** AND **gallery** → save succeeds, no "Enter a valid URL."
2. Avatar renders on Edit Profile, profile-select, and the **leaderboard**.
3. Name/colour-only save leaves the avatar intact.
4. **COPPA:** delete a test child → their avatar is gone from S3 (`avatars/{household}/…`).
