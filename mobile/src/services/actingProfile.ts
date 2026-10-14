/**
 * Which profile is acting right now, for the `X-Acting-Profile` request header.
 *
 * Sweep S-06 / S-10 / S-21. Every profile on a device shares the owner's JWT,
 * so without this header the server cannot tell a kid's tap from a parent's.
 * The server refuses every admin action while a member is named here, and
 * scopes kid actions (complete, bulk-submit, self-cancel, kid-request,
 * redemption create) to that member's own records.
 *
 * Deliberately NOT derived from `profileStore.activeProfile`: the profile
 * picker keeps `activeProfile` set (an admin's personal PIN is accepted at
 * every gate there), but nobody is acting on the picker — Add User and
 * Household Settings must not be refused because the last profile was a kid.
 * So a session sets this on entry and the picker clears it on mount.
 */
export interface ActingProfile {
  id: string;
  isMember: boolean;
}

let acting: ActingProfile | null = null;

export function setActingProfile(next: ActingProfile | null): void {
  acting = next;
}

export function getActingProfile(): ActingProfile | null {
  return acting;
}
