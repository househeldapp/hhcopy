/**
 * HouseHeld Color Tokens
 *
 * TODO: Define final values in Design Kit Workshop (Phase 0, Week 1-2)
 * Workshop with client (Bryson) to determine:
 * - Brand colors (primary, secondary, accent)
 * - System colors (success, warning, error, info)
 * - Neutral scale (background, text, borders)
 * - Gamification colors (XP, badges, streaks, levels)
 */

export const Colors = {
  // Primary Brand Colors (PLACEHOLDER - Update after design workshop)
  primary: '#60a5fa',
  primaryDark: '#3b82f6',
  primaryLight: '#93c5fd',

  // Secondary Colors (PLACEHOLDER)
  secondary: '#8b5cf6',
  secondaryDark: '#7c3aed',
  secondaryLight: '#a78bfa',

  // Gamification Colors (PLACEHOLDER)
  xp: {
    green: '#10b981',
    background: '#ecfdf5',
    border: '#6ee7b7',
  },

  badge: {
    common: '#9ca3af',
    uncommon: '#10b981',
    rare: '#3b82f6',
    epic: '#8b5cf6',
    elite: '#f59e0b',
    legendary: '#eab308',
    mythic: '#ef4444',
    ultimate: '#ec4899',
  },

  streak: {
    active: '#f59e0b',
    inactive: '#9ca3af',
    fire: '#ef4444',
  },

  level: {
    progress: '#10b981',
    background: '#f3f4f6',
  },

  // System Colors (PLACEHOLDER)
  success: '#22c55e',
  warning: '#f59e0b',
  error: '#ef4444',
  info: '#3b82f6',

  // Neutral Colors (PLACEHOLDER)
  background: '#ffffff',
  surface: '#f9fafb',
  surfaceHover: '#f3f4f6',

  text: {
    primary: '#111827',
    secondary: '#6b7280',
    tertiary: '#9ca3af',
    inverse: '#ffffff',
  },

  border: {
    light: '#f3f4f6',
    default: '#e5e7eb',
    strong: '#d1d5db',
  },

  // Chore-specific Colors (PLACEHOLDER)
  chore: {
    pending: '#f59e0b',
    complete: '#22c55e',
    incomplete: '#9ca3af',
    overdue: '#ef4444',
  },

  // Reward Colors (PLACEHOLDER)
  reward: {
    coin: '#eab308',
    affordable: '#22c55e',
    locked: '#9ca3af',
  },

  // Dark Mode Support (Optional - PLACEHOLDER)
  dark: {
    background: '#111827',
    surface: '#1f2937',
    text: {
      primary: '#f9fafb',
      secondary: '#9ca3af',
    },
    border: {
      default: '#374151',
    },
  },
};
