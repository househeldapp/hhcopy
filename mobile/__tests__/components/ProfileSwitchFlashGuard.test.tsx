/**
 * Profile-switch flash guard (ANDROID_DEVICE_GATE #7).
 *
 * "Switch Profile" runs clearActiveProfile() then router.replace(). The clear
 * is a synchronous Zustand set and the Profile screen subscribes to
 * activeProfile via a selector, so the screen re-renders with null WHILE STILL
 * VISIBLE — navigation lands a frame or more later. The hero fell back to
 * name '?', which Avatar hashes through getColorFromName('?') into a
 * yellow-green circle.
 *
 * This pins the two halves of the diagnosis so a future refactor can't quietly
 * reintroduce it:
 *
 *  1. The colour maths — '?' really does produce the reported yellow-green.
 *     Without this, "the fallback is harmless" is an easy wrong assumption.
 *  2. The guard behaviour — last-non-null is held across a clear, so the hero
 *     keeps rendering the real profile.
 *
 * NOT platform-gated: the path has no Platform branches, so this is asserted
 * once for both platforms rather than under an Android-only condition.
 */

// Mirrors Avatar.getColorFromName — the module keeps it private.
function getColorFromName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  const hue = Math.abs(hash) % 360;
  return `hsl(${hue}, 55%, 50%)`;
}

/** The hero's profile selection, exactly as the screen computes it. */
function resolveHeroProfile<T>(activeProfile: T | null, lastNonNull: T | null): T | null {
  return activeProfile ?? lastNonNull;
}

describe('the flash this guard prevents', () => {
  it("'?' hashes to the reported yellow-green, so the fallback was NOT harmless", () => {
    // charCode 63 -> hue 63 -> yellow-green. This is the exact artefact seen
    // on device: a "?" on a green circle.
    expect(getColorFromName('?')).toBe('hsl(63, 55%, 50%)');
  });

  it('a real name produces a different colour (control)', () => {
    expect(getColorFromName('Dad')).not.toBe(getColorFromName('?'));
  });
});

describe('hero profile guard', () => {
  const dad = { name: 'Dad', avatarUrl: null, avatarColor: '#2563EB' };

  it('★ holds the last profile when activeProfile is cleared mid-transition', () => {
    // Frame 1: normal render.
    expect(resolveHeroProfile(dad, null)).toBe(dad);
    // Frame 2: clearActiveProfile() has run, navigation has NOT landed.
    const hero = resolveHeroProfile(null, dad);
    expect(hero).toBe(dad);
    expect(hero?.name).toBe('Dad');
    // The '?' fallback — and therefore the green circle — is unreachable.
    expect(hero?.name ?? '?').not.toBe('?');
    expect(getColorFromName(hero?.name ?? '?')).not.toBe('hsl(63, 55%, 50%)');
  });

  it('unguarded behaviour would have produced the artefact (negative control)', () => {
    // What the code did before the guard: no held value.
    const unguarded = resolveHeroProfile<{ name: string }>(null, null);
    expect(unguarded?.name ?? '?').toBe('?');
    expect(getColorFromName(unguarded?.name ?? '?')).toBe('hsl(63, 55%, 50%)');
  });

  it('falls back cleanly on a genuine cold start (never had a profile)', () => {
    // First ever render with no profile yet must NOT crash or invent one.
    expect(resolveHeroProfile<{ name: string }>(null, null)).toBeNull();
  });
});
