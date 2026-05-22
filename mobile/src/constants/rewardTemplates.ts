export type RewardTemplate = {
  name: string;
  icon: string;
  category: string;
  suggestedPoints: number;
  /** Monthly redemption cap. `null` = unlimited. Lower cost + educational → more frequent. */
  maxRedemptionsPerMonth: number | null;
};

// Pricing guide (Phase 3 hotfix 9 correction: 10 pts = $1 is the
// project-canonical ratio, used by pointsToDollars + the allowance
// per-user toggle. Earlier comment + Money/Shopping prices used a
// 100:1 ratio by mistake — fixed here to 10:1 with Bryson's spec
// values applied to each preset):
//   Free privileges / screen time     → 10–50 pts, unlimited
//   Educational (books, art)          → 100–200 pts, 4×/mo
//   Consumable treats + activities    → 50–150 pts, 4–8×/mo
//   Money, gift cards, tangible items → at 10 pts/$1, 1–2×/mo
export const rewardTemplates: Record<string, RewardTemplate[]> = {
  Entertainment: [
    {
      name: 'Movie Night',
      icon: '🎬',
      category: 'Entertainment',
      suggestedPoints: 50,
      maxRedemptionsPerMonth: 4,
    },
    {
      name: 'Extra Screen Time (30m)',
      icon: '📱',
      category: 'Entertainment',
      suggestedPoints: 10,
      maxRedemptionsPerMonth: null,
    },
    {
      name: 'Video Game Time (1h)',
      icon: '🎮',
      category: 'Entertainment',
      suggestedPoints: 20,
      maxRedemptionsPerMonth: null,
    },
    {
      name: 'Netflix Party',
      icon: '📺',
      category: 'Entertainment',
      suggestedPoints: 30,
      maxRedemptionsPerMonth: 8,
    },
    {
      name: 'Board Game Night',
      icon: '🎲',
      category: 'Entertainment',
      suggestedPoints: 30,
      maxRedemptionsPerMonth: 8,
    },
  ],
  'Treats & Food': [
    {
      name: 'Ice Cream Trip',
      icon: '🍦',
      category: 'Treats & Food',
      suggestedPoints: 150,
      maxRedemptionsPerMonth: 4,
    },
    {
      name: 'Pick Dinner',
      icon: '🍕',
      category: 'Treats & Food',
      suggestedPoints: 80,
      maxRedemptionsPerMonth: 4,
    },
    {
      name: 'Candy Bar',
      icon: '🍫',
      category: 'Treats & Food',
      suggestedPoints: 40,
      maxRedemptionsPerMonth: 8,
    },
    {
      name: 'Bake Cookies Together',
      icon: '🍪',
      category: 'Treats & Food',
      suggestedPoints: 60,
      maxRedemptionsPerMonth: 4,
    },
    {
      name: 'Smoothie Run',
      icon: '🥤',
      category: 'Treats & Food',
      suggestedPoints: 120,
      maxRedemptionsPerMonth: 4,
    },
  ],
  Privileges: [
    {
      name: 'Stay Up Late (30m)',
      icon: '🌙',
      category: 'Privileges',
      suggestedPoints: 20,
      maxRedemptionsPerMonth: 8,
    },
    {
      name: 'Skip One Chore',
      icon: '⏭️',
      category: 'Privileges',
      suggestedPoints: 100,
      maxRedemptionsPerMonth: 2,
    },
    {
      name: 'No Bedtime Reading',
      icon: '📖',
      category: 'Privileges',
      suggestedPoints: 15,
      maxRedemptionsPerMonth: null,
    },
    {
      name: 'Friend Sleepover',
      icon: '🛏️',
      category: 'Privileges',
      suggestedPoints: 120,
      maxRedemptionsPerMonth: 1,
    },
    {
      name: 'Choose Family Activity',
      icon: '🗳️',
      category: 'Privileges',
      suggestedPoints: 80,
      maxRedemptionsPerMonth: 4,
    },
  ],
  Activities: [
    {
      name: 'Park Trip',
      icon: '🏞️',
      category: 'Activities',
      suggestedPoints: 60,
      maxRedemptionsPerMonth: 8,
    },
    {
      name: 'Bike Ride',
      icon: '🚲',
      category: 'Activities',
      suggestedPoints: 30,
      maxRedemptionsPerMonth: null,
    },
    {
      name: 'Swimming',
      icon: '🏊',
      category: 'Activities',
      suggestedPoints: 100,
      maxRedemptionsPerMonth: 4,
    },
    {
      name: 'Bowling',
      icon: '🎳',
      category: 'Activities',
      suggestedPoints: 300,
      maxRedemptionsPerMonth: 2,
    },
    {
      name: 'Mini Golf',
      icon: '⛳',
      category: 'Activities',
      suggestedPoints: 400,
      maxRedemptionsPerMonth: 2,
    },
    {
      name: 'Art Project',
      icon: '🎨',
      category: 'Activities',
      suggestedPoints: 50,
      maxRedemptionsPerMonth: 8,
    },
  ],
  Shopping: [
    // Educational → cheaper + more frequent (per Bryson's doc).
    {
      name: 'New Book',
      icon: '📚',
      category: 'Shopping',
      suggestedPoints: 150,
      maxRedemptionsPerMonth: 4,
    },
    {
      name: 'New Toy',
      icon: '🧸',
      category: 'Shopping',
      suggestedPoints: 80,
      maxRedemptionsPerMonth: 1,
    },
    {
      name: 'Sticker Pack',
      icon: '⭐',
      category: 'Shopping',
      suggestedPoints: 75,
      maxRedemptionsPerMonth: 4,
    },
    {
      name: 'Clothing Item',
      icon: '👕',
      category: 'Shopping',
      suggestedPoints: 150,
      maxRedemptionsPerMonth: 1,
    },
  ],
  Money: [
    // Phase 3 hotfix 9: ratio corrected to 10 pts = $1 (was 100:1).
    {
      name: '$5 Cash',
      icon: '💵',
      category: 'Money',
      suggestedPoints: 50,
      maxRedemptionsPerMonth: 2,
    },
    {
      name: '$10 Cash',
      icon: '💰',
      category: 'Money',
      suggestedPoints: 100,
      maxRedemptionsPerMonth: 1,
    },
    {
      name: '$20 Gift Card',
      icon: '🎁',
      category: 'Money',
      suggestedPoints: 200,
      maxRedemptionsPerMonth: 1,
    },
    {
      name: 'Savings Deposit ($5)',
      icon: '🏦',
      category: 'Money',
      suggestedPoints: 350,
      maxRedemptionsPerMonth: 2,
    },
  ],
};
