import type { TutorialContent } from '../types';

export const tutorialContent: TutorialContent[] = [
  {
    id: 'chore_creation',
    title: 'Create a Chore',
    body: 'Set up chores with effort levels, points, schedules, and assignees. You can also add checklists and require photo proof.',
    icon: 'create',
    screenLabel: 'Chore Creation',
  },
  {
    id: 'reward_shop',
    title: 'Reward Shop',
    body: 'Earn points by completing chores and spend them on rewards. Browse the shop and redeem your favorites!',
    icon: 'gift',
    screenLabel: 'Reward Shop',
  },
  {
    id: 'badge_collection',
    title: 'Badge Collection',
    body: 'Earn badges by completing chores repeatedly. There are 8 tiers from Common to Ultimate — collect them all!',
    icon: 'ribbon',
    screenLabel: 'Badge Collection',
  },
  {
    id: 'allowance_view',
    title: 'Allowance',
    body: 'Configure allowance periods, set per-user amounts, and distribute payments. You can also manually adjust points.',
    icon: 'wallet',
    screenLabel: 'Allowance',
  },
  {
    id: 'leaderboard',
    title: 'Leaderboard',
    body: 'See how you compare with your family! Sort by XP, level, or total completions.',
    icon: 'podium',
    screenLabel: 'Leaderboard',
  },
  {
    id: 'notification_center',
    title: 'Notifications',
    body: 'Stay updated with chore approvals, badges earned, rewards, and custom family messages.',
    icon: 'notifications',
    screenLabel: 'Notification Center',
  },
  {
    id: 'profile_stats',
    title: 'Your Profile',
    body: 'Track your level, XP, badges, and streaks. See how you compare on the family leaderboard.',
    icon: 'person',
    screenLabel: 'Profile Stats',
  },
];
