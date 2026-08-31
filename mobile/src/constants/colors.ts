// Base brand hue, shared with the derived alpha tint below so the tint can
// never drift from primary (Componentize PR A — replaces the inline
// `${Colors.primary}10` string hack).
const PRIMARY = '#2563EB';

export const Colors = {
  primary: PRIMARY,
  primaryLight: '#6b95f1',
  primaryDark: '#0e3b9c',
  secondary: '#ebad25',
  accent: '#eb2563',
  success: '#22c55e',
  warning: '#f59e0b',
  error: '#ef4444',
  info: '#3b82f6',
  background: '#F8FAFC',
  surface: '#FFFFFF',
  surfaceSecondary: '#F1F5F9',
  border: '#E2E8F0',
  textPrimary: '#0F172A',
  textSecondary: '#64748B',
  textTertiary: '#94A3B8',
  white: '#FFFFFF',
  black: '#000000',

  // Selected/active row tint — primary at 0x10 (~6%) hex alpha. Same rendered
  // value as the previous inline `${Colors.primary}10` concatenations.
  primaryTint10: `${PRIMARY}10`,

  // Text ink for the web `<input>` fallbacks in DateWheelPicker /
  // CalendarDatePicker (was inline '#111' in both). Web-only surface —
  // deliberately not textPrimary, matching the pre-token rendered value.
  webInputInk: '#111',

  // White transparency variants (for dark/gradient backgrounds)
  whiteHigh: 'rgba(255,255,255,0.8)',
  whiteMed: 'rgba(255,255,255,0.7)',
  whiteLow: 'rgba(255,255,255,0.6)',
  glassBg: 'rgba(255,255,255,0.12)',
  glassBgStrong: 'rgba(255,255,255,0.18)',
  glassBorder: 'rgba(255,255,255,0.2)',
  glassBorderLight: 'rgba(255,255,255,0.3)',
  glassOverlay: 'rgba(255,255,255,0.15)',
  badgeCommon: '#9ca3af',
  badgeUncommon: '#22c55e',
  badgeRare: '#3b82f6',
  badgeEpic: '#8b5cf6',
  badgeElite: '#ec4899',
  badgeLegendary: '#f59e0b',
  badgeMythic: '#ef4444',
  badgeUltimate: '#06b6d4',

  // Semantic status backgrounds
  successLight: '#dcfce7',
  errorLight: '#fee2e2',
  warningLight: '#fef3c7',
  infoLight: '#dbeafe',

  // Quick-action soft tints (UR-1)
  quickActionApprovalsBg: '#EEF2FF',
  quickActionCalendarBg: '#EEF2FF',
  quickActionRequestsBg: '#EEF2FF',
  quickActionRewardsBg: '#EEF2FF',

  // Streak chip (UR-1) — amber pill in hero row
  streakChipBg: '#FEF3C7',
  streakChipText: '#B45309',

  // Chore row emoji icon tint (UR-1) — soft cream behind emoji
  emojiTintNeutral: '#FEF3C7',

  // Nav bar (floating pill tab bar) — active tab pill fill
  navBarActiveBg: '#EEF2FF',

  // Modal backdrop dim — shared across all modals
  modalBackdrop: 'rgba(0,0,0,0.5)',

  // Zero-alpha `background`, for the ScrollFadeEdge gradient's top stop. MUST
  // stay the rgba() form of `background` above: a literal 'transparent' is
  // rgba(0,0,0,0), which iOS interpolates through black and renders as a grey
  // smudge instead of a clean fade.
  backgroundFade: 'rgba(248,250,252,0)',

  // Launch background. MUST equal the compiled native splash background
  // (ios/HouseHeld/Images.xcassets/SplashScreenBackground.colorset and
  // app.json's expo-splash-screen backgroundColor) — the JS launch loader
  // paints this so the native-splash → JS handoff has no visible seam. That
  // colorset is baked into the binary, so changing this alone would reopen
  // the seam: change both, in the same binary cut. Brand blue, matching the
  // icon system (icon.png and the Android adaptive-icon background are the
  // same hue, so splash → icon reads as one surface).
  splashBackground: PRIMARY,

  // Everything painted ON the launch frame — logo tint, spinner, status copy.
  // The launch screen is the one surface with a saturated background, so the
  // normal text/icon tokens (textPrimary 3.45:1, textSecondary 1.09:1,
  // primary 1.00:1) either fail contrast or vanish outright against it. This
  // pairs with splashBackground and must be re-checked if that hue changes.
  splashForeground: '#FFFFFF',
};
