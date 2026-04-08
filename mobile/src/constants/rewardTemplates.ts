export type RewardTemplate = {
  name: string;
  icon: string;
  category: string;
  suggestedPoints: number;
};

export const rewardTemplates: Record<string, RewardTemplate[]> = {
  Entertainment: [
    { name: 'Movie Night', icon: '🎬', category: 'Entertainment', suggestedPoints: 100 },
    { name: 'Extra Screen Time', icon: '📱', category: 'Entertainment', suggestedPoints: 30 },
    { name: 'Video Game Time', icon: '🎮', category: 'Entertainment', suggestedPoints: 50 },
    { name: 'Netflix Party', icon: '📺', category: 'Entertainment', suggestedPoints: 80 },
    { name: 'Board Game Night', icon: '🎲', category: 'Entertainment', suggestedPoints: 60 },
  ],
  'Treats & Food': [
    { name: 'Ice Cream Trip', icon: '🍦', category: 'Treats & Food', suggestedPoints: 80 },
    { name: 'Pick Dinner', icon: '🍕', category: 'Treats & Food', suggestedPoints: 100 },
    { name: 'Candy Bar', icon: '🍫', category: 'Treats & Food', suggestedPoints: 20 },
    { name: 'Bake Cookies Together', icon: '🍪', category: 'Treats & Food', suggestedPoints: 60 },
    { name: 'Smoothie Run', icon: '🥤', category: 'Treats & Food', suggestedPoints: 50 },
  ],
  Privileges: [
    { name: 'Stay Up Late', icon: '🌙', category: 'Privileges', suggestedPoints: 75 },
    { name: 'Skip One Chore', icon: '⏭️', category: 'Privileges', suggestedPoints: 150 },
    { name: 'No Bedtime Reading', icon: '📖', category: 'Privileges', suggestedPoints: 40 },
    { name: 'Friend Sleepover', icon: '🛏️', category: 'Privileges', suggestedPoints: 200 },
    { name: 'Choose Family Activity', icon: '🗳️', category: 'Privileges', suggestedPoints: 120 },
  ],
  Activities: [
    { name: 'Park Trip', icon: '🏞️', category: 'Activities', suggestedPoints: 100 },
    { name: 'Bike Ride', icon: '🚲', category: 'Activities', suggestedPoints: 60 },
    { name: 'Swimming', icon: '🏊', category: 'Activities', suggestedPoints: 80 },
    { name: 'Bowling', icon: '🎳', category: 'Activities', suggestedPoints: 120 },
    { name: 'Mini Golf', icon: '⛳', category: 'Activities', suggestedPoints: 150 },
    { name: 'Art Project', icon: '🎨', category: 'Activities', suggestedPoints: 50 },
  ],
  Shopping: [
    { name: 'New Book', icon: '📚', category: 'Shopping', suggestedPoints: 100 },
    { name: 'New Toy', icon: '🧸', category: 'Shopping', suggestedPoints: 200 },
    { name: 'Sticker Pack', icon: '⭐', category: 'Shopping', suggestedPoints: 30 },
    { name: 'Clothing Item', icon: '👕', category: 'Shopping', suggestedPoints: 250 },
  ],
  Money: [
    { name: '$5 Cash', icon: '💵', category: 'Money', suggestedPoints: 50 },
    { name: '$10 Cash', icon: '💰', category: 'Money', suggestedPoints: 100 },
    { name: '$20 Gift Card', icon: '🎁', category: 'Money', suggestedPoints: 200 },
    { name: 'Savings Deposit', icon: '🏦', category: 'Money', suggestedPoints: 100 },
  ],
};
