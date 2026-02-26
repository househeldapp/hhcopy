import { create } from 'zustand';
import { Profile, Household } from '../types';
import { mockProfiles, mockHousehold } from '../mocks';

interface ProfileState {
  profiles: Profile[];
  activeProfile: Profile | null;
  household: Household | null;
  setActiveProfile: (profile: Profile) => void;
  clearActiveProfile: () => void;
  addProfile: (profile: Profile) => void;
  setHousehold: (household: Household) => void;
  loadMockData: () => void;
}

export const useProfileStore = create<ProfileState>((set) => ({
  profiles: [],
  activeProfile: null,
  household: null,
  setActiveProfile: (profile) => set({ activeProfile: profile }),
  clearActiveProfile: () => set({ activeProfile: null }),
  addProfile: (profile) => set((state) => ({ profiles: [...state.profiles, profile] })),
  setHousehold: (household) => set({ household }),
  loadMockData: () => set({ profiles: mockProfiles as Profile[], household: mockHousehold }),
}));
