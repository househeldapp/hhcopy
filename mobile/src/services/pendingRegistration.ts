// Ephemeral in-memory holder for the multi-screen signup flow.
// register.tsx → setup-household.tsx → you-first.tsx → add-members.tsx
// Only the final screen actually calls auth.register() and persists members.

export interface PendingAdmin {
  name: string;
  avatarColor?: string;
  dateOfBirth: string; // ISO yyyy-MM-dd
  pin: string;
}

export interface PendingMember {
  name: string;
  role: 'admin' | 'member';
  avatarColor?: string;
  dateOfBirth: string; // ISO yyyy-MM-dd
  pin?: string; // optional for kids
}

interface Pending {
  email?: string;
  password?: string;
  householdName?: string;
  masterPin?: string;
  admin?: PendingAdmin;
  members?: PendingMember[];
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
      pending.email &&
        pending.password &&
        pending.householdName &&
        pending.masterPin &&
        pending.admin
    );
  },
};
