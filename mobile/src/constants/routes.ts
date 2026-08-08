// Route hrefs shared by more than one call site, so the string and its query
// contract live in exactly one place instead of drifting between screens.

// Deep link into the master-PIN RECOVERY step of the `(admin)` gate.
//
// Both "Forgot Master PIN?" links push this. Without the flag they land on
// that layout's own "Enter Master PIN" gate — a PIN prompt for someone who
// just said they forgot the PIN, with an identical-looking "Forgot Master
// PIN?" link on it. The flag seeds the gate's recovery step so the user
// arrives on email entry.
//
// ★ The flag seeds the recovery STEP only. It grants no access: see the
// security note in `app/(admin)/_layout.tsx`.
export const ADMIN_RECOVERY_PARAM = 'recover';
export const ADMIN_RECOVERY_ON = '1';
export const ADMIN_MASTER_PIN_RECOVERY_HREF = `/(admin)?${ADMIN_RECOVERY_PARAM}=${ADMIN_RECOVERY_ON}`;
