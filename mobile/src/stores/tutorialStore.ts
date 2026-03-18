import { create } from 'zustand';
import { TutorialId } from '../types';

interface TutorialState {
  // Keyed by profileId → { tutorialId → boolean }
  completedTutorials: Record<string, Record<string, boolean>>;
  // Keyed by profileId → boolean
  tutorialsSkipped: Record<string, boolean>;
  markComplete: (id: TutorialId, profileId: string) => void;
  skipAll: (profileId: string) => void;
  resetAll: (profileId: string) => void;
  resetOne: (id: TutorialId, profileId: string) => void;
  shouldShow: (id: TutorialId, profileId: string) => boolean;
}

export const useTutorialStore = create<TutorialState>((set, get) => ({
  completedTutorials: {},
  tutorialsSkipped: {},

  markComplete: (id, profileId) =>
    set((state) => ({
      completedTutorials: {
        ...state.completedTutorials,
        [profileId]: {
          ...(state.completedTutorials[profileId] ?? {}),
          [id]: true,
        },
      },
    })),

  skipAll: (profileId) =>
    set((state) => ({
      tutorialsSkipped: { ...state.tutorialsSkipped, [profileId]: true },
    })),

  resetAll: (profileId) =>
    set((state) => ({
      completedTutorials: { ...state.completedTutorials, [profileId]: {} },
      tutorialsSkipped: { ...state.tutorialsSkipped, [profileId]: false },
    })),

  resetOne: (id, profileId) =>
    set((state) => {
      const profileCompleted = { ...(state.completedTutorials[profileId] ?? {}) };
      delete profileCompleted[id];
      return {
        completedTutorials: {
          ...state.completedTutorials,
          [profileId]: profileCompleted,
        },
      };
    }),

  shouldShow: (id, profileId) => {
    if (!profileId) return false;
    const { completedTutorials, tutorialsSkipped } = get();
    if (tutorialsSkipped[profileId]) return false;
    return !(completedTutorials[profileId]?.[id]);
  },
}));
