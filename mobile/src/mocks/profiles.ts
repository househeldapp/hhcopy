export const mockHousehold = {
  id: 'hh-001',
  name: 'The Johnson Family',
  masterPin: '1234',
  createdAt: '2026-02-01T00:00:00Z',
};

export const mockProfiles = [
  {
    id: 'p-001',
    name: 'Mom',
    role: 'admin' as const,
    avatarUrl: null,
    avatarColor: '#eb2563', // accent
    dateOfBirth: '1988-03-15',
    totalXp: 0,
    currentLevel: 1,
    pointsBalance: 0,
    isActive: true,
    coppaConsentGiven: false,
    notificationsEnabled: true,
    hasSeenNotificationPrompt: true,
  },
  {
    id: 'p-002',
    name: 'Dad',
    role: 'admin' as const,
    avatarUrl: null,
    avatarColor: '#2563EB', // primary
    dateOfBirth: '1986-07-22',
    totalXp: 0,
    currentLevel: 1,
    pointsBalance: 0,
    isActive: true,
    coppaConsentGiven: false,
    notificationsEnabled: true,
    hasSeenNotificationPrompt: true,
  },
  {
    id: 'p-003',
    name: 'Emma',
    role: 'member' as const,
    avatarUrl: null,
    avatarColor: '#ebad25', // secondary
    dateOfBirth: '2014-05-10',
    totalXp: 650,
    currentLevel: 3,
    pointsBalance: 120,
    isActive: true,
    coppaConsentGiven: true,
    notificationsEnabled: false,
    hasSeenNotificationPrompt: false,
  },
  {
    id: 'p-004',
    name: 'Jack',
    role: 'member' as const,
    avatarUrl: null,
    avatarColor: '#6b95f1', // primaryLight
    dateOfBirth: '2012-11-28',
    totalXp: 320,
    currentLevel: 2,
    pointsBalance: 80,
    isActive: true,
    coppaConsentGiven: false,
    notificationsEnabled: true,
    hasSeenNotificationPrompt: true,
  },
];
