// Ephemeral in-memory holder for the multi-screen signup flow.
// register.tsx → setup-household.tsx → create-profile.tsx collect different
// pieces; only the last screen actually calls auth.register().

interface Pending {
  email?: string;
  password?: string;
  householdName?: string;
  masterPin?: string;
}

let pending: Pending = {};

export const pendingRegistration = {
  set(update: Pending) {
    pending = { ...pending, ...update };
  },
  get(): Pending {
    return { ...pending };
  },
  clear() {
    pending = {};
  },
  isComplete(): boolean {
    return Boolean(
      pending.email && pending.password && pending.householdName && pending.masterPin
    );
  },
};
